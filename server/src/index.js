import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import {
  CLIENT_DIST,
  PORT,
  SQL_CONFIG,
  UPLOADS_DIR,
} from './config.js';
import { cleanupOrphanAttachments, getPool, initDb } from './db.js';
import { startRetentionJob } from './jobs/retention.js';
import authRoutes from './routes/auth.js';
import taskRoutes from './routes/tasks.js';
import uploadRoutes from './routes/uploads.js';
import { requireAuth } from './auth.js';

const app = express();

app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Uploaded images and recordings are served straight from the uploads folder.
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    maxAge: '7d',
    fallthrough: false,
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // .webm maps to video/webm by default; Flowboard only stores audio.
      if (filePath.toLowerCase().endsWith('.webm')) {
        res.setHeader('Content-Type', 'audio/webm');
      }
    },
  })
);

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    database: {
      provider: 'sqlserver',
      name: SQL_CONFIG.database,
      server: `${SQL_CONFIG.server}:${SQL_CONFIG.port}`,
    },
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/tasks', requireAuth, taskRoutes);
app.use('/api/uploads', requireAuth, uploadRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint not found.' });
});

// In production the API also serves the built React app.
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/.*/, (req, res) => {
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res
      .status(400)
      .json({ error: 'That file is too large. Maximum size is 25 MB.' });
  }

  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);

  res
    .status(status)
    .json({ error: err.message || 'Something went wrong.' });
});

// ---------------------------------------------------------------------------
// Start up: connect to SQL Server, create the schema and seed the admin user.
// ---------------------------------------------------------------------------

try {
  await initDb();
  console.log(
    `[db] Connected to SQL Server database "${SQL_CONFIG.database}" at ${SQL_CONFIG.server}:${SQL_CONFIG.port}`
  );
} catch (error) {
  console.error('\n[db] SQL Server connection failed.');
  console.error(`     Server:   ${SQL_CONFIG.server}:${SQL_CONFIG.port}`);
  console.error(`     Database: ${SQL_CONFIG.database}`);
  console.error(`     Login:    ${SQL_CONFIG.user}`);
  console.error(`     Reason:   ${error.message}\n`);
  process.exit(1);
}

try {
  await cleanupOrphanAttachments();
} catch (error) {
  console.error('[db] Orphan upload cleanup skipped:', error.message);
}

startRetentionJob();

const server = app.listen(PORT, () => {
  console.log(`\n  Flowboard is running at http://localhost:${PORT}`);
  console.log(
    `  Database: SQL Server "${SQL_CONFIG.database}" on ${SQL_CONFIG.server}:${SQL_CONFIG.port}\n`
  );
});

async function shutdown() {
  server.close(async () => {
    try {
      const pool = await getPool();
      await pool.close();
    } catch {
      /* pool never opened */
    }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
