import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, getSetting } from './db.ts';

export type RoleCode = 'SUPER_ADMIN' | 'GURU_PENGAWAS' | 'SISWA';

export interface AuthUser {
  id: number;
  username: string;
  email: string | null;
  full_name: string;
  role: RoleCode;
  status: 'active' | 'inactive';
  session_id: string;
  csrf_token: string;
  teacher_id?: number | null;
  student_id?: number | null;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function getClientIp(req: Request): string {
  const xf = req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf.length > 0) {
    return xf.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = decodeURIComponent(part.slice(0, idx).trim());
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

export function setSessionCookie(res: Response, sessionId: string, maxAgeSeconds: number): void {
  const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.APP_URL?.startsWith('https://'));
  const parts = [
    `smart_exam_sid=${encodeURIComponent(sessionId)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.APP_URL?.startsWith('https://'));
  const parts = ['smart_exam_sid=', 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createSession(userId: number, req: Request): { sessionId: string; csrfToken: string; expiresAt: string } {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const timeoutMinutes = Math.max(15, parseInt(getSetting('session_timeout_minutes', '180'), 10) || 180);
  const expiresAt = new Date(Date.now() + timeoutMinutes * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO user_sessions (session_id, user_id, csrf_token, ip_address, user_agent, is_active, expires_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `).run(sessionId, userId, csrfToken, getClientIp(req), String(req.headers['user-agent'] || '').slice(0, 250), expiresAt);
  return { sessionId, csrfToken, expiresAt };
}

export function writeAuditLog(params: {
  userId?: number | null;
  username?: string | null;
  roleCode?: string | null;
  actionType: string;
  targetEntity?: string;
  targetId?: string | number | null;
  details?: string;
  ipAddress?: string;
}): void {
  db.prepare(`
    INSERT INTO audit_logs (user_id, username, role_code, action_type, target_entity, target_id, details, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.userId ?? null,
    params.username ?? null,
    params.roleCode ?? null,
    params.actionType,
    params.targetEntity ?? null,
    params.targetId !== undefined && params.targetId !== null ? String(params.targetId) : null,
    params.details ?? null,
    params.ipAddress ?? null
  );
}

export function computeWarningLevel(count: number): 'NORMAL' | 'PERINGATAN' | 'PERLU PERHATIAN' | 'PERLU PEMERIKSAAN PENGAWAS' {
  const t1 = parseInt(getSetting('warning_threshold_1', '1'), 10) || 1;
  const t2 = parseInt(getSetting('warning_threshold_2', '2'), 10) || 2;
  const t3 = parseInt(getSetting('warning_threshold_3', '3'), 10) || 3;
  if (count >= t3) return 'PERLU PEMERIKSAAN PENGAWAS';
  if (count >= t2) return 'PERLU PERHATIAN';
  if (count >= t1) return 'PERINGATAN';
  return 'NORMAL';
}

export function authenticateMiddleware(req: Request, res: Response, next: NextFunction): void {
  const cookies = parseCookies(req);
  const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '';
  const sessionId = cookies.smart_exam_sid || bearer;

  if (!sessionId) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login terlebih dahulu.' });
    return;
  }

  const row = db.prepare(`
    SELECT s.session_id, s.csrf_token, s.expires_at, s.is_active,
           u.id, u.username, u.email, u.full_name, u.status,
           r.code AS role_code,
           t.id AS teacher_id,
           st.id AS student_id
    FROM user_sessions s
    JOIN users u ON u.id = s.user_id
    JOIN roles r ON r.id = u.role_id
    LEFT JOIN teachers t ON t.user_id = u.id
    LEFT JOIN students st ON st.user_id = u.id
    WHERE s.session_id = ?
  `).get(sessionId) as
    | {
        session_id: string;
        csrf_token: string;
        expires_at: string;
        is_active: number;
        id: number;
        username: string;
        email: string | null;
        full_name: string;
        status: 'active' | 'inactive';
        role_code: RoleCode;
        teacher_id: number | null;
        student_id: number | null;
      }
    | undefined;

  if (!row || row.is_active !== 1) {
    res.status(401).json({ error: 'Sesi tidak valid atau telah dihentikan.' });
    return;
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`UPDATE user_sessions SET is_active = 0 WHERE session_id = ?`).run(sessionId);
    res.status(401).json({ error: 'Sesi telah berakhir. Silakan login kembali.' });
    return;
  }

  if (row.status !== 'active') {
    res.status(403).json({ error: 'Akun Anda dinonaktifkan. Hubungi Super Admin.' });
    return;
  }

  db.prepare(`UPDATE user_sessions SET last_activity_at = datetime('now') WHERE session_id = ?`).run(sessionId);

  req.authUser = {
    id: row.id,
    username: row.username,
    email: row.email,
    full_name: row.full_name,
    role: row.role_code,
    status: row.status,
    session_id: row.session_id,
    csrf_token: row.csrf_token,
    teacher_id: row.teacher_id,
    student_id: row.student_id,
  };

  // Enforce CSRF check on state-changing HTTP methods
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    const headerToken = String(req.headers['x-csrf-token'] || '');
    if (!headerToken || headerToken !== row.csrf_token) {
      res.status(403).json({ error: 'Token keamanan CSRF tidak valid. Muat ulang halaman dan coba lagi.' });
      return;
    }
  }

  next();
}

export function requireRole(...allowedRoles: RoleCode[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk tindakan ini.' });
      return;
    }
    next();
  };
}

export function checkLoginRateLimit(key: string): { allowed: boolean; waitSeconds?: number } {
  const row = db.prepare(`SELECT * FROM login_rate_limits WHERE rate_key = ?`).get(key) as
    | { rate_key: string; attempt_count: number; first_attempt_at: string; locked_until: string | null }
    | undefined;

  if (!row) return { allowed: true };

  if (row.locked_until) {
    const lockMs = new Date(row.locked_until).getTime();
    if (lockMs > Date.now()) {
      return { allowed: false, waitSeconds: Math.ceil((lockMs - Date.now()) / 1000) };
    }
    db.prepare(`DELETE FROM login_rate_limits WHERE rate_key = ?`).run(key);
    return { allowed: true };
  }

  const firstMs = new Date(row.first_attempt_at).getTime();
  if (Date.now() - firstMs > 15 * 60 * 1000) {
    db.prepare(`DELETE FROM login_rate_limits WHERE rate_key = ?`).run(key);
    return { allowed: true };
  }

  return { allowed: true };
}

export function recordFailedLogin(key: string): void {
  const row = db.prepare(`SELECT * FROM login_rate_limits WHERE rate_key = ?`).get(key) as
    | { rate_key: string; attempt_count: number; first_attempt_at: string; locked_until: string | null }
    | undefined;

  if (!row) {
    db.prepare(`INSERT INTO login_rate_limits (rate_key, attempt_count, first_attempt_at) VALUES (?, 1, ?)`).run(
      key,
      new Date().toISOString()
    );
    return;
  }

  const nextCount = row.attempt_count + 1;
  const lockedUntil = nextCount >= 5 ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;
  db.prepare(`UPDATE login_rate_limits SET attempt_count = ?, locked_until = ? WHERE rate_key = ?`).run(
    nextCount,
    lockedUntil,
    key
  );
}

export function clearFailedLogin(key: string): void {
  db.prepare(`DELETE FROM login_rate_limits WHERE rate_key = ?`).run(key);
}
