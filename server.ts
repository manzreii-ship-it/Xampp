import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { UPLOADS_PATH, initDatabase } from './server/db.ts';
import { adminRouter } from './server/routes/admin.ts';
import { authRouter } from './server/routes/auth.ts';
import { studentRouter } from './server/routes/student.ts';
import { teacherRouter } from './server/routes/teacher.ts';

dotenv.config();
initDatabase();

const app = express();
const PORT = 3000;

app.set('trust proxy', true);
app.use(express.json({ limit: '5mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api/teacher', teacherRouter);
app.use('/api/student', studentRouter);

// Serve uploaded images safely (path-confined)
app.get('/api/uploads/:filename', (req, res) => {
  const safeFile = path.basename(req.params.filename);
  const resolved = path.resolve(UPLOADS_PATH, safeFile);
  if (!resolved.startsWith(UPLOADS_PATH + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File tidak ditemukan.' });
    return;
  }
  res.sendFile(resolved);
});

// Serve PHP/MySQL InfinityFree package info & direct binary ZIP download (no login required)
const ZIP_DIR = path.resolve(process.cwd(), 'storage', 'exports');
const ZIP_NAME = 'SMART-EXAM-SMK-PATRIOT-1-BEKASI.zip';
const ZIP_FILE = path.join(ZIP_DIR, ZIP_NAME);

function streamProjectZip(_req: express.Request, res: express.Response): void {
  if (!fs.existsSync(ZIP_FILE)) {
    res.status(404).json({ error: 'File arsip ZIP tidak ditemukan di server.' });
    return;
  }
  const stat = fs.statSync(ZIP_FILE);
  res.status(200);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${ZIP_NAME}"`);
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(ZIP_FILE).pipe(res);
}

app.get('/api/package/info', (_req, res) => {
  if (!fs.existsSync(ZIP_FILE)) {
    res.json({ available: false, filename: ZIP_NAME, size: 0, downloadUrl: `/download/${ZIP_NAME}` });
    return;
  }
  const stat = fs.statSync(ZIP_FILE);
  res.json({
    available: true,
    filename: ZIP_NAME,
    size: stat.size,
    downloadUrl: `/download/${ZIP_NAME}`,
    updatedAt: stat.mtime.toISOString(),
  });
});

app.get(`/download/${ZIP_NAME}`, streamProjectZip);
app.get('/api/package/download', streamProjectZip);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART EXAM SMK PATRIOT 1 BEKASI running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
