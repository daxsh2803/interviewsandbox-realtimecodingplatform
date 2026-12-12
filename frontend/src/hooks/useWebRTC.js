import { useCallback, useEffect, useRef, useState } from 'react';
import { getSocket } from '../api/socketClient';

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const getIceServers = () => {
  try {
    const raw = import.meta.env.VITE_ICE_SERVERS;
    if (raw && typeof raw === 'string' && raw.trim()) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Invalid VITE_ICE_SERVERS JSON; falling back to public STUN:', err);
  }
  return DEFAULT_ICE_SERVERS;
};

export const useWebRTC = ({ interviewId, displayName, isJoined }) => {
  const [callActive, setCallActive] = useState(false);
  const [callConnecting, setCallConnecting] = useState(false);
  const [localStream, setLocalStream] = useState(null);
  const [remotePeers, setRemotePeers] = useState([]); // [{ socketId, userId, role, displayName, stream, mediaState }]
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [callError, setCallError] = useState(null);
  const [callNotice, setCallNotice] = useState(null);

  const callActiveRef = useRef(false);
  callActiveRef.current = callActive;

  const localStreamRef = useRef(null);
  const cameraTrackRef = useRef(null);
  const screenStreamRef = useRef(null);
  const peerConnectionsRef = useRef(new Map()); // socketId -> RTCPeerConnection
  const pendingCandidatesRef = useRef(new Map()); // socketId -> RTCIceCandidateInit[]
  const audioEnabledRef = useRef(true);
  const videoEnabledRef = useRef(true);
  const screenSharingRef = useRef(false);

  const clearNoticeAfter = useCallback((ms = 4000) => {
    setTimeout(() => {
      setCallNotice(null);
    }, ms);
  }, []);

  const stopMediaTracks = useCallback((stream) => {
    if (!stream) return;
    try {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (_) {}
      });
    } catch (_) {}
  }, []);

  const cleanupPeerConnection = useCallback((socketId) => {
    const pc = peerConnectionsRef.current.get(socketId);
    if (pc) {
      try {
        pc.ontrack = null;
        pc.onicecandidate = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch (_) {}
      peerConnectionsRef.current.delete(socketId);
    }
    pendingCandidatesRef.current.delete(socketId);
  }, []);

  const teardownCall = useCallback((emitLeave = true) => {
    const socket = getSocket();
    if (emitLeave && socket && socket.connected && callActiveRef.current) {
      socket.emit('webrtc:leave-call');
    }

    for (const socketId of Array.from(peerConnectionsRef.current.keys())) {
      cleanupPeerConnection(socketId);
    }

    stopMediaTracks(screenStreamRef.current);
    screenStreamRef.current = null;
    stopMediaTracks(localStreamRef.current);
    localStreamRef.current = null;
    cameraTrackRef.current = null;

    setLocalStream(null);
    setRemotePeers([]);
    setCallActive(false);
    setCallConnecting(false);
    setScreenSharing(false);
    screenSharingRef.current = false;
  }, [cleanupPeerConnection, stopMediaTracks]);

  const normalizeMediaState = useCallback((raw = {}) => {
    const isScreenSharing = Boolean(raw.isScreenSharing ?? raw.screenSharing);
    return {
      audio: raw.audio !== false,
      video: raw.video !== false,
      isScreenSharing,
      screenSharing: isScreenSharing,
    };
  }, []);

  const upsertRemotePeer = useCallback((socketId, patch) => {
    const normalizedPatch = {
      ...patch,
      ...(patch.mediaState ? { mediaState: normalizeMediaState(patch.mediaState) } : {}),
    };
    setRemotePeers((prev) => {
      const idx = prev.findIndex((p) => p.socketId === socketId);
      if (idx === -1) {
        return [
          ...prev,
          {
            socketId,
            userId: normalizedPatch.userId || null,
            role: normalizedPatch.role || '',
            displayName: normalizedPatch.displayName || 'Participant',
            stream: normalizedPatch.stream || null,
            mediaState: normalizedPatch.mediaState || {
              audio: true,
              video: true,
              isScreenSharing: false,
              screenSharing: false,
            },
          },
        ];
      }
      const next = [...prev];
      next[idx] = { ...next[idx], ...normalizedPatch };
      return next;
    });
  }, [normalizeMediaState]);

  const emitMediaState = useCallback((nextAudio, nextVideo, nextScreen) => {
    const socket = getSocket();
    if (socket && socket.connected && callActiveRef.current) {
      socket.emit('webrtc:media-state', {
        audio: nextAudio,
        video: nextVideo,
        isScreenSharing: Boolean(nextScreen),
        screenSharing: Boolean(nextScreen),
      });
    }
  }, []);

  const createPeerConnection = useCallback((peerInfo) => {
    const { socketId } = peerInfo;
    if (peerConnectionsRef.current.has(socketId)) {
      return peerConnectionsRef.current.get(socketId);
    }

    const pc = new RTCPeerConnection({ iceServers: getIceServers() });
    peerConnectionsRef.current.set(socketId, pc);

    const activeLocal = localStreamRef.current;
    if (activeLocal) {
      const audioTrack = activeLocal.getAudioTracks()[0];
      if (audioTrack) {
        pc.addTrack(audioTrack, activeLocal);
      }
      const activeVideoTrack =
        screenStreamRef.current?.getVideoTracks()[0] ||
        cameraTrackRef.current ||
        activeLocal.getVideoTracks()[0];
      if (activeVideoTrack) {
        pc.addTrack(activeVideoTrack, activeLocal);
      } else {
        // Reserve a video sender slot so audio-only peers can still toggle screen share later
        try {
          pc.addTransceiver('video', { direction: 'sendrecv' });
        } catch (_) {}
      }
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        const socket = getSocket();
        if (socket && socket.connected) {
          socket.emit('webrtc:ice-candidate', {
            targetSocketId: socketId,
            candidate: event.candidate,
          });
        }
      }
    };

    pc.ontrack = (event) => {
      const incomingStream = event.streams?.[0] || new MediaStream([event.track]);
      upsertRemotePeer(socketId, {
        ...peerInfo,
        stream: incomingStream,
      });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        cleanupPeerConnection(socketId);
        setRemotePeers((prev) => prev.filter((p) => p.socketId !== socketId));
      }
    };

    return pc;
  }, [cleanupPeerConnection, upsertRemotePeer]);

  const flushPendingCandidates = useCallback(async (socketId, pc) => {
    const queued = pendingCandidatesRef.current.get(socketId);
    if (!queued || queued.length === 0) return;
    pendingCandidatesRef.current.delete(socketId);
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch (err) {
        console.warn('Failed to add buffered ICE candidate:', err);
      }
    }
  }, []);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleExistingPeers = async ({ peers = [] } = {}) => {
      if (!callActiveRef.current) return;
      for (const peer of peers) {
        upsertRemotePeer(peer.socketId, peer);
        const pc = createPeerConnection(peer);
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('webrtc:offer', {
            targetSocketId: peer.socketId,
            sdp: pc.localDescription,
          });
        } catch (err) {
          console.error('Failed to create WebRTC offer:', err);
        }
      }
    };

    const handlePeerJoined = (peer) => {
      if (!callActiveRef.current || !peer?.socketId) return;
      upsertRemotePeer(peer.socketId, peer);
    };

    const handleOffer = async (payload) => {
      if (!callActiveRef.current || !payload?.fromSocketId || !payload?.sdp) return;
      const peerInfo = {
        socketId: payload.fromSocketId,
        userId: payload.userId,
        role: payload.role,
        displayName: payload.displayName,
      };
      upsertRemotePeer(payload.fromSocketId, peerInfo);
      const pc = createPeerConnection(peerInfo);
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await flushPendingCandidates(payload.fromSocketId, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', {
          targetSocketId: payload.fromSocketId,
          sdp: pc.localDescription,
        });
      } catch (err) {
        console.error('Failed to handle WebRTC offer:', err);
      }
    };

    const handleAnswer = async (payload) => {
      if (!callActiveRef.current || !payload?.fromSocketId || !payload?.sdp) return;
      const pc = peerConnectionsRef.current.get(payload.fromSocketId);
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await flushPendingCandidates(payload.fromSocketId, pc);
      } catch (err) {
        console.error('Failed to handle WebRTC answer:', err);
      }
    };

    const handleIceCandidate = async (payload) => {
      if (!callActiveRef.current || !payload?.fromSocketId || !payload?.candidate) return;
      const pc = peerConnectionsRef.current.get(payload.fromSocketId);
      if (!pc || !pc.remoteDescription) {
        const queue = pendingCandidatesRef.current.get(payload.fromSocketId) || [];
        queue.push(payload.candidate);
        pendingCandidatesRef.current.set(payload.fromSocketId, queue);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch (err) {
        console.warn('Failed to add ICE candidate:', err);
      }
    };

    const handlePeerMediaState = (payload) => {
      if (!payload?.socketId || !payload?.mediaState) return;
      upsertRemotePeer(payload.socketId, { mediaState: payload.mediaState });
    };

    const handlePeerLeft = (payload) => {
      if (!payload?.socketId) return;
      cleanupPeerConnection(payload.socketId);
      setRemotePeers((prev) => prev.filter((p) => p.socketId !== payload.socketId));
    };

    const handleWebRtcError = (payload) => {
      if (payload?.message) {
        setCallError(payload.message);
      }
    };

    socket.on('webrtc:existing-peers', handleExistingPeers);
    socket.on('webrtc:peer-joined', handlePeerJoined);
    socket.on('webrtc:offer', handleOffer);
    socket.on('webrtc:answer', handleAnswer);
    socket.on('webrtc:ice-candidate', handleIceCandidate);
    socket.on('webrtc:media-state', handlePeerMediaState);
    socket.on('webrtc:peer-left', handlePeerLeft);
    socket.on('webrtc:error', handleWebRtcError);

    return () => {
      socket.off('webrtc:existing-peers', handleExistingPeers);
      socket.off('webrtc:peer-joined', handlePeerJoined);
      socket.off('webrtc:offer', handleOffer);
      socket.off('webrtc:answer', handleAnswer);
      socket.off('webrtc:ice-candidate', handleIceCandidate);
      socket.off('webrtc:media-state', handlePeerMediaState);
      socket.off('webrtc:peer-left', handlePeerLeft);
      socket.off('webrtc:error', handleWebRtcError);
    };
  }, [createPeerConnection, flushPendingCandidates, cleanupPeerConnection, upsertRemotePeer]);

  useEffect(() => {
    return () => {
      teardownCall(true);
    };
  }, [interviewId, teardownCall]);

  const joinCall = useCallback(async () => {
    if (callActiveRef.current || callConnecting) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCallError('Audio/video calling is not supported in this browser.');
      return;
    }

    const socket = getSocket();
    if (!socket || !socket.connected || !isJoined) {
      setCallError('Wait for room connection before joining the call.');
      return;
    }

    setCallError(null);
    setCallNotice(null);
    setCallConnecting(true);

    let stream = null;
    let hasVideo = true;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    } catch (err) {
      if (
        err?.name === 'NotFoundError' ||
        err?.name === 'DevicesNotFoundError' ||
        err?.name === 'OverconstrainedError'
      ) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          hasVideo = false;
          setCallNotice('No camera detected — joined with audio only.');
          clearNoticeAfter(5000);
        } catch (audioErr) {
          setCallConnecting(false);
          setCallError(
            audioErr?.name === 'NotAllowedError'
              ? 'Microphone permission was denied. Enable access in browser settings to join.'
              : audioErr?.message || 'Unable to access microphone.'
          );
          return;
        }
      } else {
        setCallConnecting(false);
        setCallError(
          err?.name === 'NotAllowedError'
            ? 'Camera/microphone permission was denied. Allow access and try again.'
            : err?.message || 'Unable to start audio/video devices.'
        );
        return;
      }
    }

    localStreamRef.current = stream;
    cameraTrackRef.current = stream.getVideoTracks()[0] || null;
    audioEnabledRef.current = stream.getAudioTracks().length > 0;
    videoEnabledRef.current = hasVideo && stream.getVideoTracks().length > 0;
    screenSharingRef.current = false;

    setLocalStream(stream);
    setAudioEnabled(audioEnabledRef.current);
    setVideoEnabled(videoEnabledRef.current);
    setScreenSharing(false);
    setCallActive(true);
    callActiveRef.current = true;
    setCallConnecting(false);

    socket.emit('webrtc:join-call', {
      displayName: displayName || 'Participant',
      audio: audioEnabledRef.current,
      video: videoEnabledRef.current,
      isScreenSharing: false,
      screenSharing: false,
    });
  }, [callConnecting, isJoined, displayName, clearNoticeAfter]);

  const leaveCall = useCallback(() => {
    teardownCall(true);
  }, [teardownCall]);

  const toggleAudio = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const tracks = stream.getAudioTracks();
    if (tracks.length === 0) return;
    const next = !audioEnabledRef.current;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    audioEnabledRef.current = next;
    setAudioEnabled(next);
    emitMediaState(next, videoEnabledRef.current, screenSharingRef.current);
  }, [emitMediaState]);

  const toggleVideo = useCallback(() => {
    const track = cameraTrackRef.current;
    if (!track) {
      setCallNotice('No camera track available in this session.');
      clearNoticeAfter(3000);
      return;
    }
    const next = !videoEnabledRef.current;
    track.enabled = next;
    videoEnabledRef.current = next;
    setVideoEnabled(next);
    emitMediaState(audioEnabledRef.current, next, screenSharingRef.current);
  }, [emitMediaState, clearNoticeAfter]);

  const replaceVideoTrackForPeers = useCallback(async (newTrack) => {
    for (const pc of peerConnectionsRef.current.values()) {
      const senders = pc.getSenders();
      const videoSender = senders.find((s) => s.track?.kind === 'video' || (!s.track && pc.getTransceivers().some((t) => t.sender === s && t.receiver?.track?.kind === 'video')));
      if (videoSender) {
        try {
          await videoSender.replaceTrack(newTrack || null);
        } catch (err) {
          console.warn('Failed to replace video track:', err);
        }
      }
    }
  }, []);

  const stopScreenShare = useCallback(async () => {
    if (!screenSharingRef.current) return;
    stopMediaTracks(screenStreamRef.current);
    screenStreamRef.current = null;
    screenSharingRef.current = false;
    setScreenSharing(false);

    const camTrack = cameraTrackRef.current;
    await replaceVideoTrackForPeers(camTrack || null);

    if (localStreamRef.current) {
      const tracks = [
        ...localStreamRef.current.getAudioTracks(),
        ...(camTrack ? [camTrack] : []),
      ];
      const restoredStream = new MediaStream(tracks);
      localStreamRef.current = restoredStream;
      setLocalStream(restoredStream);
    }

    emitMediaState(audioEnabledRef.current, videoEnabledRef.current, false);
  }, [stopMediaTracks, replaceVideoTrackForPeers, emitMediaState]);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharingRef.current) {
      await stopScreenShare();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setCallError('Screen sharing is not supported in this browser.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenStreamRef.current = displayStream;
      screenSharingRef.current = true;
      setScreenSharing(true);

      await replaceVideoTrackForPeers(screenTrack);

      const audioTracks = localStreamRef.current ? localStreamRef.current.getAudioTracks() : [];
      const previewStream = new MediaStream([...audioTracks, screenTrack]);
      localStreamRef.current = previewStream;
      setLocalStream(previewStream);

      screenTrack.onended = () => {
        stopScreenShare();
      };

      emitMediaState(audioEnabledRef.current, true, true);
    } catch (err) {
      if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
        setCallError(err?.message || 'Unable to start screen share.');
      }
    }
  }, [stopScreenShare, replaceVideoTrackForPeers, emitMediaState]);

  const toggleCall = useCallback(() => {
    if (callActiveRef.current) {
      leaveCall();
    } else {
      joinCall();
    }
  }, [joinCall, leaveCall]);

  return {
    callActive,
    callConnecting,
    localStream,
    remotePeers,
    audioEnabled,
    videoEnabled,
    screenSharing,
    callError,
    callNotice,
    dismissCallError: () => setCallError(null),
    joinCall,
    leaveCall,
    toggleCall,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
  };
};
