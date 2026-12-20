<?php
declare(strict_types=1);

/**
 * SMART EXAM - SMK PATRIOT 1 BEKASI
 * PHP Static & Structural Verification Script (CLI)
 * Run: php tests/run_tests.php
 */

$baseDir = dirname(__DIR__);
$requiredFiles = [
    '.htaccess',
    'index.php',
    'login.php',
    'logout.php',
    'database/schema.sql',
    'database/seed.sql',
    'database/migrations/001_production_sync.sql',
    'database/migrations/002_production_sync.sql',
    'database/migrations/003_production_sync.sql',
    'database/migrations/004_production_sync.sql',
    'vendor/autoload.php',
    'app/config/config.example.php',
    'app/core/Database.php',
    'app/core/Migrator.php',
    'app/core/Security.php',
    'app/core/AuthMiddleware.php',
    'app/core/AuditLogger.php',
    'app/services/ExamEngineService.php',
    'app/services/BackupService.php',
    'app/services/DocumentService.php',
    'installer/index.php',
    'api/admin.php',
    'api/teacher.php',
    'api/student.php',
    'api/monitoring.php',
    'api/backup.php',
    'modules/super-admin/index.php',
    'modules/guru-pengawas/index.php',
    'modules/siswa/index.php',
    'modules/siswa/exam.php',
    'public/assets/css/app.css',
    'public/assets/images/logo-sekolah.jpg',
    'public/assets/js/app.js',
    'public/assets/js/admin-portal.js',
    'public/assets/js/teacher-portal.js',
    'public/assets/js/student-portal.js',
    'public/assets/js/exam-engine.js',
    'docs/UPGRADE_INFINITYFREE.md',
    'docs/TESTING_REPORT.md',
];

$passed = 0;
$failed = 0;

foreach ($requiredFiles as $rel) {
    $full = $baseDir . DIRECTORY_SEPARATOR . $rel;
    if (file_exists($full) && filesize($full) > 0) {
        echo "[PASS] File exists: {$rel}\n";
        $passed++;
    } else {
        echo "[FAIL] Missing or empty: {$rel}\n";
        $failed++;
    }
}

$schema = file_get_contents($baseDir . '/database/schema.sql');
$tables = [
    'users', 'roles', 'students', 'teachers', 'classes', 'departments', 'subjects',
    'academic_years', 'semesters', 'exams', 'exam_schedules', 'questions',
    'question_options', 'exam_questions', 'exam_participants', 'exam_attempts',
    'attempt_questions', 'student_answers', 'exam_results', 'security_events',
    'audit_logs', 'login_history', 'user_sessions', 'announcements',
    'system_settings', 'backups_metadata', 'login_rate_limits'
];

foreach ($tables as $t) {
    if (str_contains($schema, "CREATE TABLE IF NOT EXISTS {$t} ")) {
        echo "[PASS] Table defined in schema.sql: {$t}\n";
        $passed++;
    } else {
        echo "[FAIL] Missing table in schema.sql: {$t}\n";
        $failed++;
    }
}

$adminApi = file_get_contents($baseDir . '/api/admin.php');
if (str_contains($adminApi, 'GROUP BY s.id, s.name')) {
    echo "[PASS] ONLY_FULL_GROUP_BY compatible dashboard query\n";
    $passed++;
} else {
    echo "[FAIL] Dashboard query missing GROUP BY s.id, s.name\n";
    $failed++;
}

if (str_contains($schema, 'true_false_table') && str_contains($schema, 'table_answers_json')) {
    echo "[PASS] schema.sql includes true_false_table and table_answers_json\n";
    $passed++;
} else {
    echo "[FAIL] schema.sql missing true_false_table or table_answers_json\n";
    $failed++;
}

echo "\nSummary: {$passed} passed, {$failed} failed.\n";
exit($failed > 0 ? 1 : 0);
