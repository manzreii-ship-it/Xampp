import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

// Run isolated verification against a temporary copy/test port so production data is never polluted
const BASE_URL = process.env.TEST_URL || 'http://127.0.0.1:3000';
const results = [];

function record(category, name, status, detail = '') {
  results.push({ category, name, status, detail });
  console.log(`[${status}] ${category} :: ${name}${detail ? ' — ' + detail : ''}`);
}

async function req(urlPath, { method = 'GET', body, cookie = '', csrf = '', headers = {} } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (cookie) h['Cookie'] = cookie;
  if (csrf) h['X-CSRF-Token'] = csrf;
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json, setCookie: setCookie.split(';')[0] };
}

async function run() {
  // Verify PHP package files & schema.sql integrity
  const phpRequired = [
    'smart-exam/.htaccess',
    'smart-exam/index.php',
    'smart-exam/login.php',
    'smart-exam/logout.php',
    'smart-exam/database/schema.sql',
    'smart-exam/database/seed.sql',
    'smart-exam/installer/index.php',
    'smart-exam/app/core/Database.php',
    'smart-exam/app/core/Security.php',
    'smart-exam/app/services/ExamEngineService.php',
    'smart-exam/app/services/BackupService.php',
    'smart-exam/app/services/DocumentService.php',
    'smart-exam/database/migrations/004_production_sync.sql',
    'smart-exam/vendor/autoload.php',
  ];
  const allPhpPresent = phpRequired.every((f) => fs.existsSync(f) && fs.statSync(f).size > 0);
  record('PACKAGE', 'PHP 8.2 modular files & schema.sql present', allPhpPresent ? 'PASS' : 'FAIL');

  const schemaSql = fs.readFileSync('smart-exam/database/schema.sql', 'utf8');
  const requiredTables = [
    'users', 'roles', 'students', 'teachers', 'classes', 'departments', 'subjects',
    'academic_years', 'semesters', 'exams', 'exam_schedules', 'questions',
    'question_options', 'exam_questions', 'exam_participants', 'exam_attempts',
    'attempt_questions', 'student_answers', 'exam_results', 'security_events',
    'audit_logs', 'login_history', 'user_sessions', 'announcements',
    'system_settings', 'backups_metadata',
  ];
  const missingTables = requiredTables.filter((t) => !schemaSql.includes(`CREATE TABLE IF NOT EXISTS ${t} `));
  record('DATABASE', 'All 26+ tables defined in schema.sql', missingTables.length === 0 ? 'PASS' : 'FAIL', missingTables.join(','));

  const zipName = 'SMART-EXAM-SMK-PATRIOT-1-BEKASI.zip';
  const zipPath = `storage/exports/${zipName}`;
  const zipExists = fs.existsSync(zipPath) && fs.statSync(zipPath).size > 10000;
  record('PACKAGE', `Non-empty downloadable ${zipName} archive generated`, zipExists ? 'PASS' : 'FAIL');

  const dlRes = await fetch(`${BASE_URL}/download/${zipName}`);
  const dlCt = (dlRes.headers.get('content-type') || '').toLowerCase();
  const dlCd = dlRes.headers.get('content-disposition') || '';
  const dlBuf = new Uint8Array(await dlRes.arrayBuffer());
  const isRealZip =
    dlRes.status === 200 &&
    dlCt.includes('application/zip') &&
    dlCd.includes('attachment') &&
    dlCd.includes(zipName) &&
    dlBuf.length > 10000 &&
    dlBuf[0] === 0x50 &&
    dlBuf[1] === 0x4b;
  record('PACKAGE', `Public /download/${zipName} returns binary application/zip (PK header)`, isRealZip ? 'PASS' : 'FAIL', `status=${dlRes.status} ct=${dlCt}`);

  // Verify live server endpoints
  const statusRes = await req('/api/auth/status');
  record('AUTH', 'Bootstrap status endpoint reachable', statusRes.status === 200 ? 'PASS' : 'FAIL');

  // Unauthenticated access check
  const unauthAdmin = await req('/api/admin/dashboard');
  record('SECURITY', 'Unauthenticated request blocked on admin endpoint', unauthAdmin.status === 401 ? 'PASS' : 'FAIL');

  const unauthStudent = await req('/api/student/dashboard');
  record('SECURITY', 'Unauthenticated request blocked on student endpoint', unauthStudent.status === 401 ? 'PASS' : 'FAIL');

  // Test bootstrap or login flow if not yet bootstrapped
  if (!statusRes.json.bootstrapComplete) {
    const boot = await req('/api/auth/bootstrap', {
      method: 'POST',
      body: { full_name: 'Admin Uji Patriot', username: 'superadmin_test', password: 'StrongPassword123!' },
    });
    record('AUTH', 'One-time SUPER_ADMIN bootstrap succeeds', boot.status === 201 ? 'PASS' : 'FAIL');

    const bootAgain = await req('/api/auth/bootstrap', {
      method: 'POST',
      body: { full_name: 'Attacker', username: 'attacker', password: 'Password123!' },
    });
    record('SECURITY', 'Bootstrap endpoint locked after first use', bootAgain.status === 403 ? 'PASS' : 'FAIL');

    const adminCookie = boot.setCookie;
    const adminCsrf = boot.json.csrfToken;

    // CSRF protection check
    const noCsrf = await req('/api/admin/departments', {
      method: 'POST',
      cookie: adminCookie,
      body: { code: 'RPL', name: 'Rekayasa Perangkat Lunak' },
    });
    record('SECURITY', 'CSRF protection blocks POST without X-CSRF-Token', noCsrf.status === 403 ? 'PASS' : 'FAIL');

    // Super Admin CRUD tests
    const addDept = await req('/api/admin/departments', {
      method: 'POST', cookie: adminCookie, csrf: adminCsrf,
      body: { code: 'RPL', name: 'Rekayasa Perangkat Lunak' },
    });
    record('SUPER_ADMIN', 'Create department (Jurusan)', addDept.status === 201 ? 'PASS' : 'FAIL');

    const addTeacher = await req('/api/admin/teachers', {
      method: 'POST', cookie: adminCookie, csrf: adminCsrf,
      body: { full_name: 'Budi Santoso, S.Kom', username: 'guru_budi', password: 'GuruPassword123!', nip: '19880101' },
    });
    record('SUPER_ADMIN', 'Create Guru/Pengawas', addTeacher.status === 201 ? 'PASS' : 'FAIL');

    const classesRes = await req('/api/admin/classes', { cookie: adminCookie });
    const deptsRes = await req('/api/admin/departments', { cookie: adminCookie });
    const yearsRes = await req('/api/admin/academic-years', { cookie: adminCookie });
    const clsId = classesRes.json.classes[0].id;
    const deptId = deptsRes.json.departments[0].id;
    const yearId = yearsRes.json.academicYears[0].id;

    const addStudent = await req('/api/admin/students', {
      method: 'POST', cookie: adminCookie, csrf: adminCsrf,
      body: { nis: '2026001', full_name: 'Siti Aminah', username: 'siswa_siti', password: 'SiswaPassword123!', gender: 'P', class_id: clsId, department_id: deptId, academic_year_id: yearId },
    });
    record('SUPER_ADMIN', 'Create Siswa', addStudent.status === 201 ? 'PASS' : 'FAIL');

    const addSub = await req('/api/admin/subjects', {
      method: 'POST', cookie: adminCookie, csrf: adminCsrf,
      body: { code: 'TKJ-AIJ', name: 'Administrasi Infrastruktur Jaringan', teacher_id: addTeacher.json.id, class_id: clsId, department_id: deptId },
    });
    record('SUPER_ADMIN', 'Create Mata Pelajaran', addSub.status === 201 ? 'PASS' : 'FAIL');

    const backupRes = await req('/api/admin/backups', { method: 'POST', cookie: adminCookie, csrf: adminCsrf, body: {} });
    record('DATABASE', 'Create database backup', backupRes.status === 201 ? 'PASS' : 'FAIL');

    // Wrong password & SQLi login test
    const sqliLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: "' OR '1'='1", password: "' OR '1'='1" },
    });
    record('SECURITY', 'SQL injection attempt on login rejected', sqliLogin.status === 401 ? 'PASS' : 'FAIL');

    // Teacher login & flow
    const guruLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'guru_budi', password: 'GuruPassword123!' },
    });
    record('AUTH', 'Guru/Pengawas login succeeds', guruLogin.status === 200 ? 'PASS' : 'FAIL');
    const gCookie = guruLogin.setCookie;
    const gCsrf = guruLogin.json.csrfToken;

    // Role isolation check (Guru cannot access Super Admin endpoints)
    const guruTryAdmin = await req('/api/admin/audit-logs', { cookie: gCookie });
    record('SECURITY', 'RBAC blocks Guru from Super Admin audit logs', guruTryAdmin.status === 403 ? 'PASS' : 'FAIL');

    const refs = await req('/api/teacher/references', { cookie: gCookie });
    const subjId = refs.json.subjects[0].id;

    // Create 4 question types (PG with option image & math formula, Benar/Salah, Tabel Benar/Salah, Esai)
    const q1 = await req('/api/teacher/questions', {
      method: 'POST', cookie: gCookie, csrf: gCsrf,
      body: {
        subject_id: subjId,
        question_type: 'multiple_choice',
        question_text: 'Protokol standar untuk akses terminal jarak jauh terenkripsi adalah?',
        math_formula: 'P = V \\times I',
        weight: 2,
        internal_explanation: 'SSH berjalan di port 22 dengan enkripsi.',
        options: [
          { label: 'A', text: 'SSH', media_url: '/api/uploads/sample-opt.png', is_correct: true },
          { label: 'B', text: 'Telnet', is_correct: false },
          { label: 'C', text: 'HTTP', is_correct: false },
          { label: 'D', text: 'FTP', is_correct: false },
        ],
      },
    });
    const q2 = await req('/api/teacher/questions', {
      method: 'POST', cookie: gCookie, csrf: gCsrf,
      body: {
        subject_id: subjId,
        question_type: 'true_false',
        question_text: 'Port default HTTPS adalah 443.',
        weight: 2,
        options: [
          { label: 'A', text: 'BENAR', is_correct: true },
          { label: 'B', text: 'SALAH', is_correct: false },
        ],
      },
    });
    const q3 = await req('/api/teacher/questions', {
      method: 'POST', cookie: gCookie, csrf: gCsrf,
      body: {
        subject_id: subjId,
        question_type: 'true_false_table',
        question_text: 'Tentukan kebenaran pernyataan jaringan berikut:',
        weight: 2,
        table_rows: [
          { statement: 'IPv4 menggunakan panjang 32-bit.', correct: 'BENAR' },
          { statement: 'DHCP hanya berfungsi untuk menerjemahkan nama domain.', correct: 'SALAH' },
        ],
      },
    });
    const q4 = await req('/api/teacher/questions', {
      method: 'POST', cookie: gCookie, csrf: gCsrf,
      body: {
        subject_id: subjId,
        question_type: 'essay',
        question_text: 'Jelaskan perbedaan fungsi switch dan router.',
        weight: 4,
      },
    });
    record(
      'GURU_PENGAWAS',
      'Create all 4 question types (PG+option media+math, Benar/Salah, Tabel Benar/Salah, Esai)',
      q1.status === 201 && q2.status === 201 && q3.status === 201 && q4.status === 201 ? 'PASS' : 'FAIL'
    );

    const ex = await req('/api/teacher/exams', {
      method: 'POST', cookie: gCookie, csrf: gCsrf,
      body: {
        title: 'Ujian Harian Jaringan 1',
        subject_id: subjId,
        class_id: clsId,
        duration_minutes: 30,
        question_limit: 5,
        exam_token: 'PATRIOT1',
        status: 'active',
        auto_enroll_class: true,
      },
    });
    record('GURU_PENGAWAS', 'Create exam with token & auto-enroll', ex.status === 201 ? 'PASS' : 'FAIL');
    const examId = ex.json.id;

    await req(`/api/teacher/exams/${examId}/questions`, {
      method: 'POST', cookie: gCookie, csrf: gCsrf,
      body: { question_ids: [q1.json.id, q2.json.id, q3.json.id, q4.json.id] },
    });

    // Student login & Exam Engine tests
    const sLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'siswa_siti', password: 'SiswaPassword123!' },
    });
    record('AUTH', 'Siswa login succeeds', sLogin.status === 200 ? 'PASS' : 'FAIL');
    const sCookie = sLogin.setCookie;
    const sCsrf = sLogin.json.csrfToken;

    const sTryTeacher = await req('/api/teacher/questions', { cookie: sCookie });
    record('SECURITY', 'RBAC blocks Siswa from Teacher question bank', sTryTeacher.status === 403 ? 'PASS' : 'FAIL');

    const wrongToken = await req(`/api/student/exams/${examId}/start`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { token: 'SALAH', confirmed: true },
    });
    record('SISWA', 'Invalid exam token rejected', wrongToken.status === 400 ? 'PASS' : 'FAIL');

    const startOk = await req(`/api/student/exams/${examId}/start`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { token: 'PATRIOT1', confirmed: true, device_fingerprint: 'test-agent' },
    });
    record('SISWA', 'Start exam with valid token & confirmation', startOk.status === 200 ? 'PASS' : 'FAIL');
    const attemptId = startOk.json.attempt.id;

    const attemptData = await req(`/api/student/attempts/${attemptId}`, { cookie: sCookie });
    const rawJson = JSON.stringify(attemptData.json);
    const noLeak =
      !rawJson.includes('is_correct') &&
      !rawJson.includes('"correct"') &&
      !rawJson.includes('SSH berjalan di port 22');
    record('SECURITY', 'Answer keys, table keys & internal explanation never sent to student browser', noLeak ? 'PASS' : 'FAIL');

    const qPg = attemptData.json.questions.find((x) => x.question_type === 'multiple_choice');
    const qTf = attemptData.json.questions.find((x) => x.question_type === 'true_false');
    const qTbl = attemptData.json.questions.find((x) => x.question_type === 'true_false_table');
    const qEs = attemptData.json.questions.find((x) => x.question_type === 'essay');
    const sshOpt = qPg.options.find((o) => o.option_text === 'SSH');
    const benarOpt = qTf.options.find((o) => o.option_text === 'BENAR');
    const hasOptMedia = sshOpt?.media_url === '/api/uploads/sample-opt.png' && Boolean(qPg.math_formula);

    const a1 = await req(`/api/student/attempts/${attemptId}/answer`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { question_id: qPg.question_id, selected_option_ids: [sshOpt.id], is_flagged: false },
    });
    const a2 = await req(`/api/student/attempts/${attemptId}/answer`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { question_id: qTf.question_id, selected_option_ids: [benarOpt.id], is_flagged: false },
    });
    const a3 = await req(`/api/student/attempts/${attemptId}/answer`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { question_id: qTbl.question_id, table_answers: { '0': 'BENAR', '1': 'SALAH' }, is_flagged: false },
    });
    const a4 = await req(`/api/student/attempts/${attemptId}/answer`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { question_id: qEs.question_id, essay_text: 'Switch bekerja di layer 2 MAC, router di layer 3 IP.', is_flagged: false },
    });
    record(
      'SISWA',
      'Autosave persists PG (+option media/math), Benar/Salah, Tabel Benar/Salah & Esai',
      hasOptMedia && a1.json.saved && a2.json.saved && a3.json.saved && a4.json.saved ? 'PASS' : 'FAIL'
    );

    // Refresh recovery check across all 4 types
    const reloadAttempt = await req(`/api/student/attempts/${attemptId}`, { cookie: sCookie });
    const recPg = reloadAttempt.json.questions.find((x) => x.question_type === 'multiple_choice')?.saved_answer?.selected_option_ids?.includes(sshOpt.id);
    const recTbl = reloadAttempt.json.questions.find((x) => x.question_type === 'true_false_table')?.saved_answer?.table_answers;
    const recEs = reloadAttempt.json.questions.find((x) => x.question_type === 'essay')?.saved_answer?.essay_text;
    record(
      'SISWA',
      'Session recovery preserves PG, Tabel Benar/Salah, and Esai answers on refresh',
      Boolean(recPg) && recTbl?.['0'] === 'BENAR' && recTbl?.['1'] === 'SALAH' && Boolean(recEs) ? 'PASS' : 'FAIL'
    );

    // Security event & network separation check
    const netEv = await req(`/api/student/attempts/${attemptId}/security-event`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { event_type: 'NETWORK_OFFLINE', category: 'network', details: 'Putus sebentar' },
    });
    const secEv = await req(`/api/student/attempts/${attemptId}/security-event`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { event_type: 'TAB_SWITCH_OR_HIDDEN', category: 'security', details: 'Pindah tab' },
    });
    record('SECURITY', 'Network event does not inflate cheating warnings; browser event increments warning', netEv.json.warning_count === 0 && secEv.json.warning_count === 1 ? 'PASS' : 'FAIL');

    // Monitoring polling check (answered_questions must count all 4 types including true_false_table)
    const mon = await req(`/api/teacher/monitoring/${examId}`, { cookie: gCookie });
    record(
      'GURU_PENGAWAS',
      'Real-time AJAX monitoring counts all 4 answered types accurately',
      mon.status === 200 && mon.json.participants.length === 1 && mon.json.participants[0].answered_questions === 4 ? 'PASS' : 'FAIL'
    );

    // Submit & double-submit check (objective + table = 6/10 -> 60, pending_essay)
    const sub1 = await req(`/api/student/attempts/${attemptId}/submit`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { auto: false },
    });
    const sub2 = await req(`/api/student/attempts/${attemptId}/submit`, {
      method: 'POST', cookie: sCookie, csrf: sCsrf,
      body: { auto: false },
    });
    record(
      'SISWA',
      'Exam submission grades PG + Benar/Salah + Tabel Benar/Salah (60/100) & prevents double scoring',
      sub1.json.result.finalScore === 60 && sub2.json.result.finalScore === 60 && sub1.json.result.gradingStatus === 'pending_essay' ? 'PASS' : 'FAIL'
    );

    // Manual essay grading + score recalculation
    const gradeRes = await req(`/api/teacher/results/attempt/${attemptId}/grade`, {
      method: 'POST', cookie: gCookie, csrf: gCsrf,
      body: { grades: [{ question_id: qEs.question_id, score_awarded: 4, grading_note: 'Jawaban tepat dan lengkap' }] },
    });
    record('GURU_PENGAWAS', 'Manual essay grading & score recalculation succeeds', gradeRes.status === 200 ? 'PASS' : 'FAIL');

    // Student cannot see unpublished results
    const resBeforePub = await req('/api/student/results', { cookie: sCookie });
    record('SECURITY', 'Unpublished results hidden from student', resBeforePub.json.results.length === 0 ? 'PASS' : 'FAIL');

    // Publish results
    await req(`/api/teacher/exams/${examId}/publish-results`, {
      method: 'POST', cookie: gCookie, csrf: gCsrf,
      body: { publish: true },
    });
    const resAfterPub = await req('/api/student/results', { cookie: sCookie });
    record(
      'SISWA',
      'Published result visible to owning student only with recalculated final score (100)',
      resAfterPub.json.results.length === 1 && resAfterPub.json.results[0].final_score === 100 && resAfterPub.json.results[0].grading_status === 'graded' ? 'PASS' : 'FAIL'
    );

    // Logout session invalidation for Guru & Siswa
    const gOut = await req('/api/auth/logout', { method: 'POST', cookie: gCookie, csrf: gCsrf });
    const gAfter = await req('/api/auth/me', { cookie: gCookie });
    const sOut = await req('/api/auth/logout', { method: 'POST', cookie: sCookie, csrf: sCsrf });
    const sAfter = await req('/api/auth/me', { cookie: sCookie });
    record(
      'AUTH',
      'Logout revokes Guru & Siswa sessions on server',
      gOut.status === 200 && gAfter.status === 401 && sOut.status === 200 && sAfter.status === 401 ? 'PASS' : 'FAIL'
    );
  } else {
    record('AUTH', 'Live interactive bootstrap tests', 'SKIPPED', 'Database already bootstrapped before test run');
  }
}

export async function runTests() {
  await run();
  const failed = results.filter((r) => r.status === 'FAIL');
  console.log(`\nTotal: ${results.length}, Passed: ${results.filter((r) => r.status === 'PASS').length}, Failed: ${failed.length}`);
  if (failed.length > 0) {
    throw new Error(`${failed.length} tests failed`);
  }
  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runTests().catch((err) => {
    console.error('Test runner error:', err);
    process.exit(1);
  });
}
