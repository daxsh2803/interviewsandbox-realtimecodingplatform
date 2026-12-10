const { createServer } = require('http');
const { Server } = require('socket.io');
const Client = require('socket.io-client');
const { initSocket } = require('../socket');
const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db');
const Y = require('yjs');
const { docs } = require('../yjsManager');

jest.mock('../db', () => ({
  query: jest.fn()
}));

describe('Yjs Real-Time Collaboration', () => {
  let io, client1, client2;
  let httpServer;
  let port;

  const interviewId = 'int-1';
  const problemId = 'prob-1';

  beforeAll((done) => {
    httpServer = createServer();
    io = initSocket(httpServer);

    httpServer.listen(() => {
      port = httpServer.address().port;
      done();
    });
  });

  afterAll(async () => {
  // Clear any remaining Yjs document cleanup and snapshot timers.
  const { pendingCleanups, closeYjsSync } = require('../yjsManager');

  for (const timer of pendingCleanups.values()) {
    clearTimeout(timer);
  }

  pendingCleanups.clear();

  io.close();

  await new Promise((resolve) => {
    httpServer.close(resolve);
  });

  // Give async Socket.IO disconnect handlers time to finish.
  await new Promise((resolve) => setTimeout(resolve, 100));

  await closeYjsSync();

  const { redisClient, closeRedis } = require('../db/redis');
  try {
    if (redisClient && redisClient.isOpen) {
      const keys = await redisClient.keys('yjs:updates:*');
      if (keys.length > 0) {
        await redisClient.del(keys);
      }
    }
  } catch (e) {}

  await closeRedis();
});

  beforeEach(async () => {
    jest.clearAllMocks();
    docs.clear();

    const { docSockets } = require('../yjsManager');
    if (docSockets) docSockets.clear();

    const { redisClient } = require('../db/redis');
    if (redisClient && redisClient.isOpen) {
      try {
        const keys = await redisClient.keys(`yjs:updates:${interviewId}:*`);
        const langKeys = await redisClient.keys(`interview:${interviewId}:problem:*:language`);
        const allKeys = [...keys, ...langKeys];
        if (allKeys.length > 0) {
          await redisClient.del(allKeys);
        }
      } catch (e) {}
    }

    // Default DB behavior:
    // - Any problem is treated as assigned to the interview.
    // - The participant is a candidate.
    // - The interview is in progress.
    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_problems')) {
        return Promise.resolve({ rows: [{ '?column?': 1 }] });
      }

      return Promise.resolve({
        rows: [{ role: 'CANDIDATE', status: 'IN_PROGRESS' }]
      });
    });
  });

  afterEach(async () => {
  if (client1) {
    client1.disconnect();
  }

  if (client2) {
    client2.disconnect();
  }

  // Give Socket.IO clients time to close their underlying
  // connections before the next test starts.
  await new Promise((resolve) => setTimeout(resolve, 50));

  client1 = null;
  client2 = null;
});

  const setupClient = (userId, done) => {
    const token = jwt.sign({ userId }, config.jwtSecret);

    const client = new Client(`http://localhost:${port}`, {
      extraHeaders: { Cookie: `auth_token=${token}` }
    });

    client.on('connect', () => done(client));
  };

  it('should synchronize Yjs state between two connected participants', (done) => {
    setupClient('user-1', (c1) => {
      client1 = c1;
      client1.emit('interview:join', { interviewId });

      client1.on('interview:joined', () => {
        setupClient('user-2', (c2) => {
          client2 = c2;
          client2.emit('interview:join', { interviewId });

          client2.on('interview:joined', () => {
            // Both joined. Now client1 creates a document update.
            const doc1 = new Y.Doc();
            const text1 = doc1.getText('sourceCode');
            text1.insert(0, 'Hello World');

            const update = Y.encodeStateAsUpdate(doc1);

            client2.on('yjs:update', (payload) => {
              expect(payload.interviewId).toBe(interviewId);
              expect(payload.problemId).toBe(problemId);

              const doc2 = new Y.Doc();
              Y.applyUpdate(doc2, new Uint8Array(payload.update));

              expect(doc2.getText('sourceCode').toString()).toBe('Hello World');
              done();
            });

            client1.emit('yjs:update', {
              interviewId,
              problemId,
              update: Array.from(update)
            });
          });
        });
      });
    });
  });

  it('should reject Yjs updates from unauthorized users', (done) => {
    db.query.mockReset();
    db.query.mockResolvedValueOnce({ rows: [] }); // not a participant

    setupClient('unauthorized-user', (c1) => {
      client1 = c1;
      client1.emit('interview:join', { interviewId });

      client1.on('interview:error', (payload) => {
        expect(payload.message).toBe(
          'Unauthorized: Not a participant in this interview'
        );

        // Try to sync anyway
        client1.emit('yjs:sync-step1', {
          interviewId,
          problemId,
          stateVector: []
        });
      });

      client1.on('yjs:error', (payload) => {
        expect(payload.message).toBe(
          'Unauthorized for this interview document'
        );
        done();
      });
    });
  });

  it('should correctly handle late joiner synchronization', (done) => {
    setupClient('user-1', (c1) => {
      client1 = c1;
      client1.emit('interview:join', { interviewId });

      client1.on('interview:joined', () => {
        // Create initial state
        const doc1 = new Y.Doc();
        doc1.getText('sourceCode').insert(0, 'Initial code');
        const update = Y.encodeStateAsUpdate(doc1);

        client1.emit('yjs:update', {
          interviewId,
          problemId,
          update: Array.from(update)
        });

        // Wait a bit to simulate late join
        setTimeout(() => {
          setupClient('user-late', (c2) => {
            client2 = c2;
            client2.emit('interview:join', { interviewId });

            client2.on('interview:joined', () => {
              const doc2 = new Y.Doc();
              const stateVector = Y.encodeStateVector(doc2);

              client2.emit('yjs:sync-step1', {
                interviewId,
                problemId,
                stateVector: Array.from(stateVector)
              });

              client2.on('yjs:sync-step2', (payload) => {
                expect(payload.interviewId).toBe(interviewId);
                Y.applyUpdate(doc2, new Uint8Array(payload.update));

                expect(doc2.getText('sourceCode').toString()).toBe(
                  'Initial code'
                );
                done();
              });
            });
          });
        }, 100);
      });
    });
  });

  it('should create document lazily, keep it while active, and destroy it when all sockets leave', (done) => {
    expect(docs.has(`${interviewId}:${problemId}`)).toBe(false);

    setupClient('user-1', (c1) => {
      client1 = c1;
      client1.emit('interview:join', { interviewId });

      client1.on('interview:joined', () => {
        // Trigger doc creation via sync-step1
        const emptyStateVector = Array.from(
          Y.encodeStateVector(new Y.Doc())
        );

        client1.emit('yjs:sync-step1', {
          interviewId,
          problemId,
          stateVector: emptyStateVector
        });

        setTimeout(() => {
          expect(docs.has(`${interviewId}:${problemId}`)).toBe(true);

          const doc = docs.get(`${interviewId}:${problemId}`);
          doc.getText('sourceCode').insert(0, 'test code');

          // Disconnect client to trigger cleanup
          client1.disconnect();

          setTimeout(() => {
            // Document should remain in memory due to TTL
            expect(docs.has(`${interviewId}:${problemId}`)).toBe(true);

            // Reconnect a new client to verify it attaches successfully
            setupClient('user-1-reconnect', (c2) => {
              client2 = c2;
              client2.emit('interview:join', { interviewId });

              client2.on('interview:joined', () => {
                const emptyStateVector = Array.from(
                  Y.encodeStateVector(new Y.Doc())
                );

                client2.emit('yjs:sync-step1', {
                  interviewId,
                  problemId,
                  stateVector: emptyStateVector
                });

                client2.on('yjs:sync-step2', (payload) => {
                  expect(
                    docs.has(`${interviewId}:${problemId}`)
                  ).toBe(true);

                  const newDoc = new Y.Doc();
                  Y.applyUpdate(
                    newDoc,
                    new Uint8Array(payload.update)
                  );

                  // It should have the previous code since the doc was NOT destroyed
                  expect(
                    newDoc.getText('sourceCode').toString()
                  ).toBe('test code');

                  // Clean up the timer so Jest can exit cleanly
                  const { pendingCleanups } = require('../yjsManager');

                  if (
                    pendingCleanups &&
                    pendingCleanups.has(`${interviewId}:${problemId}`)
                  ) {
                    clearTimeout(
                      pendingCleanups.get(`${interviewId}:${problemId}`)
                    );
                    pendingCleanups.delete(
                      `${interviewId}:${problemId}`
                    );
                  }

                  done();
                });
              });
            });
          }, 100);
        }, 50);
      });
    });
  });

  it('should reject Yjs updates with oversized payload', (done) => {
    setupClient('user-1', (c1) => {
      client1 = c1;
      client1.emit('interview:join', { interviewId });

      client1.on('interview:joined', () => {
        // Create an array larger than 50KB
        const largeUpdate = new Array(51201).fill(0);

        client1.on('yjs:error', (payload) => {
          expect(payload.message).toBe('Update payload exceeds maximum allowed size (50KB) or is invalid');
          done();
        });

        client1.emit('yjs:update', {
          interviewId,
          problemId,
          update: largeUpdate
        });
      });
    });
  });

  it('should isolate problems within the same interview', (done) => {
    const prob1 = 'prob-1';
    const prob2 = 'prob-2';

    setupClient('user-1', (c1) => {
      client1 = c1;
      client1.emit('interview:join', { interviewId });

      client1.on('interview:joined', () => {
        const doc1 = new Y.Doc();
        doc1.getText('sourceCode').insert(0, 'Problem 1');

        client1.emit('yjs:update', {
          interviewId,
          problemId: prob1,
          update: Array.from(Y.encodeStateAsUpdate(doc1))
        });

        const doc2 = new Y.Doc();
        doc2.getText('sourceCode').insert(0, 'Problem 2');

        client1.emit('yjs:update', {
          interviewId,
          problemId: prob2,
          update: Array.from(Y.encodeStateAsUpdate(doc2))
        });

        setTimeout(() => {
          expect(docs.has(`${interviewId}:${prob1}`)).toBe(true);
          expect(docs.has(`${interviewId}:${prob2}`)).toBe(true);

          const srvDoc1 = docs.get(`${interviewId}:${prob1}`);
          const srvDoc2 = docs.get(`${interviewId}:${prob2}`);

          expect(
            srvDoc1.getText('sourceCode').toString()
          ).toBe('Problem 1');

          expect(
            srvDoc2.getText('sourceCode').toString()
          ).toBe('Problem 2');

          done();
        }, 50);
      });
    });
  });

  it('should enforce cross-interview isolation and reject updates to other interviews', (done) => {
    setupClient('user-1', (c1) => {
      client1 = c1;
      client1.emit('interview:join', { interviewId: 'int-1' });

      client1.on('interview:joined', () => {
        // Try to update an interview the socket isn't authorized for
        const rogueDoc = new Y.Doc();
        rogueDoc.getText('sourceCode').insert(0, 'Hacked');

        client1.emit('yjs:update', {
          interviewId: 'int-2',
          problemId,
          update: Array.from(Y.encodeStateAsUpdate(rogueDoc))
        });

        client1.on('yjs:error', (payload) => {
          expect(payload.message).toBe(
            'Unauthorized for this interview document'
          );

          // Ensure int-2:prob-1 was NEVER created
          expect(docs.has(`int-2:${problemId}`)).toBe(false);

          done();
        });
      });
    });
  });

  it('should reject sync for a problem not assigned to the interview', (done) => {
    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_problems')) {
        return Promise.resolve({ rows: [] });
      }

      return Promise.resolve({
        rows: [{ role: 'CANDIDATE', status: 'IN_PROGRESS' }]
      });
    });

    setupClient('user-1', (c1) => {
      client1 = c1;

      client1.emit('interview:join', { interviewId });

      client1.on('interview:joined', () => {
        client1.on('yjs:error', (payload) => {
          expect(payload.message).toBe(
            'Problem is not assigned to this interview'
          );

          expect(
            docs.has(`${interviewId}:problem-not-assigned`)
          ).toBe(false);

          done();
        });

        client1.emit('yjs:sync-step1', {
          interviewId,
          problemId: 'problem-not-assigned',
          stateVector: []
        });
      });
    });
  });

  it('should reject updates for a problem not assigned to the interview', (done) => {
    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_problems')) {
        return Promise.resolve({ rows: [] });
      }

      return Promise.resolve({
        rows: [{ role: 'CANDIDATE', status: 'IN_PROGRESS' }]
      });
    });

    setupClient('user-1', (c1) => {
      client1 = c1;

      client1.emit('interview:join', { interviewId });

      client1.on('interview:joined', () => {
        setupClient('user-2', (c2) => {
          client2 = c2;

          client2.emit('interview:join', { interviewId });

          client2.on('interview:joined', () => {
            const unauthorizedProblem = 'problem-not-assigned';

            const rogueDoc = new Y.Doc();
            rogueDoc
              .getText('sourceCode')
              .insert(0, 'Unauthorized code');

            let broadcastReceived = false;

            client2.on('yjs:update', (payload) => {
              if (payload.problemId === unauthorizedProblem) {
                broadcastReceived = true;
              }
            });

            client1.on('yjs:error', (payload) => {
              expect(payload.message).toBe(
                'Problem is not assigned to this interview'
              );

              expect(
                docs.has(`${interviewId}:${unauthorizedProblem}`)
              ).toBe(false);

              setTimeout(() => {
                expect(broadcastReceived).toBe(false);
                done();
              }, 50);
            });

            client1.emit('yjs:update', {
              interviewId,
              problemId: unauthorizedProblem,
              update: Array.from(
                Y.encodeStateAsUpdate(rogueDoc)
              )
            });
          });
        });
      });
    });
  });

  it('should reject candidate updates when editor is locked', (done) => {
    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_problems')) {
        return Promise.resolve({ rows: [{ '?column?': 1 }] });
      }

      if (
        queryStr.includes('JOIN interviews i') ||
        queryStr.includes('role FROM interview_participants')
      ) {
        return Promise.resolve({
          rows: [{ role: 'CANDIDATE', status: 'IN_PROGRESS' }]
        });
      }

      if (queryStr.includes('status FROM interviews')) {
        return Promise.resolve({
          rows: [{ status: 'IN_PROGRESS' }]
        });
      }

      return Promise.resolve({ rows: [] });
    });

    const { redisClient } = require('../db/redis');

    redisClient
      .set(`interview:${interviewId}:editor:lock`, 'locked')
      .then(() => {
        setupClient('user-1', (c1) => {
          client1 = c1;

          client1.emit('interview:join', { interviewId });

          client1.on('interview:joined', () => {
            const doc1 = new Y.Doc();
            doc1.getText('sourceCode').insert(0, 'Code');

            client1.on('yjs:error', (payload) => {
              expect(payload.message).toBe(
                'Editor is currently locked by interviewer'
              );

              redisClient
                .del(`interview:${interviewId}:editor:lock`)
                .then(() => done());
            });

            client1.emit('yjs:update', {
              interviewId,
              problemId,
              update: Array.from(Y.encodeStateAsUpdate(doc1))
            });
          });
        });
      });
  });

  it('should reject candidate updates when interview is completed', (done) => {
    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_problems')) {
        return Promise.resolve({ rows: [{ '?column?': 1 }] });
      }

      if (
        queryStr.includes('JOIN interviews i') ||
        queryStr.includes('role FROM interview_participants')
      ) {
        return Promise.resolve({
          rows: [{ role: 'CANDIDATE', status: 'IN_PROGRESS' }]
        });
      }

      if (queryStr.includes('status FROM interviews')) {
        return Promise.resolve({
          rows: [{ status: 'COMPLETED' }]
        });
      }

      return Promise.resolve({ rows: [] });
    });

    const { redisClient } = require('../db/redis');

    redisClient
      .del(`interview:${interviewId}:editor:lock`)
      .then(() => {
        setupClient('user-1', (c1) => {
          client1 = c1;

          client1.emit('interview:join', { interviewId });

          client1.on('interview:joined', () => {
            const doc1 = new Y.Doc();

            client1.on('yjs:error', (payload) => {
              expect(payload.message).toBe(
                'Interview is no longer active'
              );

              done();
            });

            client1.emit('yjs:update', {
              interviewId,
              problemId,
              update: Array.from(Y.encodeStateAsUpdate(doc1))
            });
          });
        });
      });
  });
    it('should rate-limit excessive Yjs updates from the same user', (done) => {
    const { redisClient } = require('../db/redis');

    const rateLimitKey = `ratelimit:yjs-update:user-1:${interviewId}`;

    redisClient
      .del(rateLimitKey)
      .then(() => {
        setupClient('user-1', (c1) => {
          client1 = c1;

          client1.emit('interview:join', { interviewId });

          client1.on('interview:joined', () => {
            const doc = new Y.Doc();
            doc.getText('sourceCode').insert(0, 'Rate limit test');

            const update = Array.from(Y.encodeStateAsUpdate(doc));

            client1.once('yjs:error', async (payload) => {
              try {
                expect(payload.message).toBe(
                  'Too many Yjs updates. Please slow down.'
                );

                expect(payload.code).toBe('RATE_LIMITED');

                const rateLimitCount = await redisClient.get(
                  rateLimitKey
                );

                expect(Number(rateLimitCount)).toBeGreaterThanOrEqual(61);

                await redisClient.del(rateLimitKey);

                done();
              } catch (error) {
                done(error);
              }
            });

            for (let i = 0; i < 61; i++) {
              client1.emit('yjs:update', {
                interviewId,
                problemId,
                update
              });
            }
          });
        });
      })
      .catch(done);
  });

  describe('Yjs Awareness Relay & Ghost-Cursor Cleanup', () => {
    it('should relay yjs:awareness updates to peers in the room without echoing to sender', (done) => {
      setupClient('user-aw-1', (c1) => {
        client1 = c1;
        client1.emit('interview:join', { interviewId });

        client1.on('interview:joined', () => {
          setupClient('user-aw-2', (c2) => {
            client2 = c2;
            client2.emit('interview:join', { interviewId });

            client2.on('interview:joined', () => {
              let echoedToSender = false;
              client1.on('yjs:awareness', () => {
                echoedToSender = true;
              });

              client2.on('yjs:awareness', (payload) => {
                expect(payload).toEqual({
                  interviewId,
                  problemId,
                  update: [1, 2, 3, 4]
                });
                setTimeout(() => {
                  expect(echoedToSender).toBe(false);
                  done();
                }, 40);
              });

              client1.emit('yjs:awareness', {
                interviewId,
                problemId,
                clientId: 101,
                update: [1, 2, 3, 4]
              });
            });
          });
        });
      });
    });

    it('should reject yjs:awareness payloads for interviews the socket has not joined', (done) => {
      setupClient('user-aw-joined', (c1) => {
        client1 = c1;
        client1.emit('interview:join', { interviewId });

        client1.on('interview:joined', () => {
          setupClient('user-aw-unjoined', (c2) => {
            client2 = c2;

            let leakedToPeer = false;
            client1.on('yjs:awareness', () => {
              leakedToPeer = true;
            });

            client2.on('yjs:error', (errPayload) => {
              expect(errPayload.message).toBe('Unauthorized for this interview document');
              setTimeout(() => {
                expect(leakedToPeer).toBe(false);
                done();
              }, 40);
            });

            client2.emit('yjs:awareness', {
              interviewId,
              problemId,
              clientId: 202,
              update: [9, 8, 7]
            });
          });
        });
      });
    });

    it('should relay yjs:awareness-query to peers without echoing to sender', (done) => {
      setupClient('user-q-1', (c1) => {
        client1 = c1;
        client1.emit('interview:join', { interviewId });

        client1.on('interview:joined', () => {
          setupClient('user-q-2', (c2) => {
            client2 = c2;
            client2.emit('interview:join', { interviewId });

            client2.on('interview:joined', () => {
              let echoed = false;
              client2.on('yjs:awareness-query', () => {
                echoed = true;
              });

              client1.on('yjs:awareness-query', (payload) => {
                expect(payload).toEqual({ interviewId, problemId });
                setTimeout(() => {
                  expect(echoed).toBe(false);
                  done();
                }, 40);
              });

              client2.emit('yjs:awareness-query', { interviewId, problemId });
            });
          });
        });
      });
    });

    it('should automatically broadcast yjs:awareness-remove with tracked clientIds on disconnect', (done) => {
      setupClient('user-dc-1', (c1) => {
        client1 = c1;
        client1.emit('interview:join', { interviewId });

        client1.on('interview:joined', () => {
          setupClient('user-dc-2', (c2) => {
            client2 = c2;
            client2.emit('interview:join', { interviewId });

            client2.on('interview:joined', () => {
              client2.on('yjs:awareness-remove', (payload) => {
                expect(payload.interviewId).toBe(interviewId);
                expect(payload.problemId).toBe(problemId);
                expect(payload.clientIds).toEqual([555]);
                done();
              });

              client2.once('yjs:awareness', () => {
                client1.disconnect();
              });

              client1.emit('yjs:awareness', {
                interviewId,
                problemId,
                clientId: 555,
                update: [5, 5, 5]
              });
            });
          });
        });
      });
    });
  });

  describe('Per-Problem Language Persistence & Hydration', () => {
    it('should include persisted language in yjs:sync-step2 when hydrating a rejoining participant', (done) => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_problems')) {
          return Promise.resolve({ rows: [{ language: 'cpp' }] });
        }
        return Promise.resolve({
          rows: [{ role: 'CANDIDATE', status: 'IN_PROGRESS' }]
        });
      });

      setupClient('user-lang-rejoin', (c1) => {
        client1 = c1;
        client1.emit('interview:join', { interviewId });

        client1.on('interview:joined', () => {
          const doc1 = new Y.Doc();
          client1.on('yjs:sync-step2', (payload) => {
            expect(payload.interviewId).toBe(interviewId);
            expect(payload.problemId).toBe(problemId);
            expect(payload.language).toBe('cpp');
            done();
          });

          client1.emit('yjs:sync-step1', {
            interviewId,
            problemId,
            stateVector: Array.from(Y.encodeStateVector(doc1))
          });
        });
      });
    });

    it('should persist interview:language-change and broadcast interview:language-updated to peers', (done) => {
      setupClient('user-lang-1', (c1) => {
        client1 = c1;
        client1.emit('interview:join', { interviewId });

        client1.on('interview:joined', () => {
          setupClient('user-lang-2', (c2) => {
            client2 = c2;
            client2.emit('interview:join', { interviewId });

            client2.on('interview:joined', () => {
              client2.on('interview:language-updated', (payload) => {
                expect(payload.interviewId).toBe(interviewId);
                expect(payload.problemId).toBe(problemId);
                expect(payload.language).toBe('cpp');

                // Simulate client2 rejoining / syncing later -> gets 'cpp' from Redis
                const doc2 = new Y.Doc();
                client2.on('yjs:sync-step2', (syncPayload) => {
                  expect(syncPayload.language).toBe('cpp');
                  done();
                });
                client2.emit('yjs:sync-step1', {
                  interviewId,
                  problemId,
                  stateVector: Array.from(Y.encodeStateVector(doc2))
                });
              });

              client1.emit('interview:language-change', {
                interviewId,
                problemId,
                language: 'cpp'
              });
            });
          });
        });
      });
    });
  });
});