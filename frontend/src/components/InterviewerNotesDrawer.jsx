import React, { useState, useEffect, useCallback } from 'react';
import { interviewApi } from '../api/interviewApi';

export const InterviewerNotesDrawer = ({ isOpen, onClose, interviewId }) => {
  const [notes, setNotes] = useState('');
  const [savedNotes, setSavedNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [justSaved, setJustSaved] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  const loadNotes = useCallback(async () => {
    if (!interviewId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await interviewApi.getNotes(interviewId);
      const initial = data?.notes ?? '';
      setNotes(initial);
      setSavedNotes(initial);
      setHasLoaded(true);
    } catch (err) {
      setError(err.message || 'Failed to load interviewer notes.');
    } finally {
      setLoading(false);
    }
  }, [interviewId]);

  useEffect(() => {
    if (isOpen && !hasLoaded) {
      loadNotes();
    }
  }, [isOpen, hasLoaded, loadNotes]);

  const handleSaveNotes = async () => {
    if (!interviewId || saving) return;
    setSaving(true);
    setError(null);
    setJustSaved(false);
    try {
      const res = await interviewApi.updateNotes(interviewId, notes);
      const persisted = res?.notes ?? notes;
      setSavedNotes(persisted);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
    } catch (err) {
      setError(err.message || 'Failed to save notes.');
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSaveNotes();
    }
  };

  if (!isOpen) return null;

  const isDirty = notes !== savedNotes;

  return (
    <aside
      aria-label="Private Interviewer Notes"
      style={{
        position: 'fixed',
        top: '50px',
        right: 0,
        bottom: 0,
        width: '380px',
        maxWidth: '92vw',
        backgroundColor: 'var(--bg-surface, #1e2130)',
        borderLeft: '1px solid var(--border-color)',
        boxShadow: '-8px 0 28px rgba(0, 0, 0, 0.45)',
        zIndex: 900,
        display: 'flex',
        flexDirection: 'column',
        padding: '1.1rem 1.25rem'
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          paddingBottom: '0.75rem',
          borderBottom: '1px solid var(--border-color)'
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-main)' }}>
            Interviewer Notes
          </h3>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Private — only visible to interviewers
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{
            width: 'auto',
            background: 'none',
            border: 'none',
            color: 'var(--text-muted)',
            fontSize: '1.35rem',
            cursor: 'pointer',
            lineHeight: 1,
            padding: '0 0.2rem'
          }}
          title="Close notes drawer"
          aria-label="Close notes drawer"
        >
          &times;
        </button>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginTop: '0.75rem', marginBottom: 0, padding: '0.55rem 0.75rem', fontSize: '0.8rem' }}>
          {error}
        </div>
      )}

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', marginTop: '0.85rem', minHeight: 0 }}>
        {loading ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Loading notes...</div>
        ) : (
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Record technical observations, problem-solving signal, communication notes... (Ctrl+S to save)"
            style={{
              flex: 1,
              width: '100%',
              boxSizing: 'border-box',
              backgroundColor: 'rgba(15, 17, 26, 0.7)',
              color: 'var(--text-main)',
              border: '1px solid var(--border-color)',
              borderRadius: '6px',
              padding: '0.75rem',
              fontFamily: 'monospace',
              fontSize: '0.85rem',
              lineHeight: 1.5,
              resize: 'none',
              outline: 'none'
            }}
          />
        )}
      </div>

      <div
        style={{
          marginTop: '0.85rem',
          paddingTop: '0.75rem',
          borderTop: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem'
        }}
      >
        <span style={{ fontSize: '0.76rem', color: isDirty ? '#fbbf24' : (justSaved ? '#4ade80' : 'var(--text-muted)') }}>
          {saving ? 'Saving...' : isDirty ? 'Unsaved changes' : justSaved ? 'Saved' : 'All changes saved'}
        </span>

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleSaveNotes}
          disabled={loading || saving || !isDirty}
          style={{
            width: 'auto',
            flex: '0 0 auto',
            padding: '0.4rem 0.9rem',
            fontSize: '0.82rem',
            whiteSpace: 'nowrap'
          }}
        >
          {saving ? 'Saving...' : 'Save Notes'}
        </button>
      </div>
    </aside>
  );
};
