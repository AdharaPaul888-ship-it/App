const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const cors = require('cors');
const apiRoutes = require('./routes');

const CLIENT_DIST_DIR = path.join(__dirname, '..', '..', 'client', 'dist');
const CLIENT_INDEX_HTML = path.join(CLIENT_DIST_DIR, 'index.html');

function createApp() {
  const app = express();

  app.use(
    cors({
      origin: process.env.CLIENT_URL || true,
      credentials: true,
    })
  );
  app.use(express.json());

  app.use('/api', apiRoutes);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
  });

  if (fs.existsSync(CLIENT_INDEX_HTML)) {
    app.use(express.static(CLIENT_DIST_DIR));
    app.get(/^\/(?!api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(CLIENT_INDEX_HTML);
    });
  }

  app.use((req, res) => {
    res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
  });

  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    const status = err.status || 500;
    if (status >= 500) {
      console.error(err);
    }
    return res.status(status).json({
      error: err.message || 'Internal server error.',
      ...(err.code ? { code: err.code } : {}),
    });
  });

  return app;
}

module.exports = { createApp };
