import React from 'react';
import { ShieldAlert, ShieldCheck, X } from 'lucide-react';

export const formatDurationHuman = (ms) => {
  const safeMs = Math.max(0, Number(ms) || 0);
  const totalSec = Math.round(safeMs / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
};

export const formatIntegrityEventDescription = (ev) => {
  const meta = ev?.metadata || {};
  switch (ev?.event_type) {
    case 'TAB_HIDDEN':
      return 'Candidate switched away from interview tab';
    case 'TAB_RETURNED':
      return meta.durationMs != null
        ? `Switched tabs for ${formatDurationHuman(meta.durationMs)}`
        : 'Candidate returned to interview tab';
    case 'WINDOW_BLUR':
      return meta.durationMs != null
        ? `Window lost focus for ${formatDurationHuman(meta.durationMs)}`
        : 'Interview window lost focus';
    case 'LARGE_PASTE': {
      const lines = meta.lineCount ?? 1;
      const chars = meta.charCount ?? 0;
      return `Pasted ${lines} ${lines === 1 ? 'line' : 'lines'} (${chars} chars)`;
    }
    default:
      return ev?.event_type || 'Integrity event';
  }
};

export const IntegrityDrawer = ({ isOpen, onClose, events = [], summary = {} }) => {
  if (!isOpen) return null;

  const tabSwitches = summary.tabSwitches ?? 0;
  const windowBlurs = summary.windowBlurs ?? 0;
  const largePastes = summary.largePastes ?? 0;
  const totalAwayMs = summary.totalAwayMs ?? 0;

  const hasAlerts = tabSwitches > 0 || windowBlurs > 0 || largePastes > 0;

  return (
    <aside
      aria-label="Integrity Telemetry Drawer"
      style={{
        position: 'fixed',
        top: '50px',
        right: 0,
        bottom: 0,
        width: '400px',
        maxWidth: '94vw',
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            {hasAlerts ? <ShieldAlert size={17} color="#fbbf24" /> : <ShieldCheck size={17} color="#4ade80" />}
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-main)' }}>
              Integrity Telemetry
            </h3>
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Interviewer-only silent proctoring log
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close integrity drawer"
          style={{
            width: 'auto',
            background: 'none',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '0.2rem'
          }}
        >
          <X size={18} />
        </button>
      </div>

      {/* Summary Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '0.5rem',
          marginTop: '0.85rem'
        }}
      >
        <div
          style={{
            padding: '0.5rem 0.6rem',
            borderRadius: '6px',
            backgroundColor: 'rgba(15, 17, 26, 0.55)',
            border: '1px solid var(--border-color)'
          }}
        >
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            Tab Switches
          </div>
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: tabSwitches > 0 ? '#fbbf24' : 'var(--text-main)' }}>
            {tabSwitches + windowBlurs}
          </div>
        </div>

        <div
          style={{
            padding: '0.5rem 0.6rem',
            borderRadius: '6px',
            backgroundColor: 'rgba(15, 17, 26, 0.55)',
            border: '1px solid var(--border-color)'
          }}
        >
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            Time Away
          </div>
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: totalAwayMs > 0 ? '#fbbf24' : 'var(--text-main)' }}>
            {formatDurationHuman(totalAwayMs)}
          </div>
        </div>

        <div
          style={{
            padding: '0.5rem 0.6rem',
            borderRadius: '6px',
            backgroundColor: 'rgba(15, 17, 26, 0.55)',
            border: '1px solid var(--border-color)'
          }}
        >
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            Large Pastes
          </div>
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: largePastes > 0 ? '#fbbf24' : 'var(--text-main)' }}>
            {largePastes}
          </div>
        </div>
      </div>

      {/* Event Timeline */}
      <div style={{ flex: 1, overflowY: 'auto', marginTop: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {events.length === 0 ? (
          <div
            style={{
              padding: '1rem',
              borderRadius: '6px',
              backgroundColor: 'rgba(15, 17, 26, 0.45)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-muted)',
              fontSize: '0.83rem',
              textAlign: 'center'
            }}
          >
            No integrity signals recorded yet.
          </div>
        ) : (
          [...events].reverse().map((ev, idx) => {
            const isFlag = ev.event_type !== 'TAB_RETURNED';
            return (
              <div
                key={ev.id || `${ev.created_at}-${idx}`}
                style={{
                  padding: '0.6rem 0.75rem',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(15, 17, 26, 0.55)',
                  border: '1px solid',
                  borderColor: isFlag ? 'rgba(245, 158, 11, 0.35)' : 'var(--border-color)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem' }}>
                  <span
                    style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      color: isFlag ? '#fbbf24' : '#94a3b8',
                      letterSpacing: '0.02em'
                    }}
                  >
                    {ev.event_type}
                  </span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    {ev.created_at ? new Date(ev.created_at).toLocaleTimeString() : ''}
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-main)' }}>
                  {formatIntegrityEventDescription(ev)}
                </div>
                {ev.event_type === 'LARGE_PASTE' && ev.metadata?.preview && (
                  <pre
                    style={{
                      marginTop: '0.35rem',
                      marginBottom: 0,
                      padding: '0.4rem 0.5rem',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(0, 0, 0, 0.35)',
                      color: '#cbd5e1',
                      fontSize: '0.74rem',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      maxHeight: '72px',
                      overflowY: 'auto'
                    }}
                  >
                    {ev.metadata.preview}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
