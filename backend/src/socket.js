const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const config = require('./config');
const db = require('./db');
const { registerYjsHandlers, cleanupSocketFromDocs, cleanupAwarenessForSocket } = require('./yjsManager');
const { createAdapter } = require('@socket.io/redis-adapter');
const { redisClient, pubClient, subClient } = require('./db/redis');
const {
  sanitizeWhiteboardPayload,
  scheduleDebouncedWhiteboardSave,
  saveWhiteboardNow,
  clearPendingWhiteboardTimers,
  isEditorLocked,
} = require('./controllers/whiteboardController');

let io;

const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: config.frontendOrigins,
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization'],
    },
    adapter: createAdapter(pubClient, subClient)
  });

  // Authentication Middleware (supports HTTP-only cookie OR handshake auth token fallback)
  io.use((socket, next) => {
    try {
      const cookieHeader = socket.request.headers.cookie || '';
      const cookies = cookieHeader.split(';').reduce((acc, current) => {
        const [name, ...value] = current.trim().split('=');
        if (name) acc[name] = decodeURIComponent(value.join('='));
        return acc;
      }, {});

      let token = cookies.auth_token || socket.handshake?.auth?.token;
      if (!token) {
        const authHeader = socket.request.headers.authorization || '';
        if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
          token = authHeader.slice(7).trim();
        }
      }

      if (!token) {
        return next(new Error('Authentication error: Missing token'));
      }

      const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
      socket.data.userId = decoded.userId;
      next();
    } catch (err) {
      return next(new Error('Authentication error: Invalid token'));
    }
  });

  const handleLeaveInterview = async (socket) => {
    const { interviewId, userId, role } = socket.data;

    if (interviewId) {
      const roomName = `interview:${interviewId}`;

      // Broadcast awareness removal for any tracked clientIds before leaving the room
      cleanupAwarenessForSocket(socket);

      if (socket.data.inCall) {
        socket.data.inCall = false;
        socket.to(roomName).emit('webrtc:peer-left', {
          socketId: socket.id,
          userId,
        });
      }

      socket.leave(roomName);
      if (role === 'INTERVIEWER') {
        socket.leave(`${roomName}:interviewers`);
      }

      // Sync clear to prevent double-decrement race condition with disconnect
      socket.data.interviewId = null;
      socket.data.role = null;

      try {
        const countsKey = `interview:${interviewId}:presence:counts`;
        const rolesKey = `interview:${interviewId}:presence:roles`;

        const count = await redisClient.hIncrBy(
          countsKey,
          userId,
          -1
        );

        if (count <= 0) {
          await redisClient.hDel(countsKey, userId);
          await redisClient.hDel(rolesKey, userId);

          socket.to(roomName).emit('interview:presence', {
            userId,
            role,
            connected: false,
          });

          // Candidate activity event
          if (role === 'CANDIDATE') {
            socket.to(roomName).emit('interview:activity', {
              type: 'candidate_left',
              userId,
              timestamp: new Date().toISOString()
            });
          }
        }
      } catch (redisErr) {
        console.error('Redis presence leave error:', redisErr);
      }

      cleanupSocketFromDocs(socket.id);
    }
  };

  io.on('connection', (socket) => {
    // console.log(`Socket connected: ${socket.id}, User: ${socket.data.userId}`);

    // Join Interview Room
    socket.on('interview:join', async (payload) => {
      try {
        const { interviewId } = payload;
        const { userId } = socket.data;

        if (!interviewId) {
          return socket.emit('interview:error', {
            message: 'interviewId is required'
          });
        }

        if (socket.data.interviewId === interviewId) {
          return socket.emit('interview:joined', {
            message: 'Successfully joined the interview room'
          });
        }

        // Verify participation and interview status
        const participantResult = await db.query(
          `SELECT ip.role, i.status, i.started_at, i.timer_ends_at, i.duration_minutes,
                  u.name AS user_name, u.email AS user_email
           FROM interview_participants ip
           JOIN interviews i ON ip.interview_id = i.id
           LEFT JOIN users u ON ip.user_id = u.id
           WHERE ip.interview_id = $1 AND ip.user_id = $2`,
          [interviewId, userId]
        );

        if (participantResult.rows.length === 0) {
          return socket.emit('interview:error', {
            message: 'Unauthorized: Not a participant in this interview'
          });
        }

        const {
          role,
          status,
          started_at,
          timer_ends_at,
          duration_minutes,
          user_name,
          user_email
        } = participantResult.rows[0];

        if (status === 'COMPLETED' || status === 'CANCELLED') {
          return socket.emit('interview:error', {
            message: 'Interview is no longer active'
          });
        }

        if (socket.data.interviewId) {
          await handleLeaveInterview(socket);
        }

        const roomName = `interview:${interviewId}`;

        // Store metadata
        socket.data.interviewId = interviewId;
        socket.data.role = role;
        socket.data.displayName = user_name || user_email || 'Participant';

        // Join room (and interviewer-only sub-room for private telemetry/updates)
        socket.join(roomName);
        if (role === 'INTERVIEWER') {
          socket.join(`${roomName}:interviewers`);
        }

        socket.emit('interview:joined', {
          message: 'Successfully joined the interview room',
          status,
          started_at: started_at || null,
          timer_ends_at: timer_ends_at || null,
          duration_minutes: duration_minutes ?? 45,
          serverNow: new Date().toISOString()
        });

        // Redis presence tracking
        try {
          const countsKey = `interview:${interviewId}:presence:counts`;
          const rolesKey = `interview:${interviewId}:presence:roles`;

          const count = await redisClient.hIncrBy(
            countsKey,
            userId,
            1
          );

          if (count === 1) {
            await redisClient.hSet(rolesKey, userId, role);

            // Broadcast presence
            socket.to(roomName).emit('interview:presence', {
              userId,
              role,
              connected: true,
            });

            // Candidate activity event
            if (role === 'CANDIDATE') {
              socket.to(roomName).emit('interview:activity', {
                type: 'candidate_joined',
                userId,
                timestamp: new Date().toISOString()
              });
            }
          }
        } catch (redisErr) {
          console.error('Redis presence join error:', redisErr);
        }

      } catch (err) {
        console.error('Socket interview:join error:', err);
        socket.emit('interview:error', {
          message: 'Internal server error during join'
        });
      }
    });

    // Register Yjs handlers for the socket
    registerYjsHandlers(socket);

    // Server-authoritative timer extension via socket (interviewer only)
    socket.on('interview:timer-extend', async (payload = {}) => {
      try {
        const { interviewId, role } = socket.data;
        if (!interviewId || role !== 'INTERVIEWER') {
          return socket.emit('interview:error', {
            message: 'Unauthorized: Only interviewers can extend the timer'
          });
        }

        const minutes = payload?.minutes === undefined ? 5 : Number(payload.minutes);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
          return socket.emit('interview:error', {
            message: 'minutes must be an integer between 1 and 60'
          });
        }

        const updateRes = await db.query(
          `UPDATE interviews
           SET timer_ends_at = GREATEST(COALESCE(timer_ends_at, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP) + ($1 * INTERVAL '1 minute'),
               duration_minutes = COALESCE(duration_minutes, 45) + $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2 AND status = 'IN_PROGRESS'
           RETURNING *`,
          [minutes, interviewId]
        );

        if (updateRes.rowCount === 0) return;

        const updated = updateRes.rows[0];
        const serverNow = new Date().toISOString();
        io.to(`interview:${interviewId}`).emit('interview:timer-updated', {
          interviewId,
          status: updated.status,
          started_at: updated.started_at,
          timer_ends_at: updated.timer_ends_at,
          duration_minutes: updated.duration_minutes,
          addedMinutes: minutes,
          serverNow
        });
      } catch (err) {
        console.error('Socket interview:timer-extend error:', err);
      }
    });

    // Silent candidate integrity telemetry -> persisted + emitted ONLY to interviewers
    socket.on('interview:integrity-event', async (payload) => {
      try {
        if (!payload || typeof payload !== 'object') return;
        const { interviewId, userId, role } = socket.data;
        if (!interviewId || !userId || role !== 'CANDIDATE') {
          return;
        }

        const {
          ALLOWED_INTEGRITY_EVENTS,
          sanitizeIntegrityMetadata,
        } = require('./controllers/integrityController');

        const eventType = payload.eventType;
        if (!ALLOWED_INTEGRITY_EVENTS.includes(eventType)) {
          return;
        }

        // Light per-socket rate limit (max 25 events per 30s) to prevent flooding DB
        const now = Date.now();
        if (!Array.isArray(socket.data.integrityTimestamps)) {
          socket.data.integrityTimestamps = [];
        }
        socket.data.integrityTimestamps = socket.data.integrityTimestamps.filter(
          (ts) => now - ts < 30000
        );
        if (socket.data.integrityTimestamps.length >= 25) {
          return;
        }
        socket.data.integrityTimestamps.push(now);

        const statusRes = await db.query(
          'SELECT status FROM interviews WHERE id = $1',
          [interviewId]
        );
        if (!statusRes?.rows?.length || statusRes.rows[0].status !== 'IN_PROGRESS') {
          return;
        }

        const metadata = sanitizeIntegrityMetadata(eventType, payload.metadata);
        const insertRes = await db.query(
          `INSERT INTO interview_integrity_events (interview_id, user_id, event_type, metadata)
           VALUES ($1, $2, $3, $4)
           RETURNING id, interview_id, user_id, event_type, metadata, created_at`,
          [interviewId, userId, eventType, JSON.stringify(metadata)]
        );

        const savedEvent = insertRes?.rows?.[0];
        if (savedEvent) {
          io.to(`interview:${interviewId}:interviewers`).emit('interview:integrity-logged', {
            ...savedEvent,
          });
        }
      } catch (err) {
        console.error('Socket interview:integrity-event error:', err);
      }
    });

    // Collaborative Whiteboard Real-Time Sync & Debounced Persistence
    socket.on('whiteboard:update', async (payload = {}) => {
      try {
        const { interviewId, userId, role } = socket.data;
        if (!interviewId) {
          return socket.emit('whiteboard:error', {
            message: 'Must join an interview room before updating whiteboard'
          });
        }
        if (payload?.interviewId && payload.interviewId !== interviewId) {
          return socket.emit('whiteboard:error', {
            message: 'Unauthorized: Room mismatch for whiteboard update'
          });
        }

        const sanitized = sanitizeWhiteboardPayload(payload?.elements, payload?.app_state);
        if (sanitized.error) {
          return socket.emit('whiteboard:error', { message: sanitized.error });
        }

        const statusRes = await db.query(
          'SELECT status FROM interviews WHERE id = $1',
          [interviewId]
        );
        const status = statusRes?.rows?.[0]?.status;
        if (status === 'COMPLETED' || status === 'CANCELLED') {
          return socket.emit('whiteboard:error', {
            message: 'Interview has ended; whiteboard is read-only'
          });
        }

        if (role !== 'INTERVIEWER') {
          const locked = await isEditorLocked(interviewId);
          if (locked) {
            return socket.emit('whiteboard:error', {
              message: 'Whiteboard is locked while editor is locked'
            });
          }
        }

        const roomName = `interview:${interviewId}`;
        socket.to(roomName).emit('whiteboard:update', {
          interviewId,
          elements: sanitized.elements,
          app_state: sanitized.appState,
          updatedBy: userId,
        });

        scheduleDebouncedWhiteboardSave(interviewId, sanitized.elements, sanitized.appState);
      } catch (err) {
        console.error('Socket whiteboard:update error:', err);
      }
    });

    socket.on('whiteboard:clear', async (payload = {}) => {
      try {
        const { interviewId, userId, role } = socket.data;
        if (!interviewId) {
          return socket.emit('whiteboard:error', {
            message: 'Must join an interview room before clearing whiteboard'
          });
        }
        if (payload?.interviewId && payload.interviewId !== interviewId) {
          return socket.emit('whiteboard:error', {
            message: 'Unauthorized: Room mismatch for whiteboard clear'
          });
        }

        const statusRes = await db.query(
          'SELECT status FROM interviews WHERE id = $1',
          [interviewId]
        );
        const status = statusRes?.rows?.[0]?.status;
        if (status === 'COMPLETED' || status === 'CANCELLED') {
          return socket.emit('whiteboard:error', {
            message: 'Interview has ended; whiteboard is read-only'
          });
        }

        if (role !== 'INTERVIEWER') {
          if (status && status !== 'IN_PROGRESS') {
            return socket.emit('whiteboard:error', {
              message: 'Candidates can only clear the whiteboard while the interview is live'
            });
          }
          const locked = await isEditorLocked(interviewId);
          if (locked) {
            return socket.emit('whiteboard:error', {
              message: 'Whiteboard is locked while editor is locked'
            });
          }
        }

        await saveWhiteboardNow(interviewId, [], {});

        io.to(`interview:${interviewId}`).emit('whiteboard:cleared', {
          interviewId,
          clearedBy: userId,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        console.error('Socket whiteboard:clear error:', err);
      }
    });

    // Room-Scoped Peer-to-Peer WebRTC Signaling
    socket.on('webrtc:join-call', async (payload = {}) => {
      try {
        const { interviewId, userId, role } = socket.data;
        if (!interviewId) {
          return socket.emit('webrtc:error', {
            message: 'Must join an interview room before joining the call'
          });
        }

        const displayName =
          (typeof payload?.displayName === 'string' && payload.displayName.trim()) ||
          socket.data.displayName ||
          'Participant';
        const isScreenSharing = Boolean(payload?.isScreenSharing ?? payload?.screenSharing);
        const mediaState = {
          audio: payload?.audio !== false,
          video: payload?.video !== false,
          isScreenSharing,
          screenSharing: isScreenSharing,
        };

        socket.data.inCall = true;
        socket.data.displayName = displayName;
        socket.data.callMediaState = mediaState;

        const roomName = `interview:${interviewId}`;
        const roomSockets = await io.in(roomName).fetchSockets();
        const existingPeers = roomSockets
          .filter((s) => s.id !== socket.id && s.data?.inCall)
          .map((s) => ({
            socketId: s.id,
            userId: s.data.userId,
            role: s.data.role,
            displayName: s.data.displayName || 'Participant',
            mediaState: s.data.callMediaState || {
              audio: true,
              video: true,
              isScreenSharing: false,
              screenSharing: false,
            },
          }));

        socket.emit('webrtc:existing-peers', { peers: existingPeers });
        socket.to(roomName).emit('webrtc:peer-joined', {
          socketId: socket.id,
          userId,
          role,
          displayName,
          mediaState,
        });
      } catch (err) {
        console.error('Socket webrtc:join-call error:', err);
      }
    });

    socket.on('webrtc:leave-call', () => {
      const { interviewId, userId } = socket.data;
      if (!interviewId || !socket.data.inCall) return;
      socket.data.inCall = false;
      socket.to(`interview:${interviewId}`).emit('webrtc:peer-left', {
        socketId: socket.id,
        userId,
      });
    });

    const relayWebRtcSignal = async (eventName, payload = {}) => {
      try {
        const { interviewId, userId, role, displayName } = socket.data;
        if (!interviewId || !payload?.targetSocketId) return;

        const roomName = `interview:${interviewId}`;
        const roomSockets = await io.in(roomName).fetchSockets();
        const targetInRoom = roomSockets.some((s) => s.id === payload.targetSocketId);
        if (!targetInRoom) return;

        io.to(payload.targetSocketId).emit(eventName, {
          fromSocketId: socket.id,
          userId,
          role,
          displayName: displayName || 'Participant',
          ...(payload.sdp !== undefined ? { sdp: payload.sdp } : {}),
          ...(payload.candidate !== undefined ? { candidate: payload.candidate } : {}),
        });
      } catch (err) {
        console.error(`Socket ${eventName} error:`, err);
      }
    };

    socket.on('webrtc:offer', (payload) => relayWebRtcSignal('webrtc:offer', payload));
    socket.on('webrtc:answer', (payload) => relayWebRtcSignal('webrtc:answer', payload));
    socket.on('webrtc:ice-candidate', (payload) => relayWebRtcSignal('webrtc:ice-candidate', payload));

    socket.on('webrtc:media-state', (payload = {}) => {
      const { interviewId, userId } = socket.data;
      if (!interviewId || !socket.data.inCall) return;
      const isScreenSharing = Boolean(payload?.isScreenSharing ?? payload?.screenSharing);
      const mediaState = {
        audio: payload?.audio !== false,
        video: payload?.video !== false,
        isScreenSharing,
        screenSharing: isScreenSharing,
      };
      socket.data.callMediaState = mediaState;
      socket.to(`interview:${interviewId}`).emit('webrtc:media-state', {
        socketId: socket.id,
        userId,
        mediaState,
      });
    });

    // Leave Interview Room
    socket.on('interview:leave', async () => {
      await handleLeaveInterview(socket);
    });

    // Disconnect
    socket.on('disconnect', async () => {
      await handleLeaveInterview(socket);
    });
  });

  const origClose = io.close.bind(io);
  io.close = (cb) => {
    clearPendingWhiteboardTimers();
    return origClose(cb);
  };

  return io;
};

const getIo = () => {
  if (!io) {
    throw new Error('Socket.io not initialized!');
  }

  return io;
};

const getSocketIo = () => {
  return io || null;
};

module.exports = {
  initSocket,
  getIo,
  getSocketIo
};