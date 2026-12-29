import React, { useRef, useEffect, useState } from 'react';
import Editor from '@monaco-editor/react';
import { MonacoBinding } from 'y-monaco';
import { Settings } from 'lucide-react';
import { SUPPORTED_LANGUAGES, getDefaultStub } from '../config/languages';

const EDITOR_SETTINGS_STORAGE_KEY = 'interviewsandbox:editorSettings';
const DEFAULT_EDITOR_SETTINGS = {
  fontSize: 14,
  tabSize: 2,
  wordWrap: 'on',
  minimap: false,
  theme: 'vs-dark'
};

const FONT_SIZES = [12, 14, 16, 18, 20];
const TAB_SIZES = [2, 4];
const THEMES = [
  { id: 'vs-dark', label: 'Dark (vs-dark)' },
  { id: 'hc-black', label: 'High Contrast' },
  { id: 'light', label: 'Light' }
];

const loadEditorSettings = () => {
  try {
    const raw = window.localStorage.getItem(EDITOR_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_EDITOR_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      fontSize: FONT_SIZES.includes(Number(parsed.fontSize)) ? Number(parsed.fontSize) : DEFAULT_EDITOR_SETTINGS.fontSize,
      tabSize: TAB_SIZES.includes(Number(parsed.tabSize)) ? Number(parsed.tabSize) : DEFAULT_EDITOR_SETTINGS.tabSize,
      wordWrap: parsed.wordWrap === 'off' ? 'off' : 'on',
      minimap: Boolean(parsed.minimap),
      theme: THEMES.some((t) => t.id === parsed.theme) ? parsed.theme : DEFAULT_EDITOR_SETTINGS.theme
    };
  } catch (_) {
    return DEFAULT_EDITOR_SETTINGS;
  }
};

const LANGUAGES = SUPPORTED_LANGUAGES.map((lang) => ({
  id: lang.id,
  name: lang.label
}));

const normalizeLF = (str) => (typeof str === 'string' ? str.replace(/\r\n/g, '\n') : '');

const getStarterForLanguage = (problem, lang) => {
  const raw = problem?.starter_code?.[lang];
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return normalizeLF(raw);
  }
  return getDefaultStub(lang);
};

const hexToRgba = (hex, alpha = 0.25) => {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return `rgba(96, 165, 250, ${alpha})`;
  }
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const escapeCssContent = (str) => {
  return String(str || 'Peer')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ');
};

export const CodeEditor = ({
  language,
  setLanguage,
  yDoc,
  awareness = null,
  remoteUsers = [],
  readOnly = false,
  activeProblem,
  onLargePaste
}) => {
  const [editor, setEditor] = useState(null);
  const bindingRef = useRef(null);
  const monacoRef = useRef(null);
  const editorWrapperRef = useRef(null);
  const settingsPopoverRef = useRef(null);
  const awarenessStyleRef = useRef(null);
  const onLargePasteRef = useRef(onLargePaste);
  onLargePasteRef.current = onLargePaste;
  const draftsRef = useRef(new Map());
  const [isBound, setIsBound] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [editorSettings, setEditorSettings] = useState(loadEditorSettings);

  const updateSetting = (key, value) => {
    setEditorSettings((prev) => {
      const next = { ...prev, [key]: value };
      try {
        window.localStorage.setItem(EDITOR_SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  useEffect(() => {
    if (!showSettings) return;
    const handleOutsideClick = (e) => {
      if (settingsPopoverRef.current && !settingsPopoverRef.current.contains(e.target)) {
        setShowSettings(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setShowSettings(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showSettings]);

  const handleEditorMount = (editorInstance, monacoInstance) => {
    setEditor(editorInstance);
    monacoRef.current = monacoInstance;
    const model = editorInstance?.getModel();
    if (model) {
      const eolLF = monacoInstance?.editor?.EndOfLineSequence?.LF ?? 0;
      model.setEOL(eolLF);
      if (typeof model.updateOptions === 'function') {
        model.updateOptions({ tabSize: editorSettings.tabSize, insertSpaces: true });
      }
    }

    if (typeof editorInstance?.onDidPaste === 'function') {
      editorInstance.onDidPaste((e) => {
        if (!onLargePasteRef.current || !e?.range) return;
        const activeModel = editorInstance.getModel();
        if (!activeModel || typeof activeModel.getValueInRange !== 'function') return;
        const pastedText = activeModel.getValueInRange(e.range) || '';
        const charCount = pastedText.length;
        const lineCount = pastedText.split(/\r?\n/).length;
        if (charCount >= 80 || lineCount >= 4) {
          onLargePasteRef.current({
            charCount,
            lineCount,
            preview: pastedText.slice(0, 120)
          });
        }
      });
    }
  };

  // Apply editor settings in-place without disturbing Yjs binding or cursor state
  useEffect(() => {
    if (!editor) return;
    editor.updateOptions({
      fontSize: editorSettings.fontSize,
      lineHeight: Math.round(editorSettings.fontSize * 1.55),
      wordWrap: editorSettings.wordWrap,
      minimap: { enabled: editorSettings.minimap },
      readOnly
    });
    const model = editor.getModel();
    if (model && typeof model.updateOptions === 'function') {
      model.updateOptions({ tabSize: editorSettings.tabSize, insertSpaces: true });
    }
    if (monacoRef.current?.editor?.setTheme) {
      monacoRef.current.editor.setTheme(editorSettings.theme);
    }
  }, [editor, editorSettings, readOnly]);

  // Reflow Monaco cleanly on pane drag-resize
  useEffect(() => {
    if (!editor || !editorWrapperRef.current || typeof ResizeObserver === 'undefined') return;
    let rafId = null;
    const observer = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        editor.layout();
      });
    });
    observer.observe(editorWrapperRef.current);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [editor]);

  // 1. Monaco Yjs Binding
  useEffect(() => {
    if (!editor || !yDoc) {
      setIsBound(false);
      return;
    }

    const model = editor.getModel();
    if (model) {
      const eolLF = monacoRef.current?.editor?.EndOfLineSequence?.LF ?? 0;
      model.setEOL(eolLF);
      if (monacoRef.current?.editor?.setModelLanguage && language) {
        if (typeof model.getLanguageId !== 'function' || model.getLanguageId() !== language) {
          monacoRef.current.editor.setModelLanguage(model, language);
        }
      }
    }

    const type = yDoc.getText('sourceCode');
    const binding = new MonacoBinding(type, model, new Set([editor]), awareness || null);
    bindingRef.current = binding;
    setIsBound(true);

    return () => {
      binding.destroy();
      bindingRef.current = null;
      setIsBound(false);
    };
  }, [editor, yDoc, awareness]);

  // 1a. Keep Monaco editor model language synced when language hydrates from backend/socket
  useEffect(() => {
    const model = editor?.getModel();
    if (model && monacoRef.current?.editor?.setModelLanguage && language) {
      if (typeof model.getLanguageId !== 'function' || model.getLanguageId() !== language) {
        monacoRef.current.editor.setModelLanguage(model, language);
      }
    }
  }, [editor, language]);

  // 1b. Dynamic CSS rules for remote cursors & floating name tags
  useEffect(() => {
    if (!awarenessStyleRef.current) {
      const styleEl = document.createElement('style');
      styleEl.setAttribute('data-yjs-awareness', 'true');
      document.head.appendChild(styleEl);
      awarenessStyleRef.current = styleEl;
    }

    const cssRules = remoteUsers
      .map((peer) => {
        const clientId = Number(peer.clientId);
        if (!Number.isFinite(clientId)) return '';
        const color = /^#[0-9a-fA-F]{6}$/.test(peer.color) ? peer.color : '#60a5fa';
        const tint = hexToRgba(color, 0.25);
        const label = escapeCssContent(peer.name);

        return `
          .yRemoteSelection-${clientId} {
            background-color: ${tint};
          }
          .yRemoteSelectionHead-${clientId} {
            position: relative;
            border-left: 2px solid ${color};
          }
          .yRemoteSelectionHead-${clientId}::after {
            content: "${label}";
            position: absolute;
            top: -1.3em;
            left: -2px;
            background-color: ${color};
            color: #0f111a;
            font-family: 'Inter', sans-serif;
            font-size: 10px;
            font-weight: 700;
            line-height: 1.2;
            padding: 1px 5px;
            border-radius: 3px 3px 3px 0;
            white-space: nowrap;
            pointer-events: none;
            z-index: 20;
          }
        `;
      })
      .join('\n');

    awarenessStyleRef.current.textContent = cssRules;
  }, [remoteUsers]);

  useEffect(() => {
    return () => {
      if (awarenessStyleRef.current && awarenessStyleRef.current.parentNode) {
        awarenessStyleRef.current.parentNode.removeChild(awarenessStyleRef.current);
        awarenessStyleRef.current = null;
      }
    };
  }, []);

  // 2. Yjs-safe Auto-fill when problem is selected / assigned
  // Only auto-insert if initial Yjs sync has completed AND the editor is currently empty
  useEffect(() => {
    if (!yDoc || !activeProblem?.id || yDoc.problemId !== activeProblem.id) return;

    const checkAndFillStarter = () => {
      if (readOnly) return;
      const starterCode = getStarterForLanguage(activeProblem, language);

      editor?.getModel()?.setEOL(0);

      const yText = yDoc.getText('sourceCode');
      const currentCode = normalizeLF(yText.toString());

      // Only insert if editor is currently empty (never clobber hydrated or peer edits)
      if (currentCode.trim() === '') {
        yDoc.transact(() => {
          if (yText.length > 0) yText.delete(0, yText.length);
        }, 'starter-auto-wipe');

        yDoc.transact(() => {
          yText.insert(0, starterCode);
        }, 'starter-auto-insert');
      }
    };

    const onSynced = () => {
      if (typeof yDoc.off === 'function') {
        yDoc.off('synced', onSynced);
      }
      checkAndFillStarter();
    };

    if (yDoc.isSynced) {
      checkAndFillStarter();
    } else {
      yDoc.on('synced', onSynced);
    }

    return () => {
      if (typeof yDoc.off === 'function') {
        yDoc.off('synced', onSynced);
      }
    };
  }, [yDoc, activeProblem, language, readOnly, editor]);

  // 3. Language switch with per-language draft preservation and stub fallback
  const handleLanguageChange = (e) => {
    const newLang = e.target.value;
    const prevLang = language;
    setLanguage(newLang);

    if (!yDoc || !activeProblem?.id || readOnly || newLang === prevLang) {
      return;
    }

    if (!yDoc.isSynced || yDoc.problemId !== activeProblem.id) {
      return;
    }

    editor?.getModel()?.setEOL(0);

    const yText = yDoc.getText('sourceCode');
    const currentCode = normalizeLF(yText.toString());
    const prevKey = `${activeProblem.id}:${prevLang}`;
    const nextKey = `${activeProblem.id}:${newLang}`;

    // Preserve outgoing language draft so switching back never loses edits
    draftsRef.current.set(prevKey, currentCode);

    // Restore saved draft for target language, or load its starter template / stub
    const nextCode = draftsRef.current.has(nextKey)
      ? draftsRef.current.get(nextKey)
      : getStarterForLanguage(activeProblem, newLang);

    if (nextCode !== currentCode) {
      yDoc.transact(() => {
        if (yText.length > 0) {
          yText.delete(0, yText.length);
        }
      }, 'starter-lang-wipe');

      yDoc.transact(() => {
        yText.insert(0, nextCode);
      }, 'starter-lang-insert');
    }
  };

  // 4. Reset to Starter Code (or language stub fallback) with lightweight confirmation
  const handleResetStarter = () => {
    if (!yDoc || !activeProblem?.id || readOnly) return;
    const targetStarter = getStarterForLanguage(activeProblem, language);

    editor?.getModel()?.setEOL(0);

    const yText = yDoc.getText('sourceCode');
    const currentCode = normalizeLF(yText.toString());

    // If editor contains modified code, prompt confirmation
    if (currentCode.trim() !== '' && currentCode.trim() !== targetStarter.trim()) {
      const confirmed = window.confirm('Reset code to starter template? Your current edits will be replaced.');
      if (!confirmed) return;
    }

    draftsRef.current.delete(`${activeProblem.id}:${language}`);

    // Wipe first in one transaction, then insert cleanly in the next
    // to prevent y-monaco CRLF offset drift on replace
    yDoc.transact(() => {
      if (yText.length > 0) {
        yText.delete(0, yText.length);
      }
    }, 'starter-reset-wipe');

    yDoc.transact(() => {
      yText.insert(0, targetStarter);
    }, 'starter-reset-insert');
  };

  const hasStarter = Boolean(activeProblem?.id);

  return (
    <div className="code-editor-container" data-collaborative={isBound ? "ready" : "connecting"}>
      <div className="editor-toolbar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap' }}>
          <select 
            className="form-input" 
            style={{ width: 'auto', padding: '0.35rem 0.85rem', fontSize: '0.85rem' }}
            value={language}
            onChange={handleLanguageChange}
            disabled={readOnly}
          >
            {LANGUAGES.map(lang => (
              <option key={lang.id} value={lang.id}>{lang.name}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleResetStarter}
            disabled={readOnly || !hasStarter}
            style={{
              width: 'auto',
              padding: '0.35rem 0.75rem',
              fontSize: '0.8rem',
              borderRadius: '4px',
              border: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-tertiary, #2d3748)',
              color: (readOnly || !hasStarter) ? 'var(--text-muted)' : 'var(--text-main)',
              cursor: (readOnly || !hasStarter) ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem'
            }}
            title="Reset code to problem starter template"
          >
            <span>↺</span>
            <span>Reset Starter</span>
          </button>

          <div ref={settingsPopoverRef} style={{ position: 'relative', display: 'inline-flex' }}>
            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              aria-label="Editor settings"
              aria-expanded={showSettings}
              title="Editor settings"
              style={{
                width: 'auto',
                padding: '0.35rem 0.55rem',
                fontSize: '0.8rem',
                borderRadius: '4px',
                border: '1px solid',
                borderColor: showSettings ? 'var(--primary, #6366f1)' : 'var(--border-color)',
                backgroundColor: showSettings ? 'rgba(99, 102, 241, 0.18)' : 'var(--bg-tertiary, #2d3748)',
                color: showSettings ? '#a5b4fc' : 'var(--text-main)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.3rem'
              }}
            >
              <Settings size={14} />
            </button>

            {showSettings && (
              <div
                className="editor-settings-popover"
                role="dialog"
                aria-label="Editor preferences"
              >
                <div className="editor-settings-header">Editor Preferences</div>

                <div className="editor-settings-row">
                  <span>Font Size</span>
                  <select
                    className="form-input editor-settings-select"
                    value={editorSettings.fontSize}
                    onChange={(e) => updateSetting('fontSize', Number(e.target.value))}
                  >
                    {FONT_SIZES.map((sz) => (
                      <option key={sz} value={sz}>{sz}px</option>
                    ))}
                  </select>
                </div>

                <div className="editor-settings-row">
                  <span>Tab Size</span>
                  <div className="editor-settings-segmented">
                    {TAB_SIZES.map((ts) => (
                      <button
                        key={ts}
                        type="button"
                        className={editorSettings.tabSize === ts ? 'active' : ''}
                        onClick={() => updateSetting('tabSize', ts)}
                      >
                        {ts} spaces
                      </button>
                    ))}
                  </div>
                </div>

                <div className="editor-settings-row">
                  <span>Word Wrap</span>
                  <div className="editor-settings-segmented">
                    <button
                      type="button"
                      className={editorSettings.wordWrap === 'on' ? 'active' : ''}
                      onClick={() => updateSetting('wordWrap', 'on')}
                    >
                      On
                    </button>
                    <button
                      type="button"
                      className={editorSettings.wordWrap === 'off' ? 'active' : ''}
                      onClick={() => updateSetting('wordWrap', 'off')}
                    >
                      Off
                    </button>
                  </div>
                </div>

                <div className="editor-settings-row">
                  <span>Minimap</span>
                  <div className="editor-settings-segmented">
                    <button
                      type="button"
                      className={editorSettings.minimap ? 'active' : ''}
                      onClick={() => updateSetting('minimap', true)}
                    >
                      On
                    </button>
                    <button
                      type="button"
                      className={!editorSettings.minimap ? 'active' : ''}
                      onClick={() => updateSetting('minimap', false)}
                    >
                      Off
                    </button>
                  </div>
                </div>

                <div className="editor-settings-row">
                  <span>Theme</span>
                  <select
                    className="form-input editor-settings-select"
                    value={editorSettings.theme}
                    onChange={(e) => updateSetting('theme', e.target.value)}
                  >
                    {THEMES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', overflow: 'hidden' }}>
          {remoteUsers.length > 0 ? (
            remoteUsers.map((peer) => (
              <span
                key={peer.clientId}
                className="editor-peer-pill"
                title={peer.role ? `${peer.name} (${peer.role})` : peer.name}
              >
                <span
                  style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    backgroundColor: peer.color,
                    flexShrink: 0
                  }}
                />
                <span>{peer.name}</span>
              </span>
            ))
          ) : (
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Collaborative Mode</span>
          )}
        </div>
      </div>
      
      <div ref={editorWrapperRef} className="editor-wrapper" style={{ flex: 1, minHeight: 0 }}>
        <Editor
          height="100%"
          width="100%"
          theme={editorSettings.theme}
          language={language}
          onMount={handleEditorMount}
          options={{
            automaticLayout: true,
            minimap: { enabled: editorSettings.minimap },
            fontSize: editorSettings.fontSize,
            lineHeight: Math.round(editorSettings.fontSize * 1.55),
            tabSize: editorSettings.tabSize,
            insertSpaces: true,
            padding: { top: 16 },
            scrollBeyondLastLine: false,
            wordWrap: editorSettings.wordWrap,
            readOnly: readOnly
          }}
        />
      </div>
    </div>
  );
};
