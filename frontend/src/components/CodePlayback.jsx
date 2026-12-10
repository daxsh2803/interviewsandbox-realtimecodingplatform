import React, { useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { Play, Pause, SkipBack, SkipForward } from 'lucide-react';
import { interviewApi } from '../api/interviewApi';

const SPEEDS = [1, 2, 4, 8];

const formatElapsed = (ms) => {
  const safe = Math.max(0, Math.floor((ms || 0) / 1000));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const getTriggerStyle = (snap) => {
  const type = snap?.trigger_type;
  if (type === 'RUN') {
    return { color: '#60a5fa', bg: 'rgba(59, 130, 246, 0.18)', border: 'rgba(59, 130, 246, 0.4)', dot: '#3b82f6', label: 'RUN' };
  }
  if (type === 'SUBMIT') {
    const verdict = snap?.metadata?.verdict;
    const isAccepted = verdict === 'Accepted';
    const passed = snap?.metadata?.passedCount;
    const total = snap?.metadata?.totalCount;
    const suffix = total !== undefined ? ` (${passed}/${total})` : '';
    return {
      color: isAccepted ? '#4ade80' : '#f87171',
      bg: isAccepted ? 'rgba(34, 197, 94, 0.18)' : 'rgba(239, 68, 68, 0.18)',
      border: isAccepted ? 'rgba(34, 197, 94, 0.4)' : 'rgba(239, 68, 68, 0.4)',
      dot: isAccepted ? '#22c55e' : '#ef4444',
      label: `SUBMIT${suffix}`
    };
  }
  if (type === 'LANGUAGE_CHANGE') {
    return { color: '#c084fc', bg: 'rgba(168, 85, 247, 0.18)', border: 'rgba(168, 85, 247, 0.4)', dot: '#a855f7', label: 'LANG CHANGE' };
  }
  if (type === 'FINAL') {
    return { color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.2)', border: 'rgba(148, 163, 184, 0.4)', dot: '#cbd5e1', label: 'FINAL' };
  }
  return { color: '#cbd5e1', bg: 'rgba(255, 255, 255, 0.08)', border: 'rgba(255, 255, 255, 0.15)', dot: '#64748b', label: 'EDIT' };
};

export const CodePlayback = ({
  interviewId,
  problemId,
  height = '340px'
}) => {
  const [snapshots, setSnapshots] = useState([]);
  const [integrityEvents, setIntegrityEvents] = useState([]);
  const [startedAt, setStartedAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [frameIdx, setFrameIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  const editorRef = useRef(null);
  const monacoRef = useRef(null);

  useEffect(() => {
    let active = true;
    if (!interviewId) return;

    setLoading(true);
    setError(null);
    setIsPlaying(false);
    setFrameIdx(0);

    interviewApi.getPlayback(interviewId, problemId)
      .then((data) => {
        if (!active) return;
        const list = data?.snapshots || [];
        setSnapshots(list);
        setIntegrityEvents(data?.integrityEvents || []);
        setStartedAt(data?.interview?.started_at || data?.interview?.created_at || null);
        setFrameIdx(0);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load code timeline playback');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [interviewId, problemId]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || snapshots.length <= 1) return;
    if (frameIdx >= snapshots.length - 1) {
      setIsPlaying(false);
      return;
    }

    const delayMs = Math.max(120, Math.round(900 / speed));
    const timer = setTimeout(() => {
      setFrameIdx((prev) => {
        if (prev + 1 >= snapshots.length - 1) {
          setIsPlaying(false);
        }
        return Math.min(snapshots.length - 1, prev + 1);
      });
    }, delayMs);

    return () => clearTimeout(timer);
  }, [isPlaying, frameIdx, snapshots.length, speed]);

  const currentSnapshot = snapshots[frameIdx] || null;

  // Keep Monaco model language synchronized on playback scrub
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (model && monacoRef.current?.editor?.setModelLanguage && currentSnapshot?.language) {
      if (typeof model.getLanguageId !== 'function' || model.getLanguageId() !== currentSnapshot.language) {
        monacoRef.current.editor.setModelLanguage(model, currentSnapshot.language);
      }
    }
  }, [currentSnapshot?.language]);

  const timelineMeta = useMemo(() => {
    if (snapshots.length === 0) {
      return { baseMs: 0, totalDurationMs: 0, markers: [] };
    }
    const firstSnapMs = new Date(snapshots[0].created_at).getTime();
    const parsedStart = startedAt ? new Date(startedAt).getTime() : firstSnapMs;
    const baseMs = Number.isFinite(parsedStart) ? Math.min(parsedStart, firstSnapMs) : firstSnapMs;
    const lastSnapMs = new Date(snapshots[snapshots.length - 1].created_at).getTime();
    const totalDurationMs = Math.max(0, lastSnapMs - baseMs);

    const markers = [];
    const maxIdx = Math.max(1, snapshots.length - 1);

    snapshots.forEach((snap, idx) => {
      if (snap.trigger_type !== 'INTERVAL') {
        const style = getTriggerStyle(snap);
        markers.push({
          key: `snap-${snap.id || idx}`,
          pct: (idx / maxIdx) * 100,
          color: style.dot,
          title: `${style.label} • ${new Date(snap.created_at).toLocaleTimeString()}`,
          targetFrame: idx
        });
      }
    });

    if (totalDurationMs > 0) {
      integrityEvents.forEach((ev, idx) => {
        if (ev.event_type === 'TAB_RETURNED') return;
        const evMs = new Date(ev.created_at).getTime();
        const ratio = Math.min(1, Math.max(0, (evMs - baseMs) / totalDurationMs));
        markers.push({
          key: `int-${ev.id || idx}`,
          pct: ratio * 100,
          color: '#f59e0b',
          title: `Integrity: ${ev.event_type} • ${new Date(ev.created_at).toLocaleTimeString()}`,
          targetFrame: Math.min(snapshots.length - 1, Math.round(ratio * maxIdx))
        });
      });
    }

    return { baseMs, totalDurationMs, markers };
  }, [snapshots, integrityEvents, startedAt]);

  if (loading) {
    return (
      <div style={{ padding: '1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
        Loading code timeline playback...
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert alert-error" style={{ margin: 0, padding: '0.6rem 0.85rem' }}>
        {error}
      </div>
    );
  }

  if (snapshots.length === 0) {
    return (
      <div
        style={{
          padding: '1.5rem',
          borderRadius: '8px',
          border: '1px dashed var(--border-color)',
          backgroundColor: 'rgba(15, 17, 26, 0.45)',
          color: 'var(--text-muted)',
          textAlign: 'center',
          fontSize: '0.88rem'
        }}
      >
        No coding activity recorded yet.
      </div>
    );
  }

  const triggerStyle = getTriggerStyle(currentSnapshot);
  const currentMs = new Date(currentSnapshot.created_at).getTime();
  const elapsedMs = Math.max(0, currentMs - timelineMeta.baseMs);

  return (
    <div
      className="code-playback-container"
      style={{
        border: '1px solid var(--border-color)',
        borderRadius: '8px',
        overflow: 'hidden',
        backgroundColor: 'rgba(15, 17, 26, 0.7)'
      }}
    >
      {/* Top Info Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0.5rem 0.85rem',
          borderBottom: '1px solid var(--border-color)',
          backgroundColor: 'var(--bg-surface)',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '0.15rem 0.5rem',
              borderRadius: '4px',
              border: `1px solid ${triggerStyle.border}`,
              backgroundColor: triggerStyle.bg,
              color: triggerStyle.color,
              fontSize: '0.72rem',
              fontWeight: 700
            }}
          >
            {triggerStyle.label}
          </span>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
            {currentSnapshot.language}
          </span>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {new Date(currentSnapshot.created_at).toLocaleTimeString()}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', fontSize: '0.78rem', fontFamily: 'monospace', color: 'var(--text-muted)' }}>
          <span>
            {formatElapsed(elapsedMs)} / {formatElapsed(timelineMeta.totalDurationMs)}
          </span>
          <span>
            Frame {frameIdx + 1} / {snapshots.length}
          </span>
        </div>
      </div>

      {/* Read-Only Monaco Frame Viewer */}
      <div style={{ height }}>
        <Editor
          height="100%"
          width="100%"
          theme="vs-dark"
          language={currentSnapshot.language || 'javascript'}
          value={currentSnapshot.code || ''}
          onMount={(editorInstance, monacoInstance) => {
            editorRef.current = editorInstance;
            monacoRef.current = monacoInstance;
          }}
          options={{
            readOnly: true,
            minimap: { enabled: false },
            fontSize: 13,
            lineHeight: 20,
            scrollBeyondLastLine: false,
            wordWrap: 'on',
            domReadOnly: true
          }}
        />
      </div>

      {/* Transport & Scrubber Bar */}
      <div
        className="no-print"
        style={{
          padding: '0.65rem 0.85rem',
          borderTop: '1px solid var(--border-color)',
          backgroundColor: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.55rem'
        }}
      >
        {/* Scrubber Track with Event Markers */}
        <div style={{ position: 'relative', paddingTop: '8px', paddingBottom: '2px' }}>
          <div style={{ position: 'relative', height: '8px', marginBottom: '2px' }}>
            {timelineMeta.markers.map((marker) => (
              <button
                key={marker.key}
                type="button"
                title={marker.title}
                onClick={() => {
                  setIsPlaying(false);
                  setFrameIdx(marker.targetFrame);
                }}
                style={{
                  position: 'absolute',
                  left: `${marker.pct}%`,
                  top: 0,
                  transform: 'translateX(-50%)',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: marker.color,
                  border: '1px solid rgba(15, 17, 26, 0.9)',
                  padding: 0,
                  cursor: 'pointer',
                  zIndex: 2
                }}
              />
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0, snapshots.length - 1)}
            value={frameIdx}
            onChange={(e) => {
              setIsPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            aria-label="Timeline scrubber"
            style={{ width: '100%', cursor: 'pointer', accentColor: 'var(--primary, #6366f1)' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setFrameIdx((prev) => Math.max(0, prev - 1));
              }}
              disabled={frameIdx === 0}
              title="Previous frame"
              style={{
                width: 'auto',
                padding: '0.3rem 0.5rem',
                borderRadius: '5px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'rgba(255,255,255,0.05)',
                color: frameIdx === 0 ? 'var(--text-muted)' : 'var(--text-main)',
                cursor: frameIdx === 0 ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center'
              }}
            >
              <SkipBack size={14} />
            </button>

            <button
              type="button"
              onClick={() => {
                if (frameIdx >= snapshots.length - 1 && !isPlaying) {
                  setFrameIdx(0);
                }
                setIsPlaying((prev) => !prev);
              }}
              disabled={snapshots.length <= 1}
              className="btn btn-primary"
              style={{
                width: 'auto',
                padding: '0.32rem 0.85rem',
                fontSize: '0.8rem'
              }}
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setFrameIdx((prev) => Math.min(snapshots.length - 1, prev + 1));
              }}
              disabled={frameIdx >= snapshots.length - 1}
              title="Next frame"
              style={{
                width: 'auto',
                padding: '0.3rem 0.5rem',
                borderRadius: '5px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'rgba(255,255,255,0.05)',
                color: frameIdx >= snapshots.length - 1 ? 'var(--text-muted)' : 'var(--text-main)',
                cursor: frameIdx >= snapshots.length - 1 ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center'
              }}
            >
              <SkipForward size={14} />
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              <span><span style={{ color: '#3b82f6' }}>●</span> Run</span>
              <span><span style={{ color: '#22c55e' }}>●</span> Pass</span>
              <span><span style={{ color: '#ef4444' }}>●</span> Fail</span>
              <span><span style={{ color: '#a855f7' }}>●</span> Lang</span>
              <span><span style={{ color: '#f59e0b' }}>●</span> Integrity</span>
            </div>

            <div className="editor-settings-segmented">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={speed === s ? 'active' : ''}
                  onClick={() => setSpeed(s)}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
