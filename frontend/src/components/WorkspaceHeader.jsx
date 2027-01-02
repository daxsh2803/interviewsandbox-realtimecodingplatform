import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Code2, PenTool, Video, PhoneOff } from 'lucide-react';

const formatCountdown = (totalSeconds) => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export const WorkspaceHeader = ({
  interview,
  userRole,
  socketStatus,
  participants = [],
  clockOffsetMs = 0,
  onExtendTimer,
  extendingTimer = false,
  workspaceMode = 'code',
  onChangeWorkspaceMode,
  callActive = false,
  callConnecting = false,
  onToggleCall,
  callPeerCount = 0
}) => {
  const navigate = useNavigate();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (interview?.status !== 'IN_PROGRESS') return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [interview?.status, interview?.timer_ends_at]);

  const renderTimerControl = () => {
    if (!interview) return null;

    const durationMins = Number(interview.duration_minutes) || 45;
    let label = `${String(durationMins).padStart(2, '0')}:00`;
    let stateClass = 'timer-scheduled';

    if (interview.status === 'IN_PROGRESS') {
      const serverNowMs = nowMs + clockOffsetMs;
      let endMs = null;
      if (interview.timer_ends_at) {
        const parsed = new Date(interview.timer_ends_at).getTime();
        if (Number.isFinite(parsed)) endMs = parsed;
      } else if (interview.started_at) {
        const started = new Date(interview.started_at).getTime();
        if (Number.isFinite(started)) endMs = started + durationMins * 60 * 1000;
      }

      const remainingSeconds = endMs !== null
        ? Math.max(0, Math.ceil((endMs - serverNowMs) / 1000))
        : durationMins * 60;

      if (remainingSeconds <= 0) {
        label = '00:00 (Time Up)';
        stateClass = 'timer-expired';
      } else if (remainingSeconds < 300) {
        label = formatCountdown(remainingSeconds);
        stateClass = 'timer-warning';
      } else {
        label = formatCountdown(remainingSeconds);
        stateClass = 'timer-live';
      }
    } else if (interview.status === 'COMPLETED' || interview.status === 'CANCELLED') {
      label = `${String(durationMins).padStart(2, '0')}m (Ended)`;
      stateClass = 'timer-ended';
    }

    return (
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
        <div
          className={`workspace-timer-pill ${stateClass}`}
          title={
            interview.status === 'SCHEDULED'
              ? `Configured duration: ${durationMins} minutes`
              : interview.status === 'IN_PROGRESS'
                ? 'Server-synchronized interview countdown'
                : 'Interview completed'
          }
        >
          <Clock size={13} />
          <span>{label}</span>
        </div>

        {userRole === 'INTERVIEWER' && interview.status === 'IN_PROGRESS' && onExtendTimer && (
          <button
            type="button"
            onClick={() => onExtendTimer(5)}
            disabled={extendingTimer}
            title="Extend interview timer by 5 minutes"
            style={{
              width: 'auto',
              padding: '0.18rem 0.45rem',
              fontSize: '0.72rem',
              fontWeight: 600,
              borderRadius: '9999px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              cursor: extendingTimer ? 'not-allowed' : 'pointer',
              opacity: extendingTimer ? 0.6 : 1,
              whiteSpace: 'nowrap'
            }}
          >
            {extendingTimer ? '...' : '+5m'}
          </button>
        )}
      </div>
    );
  };

  return (
    <header className="workspace-header">
      <div className="workspace-header-left">
        <button className="btn btn-secondary" style={{ padding: '0.32rem 0.7rem', fontSize: '0.8rem', width: 'auto' }} onClick={() => navigate('/dashboard')}>
          &larr; Dashboard
        </button>
        <h2 style={{ fontSize: '1.15rem', margin: 0, marginLeft: '0.5rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {interview?.title || 'Loading...'}
        </h2>

        {onChangeWorkspaceMode && (
          <div
            role="tablist"
            aria-label="Workspace mode"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              marginLeft: '0.75rem',
              padding: '2px',
              borderRadius: '6px',
              backgroundColor: 'var(--bg-canvas)',
              border: '1px solid var(--border-subtle)',
              gap: '2px',
              flexShrink: 0
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={workspaceMode === 'code'}
              onClick={() => onChangeWorkspaceMode('code')}
              style={{
                width: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.32rem',
                padding: '0.24rem 0.62rem',
                fontSize: '0.77rem',
                fontWeight: 600,
                borderRadius: '5px',
                border: 'none',
                backgroundColor: workspaceMode === 'code' ? 'var(--bg-elevated)' : 'transparent',
                color: workspaceMode === 'code' ? 'var(--text-primary)' : 'var(--text-secondary)',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <Code2 size={13} />
              <span>Code</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={workspaceMode === 'whiteboard'}
              onClick={() => onChangeWorkspaceMode('whiteboard')}
              style={{
                width: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.32rem',
                padding: '0.24rem 0.62rem',
                fontSize: '0.77rem',
                fontWeight: 600,
                borderRadius: '5px',
                border: 'none',
                backgroundColor: workspaceMode === 'whiteboard' ? 'var(--bg-elevated)' : 'transparent',
                color: workspaceMode === 'whiteboard' ? 'var(--text-primary)' : 'var(--text-secondary)',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <PenTool size={13} />
              <span>Whiteboard</span>
            </button>
          </div>
        )}
      </div>
      
      <div className="workspace-header-right">
        {onToggleCall && interview && (
          <button
            type="button"
            onClick={onToggleCall}
            disabled={callConnecting}
            title={callActive ? 'Leave audio/video call' : 'Join peer-to-peer audio/video call'}
            style={{
              width: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.26rem 0.65rem',
              fontSize: '0.77rem',
              fontWeight: 600,
              borderRadius: '9999px',
              border: '1px solid',
              borderColor: callActive ? 'var(--verdict-fail-border)' : 'var(--border-strong)',
              backgroundColor: callActive ? 'var(--verdict-fail-bg)' : 'var(--bg-elevated)',
              color: callActive ? 'var(--verdict-fail)' : 'var(--text-primary)',
              cursor: callConnecting ? 'wait' : 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            {callActive ? <PhoneOff size={13} /> : <Video size={13} />}
            <span>
              {callConnecting
                ? 'Joining...'
                : callActive
                  ? `In Call${callPeerCount > 0 ? ` (${callPeerCount + 1})` : ''}`
                  : 'Join Call'}
            </span>
          </button>
        )}

        {renderTimerControl()}

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginRight: '0.25rem', borderRight: '1px solid var(--border-color)', borderLeft: '1px solid var(--border-color)', padding: '0 0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
            <span style={{
              width: '8px', height: '8px', borderRadius: '50%',
              backgroundColor: socketStatus === 'Connected' ? 'var(--verdict-pass)' : 'var(--verdict-fail)'
            }}></span>
            {socketStatus}
          </div>
          {participants.length > 0 && (
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              {participants.length} Active {participants.length === 1 ? 'User' : 'Users'}
            </div>
          )}
        </div>

        {interview && (
          <>
            <span className={`status-badge status-${interview.status.toLowerCase()}`}>
              {interview.status}
            </span>
            <span className="role-badge">
              Role: {userRole}
            </span>
          </>
        )}
      </div>
    </header>
  );
};
