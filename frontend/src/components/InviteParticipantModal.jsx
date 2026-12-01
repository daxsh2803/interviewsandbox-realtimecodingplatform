import React, { useState, useEffect } from 'react';
import { interviewApi } from '../api/interviewApi';

export const InviteParticipantModal = ({
  isOpen,
  onClose,
  interviewId,
  participants = [],
  isCompleted = false,
  onParticipantAdded
}) => {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('CANDIDATE');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccessMsg(null);
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || submitting || isCompleted) return;

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await interviewApi.addParticipant(interviewId, { email: trimmed, role });
      const added = res?.participant;
      setSuccessMsg(`Added ${added?.email || trimmed} as ${added?.role || role}.`);
      setEmail('');
      if (onParticipantAdded) {
        await onParticipantAdded();
      }
    } catch (err) {
      setError(err.message || 'Failed to add participant.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '1rem'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="glass-card"
        style={{
          width: '100%',
          maxWidth: '520px',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          padding: '1.5rem'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            marginBottom: '1rem'
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Invite Participant</h3>
            <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Add a registered candidate or interviewer by their account email.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              width: 'auto',
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: '1.4rem',
              cursor: 'pointer',
              lineHeight: 1,
              padding: '0 0.25rem'
            }}
            aria-label="Close modal"
          >
            &times;
          </button>
        </div>

        {error && (
          <div className="alert alert-error" style={{ marginBottom: '0.85rem', padding: '0.65rem 0.85rem' }}>
            {error}
          </div>
        )}

        {successMsg && (
          <div
            style={{
              marginBottom: '0.85rem',
              padding: '0.65rem 0.85rem',
              borderRadius: '8px',
              backgroundColor: 'rgba(34, 197, 94, 0.14)',
              border: '1px solid rgba(34, 197, 94, 0.35)',
              color: '#4ade80',
              fontSize: '0.85rem'
            }}
          >
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="candidate@example.com"
              disabled={submitting || isCompleted}
              className="form-input"
              style={{ flex: '1 1 220px', padding: '0.55rem 0.75rem', fontSize: '0.875rem' }}
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              disabled={submitting || isCompleted}
              className="form-input"
              style={{ width: 'auto', padding: '0.55rem 0.75rem', fontSize: '0.875rem' }}
            >
              <option value="CANDIDATE">CANDIDATE</option>
              <option value="INTERVIEWER">INTERVIEWER</option>
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                width: 'auto',
                padding: '0.45rem 0.9rem',
                fontSize: '0.85rem',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                background: 'transparent',
                color: 'var(--text-muted)',
                cursor: 'pointer'
              }}
            >
              Close
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || isCompleted || !email.trim()}
              style={{
                width: 'auto',
                padding: '0.45rem 1rem',
                fontSize: '0.85rem'
              }}
            >
              {submitting ? 'Inviting...' : 'Invite'}
            </button>
          </div>
        </form>

        <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.9rem', overflowY: 'auto' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            Current Participants ({participants.length})
          </div>
          {participants.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>No participants yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              {participants.map((p) => (
                <div
                  key={p.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    padding: '0.45rem 0.65rem',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(255, 255, 255, 0.04)',
                    border: '1px solid rgba(255, 255, 255, 0.07)'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {p.name || p.email}
                    </div>
                    {p.email && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {p.email}
                      </div>
                    )}
                  </div>
                  <span
                    style={{
                      fontSize: '0.7rem',
                      fontWeight: 600,
                      padding: '0.15rem 0.5rem',
                      borderRadius: '9999px',
                      backgroundColor: p.role === 'INTERVIEWER' ? 'rgba(99, 102, 241, 0.2)' : 'rgba(34, 197, 94, 0.16)',
                      color: p.role === 'INTERVIEWER' ? '#818cf8' : '#4ade80',
                      whiteSpace: 'nowrap',
                      flexShrink: 0
                    }}
                  >
                    {p.role}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
