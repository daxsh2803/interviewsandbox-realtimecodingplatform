const { createServer } = require('http');
const Client = require('socket.io-client');
const { initSocket } = require('../socket');
const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db');

jest.mock('../db', () => ({
  query: jest.fn()
}));

describe('Socket.io Real-Time Transport', () => {
  let io, clientSocket;
  let httpServer;
  let port;

  beforeAll((done) => {
    httpServer = createServer();
    io = initSocket(httpServer);

    httpServer.listen(() => {
      port = httpServer.address().port;
      done();
    });
  });

  afterEach(async () => {
    if (clientSocket) {
      clientSocket.disconnect();

      // Give the Socket.IO client a chance to close its
      // underlying connection before the next test.
      await new Promise((resolve) => setTimeout(resolve, 50));

      clientSocket = null;
    }
  });

  afterAll(async () => {
    // Stop accepting new connections.
    io.close();

    // Close the HTTP server and wait for it to finish.
    await new Promise((resolve) => {
      httpServer.close(resolve);
    });

    // Give Socket.IO disconnect handlers time to finish.
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Close Redis connections after Socket.IO has shut down.
    await require('../db/redis').closeRedis();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should reject connection without token', (done) => {
    clientSocket = new Client(`http://localhost:${port}`);

    clientSocket.on('connect_error', (err) => {
      expect(err.message).toMatch(/Authentication error/);
      done();
    });
  });

  it('should accept connection with valid token', (done) => {
    const token = jwt.sign({ userId: 'user-1' }, config.jwtSecret);

    clientSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: {
        Cookie: `auth_token=${token}`
      }
    });

    clientSocket.on('connect', () => {
      expect(clientSocket.connected).toBe(true);
      done();
    });
  });

  it('should accept connection with socket handshake auth token fallback (no cookies)', (done) => {
    const token = jwt.sign({ userId: 'user-bearer-1' }, config.jwtSecret);

    db.query.mockResolvedValueOnce({
      rows: [{ role: 'CANDIDATE', status: 'IN_PROGRESS' }]
    });

    clientSocket = new Client(`http://localhost:${port}`, {
      auth: { token }
    });

    clientSocket.on('connect', () => {
      expect(clientSocket.connected).toBe(true);
      clientSocket.emit('interview:join', { interviewId: 'int-bearer-1' });
    });

    clientSocket.on('interview:joined', (payload) => {
      expect(payload.message).toBe('Successfully joined the interview room');
      done();
    });
  });

  it('should allow valid participant to join interview room', (done) => {
    const token = jwt.sign({ userId: 'user-1' }, config.jwtSecret);

    db.query.mockResolvedValueOnce({
      rows: [{ role: 'INTERVIEWER', status: 'IN_PROGRESS' }]
    });

    clientSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: {
        Cookie: `auth_token=${token}`
      }
    });

    clientSocket.on('connect', () => {
      clientSocket.emit('interview:join', {
        interviewId: 'int-1'
      });
    });

    clientSocket.on('interview:joined', (payload) => {
      expect(payload.message).toBe(
        'Successfully joined the interview room'
      );

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('JOIN interviews i'),
        ['int-1', 'user-1']
      );

      done();
    });
  });

  it('should reject non-participant joining room', (done) => {
    const token = jwt.sign({ userId: 'user-2' }, config.jwtSecret);

    db.query.mockResolvedValueOnce({
      rows: []
    });

    clientSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: {
        Cookie: `auth_token=${token}`
      }
    });

    clientSocket.on('connect', () => {
      clientSocket.emit('interview:join', {
        interviewId: 'int-2'
      });
    });

    clientSocket.on('interview:error', (payload) => {
      expect(payload.message).toBe(
        'Unauthorized: Not a participant in this interview'
      );

      done();
    });
  });

  it('should reject joining a completed interview', (done) => {
    const token = jwt.sign({ userId: 'user-1' }, config.jwtSecret);

    db.query.mockResolvedValueOnce({
      rows: [{ role: 'CANDIDATE', status: 'COMPLETED' }]
    });

    clientSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: {
        Cookie: `auth_token=${token}`
      }
    });

    clientSocket.on('connect', () => {
      clientSocket.emit('interview:join', {
        interviewId: 'int-3'
      });
    });

    clientSocket.on('interview:error', (payload) => {
      expect(payload.message).toBe(
        'Interview is no longer active'
      );

      done();
    });
  });

  it('should reject joining a cancelled interview', (done) => {
    const token = jwt.sign({ userId: 'user-1' }, config.jwtSecret);

    db.query.mockResolvedValueOnce({
      rows: [{ role: 'CANDIDATE', status: 'CANCELLED' }]
    });

    clientSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: {
        Cookie: `auth_token=${token}`
      }
    });

    clientSocket.on('connect', () => {
      clientSocket.emit('interview:join', {
        interviewId: 'int-4'
      });
    });

    clientSocket.on('interview:error', (payload) => {
      expect(payload.message).toBe(
        'Interview is no longer active'
      );

      done();
    });
  });

  it('should persist candidate integrity event and broadcast ONLY to interviewer sockets', async () => {
    const interviewerToken = jwt.sign({ userId: 'int-user' }, config.jwtSecret);
    const candidateToken = jwt.sign({ userId: 'cand-user' }, config.jwtSecret);

    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_participants ip')) {
        // Alternate based on query params handled below
        return Promise.resolve({ rows: [] });
      }
      if (queryStr.includes('SELECT status FROM interviews')) {
        return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
      }
      if (queryStr.includes('INSERT INTO interview_integrity_events')) {
        return Promise.resolve({
          rows: [{
            id: 'ev-1',
            interview_id: 'int-telemetry',
            user_id: 'cand-user',
            event_type: 'LARGE_PASTE',
            metadata: { charCount: 120, lineCount: 6, preview: 'function solve() {}' },
            created_at: new Date().toISOString()
          }]
        });
      }
      return Promise.resolve({ rows: [] });
    });

    db.query.mockImplementation((queryStr, params) => {
      if (queryStr.includes('FROM interview_participants ip')) {
        const uid = params?.[1];
        return Promise.resolve({
          rows: [{ role: uid === 'int-user' ? 'INTERVIEWER' : 'CANDIDATE', status: 'IN_PROGRESS' }]
        });
      }
      if (queryStr.includes('SELECT status FROM interviews')) {
        return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
      }
      if (queryStr.includes('INSERT INTO interview_integrity_events')) {
        return Promise.resolve({
          rows: [{
            id: 'ev-1',
            interview_id: 'int-telemetry',
            user_id: 'cand-user',
            event_type: 'LARGE_PASTE',
            metadata: { charCount: 120, lineCount: 6, preview: 'function solve() {}' },
            created_at: new Date().toISOString()
          }]
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const interviewerSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: { Cookie: `auth_token=${interviewerToken}` }
    });
    const candidateSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: { Cookie: `auth_token=${candidateToken}` }
    });

    try {
      await Promise.all([
        new Promise((resolve) => {
          interviewerSocket.on('interview:joined', resolve);
          interviewerSocket.on('connect', () => interviewerSocket.emit('interview:join', { interviewId: 'int-telemetry' }));
        }),
        new Promise((resolve) => {
          candidateSocket.on('interview:joined', resolve);
          candidateSocket.on('connect', () => candidateSocket.emit('interview:join', { interviewId: 'int-telemetry' }));
        })
      ]);

      let candidateReceivedAlert = false;
      candidateSocket.on('interview:integrity-logged', () => {
        candidateReceivedAlert = true;
      });

      const loggedEvent = await new Promise((resolve) => {
        interviewerSocket.on('interview:integrity-logged', resolve);
        candidateSocket.emit('interview:integrity-event', {
          eventType: 'LARGE_PASTE',
          metadata: { charCount: 120, lineCount: 6, preview: 'function solve() {}' }
        });
      });

      // Wait briefly to confirm candidate does not receive integrity telemetry
      await new Promise((r) => setTimeout(r, 60));

      expect(loggedEvent.event_type).toBe('LARGE_PASTE');
      expect(loggedEvent.metadata.charCount).toBe(120);
      expect(candidateReceivedAlert).toBe(false);
    } finally {
      interviewerSocket.disconnect();
      candidateSocket.disconnect();
      await new Promise((r) => setTimeout(r, 50));
    }
  });

  it('should sync whiteboard:update and whiteboard:clear within room and reject completed interviews', async () => {
    const interviewerToken = jwt.sign({ userId: 'wb-int-user' }, config.jwtSecret);
    const candidateToken = jwt.sign({ userId: 'wb-cand-user' }, config.jwtSecret);
    let currentStatus = 'IN_PROGRESS';

    db.query.mockImplementation((queryStr, params) => {
      if (queryStr.includes('FROM interview_participants ip')) {
        const uid = params?.[1];
        return Promise.resolve({
          rows: [{ role: uid === 'wb-int-user' ? 'INTERVIEWER' : 'CANDIDATE', status: 'IN_PROGRESS' }]
        });
      }
      if (queryStr.includes('SELECT status FROM interviews')) {
        return Promise.resolve({ rows: [{ status: currentStatus }] });
      }
      if (queryStr.includes('INSERT INTO interview_whiteboards')) {
        return Promise.resolve({ rows: [{ interview_id: 'int-wb-1', elements: [], app_state: {} }] });
      }
      return Promise.resolve({ rows: [] });
    });

    const interviewerSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: { Cookie: `auth_token=${interviewerToken}` }
    });
    const candidateSocket = new Client(`http://localhost:${port}`, {
      extraHeaders: { Cookie: `auth_token=${candidateToken}` }
    });

    try {
      await Promise.all([
        new Promise((resolve) => {
          interviewerSocket.on('interview:joined', resolve);
          interviewerSocket.on('connect', () => interviewerSocket.emit('interview:join', { interviewId: 'int-wb-1' }));
        }),
        new Promise((resolve) => {
          candidateSocket.on('interview:joined', resolve);
          candidateSocket.on('connect', () => candidateSocket.emit('interview:join', { interviewId: 'int-wb-1' }));
        })
      ]);

      const elements = [{ id: 'node-1', type: 'service', x: 50, y: 60, text: 'Gateway' }];
      const syncedUpdate = await new Promise((resolve) => {
        candidateSocket.once('whiteboard:update', resolve);
        interviewerSocket.emit('whiteboard:update', {
          interviewId: 'int-wb-1',
          elements,
          app_state: { zoom: 1 }
        });
      });

      expect(syncedUpdate.elements).toHaveLength(1);
      expect(syncedUpdate.elements[0].text).toBe('Gateway');

      const clearedPayload = await new Promise((resolve) => {
        candidateSocket.once('whiteboard:cleared', resolve);
        interviewerSocket.emit('whiteboard:clear', { interviewId: 'int-wb-1' });
      });
      expect(clearedPayload.interviewId).toBe('int-wb-1');

      currentStatus = 'COMPLETED';
      const wbErr = await new Promise((resolve) => {
        candidateSocket.once('whiteboard:error', resolve);
        candidateSocket.emit('whiteboard:update', { interviewId: 'int-wb-1', elements });
      });
      expect(wbErr.message).toMatch(/ended/i);
    } finally {
      interviewerSocket.disconnect();
      candidateSocket.disconnect();
      await new Promise((r) => setTimeout(r, 50));
    }
  });

  it('should relay room-scoped WebRTC signaling and notify peers on leave/disconnect', async () => {
    const userAToken = jwt.sign({ userId: 'rtc-user-a' }, config.jwtSecret);
    const userBToken = jwt.sign({ userId: 'rtc-user-b' }, config.jwtSecret);
    const outsiderToken = jwt.sign({ userId: 'rtc-user-out' }, config.jwtSecret);

    db.query.mockImplementation((queryStr, params) => {
      if (queryStr.includes('FROM interview_participants ip')) {
        const uid = params?.[1];
        return Promise.resolve({
          rows: [{ role: uid === 'rtc-user-a' ? 'INTERVIEWER' : 'CANDIDATE', status: 'IN_PROGRESS' }]
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const socketA = new Client(`http://localhost:${port}`, { auth: { token: userAToken } });
    const socketB = new Client(`http://localhost:${port}`, { auth: { token: userBToken } });
    const outsiderSocket = new Client(`http://localhost:${port}`, { auth: { token: outsiderToken } });

    try {
      await Promise.all([
        new Promise((resolve) => {
          socketA.on('interview:joined', resolve);
          socketA.on('connect', () => socketA.emit('interview:join', { interviewId: 'int-rtc-1' }));
        }),
        new Promise((resolve) => {
          socketB.on('interview:joined', resolve);
          socketB.on('connect', () => socketB.emit('interview:join', { interviewId: 'int-rtc-1' }));
        }),
        new Promise((resolve) => {
          outsiderSocket.on('interview:joined', resolve);
          outsiderSocket.on('connect', () => outsiderSocket.emit('interview:join', { interviewId: 'int-rtc-other' }));
        })
      ]);

      // Socket A joins call first
      const existingForA = await new Promise((resolve) => {
        socketA.once('webrtc:existing-peers', resolve);
        socketA.emit('webrtc:join-call', { displayName: 'Alice', audio: true, video: true });
      });
      expect(existingForA.peers).toEqual([]);

      // Socket B joins call -> receives A in existing-peers and A gets peer-joined
      const [existingForB, peerJoinedForA] = await Promise.all([
        new Promise((resolve) => socketB.once('webrtc:existing-peers', resolve)),
        new Promise((resolve) => socketA.once('webrtc:peer-joined', resolve)),
        Promise.resolve().then(() => socketB.emit('webrtc:join-call', { displayName: 'Bob', audio: true, video: false }))
      ]);

      expect(existingForB.peers).toHaveLength(1);
      expect(existingForB.peers[0].displayName).toBe('Alice');
      expect(peerJoinedForA.displayName).toBe('Bob');

      // Offer relay from B -> A works; outsider relay to A is blocked
      let outsiderOfferDelivered = false;
      socketA.on('webrtc:offer', (data) => {
        if (data.userId === 'rtc-user-out') outsiderOfferDelivered = true;
      });
      outsiderSocket.emit('webrtc:offer', { targetSocketId: socketA.id, sdp: { type: 'offer', sdp: 'fake-out' } });

      const offerPayload = await new Promise((resolve) => {
        socketA.once('webrtc:offer', resolve);
        socketB.emit('webrtc:offer', { targetSocketId: socketA.id, sdp: { type: 'offer', sdp: 'v=0' } });
      });
      expect(offerPayload.sdp.sdp).toBe('v=0');
      expect(offerPayload.fromSocketId).toBe(socketB.id);
      await new Promise((r) => setTimeout(r, 40));
      expect(outsiderOfferDelivered).toBe(false);

      // Media state (screen share flag) relays to peer in same room
      const mediaStatePayload = await new Promise((resolve) => {
        socketA.once('webrtc:media-state', resolve);
        socketB.emit('webrtc:media-state', { audio: true, video: true, isScreenSharing: true });
      });
      expect(mediaStatePayload.socketId).toBe(socketB.id);
      expect(mediaStatePayload.mediaState).toEqual({
        audio: true,
        video: true,
        isScreenSharing: true,
        screenSharing: true,
      });

      // Leave call emits webrtc:peer-left
      const peerLeftPayload = await new Promise((resolve) => {
        socketA.once('webrtc:peer-left', resolve);
        socketB.emit('webrtc:leave-call');
      });
      expect(peerLeftPayload.socketId).toBe(socketB.id);
    } finally {
      socketA.disconnect();
      socketB.disconnect();
      outsiderSocket.disconnect();
      await new Promise((r) => setTimeout(r, 50));
    }
  });
});