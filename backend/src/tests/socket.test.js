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
});