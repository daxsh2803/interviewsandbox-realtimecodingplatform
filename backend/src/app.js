const express = require('express');
const fs = require('fs');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const routes = require('./routes');
const { notFoundHandler, globalErrorHandler } = require('./middleware/errorHandler');
const path = require('path');
const config = require('./config');

const app = express();
app.set('trust proxy', config.trustProxy);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'", "ws:", "wss:"],
      workerSrc: ["'self'", "blob:"],
      fontSrc: ["'self'", "data:"],
    },
  },
  hsts: config.nodeEnv === 'production',
}));

app.use(cors({
  origin: config.frontendOrigins,
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Judge0-Callback-Secret'],
}));
// P1 #1 Fix: Route-specific larger JSON body limit for Judge0 webhooks
app.use('/api/executions/judge0/callback', express.json({ limit: config.judge0.webhookPayloadLimit }));

app.use(express.json());
app.use(cookieParser());

// API routes
app.use('/api', routes);

// Serve frontend in production when bundled locally, otherwise expose API root metadata
const frontendDist = path.join(__dirname, '../../frontend/dist');
const frontendIndex = path.join(frontendDist, 'index.html');
const hasFrontendBuild = config.nodeEnv === 'production' && fs.existsSync(frontendIndex);

if (hasFrontendBuild) {
  app.use(express.static(frontendDist));

  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/api') ||
      req.path.startsWith('/assets/') ||
      path.extname(req.path) ||
      !req.accepts('html')
    ) {
      return next();
    }

    res.sendFile(frontendIndex);
  });
} else {
  app.get('/', (req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'interviewsandbox-api',
      health: '/api/health',
    });
  });
}

// Error handling
app.use(notFoundHandler);
app.use(globalErrorHandler);

module.exports = app;
