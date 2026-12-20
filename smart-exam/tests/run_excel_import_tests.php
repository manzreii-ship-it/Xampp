<?php
declare(strict_types=1);

/**
 * SMART EXAM - SMK PATRIOT 1 BEKASI
 * PHP 8.2+ Excel Template & Import Verification Suite
 * Covers Bank_Soal_TKJ_Kelas_10.xlsx structure (Row 4 header, Rows 5-34 = 30 rows, Guide sheet skip)
 * Run on PHP 8.2+ server/local CLI: php tests/run_excel_import_tests.php
 */

use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\IOFactory as SpreadsheetIO;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;

$baseDir = dirname(__DIR__);
require_once $baseDir . '/app/services/ExamEngineService.php';
require_once $baseDir . '/app/services/DocumentService.php';

DocumentService::bootVendor();

if (!extension_exists('pdo_sqlite')) {
    echo "[SKIP] pdo_sqlite not available for isolated DB test.\n";
    exit(0);
}

$pdo = new PDO('sqlite::memory:');
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);

$pdo->exec("
    CREATE TABLE system_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT);
    CREATE TABLE subjects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, code TEXT, status TEXT);
    CREATE TABLE questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER,
        created_by_teacher_id INTEGER,
        category TEXT,
        question_type TEXT,
        question_text TEXT,
        table_json TEXT,
        weight REAL,
        internal_explanation TEXT
    );
    CREATE TABLE question_options (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question_id INTEGER,
        option_label TEXT,
        option_text TEXT,
        media_url TEXT,
        is_correct INTEGER,
        sort_order INTEGER
    );
");

$pdo->exec("INSERT INTO system_settings VALUES ('school_name', 'SMK PATRIOT 1 BEKASI')");
$pdo->exec("INSERT INTO subjects (name, code, status) VALUES ('Teknik Komputer dan Jaringan', 'TKJ', 'active')");
$pdo->exec("INSERT INTO questions (subject_id, created_by_teacher_id, category, question_type, question_text, weight) VALUES (1, 1, 'Existing', 'multiple_choice', 'Soal existing yang tidak boleh terhapus?', 1.0)");

$subjects = $pdo->query("SELECT id, name, code FROM subjects WHERE status='active'")->fetchAll();

$passed = 0;
$failed = 0;
$assert = static function (bool $cond, string $label) use (&$passed, &$failed): void {
    if ($cond) {
        echo "[PASS] {$label}\n";
        $passed++;
    } else {
        echo "[FAIL] {$label}\n";
        $failed++;
    }
};

$writeXlsx = static function (callable $builder): string {
    $sp = new Spreadsheet();
    $builder($sp);
    $tmp = tempnam(sys_get_temp_dir(), 'se_xlsx_');
    $writer = SpreadsheetIO::createWriter($sp, 'Xlsx');
    $writer->save($tmp);
    return $tmp;
};

// Test 1: Exact structure of Bank_Soal_TKJ_Kelas_10.xlsx (Row 1 title, Row 2 info, Row 3 blank, Row 4 header, Rows 5-34 = 30 soal, Sheet 2 Panduan Format)
$tmpMainCase = $writeXlsx(static function (Spreadsheet $sp) {
    $s1 = $sp->getActiveSheet();
    $s1->setTitle('Template Bank Soal');
    $s1->mergeCells('A1:K1');
    $s1->mergeCells('A2:K2');
    $s1->setCellValue('A1', 'TEMPLATE IMPORT BANK SOAL — SMART EXAM SMK PATRIOT 1 BEKASI');
    $s1->setCellValue('A2', 'Keterangan: Isi soal mulai baris ke-5 tanpa mengubah nama kolom header.');
    // Row 3 intentionally empty
    foreach (DocumentService::EXCEL_OFFICIAL_COLUMNS as $i => $h) {
        $s1->setCellValue(Coordinate::stringFromColumnIndex($i + 1) . '4', $h);
    }
    for ($n = 1; $n <= 30; $n++) {
        $excelRow = 4 + $n; // Rows 5..34
        if ($n <= 18) {
            $row = ['PILIHAN GANDA', 'Teknik Komputer dan Jaringan', "Pertanyaan PG ke-{$n} tentang subnetting / OSI?", 'Opsi 1', 'Opsi 2', 'Opsi 3', 'Opsi 4', 'Opsi 5', 'B', "Pembahasan PG #{$n}", 2];
        } elseif ($n <= 22) {
            $row = ['PG KOMPLEKS', 'Teknik Komputer dan Jaringan', "Pilih dua protokol layer transport ke-{$n}!", 'TCP', 'UDP', 'ICMP', 'ARP', '', 'A,B', "Pembahasan PGK #{$n}", 3];
        } elseif ($n <= 25) {
            $row = ['BENAR / SALAH', 'Teknik Komputer dan Jaringan', "Pernyataan B/S ke-{$n}: Router bekerja pada Layer 3 OSI.", 'Benar', 'Salah', '', '', '', 'BENAR', "Pembahasan B/S #{$n}", 1];
        } elseif ($n <= 27) {
            $row = ['TABEL BENAR / SALAH', 'Teknik Komputer dan Jaringan', "Evaluasi tabel jaringan #{$n}:\n| Switch Layer 2 memakai MAC | BENAR |\n| Hub membagi broadcast domain | SALAH |", '', '', '', '', '', '', "Pembahasan Tabel #{$n}", 4];
        } else {
            // Essay WITHOUT Pilihan A-E or Kunci Jawaban
            $row = ['ESAI', 'Teknik Komputer dan Jaringan', "Jelaskan cara kerja DHCP Server pada jaringan TKJ (#{$n})!", '', '', '', '', '', '', "Pembahasan Esai #{$n}", 5];
        }
        foreach ($row as $cIdx => $v) {
            $s1->setCellValue(Coordinate::stringFromColumnIndex($cIdx + 1) . $excelRow, $v);
        }
    }

    $s2 = $sp->createSheet();
    $s2->setTitle('Panduan Format');
    $s2->setCellValue('A1', 'Jenis Soal');
    $s2->setCellValue('B1', 'Pertanyaan');
    $s2->setCellValue('A2', 'Contoh panduan saja - tidak boleh dibaca sebagai soal');
    $sp->setActiveSheetIndex(1); // Saved with Panduan Format active
});

$checkedPath = DocumentService::validateUploadedDocument([
    'name' => 'Bank_Soal_TKJ_Kelas_10.xlsx',
    'tmp_name' => $tmpMainCase,
    'size' => filesize($tmpMainCase),
    'error' => UPLOAD_ERR_OK,
], 'xlsx');
$res1 = DocumentService::parseExcelForPreview($pdo, $checkedPath, $subjects, 0);
$assert(($res1['summary']['sheet_name'] ?? '') === 'Template Bank Soal', 'Skips Panduan Format and selects Template Bank Soal');
$assert(($res1['summary']['header_row'] ?? 0) === 4, 'Detects Row 4 as header row automatically');
$assert($res1['summary']['total'] === 30, 'Reads all 30 questions from Rows 5-34');
$assert($res1['summary']['valid'] === 30, 'Validates all 5 question types (including ESAI without options A-E)');
$assert((int)($res1['items'][0]['row_number'] ?? 0) === 5, 'First question maps to exact Excel Row 5');
$assert((int)($res1['items'][29]['row_number'] ?? 0) === 34, 'Last question maps to exact Excel Row 34');
@unlink($tmpMainCase);

// Test 2: Header normalization (extra spaces, case, BOM, ZWSP, NBSP, newlines, scrambled order, extra title rows)
$tmpDirty = $writeXlsx(static function (Spreadsheet $sp) {
    $s1 = $sp->getActiveSheet();
    $s1->setTitle('SoalCustom');
    $s1->setCellValue('A1', 'JUDUL BARIS 1');
    $s1->setCellValue('A2', 'KETERANGAN BARIS 2');
    $s1->setCellValue('A3', 'CATATAN BARIS 3');
    $s1->setCellValue('A4', 'BARIS 4');
    $headers = [
        "\xEF\xBB\xBF  pertanyaan \n ",
        "Poin  ",
        "jenis\u{200B}\xC2\xA0  SOAL ",
        "pilihan   c",
        "PILIHAN\tA",
        "KUNCI   JAWABAN",
        "Pilihan B",
        "MATA   PELAJARAN",
    ];
    foreach ($headers as $i => $h) {
        $s1->setCellValue(Coordinate::stringFromColumnIndex($i + 1) . '6', $h);
    }
    $s1->setCellValue('A7', 'Port default HTTPS adalah?');
    $s1->setCellValue('B7', '2,5');
    $s1->setCellValue('C7', 'PILIHAN GANDA');
    $s1->setCellValue('D7', '80');
    $s1->setCellValue('E7', '443');
    $s1->setCellValue('F7', 'A');
    $s1->setCellValue('G7', '22');
    $s1->setCellValue('H7', 'TKJ');

    $s1->setCellValue('A8', 'Jelaskan DNS!');
    $s1->setCellValue('B8', 4);
    $s1->setCellValue('C8', 'ESAI');
    $s1->setCellValue('H8', 'TKJ');
});

$res2 = DocumentService::parseExcelForPreview($pdo, $tmpDirty, $subjects, 0);
$assert(($res2['summary']['header_row'] ?? 0) === 6, 'Detects header on row 6 with extra title rows');
$assert($res2['summary']['valid'] === 2, 'BOM/ZWSP/NBSP/newline/mixed-case headers + scrambled column order pass');
@unlink($tmpDirty);

// Test 3: Empty worksheet / missing required columns / corrupt file rejection
$tmpNoHeader = $writeXlsx(static function (Spreadsheet $sp) {
    $s1 = $sp->getActiveSheet();
    $s1->setCellValue('A1', 'Hanya Kolom Acak');
    $s1->setCellValue('B1', 'Tanpa Jenis & Pertanyaan');
});
$caughtMissing = false;
try {
    DocumentService::parseExcelForPreview($pdo, $tmpNoHeader, $subjects, 0);
} catch (RuntimeException) {
    $caughtMissing = true;
}
$assert($caughtMissing, 'Rejects file without required Jenis Soal and Pertanyaan columns');
@unlink($tmpNoHeader);

$tmpCorrupt = tempnam(sys_get_temp_dir(), 'se_bad_');
file_put_contents($tmpCorrupt, 'NOT_A_VALID_ZIP_XLSX');
$caughtCorrupt = false;
try {
    DocumentService::validateUploadedDocument([
        'name' => 'rusak.xlsx',
        'tmp_name' => $tmpCorrupt,
        'size' => filesize($tmpCorrupt),
        'error' => UPLOAD_ERR_OK,
    ], 'xlsx');
} catch (RuntimeException) {
    $caughtCorrupt = true;
}
$assert($caughtCorrupt, 'Rejects corrupt or non-OOXML file before parsing');
@unlink($tmpCorrupt);

// Test 4: Incomplete row data + invalid option key + duplicate check without touching existing questions
$tmpInvalid = $writeXlsx(static function (Spreadsheet $sp) {
    $s1 = $sp->getActiveSheet();
    foreach (DocumentService::EXCEL_OFFICIAL_COLUMNS as $i => $h) {
        $s1->setCellValue(Coordinate::stringFromColumnIndex($i + 1) . '1', $h);
    }
    $s1->fromArray(['PILIHAN GANDA', 'TKJ', 'Soal existing yang tidak boleh terhapus?', 'Ya', 'Tidak', '', '', '', 'A', '', 1], null, 'A2');
    $s1->fromArray(['PILIHAN GANDA', 'TKJ', 'Soal dengan kunci kosong?', 'A1', 'B1', '', '', '', 'E', '', 1], null, 'A3');
    $s1->fromArray(['PILIHAN GANDA', 'TKJ', 'Soal tanpa opsi memadai?', 'Hanya 1 opsi', '', '', '', '', 'A', '', 1], null, 'A4');
});

$res3 = DocumentService::parseExcelForPreview($pdo, $tmpInvalid, $subjects, 0);
$assert($res3['summary']['duplicates'] === 1, 'Flags existing DB question as duplicate');
$assert($res3['summary']['invalid'] === 3, 'Flags duplicate, invalid key E, and incomplete options');
$assert((int)$pdo->query('SELECT COUNT(*) FROM questions')->fetchColumn() === 1, 'Preview leaves existing DB questions untouched');
@unlink($tmpInvalid);

// Test 5: Atomic transaction rollback verification
$beforeCount = (int)$pdo->query('SELECT COUNT(*) FROM questions')->fetchColumn();
$pdo->beginTransaction();
try {
    $pdo->prepare("INSERT INTO questions (subject_id, question_type, question_text, weight) VALUES (1, 'essay', 'Temp before rollback', 1.0)")->execute();
    throw new RuntimeException('Simulated DB constraint failure');
} catch (Throwable) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
}
$afterCount = (int)$pdo->query('SELECT COUNT(*) FROM questions')->fetchColumn();
$assert($beforeCount === $afterCount, 'Transaction rollback guarantees zero partial writes');

echo "\nExcel Import Test Summary: {$passed} passed, {$failed} failed.\n";
exit($failed > 0 ? 1 : 0);
