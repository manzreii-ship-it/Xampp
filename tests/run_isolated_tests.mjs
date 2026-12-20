import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const testDb = path.resolve('storage/data/test_smart_exam.sqlite');
for (const ext of ['', '-wal', '-shm']) {
  if (fs.existsSync(testDb + ext)) fs.unlinkSync(testDb + ext);
}
process.env.SMART_EXAM_DB_PATH = testDb;

const { initDatabase } = await import('../server/db.ts');
const { authRouter } = await import('../server/routes/auth.ts');
const { adminRouter } = await import('../server/routes/admin.ts');
const { teacherRouter } = await import('../server/routes/teacher.ts');
const { studentRouter } = await import('../server/routes/student.ts');

initDatabase();

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api/teacher', teacherRouter);
app.use('/api/student', studentRouter);
const ZIP_NAME = 'SMART-EXAM-SMK-PATRIOT-1-BEKASI.zip';
const ZIP_FILE = path.resolve('storage/exports', ZIP_NAME);

app.get('/api/package/info', (_req, res) => {
  res.json({
    available: fs.existsSync(ZIP_FILE),
    filename: ZIP_NAME,
    size: fs.existsSync(ZIP_FILE) ? fs.statSync(ZIP_FILE).size : 0,
    downloadUrl: `/download/${ZIP_NAME}`,
  });
});

app.get(`/download/${ZIP_NAME}`, (_req, res) => {
  const stat = fs.statSync(ZIP_FILE);
  res.status(200);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${ZIP_NAME}"`);
  res.setHeader('Content-Length', String(stat.size));
  fs.createReadStream(ZIP_FILE).pipe(res);
});

const server = app.listen(3999, '127.0.0.1', async () => {
  process.env.TEST_URL = 'http://127.0.0.1:3999';
  let exitCode = 0;
  try {
    const { runTests } = await import('./verify_live_system.mjs');
    await runTests();
  } catch (err) {
    console.error(err);
    exitCode = 1;
  } finally {
    server.close();
    for (const ext of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(testDb + ext)) fs.unlinkSync(testDb + ext);
      } catch {
        // ignore
      }
    }
    process.exit(exitCode);
  }
});
