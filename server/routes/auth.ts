import { Router } from 'express';
import { db, getAllSettings, isBootstrapComplete, setSetting } from '../db.ts';
import {
  authenticateMiddleware,
  checkLoginRateLimit,
  clearFailedLogin,
  clearSessionCookie,
  createSession,
  getClientIp,
  hashPassword,
  recordFailedLogin,
  setSessionCookie,
  verifyPassword,
  writeAuditLog,
} from '../security.ts';

export const authRouter = Router();

// Public system branding & bootstrap status
authRouter.get('/status', (_req, res) => {
  const settings = getAllSettings();
  res.json({
    bootstrapComplete: isBootstrapComplete(),
    appName: settings.app_name || 'SMART EXAM',
    schoolName: settings.school_name || 'SMK PATRIOT 1 BEKASI',
    schoolAddress: settings.school_address || '',
    schoolNpsn: settings.school_npsn || '',
    logoUrl: settings.logo_url || '/assets/images/logo-sekolah.jpg',
    logoIsCustom: settings.logo_is_custom === '1',
    examRulesText: settings.exam_rules_text || '',
  });
});

// Secure one-time SUPER_ADMIN bootstrap installer
authRouter.post('/bootstrap', (req, res) => {
  if (isBootstrapComplete()) {
    res.status(403).json({ error: 'Bootstrap instalasi sudah dikunci karena Super Admin telah dibuat.' });
    return;
  }

  const { full_name, username, email, password, school_npsn, school_address } = req.body || {};
  if (!full_name || !username || !password) {
    res.status(400).json({ error: 'Nama lengkap, username, dan password wajib diisi.' });
    return;
  }
  if (String(username).trim().length < 4 || !/^[a-zA-Z0-9_.-]+$/.test(String(username).trim())) {
    res.status(400).json({ error: 'Username minimal 4 karakter (huruf, angka, titik, garis bawah, atau hubung).' });
    return;
  }
  if (String(password).length < 8) {
    res.status(400).json({ error: 'Password Super Admin wajib minimal 8 karakter.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    // Re-check inside transaction to prevent race condition
    if (isBootstrapComplete()) {
      db.exec('ROLLBACK');
      res.status(403).json({ error: 'Bootstrap instalasi sudah dikunci.' });
      return;
    }

    const roleRow = db.prepare(`SELECT id FROM roles WHERE code = 'SUPER_ADMIN'`).get() as { id: number };
    const passwordHash = hashPassword(String(password));
    const cleanUser = String(username).trim();
    const cleanEmail = email ? String(email).trim() : null;

    const inserted = db
      .prepare(`
        INSERT INTO users (role_id, username, email, password_hash, full_name, status)
        VALUES (?, ?, ?, ?, ?, 'active')
      `)
      .run(roleRow.id, cleanUser, cleanEmail, passwordHash, String(full_name).trim());

    const userId = Number(inserted.lastInsertRowid);
    setSetting('bootstrap_locked', '1');
    if (school_npsn) setSetting('school_npsn', String(school_npsn).trim());
    if (school_address) setSetting('school_address', String(school_address).trim());

    writeAuditLog({
      userId,
      username: cleanUser,
      roleCode: 'SUPER_ADMIN',
      actionType: 'BOOTSTRAP_SUPER_ADMIN',
      targetEntity: 'user',
      targetId: userId,
      details: 'Inisialisasi pertama Super Admin selesai dan endpoint bootstrap dikunci permanen.',
      ipAddress: getClientIp(req),
    });

    db.exec('COMMIT');

    const { sessionId, csrfToken } = createSession(userId, req);
    setSessionCookie(res, sessionId, 3 * 60 * 60);

    res.status(201).json({
      message: 'Super Admin berhasil dibuat dan installer telah dikunci.',
      csrfToken,
      user: {
        id: userId,
        username: cleanUser,
        email: cleanEmail,
        full_name: String(full_name).trim(),
        role: 'SUPER_ADMIN',
      },
    });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat Super Admin.' });
  }
});

// Login endpoint with rate limiting, brute-force protection, status check, and session regeneration
authRouter.post('/login', (req, res) => {
  const { identifier, password } = req.body || {};
  const cleanId = String(identifier || '').trim();
  const rawPass = String(password || '');

  if (!cleanId || !rawPass) {
    res.status(400).json({ error: 'Username/email dan password wajib diisi.' });
    return;
  }

  const ip = getClientIp(req);
  const rateKey = `${ip}:${cleanId.toLowerCase()}`;
  const rateCheck = checkLoginRateLimit(rateKey);
  if (!rateCheck.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${rateCheck.waitSeconds} detik.`,
    });
    return;
  }

  const user = db
    .prepare(`
      SELECT u.*, r.code AS role_code, t.id AS teacher_id, st.id AS student_id
      FROM users u
      JOIN roles r ON r.id = u.role_id
      LEFT JOIN teachers t ON t.user_id = u.id
      LEFT JOIN students st ON st.user_id = u.id
      WHERE LOWER(u.username) = LOWER(?) OR LOWER(COALESCE(u.email, '')) = LOWER(?)
    `)
    .get(cleanId, cleanId) as
    | {
        id: number;
        username: string;
        email: string | null;
        password_hash: string;
        full_name: string;
        status: 'active' | 'inactive';
        role_code: 'SUPER_ADMIN' | 'GURU_PENGAWAS' | 'SISWA';
        teacher_id: number | null;
        student_id: number | null;
      }
    | undefined;

  const ua = String(req.headers['user-agent'] || '').slice(0, 250);

  if (!user || !verifyPassword(rawPass, user.password_hash)) {
    recordFailedLogin(rateKey);
    db.prepare(`
      INSERT INTO login_history (user_id, username_attempted, success, ip_address, user_agent, failure_reason)
      VALUES (?, ?, 0, ?, ?, ?)
    `).run(user?.id ?? null, cleanId, ip, ua, 'Kredensial tidak valid');
    res.status(401).json({ error: 'Username/email atau password salah.' });
    return;
  }

  if (user.status !== 'active') {
    db.prepare(`
      INSERT INTO login_history (user_id, username_attempted, success, ip_address, user_agent, failure_reason)
      VALUES (?, ?, 0, ?, ?, ?)
    `).run(user.id, cleanId, ip, ua, 'Akun dinonaktifkan');
    res.status(403).json({ error: 'Akun Anda berstatus nonaktif. Silakan hubungi Super Admin.' });
    return;
  }

  clearFailedLogin(rateKey);

  // Session regeneration: issue brand new session_id & csrf_token
  const { sessionId, csrfToken } = createSession(user.id, req);
  setSessionCookie(res, sessionId, 3 * 60 * 60);

  db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(user.id);
  db.prepare(`
    INSERT INTO login_history (user_id, username_attempted, success, ip_address, user_agent)
    VALUES (?, ?, 1, ?, ?)
  `).run(user.id, cleanId, ip, ua);

  writeAuditLog({
    userId: user.id,
    username: user.username,
    roleCode: user.role_code,
    actionType: 'LOGIN',
    targetEntity: 'session',
    targetId: sessionId.slice(0, 12),
    details: `Login berhasil sebagai ${user.role_code}`,
    ipAddress: ip,
  });

  res.json({
    csrfToken,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      full_name: user.full_name,
      role: user.role_code,
      teacher_id: user.teacher_id,
      student_id: user.student_id,
    },
  });
});

// Get current session user
authRouter.get('/me', authenticateMiddleware, (req, res) => {
  const u = req.authUser!;
  let studentProfile = null;
  let teacherProfile = null;
  if (u.role === 'SISWA') {
    studentProfile = db
      .prepare(`
        SELECT s.id, s.nis, s.gender, c.name AS class_name, d.code AS department_code, d.name AS department_name, ay.name AS academic_year
        FROM students s
        JOIN classes c ON c.id = s.class_id
        JOIN departments d ON d.id = s.department_id
        JOIN academic_years ay ON ay.id = s.academic_year_id
        WHERE s.user_id = ?
      `)
      .get(u.id);
  } else if (u.role === 'GURU_PENGAWAS') {
    teacherProfile = db
      .prepare(`SELECT id, nip, phone, specialization FROM teachers WHERE user_id = ?`)
      .get(u.id);
  }

  const sessions = db
    .prepare(`
      SELECT id, substr(session_id, 1, 10) AS session_prefix, ip_address, user_agent, is_active, last_activity_at, created_at,
             CASE WHEN session_id = ? THEN 1 ELSE 0 END AS is_current
      FROM user_sessions
      WHERE user_id = ? AND is_active = 1
      ORDER BY last_activity_at DESC
    `)
    .all(u.session_id, u.id);

  res.json({
    csrfToken: u.csrf_token,
    user: {
      id: u.id,
      username: u.username,
      email: u.email,
      full_name: u.full_name,
      role: u.role,
      teacher_id: u.teacher_id,
      student_id: u.student_id,
      studentProfile,
      teacherProfile,
    },
    activeSessions: sessions,
  });
});

// Update own profile & password
authRouter.put('/profile', authenticateMiddleware, (req, res) => {
  const u = req.authUser!;
  const { full_name, email, current_password, new_password } = req.body || {};

  if (!full_name || String(full_name).trim().length < 2) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
    return;
  }

  const userRow = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(u.id) as { password_hash: string };

  if (new_password) {
    if (!current_password || !verifyPassword(String(current_password), userRow.password_hash)) {
      res.status(400).json({ error: 'Password saat ini tidak cocok.' });
      return;
    }
    if (String(new_password).length < 8) {
      res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
      return;
    }
    db.prepare(`UPDATE users SET full_name = ?, email = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      String(full_name).trim(),
      email ? String(email).trim() : null,
      hashPassword(String(new_password)),
      u.id
    );
  } else {
    db.prepare(`UPDATE users SET full_name = ?, email = ?, updated_at = datetime('now') WHERE id = ?`).run(
      String(full_name).trim(),
      email ? String(email).trim() : null,
      u.id
    );
  }

  writeAuditLog({
    userId: u.id,
    username: u.username,
    roleCode: u.role,
    actionType: 'UPDATE_PROFILE',
    targetEntity: 'user',
    targetId: u.id,
    details: new_password ? 'Memperbarui profil dan password akun' : 'Memperbarui profil akun',
    ipAddress: getClientIp(req),
  });

  res.json({ message: 'Profil berhasil diperbarui.' });
});

// Revoke an active session (own session)
authRouter.delete('/sessions/:id', authenticateMiddleware, (req, res) => {
  const u = req.authUser!;
  const sessionRowId = Number(req.params.id);
  db.prepare(`UPDATE user_sessions SET is_active = 0 WHERE id = ? AND user_id = ?`).run(sessionRowId, u.id);
  res.json({ message: 'Sesi dihentikan.' });
});

// Logout endpoint
authRouter.post('/logout', authenticateMiddleware, (req, res) => {
  const u = req.authUser!;
  db.prepare(`UPDATE user_sessions SET is_active = 0 WHERE session_id = ?`).run(u.session_id);
  writeAuditLog({
    userId: u.id,
    username: u.username,
    roleCode: u.role,
    actionType: 'LOGOUT',
    targetEntity: 'session',
    targetId: u.session_id.slice(0, 12),
    details: 'Logout pengguna',
    ipAddress: getClientIp(req),
  });
  clearSessionCookie(res);
  res.json({ message: 'Logout berhasil.' });
});
