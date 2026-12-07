import { useEffect, useState, useRef } from 'react';
import * as Y from 'yjs';
import {
  Awareness,
  encodeAwarenessUpdate,
  applyAwarenessUpdate,
  removeAwarenessStates
} from 'y-protocols/awareness';
import { getSocket } from './socketClient';

const CURSOR_COLORS = [
  '#60a5fa', // Blue
  '#34d399', // Emerald
  '#f472b6', // Pink
  '#fbbf24', // Amber
  '#a78bfa', // Violet
  '#fb923c', // Orange
  '#22d3ee', // Cyan
  '#f87171'  // Rose
];

export const getCursorColor = (seed) => {
  const str = String(seed ?? '0');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length];
};

const buildUserState = (userInfo, clientId) => {
  const userId = userInfo?.id || null;
  const displayName = userInfo?.name || userInfo?.email || 'Peer';
  return {
    id: userId,
    name: displayName,
    role: userInfo?.role || null,
    color: getCursorColor(userId || clientId)
  };
};

const extractRemoteUsers = (awarenessInstance, localClientId) => {
  if (!awarenessInstance) return [];
  const peers = [];
  awarenessInstance.getStates().forEach((state, clientId) => {
    if (clientId !== localClientId && state && state.user) {
      peers.push({
        clientId,
        id: state.user.id || null,
        name: state.user.name || 'Peer',
        role: state.user.role || null,
        color: state.user.color || getCursorColor(state.user.id || clientId)
      });
    }
  });
  return peers;
};

export const useYjsProvider = (
  interviewId,
  problemId,
  socketStatus,
  isInterviewJoined,
  currentUser = null,
  onLanguageHydrated = null
) => {
  const [doc, setDoc] = useState(null);
  const [awareness, setAwareness] = useState(null);
  const [remoteUsers, setRemoteUsers] = useState([]);

  const userRef = useRef(currentUser);
  userRef.current = currentUser;
  const onLanguageHydratedRef = useRef(onLanguageHydrated);
  onLanguageHydratedRef.current = onLanguageHydrated;

  useEffect(() => {
    if (!interviewId || !problemId || socketStatus !== 'Connected' || !isInterviewJoined) {
      return;
    }

    const socket = getSocket();
    const ydoc = new Y.Doc();
    ydoc.isSynced = false;
    ydoc.problemId = problemId;

    const awarenessInstance = new Awareness(ydoc);
    awarenessInstance.setLocalStateField('user', buildUserState(userRef.current, ydoc.clientID));

    setDoc(ydoc);
    setAwareness(awarenessInstance);
    setRemoteUsers([]);

    let syncTimeout = null;

    const markSynced = () => {
      if (!ydoc.isSynced) {
        ydoc.isSynced = true;
        ydoc.emit('synced', [true]);
      }
    };

    const onSyncStep2 = (payload) => {
      if (payload.interviewId === interviewId && payload.problemId === problemId) {
        if (payload.update && payload.update.length > 0) {
          Y.applyUpdate(ydoc, new Uint8Array(payload.update), 'socket');
        }
        if (payload.language && typeof onLanguageHydratedRef.current === 'function') {
          onLanguageHydratedRef.current(payload.language, problemId);
        }
        markSynced();
      }
    };

    const onUpdate = (payload) => {
      if (payload.interviewId === interviewId && payload.problemId === problemId) {
        Y.applyUpdate(ydoc, new Uint8Array(payload.update), 'socket');
      }
    };

    const onYjsError = (payload) => {
      console.error('Yjs Error:', payload.message);
      markSynced();
    };

    const onAwareness = (payload) => {
      if (payload?.interviewId === interviewId && payload?.problemId === problemId && payload?.update) {
        applyAwarenessUpdate(awarenessInstance, new Uint8Array(payload.update), 'socket');
      }
    };

    const onAwarenessQuery = (payload) => {
      if (payload?.interviewId === interviewId && payload?.problemId === problemId) {
        if (awarenessInstance.getLocalState() !== null) {
          const encoded = encodeAwarenessUpdate(awarenessInstance, [ydoc.clientID]);
          socket.emit('yjs:awareness', {
            interviewId,
            problemId,
            clientId: ydoc.clientID,
            update: Array.from(encoded)
          });
        }
      }
    };

    const onAwarenessRemove = (payload) => {
      if (
        payload?.interviewId === interviewId &&
        payload?.problemId === problemId &&
        Array.isArray(payload.clientIds) &&
        payload.clientIds.length > 0
      ) {
        removeAwarenessStates(awarenessInstance, payload.clientIds, 'socket');
      }
    };

    socket.on('yjs:sync-step2', onSyncStep2);
    socket.on('yjs:update', onUpdate);
    socket.on('yjs:error', onYjsError);
    socket.on('yjs:awareness', onAwareness);
    socket.on('yjs:awareness-query', onAwarenessQuery);
    socket.on('yjs:awareness-remove', onAwarenessRemove);

    // Initial sync
    const stateVector = Y.encodeStateVector(ydoc);
    socket.emit('yjs:sync-step1', {
      interviewId,
      problemId,
      stateVector: Array.from(stateVector)
    });

    // Broadcast initial awareness presence & query existing peers
    const initialAwareness = encodeAwarenessUpdate(awarenessInstance, [ydoc.clientID]);
    socket.emit('yjs:awareness', {
      interviewId,
      problemId,
      clientId: ydoc.clientID,
      update: Array.from(initialAwareness)
    });
    socket.emit('yjs:awareness-query', {
      interviewId,
      problemId
    });

    // Safety fallback: if sync response isn't received within 1500ms, mark synced
    syncTimeout = setTimeout(() => {
      markSynced();
    }, 1500);

    // Send local document updates to server
    const handleLocalUpdate = (update, origin) => {
      if (origin !== 'socket') { // Prevent echo loop
        socket.emit('yjs:update', {
          interviewId,
          problemId,
          update: Array.from(update)
        });
      }
    };

    // Send local awareness updates to server
    const handleLocalAwarenessUpdate = ({ added, updated, removed }, origin) => {
      if (origin === 'socket') return;
      const changedClients = added.concat(updated).concat(removed);
      if (changedClients.length === 0) return;
      const encoded = encodeAwarenessUpdate(awarenessInstance, changedClients);
      socket.emit('yjs:awareness', {
        interviewId,
        problemId,
        clientId: ydoc.clientID,
        update: Array.from(encoded)
      });
    };

    const handleAwarenessChange = () => {
      setRemoteUsers(extractRemoteUsers(awarenessInstance, ydoc.clientID));
    };

    ydoc.on('update', handleLocalUpdate);
    awarenessInstance.on('update', handleLocalAwarenessUpdate);
    awarenessInstance.on('change', handleAwarenessChange);

    return () => {
      if (syncTimeout) clearTimeout(syncTimeout);
      socket.off('yjs:sync-step2', onSyncStep2);
      socket.off('yjs:update', onUpdate);
      socket.off('yjs:error', onYjsError);
      socket.off('yjs:awareness', onAwareness);
      socket.off('yjs:awareness-query', onAwarenessQuery);
      socket.off('yjs:awareness-remove', onAwarenessRemove);

      awarenessInstance.off('update', handleLocalAwarenessUpdate);
      awarenessInstance.off('change', handleAwarenessChange);

      if (socket.connected) {
        socket.emit('yjs:awareness-remove', {
          interviewId,
          problemId,
          clientIds: [ydoc.clientID]
        });
      }

      awarenessInstance.setLocalState(null);
      awarenessInstance.destroy();

      ydoc.off('update', handleLocalUpdate);
      ydoc.destroy();
      setDoc(null);
      setAwareness(null);
      setRemoteUsers([]);
    };
  }, [interviewId, problemId, socketStatus, isInterviewJoined]);

  // Keep local awareness user metadata synced if user/role resolves after initial mount
  useEffect(() => {
    if (!awareness || awareness._destroyed) return;
    if (awareness.getLocalState() === null) return;
    awareness.setLocalStateField('user', buildUserState(currentUser, awareness.clientID));
  }, [awareness, currentUser?.id, currentUser?.name, currentUser?.email, currentUser?.role]);

  return { yDoc: doc, awareness, remoteUsers };
};
