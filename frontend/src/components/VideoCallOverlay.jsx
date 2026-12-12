import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  MonitorOff,
  PhoneOff,
  Minimize2,
  Maximize2,
  GripHorizontal,
} from 'lucide-react';

const getInitials = (name) => {
  if (!name || typeof name !== 'string') return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const VideoTile = ({ stream, label, muted = false, mirror = false, videoOn = true, audioOn = true, badge }) => {
  const videoRef = useRef(null);

  useEffect(() => {
    const el = videoRef.current;
    if (el && stream) {
      el.srcObject = stream;
    }
  }, [stream]);

  const hasLiveVideo = Boolean(stream && videoOn && stream.getVideoTracks().length > 0);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '124px',
        borderRadius: '8px',
        overflow: 'hidden',
        backgroundColor: '#0b0d14',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: hasLiveVideo ? 'block' : 'none',
          transform: mirror ? 'scaleX(-1)' : 'none',
        }}
      />

      {!hasLiveVideo && (
        <div
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '50%',
            backgroundColor: 'rgba(99, 102, 241, 0.25)',
            border: '1px solid rgba(99, 102, 241, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: '0.95rem',
            color: '#c7d2fe',
          }}
        >
          {getInitials(label)}
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          left: '6px',
          right: '6px',
          bottom: '6px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.3rem',
          padding: '0.18rem 0.45rem',
          borderRadius: '5px',
          backgroundColor: 'rgba(15, 17, 26, 0.78)',
          fontSize: '0.7rem',
          color: '#f8fafc',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label} {badge ? `(${badge})` : ''}
        </span>
        {!audioOn && <MicOff size={11} color="#f87171" style={{ flexShrink: 0 }} />}
      </div>
    </div>
  );
};

export const VideoCallOverlay = ({
  callActive,
  localStream,
  remotePeers = [],
  localLabel = 'You',
  audioEnabled,
  videoEnabled,
  screenSharing,
  callError,
  callNotice,
  onDismissError,
  onToggleAudio,
  onToggleVideo,
  onToggleScreenShare,
  onLeaveCall,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [pos, setPos] = useState({ right: 18, bottom: 18 });
  const dragRef = useRef(null);

  useEffect(() => {
    const onPointerMove = (e) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setPos({
        right: Math.max(8, Math.min(window.innerWidth - 280, dragRef.current.startRight - dx)),
        bottom: Math.max(8, Math.min(window.innerHeight - 100, dragRef.current.startBottom - dy)),
      });
    };
    const onPointerUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  if (!callActive && !callError && !callNotice) {
    return null;
  }

  // Non-blocking error/notice toast when not yet active in call
  if (!callActive) {
    return (
      <div
        style={{
          position: 'fixed',
          right: '18px',
          bottom: '18px',
          zIndex: 1200,
          maxWidth: '340px',
          padding: '0.65rem 0.85rem',
          borderRadius: '10px',
          backgroundColor: callError ? 'rgba(127, 29, 29, 0.94)' : 'rgba(30, 33, 48, 0.96)',
          border: `1px solid ${callError ? 'rgba(248, 113, 113, 0.5)' : 'rgba(99, 102, 241, 0.4)'}`,
          color: '#f8fafc',
          fontSize: '0.8rem',
          boxShadow: 'var(--shadow-glass)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
        }}
      >
        <span>{callError || callNotice}</span>
        {callError && onDismissError && (
          <button
            type="button"
            onClick={onDismissError}
            style={{
              width: 'auto',
              background: 'transparent',
              border: 'none',
              color: '#fca5a5',
              cursor: 'pointer',
              fontWeight: 700,
              fontSize: '0.85rem',
            }}
          >
            ✕
          </button>
        )}
      </div>
    );
  }

  const ctrlBtnStyle = (active = true, danger = false) => ({
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    border: '1px solid',
    borderColor: danger
      ? 'rgba(239, 68, 68, 0.6)'
      : active
        ? 'rgba(255, 255, 255, 0.16)'
        : 'rgba(239, 68, 68, 0.5)',
    backgroundColor: danger
      ? 'rgba(239, 68, 68, 0.85)'
      : active
        ? 'rgba(255, 255, 255, 0.08)'
        : 'rgba(239, 68, 68, 0.22)',
    color: '#ffffff',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  });

  return (
    <div
      style={{
        position: 'fixed',
        right: `${pos.right}px`,
        bottom: `${pos.bottom}px`,
        width: collapsed ? '248px' : (remotePeers.length > 0 ? '340px' : '256px'),
        zIndex: 1200,
        borderRadius: '12px',
        backgroundColor: 'rgba(20, 23, 34, 0.94)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        boxShadow: '0 12px 36px rgba(0, 0, 0, 0.55)',
        overflow: 'hidden',
      }}
    >
      {/* Draggable Header Bar */}
      <div
        onPointerDown={(e) => {
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            startRight: pos.right,
            startBottom: pos.bottom,
          };
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0.42rem 0.65rem',
          backgroundColor: 'rgba(255, 255, 255, 0.05)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          cursor: 'grab',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.76rem', fontWeight: 600 }}>
          <GripHorizontal size={13} color="#94a3b8" />
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#4ade80' }} />
          <span>Call ({remotePeers.length + 1})</span>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          onPointerDown={(e) => e.stopPropagation()}
          title={collapsed ? 'Expand video tiles' : 'Collapse overlay'}
          style={{
            width: 'auto',
            background: 'none',
            border: 'none',
            color: '#94a3b8',
            cursor: 'pointer',
            display: 'inline-flex',
            padding: '0.1rem',
          }}
        >
          {collapsed ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
        </button>
      </div>

      {!collapsed && (
        <div style={{ padding: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {(callNotice || callError) && (
            <div style={{ fontSize: '0.72rem', color: callError ? '#fca5a5' : '#fcd34d', backgroundColor: 'rgba(0,0,0,0.35)', padding: '0.3rem 0.5rem', borderRadius: '5px' }}>
              {callError || callNotice}
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: remotePeers.length > 0 ? '1fr 1fr' : '1fr',
              gap: '0.45rem',
              maxHeight: '270px',
              overflowY: 'auto',
            }}
          >
            <VideoTile
              stream={localStream}
              label={`${localLabel} (You)`}
              muted={true}
              mirror={!screenSharing}
              videoOn={videoEnabled || screenSharing}
              audioOn={audioEnabled}
              badge={screenSharing ? 'Screen' : null}
            />

            {remotePeers.map((peer) => (
              <VideoTile
                key={peer.socketId}
                stream={peer.stream}
                label={peer.displayName || 'Peer'}
                muted={false}
                mirror={false}
                videoOn={peer.mediaState?.video !== false}
                audioOn={peer.mediaState?.audio !== false}
                badge={peer.mediaState?.screenSharing ? 'Screen' : peer.role === 'INTERVIEWER' ? 'Host' : null}
              />
            ))}
          </div>
        </div>
      )}

      {/* Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.5rem',
          padding: '0.45rem 0.65rem',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          backgroundColor: 'rgba(15, 17, 26, 0.65)',
        }}
      >
        <button
          type="button"
          onClick={onToggleAudio}
          title={audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
          style={ctrlBtnStyle(audioEnabled)}
        >
          {audioEnabled ? <Mic size={14} /> : <MicOff size={14} />}
        </button>

        <button
          type="button"
          onClick={onToggleVideo}
          title={videoEnabled ? 'Turn camera off' : 'Turn camera on'}
          style={ctrlBtnStyle(videoEnabled)}
        >
          {videoEnabled ? <Video size={14} /> : <VideoOff size={14} />}
        </button>

        <button
          type="button"
          onClick={onToggleScreenShare}
          title={screenSharing ? 'Stop screen share' : 'Share screen'}
          style={{
            ...ctrlBtnStyle(true),
            borderColor: screenSharing ? '#38bdf8' : 'rgba(255, 255, 255, 0.16)',
            backgroundColor: screenSharing ? 'rgba(56, 189, 248, 0.25)' : 'rgba(255, 255, 255, 0.08)',
          }}
        >
          {screenSharing ? <MonitorOff size={14} /> : <MonitorUp size={14} />}
        </button>

        <button
          type="button"
          onClick={onLeaveCall}
          title="Leave call"
          style={ctrlBtnStyle(true, true)}
        >
          <PhoneOff size={14} />
        </button>
      </div>
    </div>
  );
};
