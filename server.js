require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const { connectDB } = require('./src/config/db');
const { getJwtSecret } = require('./src/middleware/auth');
const authRouter = require('./src/routes/auth');
const archiveRouter = require('./src/routes/archive');

const app = express();
const PORT = Number(process.env.PORT) || 4000;

// Validate required secrets on startup
try {
  getJwtSecret();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

app.use(express.json({ limit: '15mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({ ok: connected });
});

// API routes
app.use('/api/auth', authRouter);
app.use('/api', archiveRouter);

// Serve frontend files with no-cache on app shell assets so updates load cleanly on refresh
const publicDir = path.join(__dirname, 'public');
app.use(
  express.static(publicDir, {
    setHeaders(res, filePath) {
      if (/\.webmanifest$/i.test(filePath)) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      }
      if (/\.(html|css|js|webmanifest)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    }
  })
);

app.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(publicDir, 'index.html'));
});

// Error handler
app.use((err, _req, res, _next) => {
  console.error('Server error:', err.message);
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Uploaded content is too large. Try fewer or smaller files.' });
  }
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

async function start() {
  try {
    await connectDB(process.env.MONGODB_URI);
    app.listen(PORT, () => {
      console.log(`MemoryBox running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start MemoryBox:', err.message);
    process.exit(1);
  }
}

start();
