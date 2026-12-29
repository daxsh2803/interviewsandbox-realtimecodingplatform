const Y = require('yjs');
const crypto = require('crypto');
const config = require('./config');
const { LANGUAGE_IDS: ALLOWED_EDITOR_LANGUAGES } = require('./config/languages');

const getLanguageRedisKey = (interviewId, problemId) =>
  `interview:${interviewId}:problem:${problemId}:language`;

const normalizeLanguage = (lang) => {
  if (typeof lang !== 'string') return 'javascript';
  const normalized = lang.trim().toLowerCase();
  return ALLOWED_EDITOR_LANGUAGES.includes(normalized) ? normalized : 'javascript';
};

const getRedisClient = () => {
  try {
    return require('./db/redis').redisClient;
  } catch (e) {
    return null;
  }
};

const getYjsSubClient = () => {
  try {
    return require('./db/redis').yjsSubClient;
  } catch (e) {
    return null;
  }
};

class DocsMap extends Map {
  constructor(manager) {
    super();
    this.manager = manager;
  }

  clear() {
    super.clear();
    if (this.manager) {
      this.manager.hydratedDocs.clear();
      this.manager.loadingDocs.clear();
      for (const timer of this.manager.pendingSnapshotTimers.values()) {
        clearTimeout(timer);
      }
      this.manager.pendingSnapshotTimers.clear();
      this.manager.lastSnapshotValues.clear();
    }
  }
}

class YjsManager {
  constructor(options = {}) {
    this.instanceId = options.instanceId || crypto.randomUUID();
    this._redisClient = options.redisClient;
    this._subClient = options.subClient;
    this.channel = options.channel || 'yjs:sync:updates';
    this.docTtlSeconds = options.docTtlSeconds || 86400; // 24 hours

    // Map of "interviewId:problemId" -> Y.Doc
    this.docs = new DocsMap(this);

    // Map of "interviewId:problemId" -> Set<socketId>
    this.docSockets = new Map();

    // Map of "interviewId:problemId" -> NodeJS.Timeout
    this.pendingCleanups = new Map();

    // Playback snapshot throttling state: Map of "interviewId:problemId" -> NodeJS.Timeout / last saved value
    this.pendingSnapshotTimers = new Map();
    this.lastSnapshotValues = new Map();
    this.snapshotIntervalMs = options.snapshotIntervalMs ?? (
      process.env.PLAYBACK_SNAPSHOT_INTERVAL_MS !== undefined
        ? Number(process.env.PLAYBACK_SNAPSHOT_INTERVAL_MS)
        : 10000
    );
    this.snapshotEnabled = options.snapshotEnabled !== false;

    // In-flight hydration deduplication: Map of "interviewId:problemId" -> Promise<Y.Doc>
    this.loadingDocs = new Map();

    // Set of docIds that have completed hydration from Redis
    this.hydratedDocs = new Set();

    this.isSubscribed = false;
    this.isClosed = false;
    this._initPubSubPromise = null;

    // If an explicit subscriber client was passed, auto-subscribe unless explicitly disabled
    if (this._subClient && typeof this._subClient.subscribe === 'function' && options.autoSubscribe !== false) {
      this.initPubSub().catch((err) => {
        if (!this.isClosed) {
          console.error(`[YjsManager ${this.instanceId}] Failed to auto-init pubsub:`, err);
        }
      });
    }
  }

  get redisClient() {
    if (this._redisClient !== undefined) return this._redisClient;
    return getRedisClient();
  }

  get subClient() {
    if (this._subClient !== undefined) return this._subClient;
    return getYjsSubClient();
  }

  _getRedisDocKey(interviewId, problemId) {
    return `yjs:updates:${interviewId}:${problemId}`;
  }

  async initPubSub() {
    if (this.isSubscribed || this.isClosed) return;
    if (this._initPubSubPromise) {
      return await this._initPubSubPromise;
    }

    const sub = this.subClient;
    if (!sub || typeof sub.subscribe !== 'function') return;

    this._initPubSubPromise = (async () => {
      try {
        if (!sub.isOpen) {
          if (typeof sub.connect === 'function') {
            try {
              await sub.connect();
            } catch (e) {
              // May already be connecting or connected
            }
          }
          if (!sub.isOpen) {
            try {
              const { connectPromise } = require('./db/redis');
              if (connectPromise) {
                await connectPromise;
              }
            } catch (e) {}
          }
        }

        if (sub.isOpen && !this.isSubscribed && !this.isClosed) {
          await sub.subscribe(this.channel, (message) => {
            this.handleRemoteMessage(message);
          });
          this.isSubscribed = true;
        }
      } catch (err) {
        if (!this.isClosed) {
          console.error(`[YjsManager ${this.instanceId}] Error initializing Pub/Sub:`, err);
        }
      } finally {
        this._initPubSubPromise = null;
      }
    })();

    return await this._initPubSubPromise;
  }

  handleRemoteMessage(message) {
    try {
      const data = typeof message === 'string' ? JSON.parse(message) : message;
      if (!data || data.senderInstanceId === this.instanceId) {
        // Ignore self-originating updates to prevent echo loops
        return;
      }

      const { interviewId, problemId, updateBase64 } = data;
      if (!interviewId || !problemId || !updateBase64) return;

      const docId = `${interviewId}:${problemId}`;

      // Only apply to documents loaded on this instance
      if (this.docs.has(docId)) {
        const doc = this.docs.get(docId);
        if (doc && !doc.isDestroyed) {
          const updateBytes = Buffer.from(updateBase64, 'base64');
          Y.applyUpdate(doc, updateBytes, 'redis-pubsub');
        }
      }
    } catch (err) {
      console.error(`[YjsManager ${this.instanceId}] handleRemoteMessage error:`, err);
    }
  }

  async publishUpdate(interviewId, problemId, update) {
    const client = this.redisClient;
    if (!client || typeof client.publish !== 'function' || !client.isReady) {
      return;
    }

    try {
      const payload = JSON.stringify({
        senderInstanceId: this.instanceId,
        interviewId,
        problemId,
        updateBase64: Buffer.from(update).toString('base64'),
        timestamp: Date.now()
      });

      await client.publish(this.channel, payload);
    } catch (err) {
      if (!this.isClosed && err.name !== 'ClientClosedError') {
        console.error(`[YjsManager ${this.instanceId}] publishUpdate error:`, err);
      }
    }
  }

  async persistUpdate(interviewId, problemId, update) {
    const client = this.redisClient;
    if (!client || typeof client.rPush !== 'function' || !client.isReady) {
      return;
    }

    try {
      const redisKey = this._getRedisDocKey(interviewId, problemId);
      const base64 = Buffer.from(update).toString('base64');

      await client.rPush(redisKey, base64);
      if (typeof client.expire === 'function' && client.isReady) {
        await client.expire(redisKey, this.docTtlSeconds);
      }
    } catch (err) {
      if (!this.isClosed && err.name !== 'ClientClosedError') {
        console.error(`[YjsManager ${this.instanceId}] persistUpdate error:`, err);
      }
    }
  }

  _bindDocUpdates(interviewId, problemId, doc) {
    doc.on('update', (update, origin) => {
      // Remote pub/sub updates and initial hydration are ignored to prevent loops and redundant writes
      if (origin === 'redis-pubsub' || origin === 'redis-hydration') {
        return;
      }

      this.publishUpdate(interviewId, problemId, update).catch((err) => {
        console.error(`[YjsManager ${this.instanceId}] publishUpdate error:`, err);
      });

      this.persistUpdate(interviewId, problemId, update).catch((err) => {
        console.error(`[YjsManager ${this.instanceId}] persistUpdate error:`, err);
      });
    });
  }

  getDoc(interviewId, problemId) {
    const docId = `${interviewId}:${problemId}`;

    if (!this.docs.has(docId)) {
      const doc = new Y.Doc();
      this._bindDocUpdates(interviewId, problemId, doc);
      this.docs.set(docId, doc);
      this.docSockets.set(docId, new Set());
    }

    return this.docs.get(docId);
  }

  async getOrHydrateDoc(interviewId, problemId) {
    const docId = `${interviewId}:${problemId}`;

    // 1. Ensure Pub/Sub subscription is active before reading from Redis
    // so no remote updates can be missed between hydration and subscription.
    await this.initPubSub();

    // 2. If doc is already in memory and hydrated, return immediately
    if (this.docs.has(docId) && this.hydratedDocs.has(docId)) {
      return this.docs.get(docId);
    }

    // 3. Deduplicate concurrent in-flight hydration requests
    if (this.loadingDocs.has(docId)) {
      return await this.loadingDocs.get(docId);
    }

    const loadPromise = (async () => {
      let doc = this.docs.get(docId);
      if (!doc) {
        doc = new Y.Doc();
        this._bindDocUpdates(interviewId, problemId, doc);
        this.docs.set(docId, doc);
        if (!this.docSockets.has(docId)) {
          this.docSockets.set(docId, new Set());
        }
      }

      if (!this.hydratedDocs.has(docId)) {
        const client = this.redisClient;
        if (!client) {
          // No Redis configured (pure in-memory mode)
          this.hydratedDocs.add(docId);
        } else {
          // If Redis client is not open yet, await connectPromise before reading
          if (!client.isOpen) {
            try {
              const { connectPromise } = require('./db/redis');
              if (connectPromise) {
                await connectPromise;
              }
            } catch (e) {}
          }

          if (client.isOpen && typeof client.lRange === 'function') {
            try {
              const redisKey = this._getRedisDocKey(interviewId, problemId);
              const deltas = await client.lRange(redisKey, 0, -1);
              if (deltas && deltas.length > 0) {
                const updates = deltas.map((d) => Buffer.from(d, 'base64'));
                const mergedUpdate = updates.length === 1 ? updates[0] : Y.mergeUpdates(updates);
                Y.applyUpdate(doc, mergedUpdate, 'redis-hydration');
              }
              // Only mark hydrated on successful Redis read
              this.hydratedDocs.add(docId);
            } catch (err) {
              console.error(`[YjsManager ${this.instanceId}] Error hydrating doc ${docId} from Redis:`, err);
              // Do NOT mark as hydratedDocs on error so subsequent requests can retry
            }
          }
        }
      }

      return doc;
    })().finally(() => {
      this.loadingDocs.delete(docId);
    });

    this.loadingDocs.set(docId, loadPromise);
    return await loadPromise;
  }

  attachSocketToDoc(interviewId, problemId, socketId) {
    const docId = `${interviewId}:${problemId}`;

    if (this.docSockets.has(docId)) {
      this.docSockets.get(docId).add(socketId);

    if (this.pendingCleanups.has(docId)) {
      clearTimeout(this.pendingCleanups.get(docId));
      this.pendingCleanups.delete(docId);
    }
  }
}

  async _resolveDocLanguage(interviewId, problemId) {
    let lang = 'javascript';
    try {
      const client = this.redisClient;
      if (client && client.isOpen && typeof client.get === 'function') {
        const cached = await client.get(getLanguageRedisKey(interviewId, problemId));
        if (cached && ALLOWED_EDITOR_LANGUAGES.includes(cached)) {
          return cached;
        }
      }
    } catch (e) {}
    try {
      const db = require('./db');
      const res = await db.query(
        'SELECT language FROM interview_problems WHERE interview_id = $1 AND problem_id = $2 LIMIT 1',
        [interviewId, problemId]
      );
      if (res?.rows?.[0]?.language) {
        lang = normalizeLanguage(res.rows[0].language);
      }
    } catch (e) {}
    return lang;
  }

  scheduleIntervalSnapshot(interviewId, problemId, doc) {
    if (
      this.isClosed ||
      !this.snapshotEnabled ||
      !Number.isFinite(this.snapshotIntervalMs) ||
      this.snapshotIntervalMs <= 0 ||
      !interviewId ||
      !problemId ||
      !doc ||
      doc.isDestroyed
    ) {
      return;
    }

    const docId = `${interviewId}:${problemId}`;
    if (this.pendingSnapshotTimers.has(docId)) {
      return;
    }

    const timer = setTimeout(async () => {
      this.pendingSnapshotTimers.delete(docId);
      if (this.isClosed || !doc || doc.isDestroyed || !this.docs.has(docId)) return;

      try {
        const code = doc.getText('sourceCode').toString();
        const language = await this._resolveDocLanguage(interviewId, problemId);
        const lastSaved = this.lastSnapshotValues.get(docId);

        if (lastSaved && lastSaved.code === code && lastSaved.language === language) {
          return;
        }

        const { captureCodeSnapshot } = require('./services/playbackSnapshotService');
        const result = await captureCodeSnapshot({
          interviewId,
          problemId,
          code,
          language,
          triggerType: 'INTERVAL',
        });

        if (result?.captured) {
          this.lastSnapshotValues.set(docId, { code, language });
        }
      } catch (err) {
        // Ignore snapshot errors in timer loop
      }
    }, this.snapshotIntervalMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.pendingSnapshotTimers.set(docId, timer);
  }

  cleanupSocketFromDocs(socketId) {
    for (const [docId, sockets] of this.docSockets.entries()) {
      if (sockets.has(socketId)) {
        sockets.delete(socketId);

        if (sockets.size === 0) {
          if (this.pendingSnapshotTimers.has(docId)) {
            clearTimeout(this.pendingSnapshotTimers.get(docId));
            this.pendingSnapshotTimers.delete(docId);
          }
          if (!this.pendingCleanups.has(docId)) {
            const ttl = process.env.YJS_DOC_CLEANUP_TTL_MS || 300000;

            const timer = setTimeout(async () => {
              const doc = this.docs.get(docId);

              if (doc) {
                try {
                  const [interviewId] = docId.split(':');
                  const db = require('./db');
                  const statusRes = await db.query(
                    'SELECT status FROM interviews WHERE id = $1',
                    [interviewId]
                  );

                  if (
                    statusRes.rows.length > 0 &&
                    (statusRes.rows[0].status === 'COMPLETED' || statusRes.rows[0].status === 'CANCELLED')
                  ) {
                    const sourceCode = doc.getText('sourceCode').toString();
                    if (sourceCode) {
                      const [, problemId] = docId.split(':');
                      let snapshotLang = 'javascript';
                      try {
                        const redisClient = this.redisClient;
                        if (redisClient && redisClient.isReady && typeof redisClient.get === 'function' && problemId) {
                          const cached = await redisClient.get(getLanguageRedisKey(interviewId, problemId));
                          if (cached && ALLOWED_EDITOR_LANGUAGES.includes(cached)) {
                            snapshotLang = cached;
                          }
                        }
                      } catch (e) {}

                      await db.query(
                        `INSERT INTO interview_snapshots (interview_id, snapshot_content, language, trigger_type)
                         VALUES ($1, $2, $3, $4)`,
                        [interviewId, sourceCode, snapshotLang, 'TERMINATION']
                      );
                    }
                  }
                } catch (err) {
                  console.error('Failed to persist snapshot during cleanup:', err);
                }

                doc.destroy();
              }

              this.docs.delete(docId);
              this.docSockets.delete(docId);
              this.pendingCleanups.delete(docId);
              this.hydratedDocs.delete(docId);
              if (this.pendingSnapshotTimers.has(docId)) {
                clearTimeout(this.pendingSnapshotTimers.get(docId));
                this.pendingSnapshotTimers.delete(docId);
              }
              this.lastSnapshotValues.delete(docId);
            }, ttl);

            this.pendingCleanups.set(docId, timer);
          }
        }
      }
    }
  }

  async checkYjsUpdateRateLimit(userId, interviewId) {
    const client = this.redisClient;
    const windowMs = config.yjsUpdateRateLimit.windowMs;
    const maxRequests = config.yjsUpdateRateLimit.max;
    const key = `ratelimit:yjs-update:${userId}:${interviewId}`;

    const currentCount = await client.incr(key);

    if (currentCount === 1) {
      await client.pExpire(key, windowMs);
    }

    return {
      allowed: currentCount <= maxRequests,
      currentCount,
      maxRequests
    };
  }

  registerYjsHandlers(socket) {
    // Lazily ensure Redis Pub/Sub subscription is active when sockets register
    this.initPubSub().catch(() => {});

    // yjs:sync-step1: Client sends their state vector so server can compute missing updates
    socket.on('yjs:sync-step1', async (payload) => {
      try {
        const { interviewId, problemId, stateVector } = payload;

        // Ensure the socket is authorized for this interview
        if (socket.data.interviewId !== interviewId) {
          return socket.emit('yjs:error', {
            message: 'Unauthorized for this interview document'
          });
        }

        if (!problemId) {
          return socket.emit('yjs:error', {
            message: 'problemId is required'
          });
        }

        // Verify that the problem is assigned to this interview and read persisted language
        const db = require('./db');
        const assignmentRes = await db.query(
          `SELECT language
           FROM interview_problems
           WHERE interview_id = $1 AND problem_id = $2
           LIMIT 1`,
          [interviewId, problemId]
        );

        if (assignmentRes.rows.length === 0) {
          return socket.emit('yjs:error', {
            message: 'Problem is not assigned to this interview'
          });
        }

        const client = this.redisClient;
        let persistedLanguage = normalizeLanguage(assignmentRes.rows[0]?.language);
        if (client && client.isOpen && typeof client.get === 'function') {
          try {
            const cachedLang = await client.get(getLanguageRedisKey(interviewId, problemId));
            if (cachedLang && ALLOWED_EDITOR_LANGUAGES.includes(cachedLang)) {
              persistedLanguage = cachedLang;
            } else if (typeof client.set === 'function') {
              await client.set(getLanguageRedisKey(interviewId, problemId), persistedLanguage, {
                EX: this.docTtlSeconds,
              });
            }
          } catch (e) {}
        }

        const lockKey = `interview:${interviewId}:editor:lock`;
        const lockState = client && typeof client.get === 'function' && client.isOpen
          ? await client.get(lockKey)
          : null;

        if (lockState === 'locked' && socket.data.role !== 'INTERVIEWER') {
          return socket.emit('yjs:error', {
            message: 'Editor is currently locked by interviewer'
          });
        }

        // Check if interview is active
        const statusRes = await db.query(
          'SELECT status FROM interviews WHERE id = $1',
          [interviewId]
        );

        if (
          statusRes.rows.length === 0 ||
          statusRes.rows[0].status === 'COMPLETED' ||
          statusRes.rows[0].status === 'CANCELLED'
        ) {
          return socket.emit('yjs:error', {
            message: 'Interview is no longer active'
          });
        }

        const doc = await this.getOrHydrateDoc(interviewId, problemId);
        this.attachSocketToDoc(interviewId, problemId, socket.id);

        // Compute updates the client is missing
        const serverStateVector = stateVector
          ? new Uint8Array(stateVector)
          : undefined;

        const update = Y.encodeStateAsUpdate(doc, serverStateVector);

        // Send missing updates + persisted language back to client
        socket.emit('yjs:sync-step2', {
          interviewId,
          problemId,
          update: Array.from(update),
          language: persistedLanguage
        });
      } catch (err) {
        console.error('yjs:sync-step1 error:', err.stack);
        socket.emit('yjs:error', {
          message: 'Internal server error during sync'
        });
      }
    });

    // yjs:update: Client sends a document update
    socket.on('yjs:update', async (payload) => {
      try {
        const { interviewId, problemId, update } = payload;

        if (socket.data.interviewId !== interviewId) {
          return socket.emit('yjs:error', {
            message: 'Unauthorized for this interview document'
          });
        }

        if (!problemId) {
          return socket.emit('yjs:error', {
            message: 'problemId is required'
          });
        }

        if (!update) {
          return socket.emit('yjs:error', {
            message: 'Update payload is required'
          });
        }

        const updateLength = update.byteLength !== undefined ? update.byteLength : update.length;
        if (updateLength === undefined || updateLength > 51200) {
          return socket.emit('yjs:error', {
            message: 'Update payload exceeds maximum allowed size (50KB) or is invalid'
          });
        }

        const userId = socket.data.userId;
        if (!userId) {
          return socket.emit('yjs:error', {
            message: 'Unauthorized for this interview document'
          });
        }

        const rateLimit = await this.checkYjsUpdateRateLimit(
          userId,
          interviewId
        );

        if (!rateLimit.allowed) {
          return socket.emit('yjs:error', {
            message: 'Too many Yjs updates. Please slow down.',
            code: 'RATE_LIMITED'
          });
        }

        const db = require('./db');
        const assignmentRes = await db.query(
          `SELECT 1
           FROM interview_problems
           WHERE interview_id = $1 AND problem_id = $2
           LIMIT 1`,
          [interviewId, problemId]
        );

        if (assignmentRes.rows.length === 0) {
          return socket.emit('yjs:error', {
            message: 'Problem is not assigned to this interview'
          });
        }

        const client = this.redisClient;
        const lockKey = `interview:${interviewId}:editor:lock`;
        const lockState = client && typeof client.get === 'function' && client.isOpen
          ? await client.get(lockKey)
          : null;

        if (lockState === 'locked' && socket.data.role !== 'INTERVIEWER') {
          return socket.emit('yjs:error', {
            message: 'Editor is currently locked by interviewer'
          });
        }

        const statusRes = await db.query(
          'SELECT status FROM interviews WHERE id = $1',
          [interviewId]
        );

        if (
          statusRes.rows.length === 0 ||
          statusRes.rows[0].status === 'COMPLETED' ||
          statusRes.rows[0].status === 'CANCELLED'
        ) {
          return socket.emit('yjs:error', {
            message: 'Interview is no longer active'
          });
        }

        const doc = await this.getOrHydrateDoc(interviewId, problemId);
        this.attachSocketToDoc(interviewId, problemId, socket.id);

        const updateArray = new Uint8Array(update);

        // Apply update to server document (will trigger _bindDocUpdates -> publishUpdate + persistUpdate)
        Y.applyUpdate(doc, updateArray);

        // Throttled playback snapshot (at most once per 10s per doc when code changed and interview is IN_PROGRESS)
        this.scheduleIntervalSnapshot(interviewId, problemId, doc);

        // Broadcast update to everyone else in the interview room
        socket.to(`interview:${interviewId}`).emit('yjs:update', {
          interviewId,
          problemId,
          update: Array.from(updateArray)
        });
      } catch (err) {
        console.error('yjs:update error:', err);
        socket.emit('yjs:error', {
          message: 'Internal server error during update'
        });
      }
    });

    // yjs:awareness: Stateless cursor/selection awareness relay with clientId tracking
    socket.on('yjs:awareness', (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const { interviewId, problemId, update, clientId } = payload;

      if (!interviewId || socket.data.interviewId !== interviewId) {
        return socket.emit('yjs:error', {
          message: 'Unauthorized for this interview document'
        });
      }

      if (!problemId || !update) return;

      const updateLength = update.byteLength !== undefined ? update.byteLength : update.length;
      if (updateLength === undefined || updateLength > 51200) return;

      if (clientId !== undefined && clientId !== null) {
        if (!socket.data.awarenessClients) {
          socket.data.awarenessClients = new Map();
        }
        const key = `${interviewId}:${problemId}`;
        if (!socket.data.awarenessClients.has(key)) {
          socket.data.awarenessClients.set(key, {
            interviewId,
            problemId,
            clientIds: new Set()
          });
        }
        socket.data.awarenessClients.get(key).clientIds.add(clientId);
      }

      socket.to(`interview:${interviewId}`).emit('yjs:awareness', {
        interviewId,
        problemId,
        update
      });
    });

    // yjs:awareness-query: Ask existing peers in the interview to re-broadcast their awareness state
    socket.on('yjs:awareness-query', (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const { interviewId, problemId } = payload;

      if (!interviewId || socket.data.interviewId !== interviewId) {
        return socket.emit('yjs:error', {
          message: 'Unauthorized for this interview document'
        });
      }

      if (!problemId) return;

      socket.to(`interview:${interviewId}`).emit('yjs:awareness-query', {
        interviewId,
        problemId
      });
    });

    // yjs:awareness-remove: Remove awareness state when a peer switches problems or unmounts
    socket.on('yjs:awareness-remove', (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const { interviewId, problemId, clientIds, clientId } = payload;

      if (!interviewId || socket.data.interviewId !== interviewId) {
        return socket.emit('yjs:error', {
          message: 'Unauthorized for this interview document'
        });
      }

      if (!problemId) return;

      const idsToRemove = Array.isArray(clientIds)
        ? clientIds
        : (clientId !== undefined && clientId !== null ? [clientId] : []);

      if (idsToRemove.length === 0) return;

      if (socket.data.awarenessClients) {
        const key = `${interviewId}:${problemId}`;
        const entry = socket.data.awarenessClients.get(key);
        if (entry) {
          for (const id of idsToRemove) {
            entry.clientIds.delete(id);
          }
          if (entry.clientIds.size === 0) {
            socket.data.awarenessClients.delete(key);
          }
        }
      }

      socket.to(`interview:${interviewId}`).emit('yjs:awareness-remove', {
        interviewId,
        problemId,
        clientIds: idsToRemove
      });
    });

    // interview:language-change: Persist and broadcast per-problem editor language
    socket.on('interview:language-change', async (payload) => {
      try {
        if (!payload || typeof payload !== 'object') return;
        const { interviewId, problemId, language } = payload;
        const normalized = typeof language === 'string' ? language.trim().toLowerCase() : '';

        if (!interviewId || socket.data.interviewId !== interviewId) {
          return socket.emit('yjs:error', {
            message: 'Unauthorized for this interview document'
          });
        }

        if (!problemId || !ALLOWED_EDITOR_LANGUAGES.includes(normalized)) {
          return;
        }

        const client = this.redisClient;
        const lockKey = `interview:${interviewId}:editor:lock`;
        const lockState = client && typeof client.get === 'function' && client.isOpen
          ? await client.get(lockKey)
          : null;

        if (lockState === 'locked' && socket.data.role !== 'INTERVIEWER') {
          return socket.emit('yjs:error', {
            message: 'Editor is currently locked by interviewer'
          });
        }

        const db = require('./db');
        const statusRes = await db.query(
          'SELECT status FROM interviews WHERE id = $1',
          [interviewId]
        );
        if (
          statusRes.rows.length === 0 ||
          statusRes.rows[0].status === 'COMPLETED' ||
          statusRes.rows[0].status === 'CANCELLED'
        ) {
          return;
        }

        await db.query(
          `UPDATE interview_problems
           SET language = $1
           WHERE interview_id = $2 AND problem_id = $3`,
          [normalized, interviewId, problemId]
        );

        if (client && client.isOpen && typeof client.set === 'function') {
          try {
            await client.set(getLanguageRedisKey(interviewId, problemId), normalized, {
              EX: this.docTtlSeconds,
            });
          } catch (e) {}
        }

        socket.to(`interview:${interviewId}`).emit('interview:language-updated', {
          interviewId,
          problemId,
          language: normalized,
          updatedBy: socket.data.userId || null,
        });

        const doc = this.docs.get(`${interviewId}:${problemId}`);
        if (doc && !doc.isDestroyed) {
          const { captureCodeSnapshot } = require('./services/playbackSnapshotService');
          await captureCodeSnapshot({
            interviewId,
            problemId,
            code: doc.getText('sourceCode').toString(),
            language: normalized,
            triggerType: 'LANGUAGE_CHANGE',
            metadata: { language: normalized },
          });
        }
      } catch (err) {
        console.error('interview:language-change error:', err);
      }
    });
  }

  cleanupAwarenessForSocket(socket) {
    const tracked = socket?.data?.awarenessClients;
    if (!tracked || tracked.size === 0) return;

    for (const entry of tracked.values()) {
      const { interviewId, problemId, clientIds } = entry;
      if (interviewId && clientIds && clientIds.size > 0) {
        socket.to(`interview:${interviewId}`).emit('yjs:awareness-remove', {
          interviewId,
          problemId,
          clientIds: Array.from(clientIds)
        });
      }
    }
    tracked.clear();
  }

  async destroy() {
    this.isClosed = true;

    for (const timer of this.pendingCleanups.values()) {
      clearTimeout(timer);
    }
    this.pendingCleanups.clear();

    for (const timer of this.pendingSnapshotTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingSnapshotTimers.clear();
    this.lastSnapshotValues.clear();

    for (const doc of this.docs.values()) {
      if (doc && !doc.isDestroyed) {
        doc.destroy();
      }
    }
    this.docs.clear();
    this.docSockets.clear();
    this.hydratedDocs.clear();
    this.loadingDocs.clear();

    const sub = this.subClient;
    if (sub && this.isSubscribed && typeof sub.unsubscribe === 'function') {
      try {
        if (sub.isOpen) {
          await sub.unsubscribe(this.channel);
        }
      } catch (err) {}
      this.isSubscribed = false;
    }
  }
}

// Default singleton instance for backward compatibility
const defaultManager = new YjsManager();

const getDoc = (interviewId, problemId) => defaultManager.getDoc(interviewId, problemId);
const getOrHydrateDoc = (interviewId, problemId) => defaultManager.getOrHydrateDoc(interviewId, problemId);
const attachSocketToDoc = (...args) => defaultManager.attachSocketToDoc(...args);
const cleanupSocketFromDocs = (...args) => defaultManager.cleanupSocketFromDocs(...args);
const checkYjsUpdateRateLimit = (...args) => defaultManager.checkYjsUpdateRateLimit(...args);
const registerYjsHandlers = (socket) => defaultManager.registerYjsHandlers(socket);
const cleanupAwarenessForSocket = (socket) => defaultManager.cleanupAwarenessForSocket(socket);
const closeYjsSync = () => defaultManager.destroy();

module.exports = {
  YjsManager,
  createYjsManager: (options) => new YjsManager(options),
  defaultManager,
  getDoc,
  getOrHydrateDoc,
  docs: defaultManager.docs,
  docSockets: defaultManager.docSockets,
  pendingCleanups: defaultManager.pendingCleanups,
  attachSocketToDoc,
  cleanupSocketFromDocs,
  checkYjsUpdateRateLimit,
  registerYjsHandlers,
  cleanupAwarenessForSocket,
  closeYjsSync,
};
