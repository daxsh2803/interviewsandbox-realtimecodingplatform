import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Expand,
  PictureInPicture2,
  GripHorizontal,
} from 'lucide-react';

const getInitials = (name) => {
  if (!name || typeof name !== 'string') return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const VideoTile = ({
  stream,
  label,
  muted = false,
  mirror = false,
  videoOn = true,
  audioOn = true,
  badge,
  isScreenShare = false,
  isStage = false,
  height = '124px',
  onExpand,
  onClick,
  expandTitle = 'Expand to Stage View',
}) => {
  const videoRef = useRef(null);
  const hasLiveVideo = Boolean(stream && videoOn && stream.getVideoTracks().length > 0);

  useEffect(() => {
    const el = videoRef.current;
    if (el && stream) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      if (typeof el.play === 'function') {
        el.play().catch(() => {});
      }
    }
  }, [stream, hasLiveVideo, isStage]);

  const useContain = isStage || isScreenShare;

  return (
    <div
      onClick={onClick}
      onDoubleClick={onExpand}
      style={{
        position: 'relative',
        width: '100%',
        height,
        borderRadius: isStage ? '10px' : '8px',
        overflow: 'hidden',
        backgroundColor: useContain ? '#05070d' : '#0b0d14',
        border: isScreenShare
          ? '1px solid rgba(56, 189, 248, 0.5)'
          : '1px solid rgba(255, 255, 255, 0.14)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: onClick || onExpand ? 'pointer' : 'default',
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
          objectFit: useContain ? 'contain' : 'cover',
          display: hasLiveVideo ? 'block' : 'none',
          transform: mirror && !isScreenShare ? 'scaleX(-1)' : 'none',
        }}
      />

      {!hasLiveVideo && (
        <div
          style={{
            width: isStage ? '76px' : '44px',
            height: isStage ? '76px' : '44px',
            borderRadius: '50%',
            backgroundColor: 'rgba(99, 102, 241, 0.25)',
            border: '1px solid rgba(99, 102, 241, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: isStage ? '1.45rem' : '0.95rem',
            color: '#c7d2fe',
          }}
        >
          {getInitials(label)}
        </div>
      )}

      {isScreenShare && (
        <div
          style={{
            position: 'absolute',
            top: '8px',
            left: '8px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            padding: '0.18rem 0.5rem',
            borderRadius: '9999px',
            backgroundColor: 'rgba(14, 165, 233, 0.24)',
            border: '1px solid rgba(56, 189, 248, 0.55)',
            color: '#7dd3fc',
            fontSize: isStage ? '0.72rem' : '0.64rem',
            fontWeight: 700,
            letterSpacing: '0.02em',
            pointerEvents: 'none',
          }}
        >
          <MonitorUp size={isStage ? 12 : 10} />
          <span>Sharing Screen</span>
        </div>
      )}

      {onExpand && !isStage && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onExpand();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          title={expandTitle}
          aria-label={expandTitle}
          style={{
            position: 'absolute',
            top: '6px',
            right: '6px',
            width: '24px',
            height: '24px',
            borderRadius: '6px',
            border: '1px solid rgba(255, 255, 255, 0.22)',
            backgroundColor: 'rgba(14, 14, 16, 0.80)',
            color: '#e2e8f0',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: 0,
          }}
        >
          <Expand size={12} />
        </button>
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
          padding: isStage ? '0.28rem 0.6rem' : '0.18rem 0.45rem',
          borderRadius: '5px',
          backgroundColor: 'rgba(14, 14, 16, 0.82)',
          fontSize: isStage ? '0.8rem' : '0.7rem',
          color: '#f8fafc',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label} {badge ? `(${badge})` : ''}
        </span>
        {!audioOn && <MicOff size={isStage ? 13 : 11} color="#f87171" style={{ flexShrink: 0 }} />}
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
  const [viewMode, setViewMode] = useState('pip'); // 'minimized' | 'pip' | 'expanded'
  const [pinnedId, setPinnedId] = useState(null);
  const [pos, setPos] = useState({ right: 18, bottom: 18 });
  const dragRef = useRef(null);
  const prevRemoteSharingRef = useRef(new Set());
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;

  const tiles = useMemo(() => {
    const list = [
      {
        id: 'local',
        isLocal: true,
        stream: localStream,
        label: `${localLabel} (You)`,
        muted: true,
        mirror: !screenSharing,
        videoOn: Boolean(videoEnabled || screenSharing),
        audioOn: Boolean(audioEnabled),
        isScreenShare: Boolean(screenSharing),
        badge: screenSharing ? null : null,
      },
    ];

    for (const peer of remotePeers) {
      const peerSharing = Boolean(peer.mediaState?.isScreenSharing ?? peer.mediaState?.screenSharing);
      list.push({
        id: peer.socketId,
        isLocal: false,
        stream: peer.stream,
        label: peer.displayName || 'Peer',
        muted: false,
        mirror: false,
        videoOn: peer.mediaState?.video !== false || peerSharing,
        audioOn: peer.mediaState?.audio !== false,
        isScreenShare: peerSharing,
        badge: !peerSharing && peer.role === 'INTERVIEWER' ? 'Host' : null,
      });
    }

    return list;
  }, [localStream, localLabel, screenSharing, videoEnabled, audioEnabled, remotePeers]);

  // Reset mode/pin cleanly when leaving or joining a call
  useEffect(() => {
    if (!callActive) {
      setViewMode('pip');
      setPinnedId(null);
      prevRemoteSharingRef.current = new Set();
    }
  }, [callActive]);

  // Clear stale pin if the pinned peer left the call
  useEffect(() => {
    if (pinnedId && !tiles.some((t) => t.id === pinnedId)) {
      setPinnedId(null);
    }
  }, [tiles, pinnedId]);

  // Auto-spotlight when a remote participant starts screen sharing while in PiP mode
  useEffect(() => {
    if (!callActive) return;
    const currentSharingIds = new Set(
      tiles.filter((t) => !t.isLocal && t.isScreenShare).map((t) => t.id)
    );

    let newlyStartedPeerId = null;
    for (const id of currentSharingIds) {
      if (!prevRemoteSharingRef.current.has(id)) {
        newlyStartedPeerId = id;
        break;
      }
    }

    prevRemoteSharingRef.current = currentSharingIds;

    if (newlyStartedPeerId && viewModeRef.current === 'pip') {
      setPinnedId(newlyStartedPeerId);
      setViewMode('expanded');
    }
  }, [callActive, tiles]);

  // Escape key returns from expanded Stage View to floating PiP without dropping the call
  useEffect(() => {
    if (!callActive || viewMode !== 'expanded') return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setViewMode('pip');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [callActive, viewMode]);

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
              color: 'var(--verdict-fail)',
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

  const headerIconBtnStyle = {
    width: 'auto',
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.28rem',
    padding: '0.15rem 0.25rem',
    borderRadius: '4px',
    fontSize: '0.73rem',
  };

  const renderCallControls = () => (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.5rem',
        padding: '0.45rem 0.65rem',
        borderTop: '1px solid rgba(255, 255, 255, 0.08)',
        backgroundColor: 'rgba(22, 22, 25, 0.78)',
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
  );

  const handleExpandTile = (tileId) => {
    setPinnedId(tileId);
    setViewMode('expanded');
  };

  // Expanded Stage / Spotlight View
  if (viewMode === 'expanded') {
    const pinnedTile = pinnedId ? tiles.find((t) => t.id === pinnedId) : null;
    const screenShareTile = tiles.find((t) => !t.isLocal && t.isScreenShare) || tiles.find((t) => t.isScreenShare);
    const defaultRemoteTile = tiles.find((t) => !t.isLocal);
    const stageTile = pinnedTile || screenShareTile || defaultRemoteTile || tiles[0];
    const dockedTiles = tiles.filter((t) => t.id !== stageTile?.id);

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Expanded Video Stage View"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 1250,
          backgroundColor: 'rgba(5, 8, 15, 0.74)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1.25rem',
        }}
      >
        <div
          style={{
            width: 'min(82vw, 1024px)',
            maxWidth: '1024px',
            maxHeight: '90vh',
            minWidth: '480px',
            minHeight: '360px',
            resize: 'both',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            borderRadius: '14px',
            backgroundColor: 'rgba(20, 23, 34, 0.98)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72)',
          }}
        >
          {/* Stage Header */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.55rem 0.9rem',
              backgroundColor: 'rgba(255, 255, 255, 0.04)',
              borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: 600 }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#4ade80' }} />
              <span>Call ({tiles.length}) — Stage View</span>
              {stageTile?.isScreenShare && (
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    padding: '0.12rem 0.5rem',
                    borderRadius: '9999px',
                    backgroundColor: 'rgba(14, 165, 233, 0.2)',
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    color: '#7dd3fc',
                  }}
                >
                  {stageTile.label} • Sharing Screen
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <button
                type="button"
                onClick={() => setViewMode('pip')}
                title="Restore floating PiP (Esc)"
                style={{
                  ...headerIconBtnStyle,
                  padding: '0.26rem 0.6rem',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  color: '#e2e8f0',
                  borderRadius: '6px',
                  fontWeight: 600,
                }}
              >
                <PictureInPicture2 size={13} />
                <span>Restore PiP</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('minimized')}
                title="Minimize call bar"
                style={headerIconBtnStyle}
              >
                <Minimize2 size={14} />
              </button>
            </div>
          </div>

          {/* Notices */}
          {(callNotice || callError) && (
            <div
              style={{
                margin: '0.5rem 0.85rem 0',
                fontSize: '0.76rem',
                color: callError ? 'var(--verdict-fail)' : 'var(--verdict-warn)',
                backgroundColor: 'rgba(14, 14, 16, 0.56)',
                padding: '0.35rem 0.65rem',
                borderRadius: '6px',
              }}
            >
              {callError || callNotice}
            </div>
          )}

          {/* Stage Area */}
          <div
            style={{
              position: 'relative',
              flex: 1,
              minHeight: 0,
              padding: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: '#05070d',
            }}
          >
            {stageTile && (
              <div style={{ width: '100%', height: '100%', maxHeight: '64vh', aspectRatio: '16 / 9' }}>
                <VideoTile
                  stream={stageTile.stream}
                  label={stageTile.label}
                  muted={stageTile.muted}
                  mirror={stageTile.mirror}
                  videoOn={stageTile.videoOn}
                  audioOn={stageTile.audioOn}
                  badge={stageTile.badge}
                  isScreenShare={stageTile.isScreenShare}
                  isStage={true}
                  height="100%"
                />
              </div>
            )}

            {/* Docked Corner Thumbnails */}
            {dockedTiles.length > 0 && (
              <div
                style={{
                  position: 'absolute',
                  right: '18px',
                  bottom: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  width: '196px',
                  maxHeight: 'calc(100% - 36px)',
                  overflowY: 'auto',
                  zIndex: 5,
                }}
              >
                {dockedTiles.map((tile) => (
                  <div
                    key={tile.id}
                    style={{
                      borderRadius: '8px',
                      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.7)',
                    }}
                  >
                    <VideoTile
                      stream={tile.stream}
                      label={tile.label}
                      muted={tile.muted}
                      mirror={tile.mirror}
                      videoOn={tile.videoOn}
                      audioOn={tile.audioOn}
                      badge={tile.badge}
                      isScreenShare={tile.isScreenShare}
                      isStage={false}
                      height="112px"
                      onClick={() => setPinnedId(tile.id)}
                      onExpand={() => setPinnedId(tile.id)}
                      expandTitle={`Pin ${tile.label} to Stage`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {renderCallControls()}
        </div>
      </div>
    );
  }

  // Minimized Pill Mode
  if (viewMode === 'minimized') {
    return (
      <div
        style={{
          position: 'fixed',
          right: `${pos.right}px`,
          bottom: `${pos.bottom}px`,
          width: '264px',
          zIndex: 1200,
          borderRadius: '12px',
          backgroundColor: 'rgba(20, 23, 34, 0.94)',
          backdropFilter: 'blur(12px)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          boxShadow: '0 12px 36px rgba(0, 0, 0, 0.55)',
          overflow: 'hidden',
        }}
      >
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
            <span>Call ({tiles.length})</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
            <button
              type="button"
              onClick={() => setViewMode('expanded')}
              onPointerDown={(e) => e.stopPropagation()}
              title="Expand to Stage View"
              style={headerIconBtnStyle}
            >
              <Expand size={13} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('pip')}
              onPointerDown={(e) => e.stopPropagation()}
              title="Restore PiP overlay"
              style={headerIconBtnStyle}
            >
              <Maximize2 size={13} />
            </button>
          </div>
        </div>
        {renderCallControls()}
      </div>
    );
  }

  // Default Floating PiP Mode
  return (
    <div
      style={{
        position: 'fixed',
        right: `${pos.right}px`,
        bottom: `${pos.bottom}px`,
        width: remotePeers.length > 0 ? '340px' : '256px',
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
          <span>Call ({tiles.length})</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
          <button
            type="button"
            onClick={() => setViewMode('expanded')}
            onPointerDown={(e) => e.stopPropagation()}
            title="Expand to Stage View"
            aria-label="Expand to Stage View"
            style={headerIconBtnStyle}
          >
            <Expand size={13} />
          </button>

          <button
            type="button"
            onClick={() => setViewMode('minimized')}
            onPointerDown={(e) => e.stopPropagation()}
            title="Collapse overlay"
            aria-label="Collapse overlay"
            style={headerIconBtnStyle}
          >
            <Minimize2 size={13} />
          </button>
        </div>
      </div>

      <div style={{ padding: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {(callNotice || callError) && (
          <div style={{ fontSize: '0.72rem', color: callError ? 'var(--verdict-fail)' : 'var(--verdict-warn)', backgroundColor: 'rgba(14, 14, 16, 0.52)', padding: '0.3rem 0.5rem', borderRadius: '5px' }}>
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
          {tiles.map((tile) => (
            <VideoTile
              key={tile.id}
              stream={tile.stream}
              label={tile.label}
              muted={tile.muted}
              mirror={tile.mirror}
              videoOn={tile.videoOn}
              audioOn={tile.audioOn}
              badge={tile.badge}
              isScreenShare={tile.isScreenShare}
              isStage={false}
              height="124px"
              onClick={() => handleExpandTile(tile.id)}
              onExpand={() => handleExpandTile(tile.id)}
              expandTitle={`Expand ${tile.label} to Stage View`}
            />
          ))}
        </div>
      </div>

      {renderCallControls()}
    </div>
  );
};
