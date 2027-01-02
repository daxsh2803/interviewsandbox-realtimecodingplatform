import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  MousePointer,
  Square,
  Database,
  Layers,
  ArrowUpRight,
  Pencil,
  Type,
  Hand,
  Undo2,
  Trash2,
  Download,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { interviewApi } from '../api/interviewApi';
import { getSocket } from '../api/socketClient';
import { WhiteboardCanvas, computeElementsBounds } from './WhiteboardCanvas';

const COLORS = ['#6366f1', '#38bdf8', '#22c55e', '#f59e0b', '#f43f5e', '#e2e8f0'];

const TOOLS = [
  { id: 'select', label: 'Select / Move', icon: MousePointer },
  { id: 'service', label: 'Service Box', icon: Square },
  { id: 'database', label: 'Database', icon: Database },
  { id: 'queue', label: 'Queue / Cache', icon: Layers },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'pen', label: 'Freehand', icon: Pencil },
  { id: 'text', label: 'Text Label', icon: Type },
  { id: 'pan', label: 'Pan Canvas', icon: Hand },
];

const genId = () => `el-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const WhiteboardPanel = ({ interviewId, readOnly = false }) => {
  const [elements, setElements] = useState([]);
  const [history, setHistory] = useState([]);
  const [activeTool, setActiveTool] = useState('select');
  const [activeColor, setActiveColor] = useState('#6366f1');
  const [selectedId, setSelectedId] = useState(null);
  const [editingEl, setEditingEl] = useState(null);
  const [editText, setEditText] = useState('');
  const [draftElement, setDraftElement] = useState(null);
  const [pan, setPan] = useState({ x: 40, y: 40 });
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState(null);

  const svgRef = useRef(null);
  const interactionRef = useRef(null);
  const elementsRef = useRef(elements);
  elementsRef.current = elements;
  const lastEmitAtRef = useRef(0);
  const trailingTimerRef = useRef(null);
  const panRef = useRef(pan);
  panRef.current = pan;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const emitWhiteboardUpdate = useCallback((nextElements, immediate = false) => {
    const socket = getSocket();
    if (!socket || !socket.connected || !interviewId) return;

    const sendPayload = () => {
      lastEmitAtRef.current = Date.now();
      socket.emit('whiteboard:update', {
        interviewId,
        elements: nextElements,
        app_state: { pan: panRef.current, zoom: zoomRef.current },
      });
    };

    const now = Date.now();
    const elapsed = now - lastEmitAtRef.current;

    if (immediate || elapsed >= 100) {
      if (trailingTimerRef.current) {
        clearTimeout(trailingTimerRef.current);
        trailingTimerRef.current = null;
      }
      sendPayload();
    } else {
      if (trailingTimerRef.current) clearTimeout(trailingTimerRef.current);
      trailingTimerRef.current = setTimeout(() => {
        trailingTimerRef.current = null;
        sendPayload();
      }, 100 - elapsed);
    }
  }, [interviewId]);

  useEffect(() => {
    return () => {
      if (trailingTimerRef.current) {
        clearTimeout(trailingTimerRef.current);
      }
    };
  }, []);

  // Hydrate initial state from backend
  useEffect(() => {
    let active = true;
    setLoading(true);
    setSyncError(null);
    interviewApi.getWhiteboard(interviewId)
      .then((res) => {
        if (!active) return;
        const wb = res?.whiteboard;
        if (wb && Array.isArray(wb.elements)) {
          setElements(wb.elements);
        }
        if (wb?.app_state?.pan) {
          setPan(wb.app_state.pan);
        }
        if (typeof wb?.app_state?.zoom === 'number') {
          setZoom(wb.app_state.zoom);
        }
      })
      .catch((err) => {
        if (!active) return;
        setSyncError(err.message || 'Failed to load whiteboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [interviewId]);

  // Listen to Socket.IO remote updates
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleRemoteUpdate = (payload) => {
      if (payload?.interviewId && payload.interviewId !== interviewId) return;
      if (Array.isArray(payload?.elements)) {
        setElements(payload.elements);
      }
    };

    const handleCleared = (payload) => {
      if (payload?.interviewId && payload.interviewId !== interviewId) return;
      setElements([]);
      setSelectedId(null);
      setEditingEl(null);
    };

    const handleError = (payload) => {
      if (payload?.message) {
        setSyncError(payload.message);
        setTimeout(() => setSyncError(null), 3500);
      }
    };

    socket.on('whiteboard:update', handleRemoteUpdate);
    socket.on('whiteboard:cleared', handleCleared);
    socket.on('whiteboard:error', handleError);

    return () => {
      socket.off('whiteboard:update', handleRemoteUpdate);
      socket.off('whiteboard:cleared', handleCleared);
      socket.off('whiteboard:error', handleError);
    };
  }, [interviewId]);

  const commitElements = useCallback((nextElements, immediate = true) => {
    setHistory((prev) => [...prev.slice(-29), elementsRef.current]);
    setElements(nextElements);
    emitWhiteboardUpdate(nextElements, immediate);
  }, [emitWhiteboardUpdate]);

  const toWorldPoint = useCallback((clientX, clientY) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - panRef.current.x) / zoomRef.current,
      y: (clientY - rect.top - panRef.current.y) / zoomRef.current,
    };
  }, []);

  const handleUndo = useCallback(() => {
    if (readOnly) return;
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setElements(previous);
      setSelectedId(null);
      emitWhiteboardUpdate(previous, true);
      return prev.slice(0, -1);
    });
  }, [readOnly, emitWhiteboardUpdate]);

  const handleDeleteSelected = useCallback(() => {
    if (readOnly || !selectedId) return;
    const next = elementsRef.current.filter((el) => el.id !== selectedId);
    setSelectedId(null);
    commitElements(next, true);
  }, [readOnly, selectedId, commitElements]);

  const handleClear = useCallback(() => {
    if (readOnly) return;
    setHistory((prev) => [...prev.slice(-29), elementsRef.current]);
    setElements([]);
    setSelectedId(null);
    setEditingEl(null);
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('whiteboard:clear', { interviewId });
    } else {
      interviewApi.saveWhiteboard(interviewId, { elements: [], app_state: {} }).catch(() => {});
    }
  }, [readOnly, interviewId]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (editingEl) return;
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && !readOnly) {
        e.preventDefault();
        handleDeleteSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !readOnly) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingEl, selectedId, readOnly, handleDeleteSelected, handleUndo]);

  const handleCanvasPointerDown = (e) => {
    if (editingEl) {
      commitInlineEdit();
    }
    const worldPt = toWorldPoint(e.clientX, e.clientY);

    if (activeTool === 'pan' || e.button === 1 || e.shiftKey) {
      interactionRef.current = {
        mode: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: { ...panRef.current },
      };
      return;
    }

    if (readOnly) {
      interactionRef.current = {
        mode: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: { ...panRef.current },
      };
      return;
    }

    if (activeTool === 'select') {
      setSelectedId(null);
      return;
    }

    if (activeTool === 'pen') {
      const draft = {
        id: genId(),
        type: 'pen',
        points: [worldPt],
        color: activeColor,
        strokeWidth: 2.5,
      };
      interactionRef.current = { mode: 'pen', draft };
      setDraftElement(draft);
      return;
    }

    if (activeTool === 'arrow') {
      const draft = {
        id: genId(),
        type: 'arrow',
        x1: worldPt.x,
        y1: worldPt.y,
        x2: worldPt.x,
        y2: worldPt.y,
        color: activeColor,
      };
      interactionRef.current = { mode: 'arrow', draft };
      setDraftElement(draft);
      return;
    }

    if (['service', 'database', 'queue', 'text'].includes(activeTool)) {
      const defaults = {
        service: { width: 156, height: 74, text: 'API Service' },
        database: { width: 128, height: 86, text: 'PostgreSQL' },
        queue: { width: 152, height: 68, text: 'Redis / Queue' },
        text: { width: 120, height: 32, text: 'Annotation' },
      };
      const cfg = defaults[activeTool];
      const newEl = {
        id: genId(),
        type: activeTool,
        x: Math.round(worldPt.x - cfg.width / 2),
        y: Math.round(worldPt.y - cfg.height / 2),
        width: cfg.width,
        height: cfg.height,
        text: cfg.text,
        color: activeColor,
      };
      commitElements([...elementsRef.current, newEl], true);
      setSelectedId(newEl.id);
      setActiveTool('select');
      if (activeTool === 'text') {
        setEditingEl(newEl);
        setEditText(newEl.text);
      }
    }
  };

  const handleElementPointerDown = (e, el) => {
    e.stopPropagation();
    if (readOnly || activeTool !== 'select') return;
    setSelectedId(el.id);
    const worldPt = toWorldPoint(e.clientX, e.clientY);
    interactionRef.current = {
      mode: 'move',
      elementId: el.id,
      startWorldX: worldPt.x,
      startWorldY: worldPt.y,
      baseElements: elementsRef.current,
      originalEl: el,
      moved: false,
    };
  };

  const handleElementDoubleClick = (e, el) => {
    e.stopPropagation();
    if (readOnly || el.type === 'pen') return;
    setEditingEl(el);
    setEditText(el.text || '');
  };

  const handleCanvasPointerMove = (e) => {
    const state = interactionRef.current;
    if (!state) return;

    if (state.mode === 'pan') {
      const dx = e.clientX - state.startClientX;
      const dy = e.clientY - state.startClientY;
      setPan({ x: state.startPan.x + dx, y: state.startPan.y + dy });
      return;
    }

    const worldPt = toWorldPoint(e.clientX, e.clientY);

    if (state.mode === 'pen') {
      const updated = {
        ...state.draft,
        points: [...state.draft.points, worldPt],
      };
      state.draft = updated;
      setDraftElement(updated);
      emitWhiteboardUpdate([...elementsRef.current, updated], false);
      return;
    }

    if (state.mode === 'arrow') {
      const updated = {
        ...state.draft,
        x2: worldPt.x,
        y2: worldPt.y,
      };
      state.draft = updated;
      setDraftElement(updated);
      emitWhiteboardUpdate([...elementsRef.current, updated], false);
      return;
    }

    if (state.mode === 'move') {
      const dx = worldPt.x - state.startWorldX;
      const dy = worldPt.y - state.startWorldY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) state.moved = true;
      const next = state.baseElements.map((item) => {
        if (item.id !== state.elementId) return item;
        if (item.type === 'arrow') {
          return {
            ...item,
            x1: state.originalEl.x1 + dx,
            y1: state.originalEl.y1 + dy,
            x2: state.originalEl.x2 + dx,
            y2: state.originalEl.y2 + dy,
          };
        }
        if (item.type === 'pen') {
          return {
            ...item,
            points: (state.originalEl.points || []).map((p) => ({ x: p.x + dx, y: p.y + dy })),
          };
        }
        return {
          ...item,
          x: Math.round(state.originalEl.x + dx),
          y: Math.round(state.originalEl.y + dy),
        };
      });
      setElements(next);
      emitWhiteboardUpdate(next, false);
    }
  };

  const handleCanvasPointerUp = () => {
    const state = interactionRef.current;
    interactionRef.current = null;
    if (!state) return;

    if (state.mode === 'pen' && state.draft) {
      setDraftElement(null);
      if (state.draft.points.length >= 2) {
        commitElements([...elementsRef.current, state.draft], true);
      }
    } else if (state.mode === 'arrow' && state.draft) {
      setDraftElement(null);
      const len = Math.hypot(state.draft.x2 - state.draft.x1, state.draft.y2 - state.draft.y1);
      if (len >= 12) {
        commitElements([...elementsRef.current, state.draft], true);
        setActiveTool('select');
        setSelectedId(state.draft.id);
      }
    } else if (state.mode === 'move' && state.moved) {
      setHistory((prev) => [...prev.slice(-29), state.baseElements]);
      emitWhiteboardUpdate(elementsRef.current, true);
    }
  };

  const commitInlineEdit = () => {
    if (!editingEl) return;
    const trimmed = editText.trim();
    const next = elementsRef.current.map((el) =>
      el.id === editingEl.id ? { ...el, text: trimmed } : el
    );
    setEditingEl(null);
    commitElements(next, true);
  };

  const handleWheel = (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      setZoom((prev) => Math.min(2.5, Math.max(0.35, Math.round(prev * factor * 100) / 100)));
    }
  };

  const handleExportPng = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const bounds = computeElementsBounds(elementsRef.current);
    const width = Math.max(800, Math.round(bounds.maxX - bounds.minX + 60));
    const height = Math.max(480, Math.round(bounds.maxY - bounds.minY + 60));

    const clone = svgEl.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    clone.setAttribute('viewBox', `${bounds.minX - 30} ${bounds.minY - 30} ${width} ${height}`);

    const outerG = clone.querySelector('g');
    if (outerG) outerG.removeAttribute('transform');

    const svgData = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0b0d14';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const a = document.createElement('a');
      a.download = `system-design-${interviewId || 'whiteboard'}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const btnStyle = (active = false, disabled = false) => ({
    width: 'auto',
    flex: '0 0 auto',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.32rem',
    padding: '0.28rem 0.55rem',
    fontSize: '0.76rem',
    fontWeight: active ? 600 : 500,
    borderRadius: '5px',
    border: '1px solid',
    borderColor: active ? 'var(--primary, #6366f1)' : 'var(--border-color)',
    backgroundColor: active ? 'rgba(99, 102, 241, 0.22)' : 'rgba(255, 255, 255, 0.04)',
    color: active ? '#a5b4fc' : 'var(--text-main)',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1,
    whiteSpace: 'nowrap',
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, backgroundColor: '#0b0d14', position: 'relative' }}>
      {/* Whiteboard Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0.45rem 0.75rem',
          backgroundColor: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-color)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            const disabled = readOnly && tool.id !== 'pan';
            return (
              <button
                key={tool.id}
                type="button"
                disabled={disabled}
                onClick={() => setActiveTool(tool.id)}
                title={tool.label}
                style={btnStyle(activeTool === tool.id, disabled)}
              >
                <Icon size={13} />
                <span>{tool.label}</span>
              </button>
            );
          })}
        </div>

        <div style={{ width: '1px', height: '20px', backgroundColor: 'var(--border-color)' }} />

        {/* Color Swatches */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              disabled={readOnly}
              onClick={() => setActiveColor(color)}
              title={`Color ${color}`}
              style={{
                width: '18px',
                height: '18px',
                borderRadius: '50%',
                border: activeColor === color ? '2px solid #ffffff' : '1px solid rgba(255,255,255,0.25)',
                backgroundColor: color,
                cursor: readOnly ? 'not-allowed' : 'pointer',
                padding: 0,
              }}
            />
          ))}
        </div>

        <div style={{ width: '1px', height: '20px', backgroundColor: 'var(--border-color)' }} />

        {/* Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginLeft: 'auto', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.15) * 100) / 100))} title="Zoom out" style={btnStyle(false)}>
            <ZoomOut size={13} />
          </button>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', minWidth: '40px', textAlign: 'center', fontFamily: 'monospace' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button type="button" onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))} title="Zoom in" style={btnStyle(false)}>
            <ZoomIn size={13} />
          </button>
          <button type="button" onClick={() => { setPan({ x: 40, y: 40 }); setZoom(1); }} title="Reset view" style={btnStyle(false)}>
            <RotateCcw size={13} />
          </button>

          <button type="button" disabled={readOnly || history.length === 0} onClick={handleUndo} title="Undo (Ctrl+Z)" style={btnStyle(false, readOnly || history.length === 0)}>
            <Undo2 size={13} />
            <span>Undo</span>
          </button>

          {selectedId && !readOnly && (
            <button type="button" onClick={handleDeleteSelected} title="Delete selected element" style={{ ...btnStyle(false), borderColor: 'rgba(239,68,68,0.45)', color: '#f87171' }}>
              <Trash2 size={13} />
              <span>Delete</span>
            </button>
          )}

          <button type="button" disabled={readOnly || elements.length === 0} onClick={handleClear} title="Clear board" style={{ ...btnStyle(false, readOnly || elements.length === 0), color: '#f87171' }}>
            <Trash2 size={13} />
            <span>Clear</span>
          </button>

          <button type="button" onClick={handleExportPng} title="Export diagram as PNG" style={btnStyle(false)}>
            <Download size={13} />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Status Notices */}
      {readOnly && (
        <div style={{ padding: '0.3rem 0.75rem', backgroundColor: 'rgba(245, 158, 11, 0.14)', borderBottom: '1px solid rgba(245, 158, 11, 0.3)', color: '#fbbf24', fontSize: '0.76rem' }}>
          Whiteboard is in read-only mode.
        </div>
      )}

      {syncError && (
        <div style={{ padding: '0.3rem 0.75rem', backgroundColor: 'rgba(239, 68, 68, 0.16)', borderBottom: '1px solid rgba(239, 68, 68, 0.35)', color: 'var(--verdict-fail)', fontSize: '0.76rem' }}>
          {syncError}
        </div>
      )}

      {/* Inline Label Editor */}
      {editingEl && (
        <div
          style={{
            position: 'absolute',
            top: '56px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 20,
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            padding: '0.45rem 0.7rem',
            borderRadius: '8px',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--primary, #6366f1)',
            boxShadow: 'var(--shadow-glass)',
          }}
        >
          <input
            type="text"
            autoFocus
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitInlineEdit();
              if (e.key === 'Escape') setEditingEl(null);
            }}
            placeholder="Label..."
            style={{
              padding: '0.3rem 0.55rem',
              borderRadius: '4px',
              border: '1px solid var(--border-color)',
              backgroundColor: '#0f111a',
              color: 'var(--text-main)',
              fontSize: '0.84rem',
            }}
          />
          <button type="button" className="btn btn-primary" style={{ width: 'auto', padding: '0.28rem 0.7rem', fontSize: '0.78rem' }} onClick={commitInlineEdit}>
            Apply
          </button>
          <button type="button" style={btnStyle(false)} onClick={() => setEditingEl(null)}>
            Cancel
          </button>
        </div>
      )}

      {/* Canvas */}
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        {loading ? (
          <div className="loader-container" style={{ height: '100%' }}>
            <div className="spinner"></div>
          </div>
        ) : (
          <WhiteboardCanvas
            ref={svgRef}
            elements={elements}
            draftElement={draftElement}
            selectedId={selectedId}
            pan={pan}
            zoom={zoom}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onElementPointerDown={handleElementPointerDown}
            onElementDoubleClick={handleElementDoubleClick}
            onWheel={handleWheel}
            style={{ cursor: activeTool === 'pan' ? 'grab' : activeTool === 'select' ? 'default' : 'crosshair' }}
          />
        )}

        {!loading && elements.length === 0 && !draftElement && (
          <div
            style={{
              position: 'absolute',
              bottom: '1rem',
              left: '50%',
              transform: 'translateX(-50%)',
              pointerEvents: 'none',
              padding: '0.4rem 0.85rem',
              borderRadius: '9999px',
              backgroundColor: 'rgba(14, 14, 16, 0.80)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-muted)',
              fontSize: '0.78rem',
              whiteSpace: 'nowrap',
            }}
          >
            Select a System Design node (Service, Database, Queue, Arrow, Pen) and click/drag on the canvas • Double-click any item to rename
          </div>
        )}
      </div>
    </div>
  );
};

export default WhiteboardPanel;
