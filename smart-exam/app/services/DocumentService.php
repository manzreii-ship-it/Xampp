<?php
declare(strict_types=1);

use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\IOFactory as SpreadsheetIO;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Worksheet\Drawing;
use PhpOffice\PhpWord\IOFactory as WordIO;
use PhpOffice\PhpWord\PhpWord;
use PhpOffice\PhpWord\Shared\Converter;
use PhpOffice\PhpWord\SimpleType\Jc;

class DocumentService
{
    private const MAX_DOC_BYTES = 5242880; // 5 MB

    /**
     * Single source of truth for official Excel template columns & importer mapping.
     */
    public const EXCEL_OFFICIAL_COLUMNS = [
        'Jenis Soal',
        'Mata Pelajaran',
        'Pertanyaan',
        'Pilihan A',
        'Pilihan B',
        'Pilihan C',
        'Pilihan D',
        'Pilihan E',
        'Kunci Jawaban',
        'Pembahasan',
        'Poin',
    ];

    private const EXCEL_FIELD_ALIASES = [
        'jenis_soal'     => ['jenis_soal', 'jenis_pertanyaan', 'question_type', 'tipe_soal', 'tipe_pertanyaan', 'jenis'],
        'mata_pelajaran' => ['mata_pelajaran', 'nama_mata_pelajaran', 'subject_name', 'subject', 'mapel'],
        'pertanyaan'     => ['pertanyaan', 'pertanyaan_soal', 'isi_pertanyaan', 'teks_pertanyaan', 'butir_soal', 'question_text', 'isi_soal', 'soal'],
        'pilihan_a'      => ['pilihan_a', 'opsi_a', 'jawaban_a', 'option_a', 'a'],
        'pilihan_b'      => ['pilihan_b', 'opsi_b', 'jawaban_b', 'option_b', 'b'],
        'pilihan_c'      => ['pilihan_c', 'opsi_c', 'jawaban_c', 'option_c', 'c'],
        'pilihan_d'      => ['pilihan_d', 'opsi_d', 'jawaban_d', 'option_d', 'd'],
        'pilihan_e'      => ['pilihan_e', 'opsi_e', 'jawaban_e', 'option_e', 'e'],
        'kunci_jawaban'  => ['kunci_jawaban', 'kunci', 'jawaban_benar', 'correct_answer', 'correct', 'jawaban'],
        'pembahasan'     => ['pembahasan', 'internal_explanation', 'penjelasan', 'keterangan'],
        'poin'           => ['poin', 'bobot', 'bobot_nilai', 'weight', 'skor', 'nilai'],
    ];

    public static function cleanExcelCellText(mixed $value): string
    {
        if ($value === null) {
            return '';
        }
        if ($value instanceof \PhpOffice\PhpSpreadsheet\RichText\RichText) {
            $str = $value->getPlainText();
        } elseif (is_bool($value)) {
            $str = $value ? 'TRUE' : 'FALSE';
        } else {
            $str = (string)$value;
        }
        // Strip UTF-8 / UTF-16 BOM and invisible Unicode format characters (ZWSP, ZWNJ, ZWJ, BOM, soft hyphen)
        $str = preg_replace('/^\xEF\xBB\xBF/s', '', $str) ?? $str;
        $cleaned = @preg_replace('/[\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}\x{FEFF}\x{00AD}\p{Cf}]/u', '', $str);
        if ($cleaned !== null) {
            $str = $cleaned;
        }
        // Replace non-breaking & Unicode spaces with regular ASCII space while preserving newlines
        $str = str_replace(["\xC2\xA0", "\r\n", "\r"], [' ', "\n", "\n"], $str);
        $unicodeSp = @preg_replace('/\p{Zs}/u', ' ', $str);
        if ($unicodeSp !== null) {
            $str = $unicodeSp;
        }
        return trim($str);
    }

    public static function normalizeExcelHeaderCell(mixed $value): string
    {
        $str = self::cleanExcelCellText($value);
        if ($str === '') {
            return '';
        }
        // Collapse line breaks, tabs, and multiple spaces into single spaces
        $str = preg_replace('/[\r\n\t]+/', ' ', $str) ?? $str;
        $str = preg_replace('/\s+/u', ' ', $str) ?? $str;
        $str = trim($str);
        $str = function_exists('mb_strtolower') ? mb_strtolower($str, 'UTF-8') : strtolower($str);
        $str = rtrim($str, "*: \t");
        $norm = preg_replace('/[^a-z0-9]+/', '_', $str) ?? '';
        return trim($norm, '_');
    }

    public static function bootVendor(): void
    {
        $autoload = __DIR__ . '/../../vendor/autoload.php';
        if (!is_file($autoload)) {
            throw new RuntimeException('Library PhpSpreadsheet dan PHPWord (vendor/autoload.php) tidak ditemukan di server.');
        }
        require_once $autoload;
    }

    public static function resolveLogoPath(PDO $pdo): ?string
    {
        $rel = ExamEngineService::getSetting($pdo, 'logo_url', 'public/assets/images/logo-sekolah.jpg');
        $clean = ltrim($rel, '/');
        $candidates = [
            realpath(__DIR__ . '/../../' . $clean),
            realpath(__DIR__ . '/../../public/assets/images/logo-sekolah.jpg'),
        ];
        foreach ($candidates as $path) {
            if ($path && is_file($path) && @getimagesize($path) !== false) {
                return $path;
            }
        }
        return null;
    }

    /**
     * Validate uploaded .xlsx or .docx file safely (extension, size, MIME, ZIP OOXML structure, anti-macro/script).
     */
    public static function validateUploadedDocument(array $file, string $expectedExt): string
    {
        if (empty($file['tmp_name']) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new RuntimeException('File dokumen tidak valid atau gagal diunggah.');
        }
        $size = (int)($file['size'] ?? 0);
        if ($size <= 0 || $size > self::MAX_DOC_BYTES) {
            throw new RuntimeException('Ukuran file maksimal adalah 5 MB.');
        }
        $origName = (string)($file['name'] ?? '');
        $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
        if ($ext !== $expectedExt) {
            throw new RuntimeException("Format file wajib .{$expectedExt}. File yang diunggah berformat .{$ext}.");
        }

        $tmp = (string)$file['tmp_name'];
        $allowedMimes = $expectedExt === 'xlsx'
            ? [
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'application/zip',
                'application/x-zip-compressed',
                'application/octet-stream',
            ]
            : [
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'application/zip',
                'application/x-zip-compressed',
                'application/octet-stream',
            ];

        if (class_exists('finfo')) {
            $finfo = new finfo(FILEINFO_MIME_TYPE);
            $mime = $finfo->file($tmp);
            if (!is_string($mime) || !in_array($mime, $allowedMimes, true)) {
                throw new RuntimeException("MIME type file ({$mime}) tidak sesuai dengan dokumen .{$expectedExt} yang aman.");
            }
        }

        if (!class_exists('ZipArchive')) {
            throw new RuntimeException('Ekstensi PHP ZipArchive diperlukan untuk membaca/menulis dokumen .' . $expectedExt);
        }

        $zip = new ZipArchive();
        if ($zip->open($tmp) !== true) {
            throw new RuntimeException("Dokumen .{$expectedExt} rusak atau bukan arsip OOXML yang valid.");
        }

        $hasContentTypes = $zip->locateName('[Content_Types].xml') !== false;
        $hasEntryMarker = $expectedExt === 'xlsx'
            ? ($zip->locateName('xl/workbook.xml') !== false)
            : ($zip->locateName('word/document.xml') !== false);

        if (!$hasContentTypes || !$hasEntryMarker) {
            $zip->close();
            throw new RuntimeException("Struktur internal dokumen .{$expectedExt} tidak valid.");
        }

        // Security check: reject embedded macros or script payloads inside archive
        $totalUncompressed = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $stat = $zip->statIndex($i);
            if (!$stat) {
                continue;
            }
            $entryName = strtolower((string)($stat['name'] ?? ''));
            $totalUncompressed += (int)($stat['size'] ?? 0);
            if ($totalUncompressed > 30 * 1024 * 1024 || (int)($stat['size'] ?? 0) > 15 * 1024 * 1024) {
                $zip->close();
                throw new RuntimeException('Dokumen melebihi batas ukuran isi aman.');
            }
            if (preg_match('/(vbaproject\.bin|\.php|\.phtml|\.phar|\.exe|\.bat|\.sh)$/', $entryName)) {
                $zip->close();
                throw new RuntimeException('Dokumen ditolak karena mengandung komponen macro atau file berisiko.');
            }
        }
        $zip->close();
        return $tmp;
    }

    public static function normalizeQuestionType(string $raw): ?string
    {
        $clean = strtoupper(trim($raw));
        $clean = preg_replace('/[\s\/\-]+/', '_', $clean) ?? $clean;
        return match ($clean) {
            'PILIHAN_GANDA', 'MULTIPLE_CHOICE', 'PG' => 'multiple_choice',
            'PG_KOMPLEKS', 'PILIHAN_GANDA_KOMPLEKS', 'COMPLEX_MULTIPLE_CHOICE' => 'complex_multiple_choice',
            'BENAR_SALAH', 'BENAR_/_SALAH', 'TRUE_FALSE', 'BS' => 'true_false',
            'TABEL_BENAR_SALAH', 'TABEL_BENAR_/_SALAH', 'TRUE_FALSE_TABLE', 'TABEL_BS' => 'true_false_table',
            'ESAI', 'ESSAY', 'URAIAN' => 'essay',
            default => null,
        };
    }

    public static function questionTypeDisplay(string $type): string
    {
        return match ($type) {
            'multiple_choice' => 'PILIHAN GANDA',
            'complex_multiple_choice' => 'PG KOMPLEKS',
            'true_false' => 'BENAR / SALAH',
            'true_false_table' => 'TABEL BENAR / SALAH',
            'essay' => 'ESAI',
            default => strtoupper($type),
        };
    }

    public static function normalizeTextFingerprint(string $type, string $text, array $tableRows = []): string
    {
        $base = mb_strtolower(preg_replace('/\s+/u', ' ', trim($text)) ?? trim($text), 'UTF-8');
        if ($type === 'true_false_table' && !empty($tableRows)) {
            $stmts = array_map(
                static fn($r) => mb_strtolower(preg_replace('/\s+/u', ' ', trim((string)($r['statement'] ?? ''))) ?? '', 'UTF-8'),
                $tableRows
            );
            $base .= '||' . implode('|', $stmts);
        }
        return sha1($type . '::' . $base);
    }

    public static function existingQuestionFingerprints(PDO $pdo, int $subjectId = 0): array
    {
        $sql = 'SELECT subject_id, question_type, question_text, table_json FROM questions';
        $params = [];
        if ($subjectId > 0) {
            $sql .= ' WHERE subject_id = ?';
            $params[] = $subjectId;
        }
        $st = $pdo->prepare($sql);
        $st->execute($params);
        $map = [];
        foreach ($st->fetchAll() as $row) {
            $tbl = [];
            if ($row['question_type'] === 'true_false_table' && !empty($row['table_json'])) {
                $dec = json_decode((string)$row['table_json'], true);
                if (is_array($dec)) {
                    $tbl = $dec;
                }
            }
            $fp = self::normalizeTextFingerprint((string)$row['question_type'], (string)$row['question_text'], $tbl);
            $map[(int)$row['subject_id']][$fp] = true;
        }
        return $map;
    }

    /**
     * Validate a normalized question payload before returning preview or inserting into DB.
     */
    public static function validateNormalizedQuestion(array $item, array &$existingFpMap, array &$batchFpMap): array
    {
        $errors = [];
        $subjectId = (int)($item['subject_id'] ?? 0);
        if ($subjectId <= 0) {
            $subjRaw = trim((string)($item['subject_name'] ?? ''));
            $errors[] = $subjRaw !== ''
                ? 'Mata pelajaran "' . $subjRaw . '" tidak ditemukan pada daftar mapel aktif.'
                : 'Mata pelajaran kosong dan mapel default belum dipilih.';
        }

        $qType = self::normalizeQuestionType((string)($item['question_type'] ?? ''));
        if ($qType === null) {
            $errors[] = 'Jenis soal "' . ($item['question_type_raw'] ?? $item['question_type'] ?? '') . '" tidak dikenali.';
            $qType = 'multiple_choice';
        }
        $item['question_type'] = $qType;

        $qText = self::cleanExcelCellText($item['question_text'] ?? '');
        $item['question_text'] = $qText;
        if ($qText === '') {
            $errors[] = 'Teks pertanyaan tidak boleh kosong.';
        }

        $weight = (float)($item['weight'] ?? 1.0);
        if ($weight <= 0) {
            $errors[] = 'Poin/bobot harus lebih besar dari 0.';
            $weight = 1.0;
        }
        $item['weight'] = $weight;

        $options = is_array($item['options'] ?? null) ? $item['options'] : [];
        $tableRows = is_array($item['table_rows'] ?? null) ? $item['table_rows'] : [];
        $invalidKeyTokens = is_array($item['invalid_key_tokens'] ?? null) ? $item['invalid_key_tokens'] : [];

        if ($qType === 'multiple_choice' || $qType === 'complex_multiple_choice') {
            $cleanOpts = [];
            $hasCorrect = false;
            $correctCount = 0;
            foreach ($options as $o) {
                $lbl = strtoupper(trim((string)($o['label'] ?? '')));
                $txt = self::cleanExcelCellText($o['text'] ?? '');
                if ($txt === '' || !in_array($lbl, ['A', 'B', 'C', 'D', 'E'], true)) {
                    continue;
                }
                $isCor = !empty($o['is_correct']);
                if ($isCor) {
                    $hasCorrect = true;
                    $correctCount++;
                }
                $cleanOpts[] = ['label' => $lbl, 'text' => $txt, 'is_correct' => $isCor];
            }
            if (count($cleanOpts) < 2) {
                $errors[] = 'Minimal 2 pilihan jawaban (A–E) wajib diisi.';
            }
            if (!empty($invalidKeyTokens)) {
                $errors[] = 'Kunci jawaban mengandung opsi tidak tersedia/kosong: ' . implode(', ', $invalidKeyTokens) . '.';
            } elseif (!$hasCorrect) {
                $errors[] = 'Kunci jawaban wajib diisi dan harus sesuai pilihan A–E yang terisi.';
            }
            if ($qType === 'multiple_choice' && $correctCount > 1) {
                $errors[] = 'Pilihan Ganda biasa hanya boleh memiliki 1 kunci jawaban.';
            }
            $item['options'] = $cleanOpts;
            $item['table_rows'] = [];
        } elseif ($qType === 'true_false') {
            $corCount = 0;
            $cleanOpts = [];
            foreach ($options as $o) {
                $isCor = !empty($o['is_correct']);
                if ($isCor) {
                    $corCount++;
                }
                $cleanOpts[] = [
                    'label' => strtoupper((string)($o['label'] ?? 'A')),
                    'text' => trim((string)($o['text'] ?? '')) ?: 'Benar',
                    'is_correct' => $isCor,
                ];
            }
            if (count($cleanOpts) !== 2) {
                $errors[] = 'Soal Benar/Salah wajib memiliki tepat 2 opsi (BENAR dan SALAH).';
            }
            if ($corCount !== 1) {
                $errors[] = 'Kunci jawaban Benar/Salah harus tepat BENAR atau SALAH.';
            }
            $item['options'] = $cleanOpts;
            $item['table_rows'] = [];
        } elseif ($qType === 'true_false_table') {
            $cleanRows = [];
            foreach ($tableRows as $idx => $r) {
                $st = trim((string)($r['statement'] ?? ''));
                $ans = strtoupper(trim((string)($r['correct'] ?? '')));
                if ($ans === 'B' || $ans === 'TRUE' || $ans === 'T') {
                    $ans = 'BENAR';
                } elseif ($ans === 'S' || $ans === 'FALSE' || $ans === 'F') {
                    $ans = 'SALAH';
                }
                if ($st === '') {
                    $errors[] = 'Baris pernyataan ke-' . ($idx + 1) . ' pada Tabel Benar/Salah kosong.';
                    continue;
                }
                if (!in_array($ans, ['BENAR', 'SALAH'], true)) {
                    $errors[] = 'Jawaban baris ke-' . ($idx + 1) . ' wajib BENAR atau SALAH.';
                    continue;
                }
                $cleanRows[] = ['statement' => $st, 'correct' => $ans];
            }
            if (empty($cleanRows)) {
                $errors[] = 'Tabel Benar/Salah wajib memiliki minimal 1 baris pernyataan lengkap dengan kunci BENAR/SALAH.';
            }
            $item['table_rows'] = $cleanRows;
            $item['options'] = [];
        } else {
            // essay
            $item['options'] = [];
            $item['table_rows'] = [];
        }

        $isDup = false;
        if ($subjectId > 0 && $qText !== '') {
            $fp = self::normalizeTextFingerprint($qType, $qText, $item['table_rows']);
            if (!empty($existingFpMap[$subjectId][$fp])) {
                $isDup = true;
                $errors[] = 'Duplikasi: soal yang sama persis sudah tersimpan di Bank Soal.';
            } elseif (!empty($batchFpMap[$subjectId][$fp])) {
                $isDup = true;
                $errors[] = 'Duplikasi: soal muncul lebih dari sekali di dalam dokumen ini.';
            } else {
                $batchFpMap[$subjectId][$fp] = true;
            }
        }

        $item['is_duplicate'] = $isDup;
        $item['valid'] = empty($errors);
        $item['errors'] = $errors;
        return $item;
    }

    // ==================== EXCEL (.xlsx) TEMPLATE, IMPORT, EXPORT via PhpSpreadsheet ====================

    public static function streamExcelTemplate(PDO $pdo, array $subjects): void
    {
        self::bootVendor();
        $schoolName = ExamEngineService::getSetting($pdo, 'school_name', 'SMK PATRIOT 1 BEKASI');
        $logoPath = self::resolveLogoPath($pdo);
        $defaultSubjectName = !empty($subjects) ? (string)$subjects[0]['name'] : 'Administrasi Infrastruktur Jaringan';

        $spreadsheet = new Spreadsheet();
        $sheet = $spreadsheet->getActiveSheet();
        $sheet->setTitle('Template Bank Soal');

        // Put official column headers directly on Row 1 (A1:K1) using the single canonical schema
        foreach (self::EXCEL_OFFICIAL_COLUMNS as $idx => $h) {
            $col = Coordinate::stringFromColumnIndex($idx + 1);
            $sheet->setCellValue($col . '1', $h);
        }
        $sheet->getStyle('A1:K1')->applyFromArray([
            'font' => ['bold' => true, 'color' => ['rgb' => 'FFFFFF'], 'size' => 11],
            'fill' => ['fillType' => Fill::FILL_SOLID, 'startColor' => ['rgb' => '0F2D6B']],
            'alignment' => ['horizontal' => Alignment::HORIZONTAL_CENTER, 'vertical' => Alignment::VERTICAL_CENTER, 'wrapText' => true],
            'borders' => ['allBorders' => ['borderStyle' => Border::BORDER_THIN, 'color' => ['rgb' => 'CBD5E1']]],
        ]);
        $sheet->getRowDimension(1)->setRowHeight(28);

        $samples = [
            [
                'PILIHAN GANDA', $defaultSubjectName,
                'Perintah CMD untuk memeriksa konektivitas jaringan ke alamat IP tujuan adalah?',
                'ipconfig', 'ping', 'format', 'mkdir', 'cls', 'B',
                'Perintah ping mengirimkan paket ICMP Echo Request.', 2,
            ],
            [
                'PG KOMPLEKS', $defaultSubjectName,
                'Pilih dua protokol routing dinamis pada jaringan komputer!',
                'OSPF', 'RIP', 'ARP', 'ICMP', '', 'A,B',
                'OSPF dan RIP adalah protokol routing dinamis.', 3,
            ],
            [
                'ESAI', $defaultSubjectName,
                'Jelaskan fungsi utama server DHCP dalam jaringan komputer sekolah!',
                '', '', '', '', '', '',
                'Memberikan konfigurasi IP Address secara otomatis kepada perangkat klien.', 5,
            ],
            [
                'BENAR / SALAH', $defaultSubjectName,
                'IP Address berfungsi sebagai identitas unik perangkat di dalam jaringan.',
                'Benar', 'Salah', '', '', '', 'BENAR',
                'Setiap host pada jaringan TCP/IP diidentifikasi dengan IP Address.', 1,
            ],
            [
                'TABEL BENAR / SALAH', $defaultSubjectName,
                "Tentukan Benar atau Salah untuk setiap pernyataan perangkat jaringan berikut:\n| Router menghubungkan dua jaringan berbeda | BENAR |\n| Switch layer 2 meneruskan frame hanya berdasarkan IP | SALAH |",
                '', '', '', '', '', '',
                'Router bekerja pada Layer 3 (IP), Switch Layer 2 bekerja berdasarkan MAC Address.', 4,
            ],
        ];

        $rowNum = 2;
        foreach ($samples as $s) {
            foreach ($s as $idx => $val) {
                $col = Coordinate::stringFromColumnIndex($idx + 1);
                $sheet->setCellValue($col . $rowNum, $val);
            }
            $sheet->getStyle("A{$rowNum}:K{$rowNum}")->getAlignment()->setWrapText(true)->setVertical(Alignment::VERTICAL_TOP);
            $sheet->getStyle("A{$rowNum}:K{$rowNum}")->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB('E2E8F0');
            $rowNum++;
        }

        $widths = ['A' => 22, 'B' => 30, 'C' => 46, 'D' => 20, 'E' => 20, 'F' => 20, 'G' => 20, 'H' => 20, 'I' => 16, 'J' => 34, 'K' => 10];
        foreach ($widths as $col => $w) {
            $sheet->getColumnDimension($col)->setWidth($w);
        }
        $sheet->freezePane('A2');

        // Sheet 2: School Branding + Format Guide & Active Subject Names
        $guide = $spreadsheet->createSheet();
        $guide->setTitle('Panduan Format');
        $guide->mergeCells('B1:E1');
        $guide->mergeCells('B2:E2');
        $guide->setCellValue('B1', 'PANDUAN PENGISIAN TEMPLATE BANK SOAL — SMART EXAM');
        $guide->setCellValue('B2', $schoolName);
        $guide->getStyle('B1')->getFont()->setBold(true)->setSize(13)->getColor()->setRGB('0F2D6B');
        $guide->getStyle('B2')->getFont()->setBold(true)->setSize(11)->getColor()->setRGB('334155');
        $guide->getRowDimension(1)->setRowHeight(24);
        $guide->getRowDimension(2)->setRowHeight(20);

        if ($logoPath !== null) {
            try {
                $info = @getimagesize($logoPath);
                $drawing = new Drawing();
                $drawing->setName('Logo Sekolah');
                $drawing->setPath($logoPath);
                $drawing->setCoordinates('A1');
                $drawing->setOffsetX(6);
                $drawing->setOffsetY(2);
                $drawing->setHeight(42);
                if ($info && !empty($info[0]) && !empty($info[1])) {
                    $drawing->setWidth((int)round(42 * ($info[0] / $info[1])));
                }
                $drawing->setWorksheet($guide);
            } catch (Throwable) {
                // Keep template valid even if GD is unavailable on hosting
            }
        }

        $lines = [
            ['1. Kolom Resmi (Sheet 1)', implode(', ', self::EXCEL_OFFICIAL_COLUMNS)],
            ['2. Jenis Soal valid', 'PILIHAN GANDA, PG KOMPLEKS, ESAI, BENAR / SALAH, TABEL BENAR / SALAH'],
            ['3. Pilihan A–E (PG / PG Kompleks)', 'Isi minimal 2 opsi (A–E). Untuk ESAI dan TABEL BENAR / SALAH kolom Pilihan A–E boleh dikosongkan.'],
            ['4. Kunci Jawaban PG / PG Kompleks', 'Huruf A, B, C, D, atau E (untuk PG KOMPLEKS pisahkan koma, contoh: A,B)'],
            ['5. Kunci Benar/Salah', 'Isi BENAR atau SALAH (boleh juga A/B)'],
            ['6. Format TABEL BENAR / SALAH', 'Tulis judul pertanyaan di kolom Pertanyaan lalu baris tabel format: | Pernyataan | BENAR | dan | Pernyataan 2 | SALAH | (atau tulis pernyataan pada Pilihan A-E dengan format: Pernyataan => BENAR)'],
            ['7. Mata Pelajaran Aktif', implode(', ', array_map(static fn($s) => $s['name'], $subjects)) ?: $defaultSubjectName],
        ];
        $r = 4;
        foreach ($lines as $ln) {
            $guide->setCellValue('A' . $r, $ln[0]);
            $guide->setCellValue('B' . $r, $ln[1]);
            $guide->getStyle('A' . $r)->getFont()->setBold(true);
            $guide->getStyle('B' . $r)->getAlignment()->setWrapText(true);
            $r++;
        }
        $guide->getColumnDimension('A')->setWidth(32);
        $guide->getColumnDimension('B')->setWidth(92);
        $spreadsheet->setActiveSheetIndex(0);

        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="template-bank-soal-smart-exam.xlsx"');
        header('Cache-Control: max-age=0, no-store');
        $writer = SpreadsheetIO::createWriter($spreadsheet, 'Xlsx');
        $writer->save('php://output');
        exit;
    }

    private static function isGuideWorksheetTitle(string $title): bool
    {
        $norm = self::normalizeExcelHeaderCell($title);
        if ($norm === '') {
            return false;
        }
        foreach (['panduan_format', 'panduan', 'petunjuk', 'instruksi', 'format_guide', 'guide', 'cara_pengisian'] as $kw) {
            if ($norm === $kw || str_starts_with($norm, $kw . '_') || str_contains($norm, 'panduan_')) {
                return true;
            }
        }
        return false;
    }

    private static function isPreferredQuestionWorksheetTitle(string $title): bool
    {
        $norm = self::normalizeExcelHeaderCell($title);
        return str_contains($norm, 'bank_soal') || str_contains($norm, 'template') || str_contains($norm, 'soal');
    }

    /**
     * Resolve normalized header token to canonical field key using exact alias match or safe prefix match.
     */
    private static function matchExcelFieldKey(string $norm): ?string
    {
        if ($norm === '') {
            return null;
        }
        foreach (self::EXCEL_FIELD_ALIASES as $canonical => $aliases) {
            if (in_array($norm, $aliases, true)) {
                return $canonical;
            }
        }
        // Handle headers with extra descriptive notes such as "jenis_soal_wajib" or "kunci_jawaban_a_e"
        foreach (self::EXCEL_FIELD_ALIASES as $canonical => $aliases) {
            foreach ($aliases as $alias) {
                if (strlen($alias) >= 4 && str_starts_with($norm, $alias . '_')) {
                    return $canonical;
                }
            }
        }
        return null;
    }

    /**
     * Locate header row and build canonical column index map on a 2D sheet matrix.
     */
    private static function detectExcelHeaderRow(array $rows): ?array
    {
        if (empty($rows)) {
            return null;
        }
        $keys = array_keys($rows);
        sort($keys);
        $scanned = 0;
        foreach ($keys as $idx) {
            if (!is_int($idx) || $idx < 0) {
                continue;
            }
            if ($scanned >= 50) {
                break;
            }
            $scanned++;
            $row = $rows[$idx];
            if (!is_array($row)) {
                continue;
            }
            $colMap = [];
            $rawHeaders = [];
            foreach ($row as $cIdx => $cellVal) {
                $cleanText = self::cleanExcelCellText($cellVal);
                if ($cleanText !== '') {
                    $rawHeaders[] = $cleanText;
                }
                $norm = self::normalizeExcelHeaderCell($cellVal);
                $field = self::matchExcelFieldKey($norm);
                if ($field !== null && !isset($colMap[$field])) {
                    $colMap[$field] = (int)$cIdx;
                }
            }
            if (isset($colMap['jenis_soal'], $colMap['pertanyaan'])) {
                return [
                    'header_idx' => $idx,
                    'col_map' => $colMap,
                    'raw_headers' => $rawHeaders,
                ];
            }
        }
        return null;
    }

    /**
     * Safe server-side diagnostics for Excel import (no SQL, credentials, tokens, or filesystem secrets).
     */
    private static function logExcelDiagnostic(array $diag): void
    {
        $logDir = __DIR__ . '/../../storage/logs';
        $payload = [
            'ts' => date('Y-m-d H:i:s'),
            'status' => $diag['status'] ?? 'info',
            'reader_mode' => $diag['reader_mode'] ?? 'unknown',
            'sheet_count' => (int)($diag['sheet_count'] ?? 0),
            'sheets_read' => $diag['sheets_read'] ?? [],
            'skipped_guide_sheets' => $diag['skipped_guide_sheets'] ?? [],
            'chosen_sheet' => $diag['chosen_sheet'] ?? null,
            'header_row' => $diag['header_row'] ?? null,
            'columns_read' => $diag['columns_read'] ?? [],
            'data_rows' => (int)($diag['data_rows'] ?? 0),
            'valid_count' => (int)($diag['valid_count'] ?? 0),
            'invalid_count' => (int)($diag['invalid_count'] ?? 0),
            'duplicate_count' => (int)($diag['duplicate_count'] ?? 0),
            'row_failures' => array_slice($diag['row_failures'] ?? [], 0, 50),
            'note' => $diag['note'] ?? null,
        ];
        $line = '[excel_import] ' . json_encode($payload, JSON_UNESCAPED_UNICODE) . "\n";
        @error_log(trim($line));
        if (!is_dir($logDir)) {
            @mkdir($logDir, 0755, true);
        }
        if (is_dir($logDir) && is_writable($logDir)) {
            @file_put_contents($logDir . '/excel_import.log', $line, FILE_APPEND);
        }
    }

    /**
     * Namespace-safe DOM/SimpleXML fallback reader across all OOXML worksheets, preserving exact 1-based Excel row numbers.
     */
    private static function readXlsxSheetsFallbackXml(string $tmpPath): array
    {
        $zip = new ZipArchive();
        if ($zip->open($tmpPath) !== true) {
            return [];
        }

        $loadDom = static function (string $xmlText): ?DOMXPath {
            if ($xmlText === '' || !class_exists('DOMDocument')) {
                return null;
            }
            $prev = libxml_use_internal_errors(true);
            $dom = new DOMDocument();
            $ok = @$dom->loadXML($xmlText, LIBXML_NONET | LIBXML_NOCDATA);
            libxml_clear_errors();
            libxml_use_internal_errors($prev);
            return $ok ? new DOMXPath($dom) : null;
        };

        // 1. Parse sharedStrings.xml cleanly regardless of XML namespace prefix
        $sharedStrings = [];
        $ssXml = $zip->getFromName('xl/sharedStrings.xml');
        if ($ssXml !== false) {
            if (($xp = $loadDom($ssXml)) !== null) {
                $siNodes = $xp->query('//*[local-name()="si"]');
                if ($siNodes) {
                    foreach ($siNodes as $si) {
                        $tNodes = $xp->query('.//*[local-name()="t"]', $si);
                        $txt = '';
                        if ($tNodes) {
                            foreach ($tNodes as $tNode) {
                                $txt .= $tNode->textContent;
                            }
                        }
                        $sharedStrings[] = $txt;
                    }
                }
            } else {
                $xml = @simplexml_load_string($ssXml);
                if ($xml && isset($xml->si)) {
                    foreach ($xml->si as $si) {
                        if (isset($si->t)) {
                            $sharedStrings[] = (string)$si->t;
                        } elseif (isset($si->r)) {
                            $txt = '';
                            foreach ($si->r as $run) {
                                $txt .= (string)$run->t;
                            }
                            $sharedStrings[] = $txt;
                        } else {
                            $sharedStrings[] = '';
                        }
                    }
                }
            }
        }

        // 2. Map worksheet titles & file targets from workbook.xml + workbook.xml.rels
        $relsMap = [];
        $wbRelsXml = $zip->getFromName('xl/_rels/workbook.xml.rels');
        if ($wbRelsXml !== false && ($xp = $loadDom($wbRelsXml)) !== null) {
            $relNodes = $xp->query('//*[local-name()="Relationship"]');
            if ($relNodes) {
                foreach ($relNodes as $rn) {
                    /** @var DOMElement $rn */
                    $id = $rn->getAttribute('Id');
                    $target = ltrim(str_replace('\\', '/', $rn->getAttribute('Target')), '/');
                    if ($target !== '' && !str_starts_with($target, 'xl/')) {
                        $target = 'xl/' . $target;
                    }
                    if ($id !== '' && $target !== '') {
                        $relsMap[$id] = $target;
                    }
                }
            }
        }

        $orderedEntries = [];
        $activeTab = 0;
        $wbXml = $zip->getFromName('xl/workbook.xml');
        if ($wbXml !== false && ($xp = $loadDom($wbXml)) !== null) {
            $wbView = $xp->query('//*[local-name()="workbookView"]');
            if ($wbView && $wbView->length > 0) {
                /** @var DOMElement $wv */
                $wv = $wbView->item(0);
                if ($wv->hasAttribute('activeTab')) {
                    $activeTab = (int)$wv->getAttribute('activeTab');
                }
            }
            $sheetNodes = $xp->query('//*[local-name()="sheet"]');
            if ($sheetNodes) {
                foreach ($sheetNodes as $idx => $sn) {
                    /** @var DOMElement $sn */
                    $title = $sn->getAttribute('name') ?: ('Sheet' . ($idx + 1));
                    $rid = $sn->getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
                    if ($rid === '') {
                        $rid = $sn->getAttribute('r:id');
                    }
                    $target = $relsMap[$rid] ?? ('xl/worksheets/sheet' . ($idx + 1) . '.xml');
                    $orderedEntries[] = [
                        'title' => $title,
                        'target' => $target,
                        'is_active' => ($idx === $activeTab),
                    ];
                }
            }
        }

        if (empty($orderedEntries)) {
            $sheetFiles = [];
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = (string)$zip->getNameIndex($i);
                if (preg_match('#^xl/worksheets/sheet(\d+)\.xml$#i', $name, $m)) {
                    $sheetFiles[(int)$m[1]] = $name;
                }
            }
            ksort($sheetFiles);
            foreach ($sheetFiles as $num => $entryName) {
                $orderedEntries[] = [
                    'title' => "Sheet{$num}",
                    'target' => $entryName,
                    'is_active' => ($num === 1),
                ];
            }
        }

        $colLetterToIndex = static function (string $cellRef): int {
            if ($cellRef === '' || !preg_match('/^([A-Z]+)/', strtoupper($cellRef), $cm)) {
                return -1;
            }
            $letters = $cm[1];
            $cNum = 0;
            for ($li = 0; $li < strlen($letters); $li++) {
                $cNum = $cNum * 26 + (ord($letters[$li]) - 64);
            }
            return max(0, $cNum - 1);
        };

        $sheets = [];
        foreach ($orderedEntries as $entry) {
            $sheetXml = $zip->getFromName($entry['target']);
            if ($sheetXml === false) {
                continue;
            }
            $rows = [];
            if (($xp = $loadDom($sheetXml)) !== null) {
                $rowNodes = $xp->query('//*[local-name()="sheetData"]/*[local-name()="row"]');
                if ($rowNodes) {
                    $seqRow = 0;
                    foreach ($rowNodes as $rNode) {
                        /** @var DOMElement $rNode */
                        $seqRow++;
                        $rAttr = (int)$rNode->getAttribute('r');
                        $excelRow = $rAttr > 0 ? $rAttr : $seqRow;
                        $vals = [];
                        $cNodes = $xp->query('./*[local-name()="c"]', $rNode);
                        if ($cNodes) {
                            foreach ($cNodes as $cNode) {
                                /** @var DOMElement $cNode */
                                $cIdx = $colLetterToIndex($cNode->getAttribute('r'));
                                if ($cIdx < 0) {
                                    $cIdx = count($vals);
                                }
                                $type = $cNode->getAttribute('t');
                                $val = '';
                                if ($type === 's') {
                                    $vList = $xp->query('./*[local-name()="v"]', $cNode);
                                    $sIdx = ($vList && $vList->length > 0) ? (int)$vList->item(0)->textContent : -1;
                                    $val = $sharedStrings[$sIdx] ?? '';
                                } elseif ($type === 'inlineStr') {
                                    $tNodes = $xp->query('./*[local-name()="is"]//*[local-name()="t"]', $cNode);
                                    if ($tNodes) {
                                        foreach ($tNodes as $tn) {
                                            $val .= $tn->textContent;
                                        }
                                    }
                                } elseif ($type === 'b') {
                                    $vList = $xp->query('./*[local-name()="v"]', $cNode);
                                    $rawB = ($vList && $vList->length > 0) ? trim($vList->item(0)->textContent) : '';
                                    $val = ($rawB === '1' || strcasecmp($rawB, 'true') === 0) ? 'TRUE' : (($rawB === '0' || strcasecmp($rawB, 'false') === 0) ? 'FALSE' : $rawB);
                                } else {
                                    $vList = $xp->query('./*[local-name()="v"]', $cNode);
                                    $val = ($vList && $vList->length > 0) ? $vList->item(0)->textContent : '';
                                }
                                while (count($vals) < $cIdx) {
                                    $vals[] = '';
                                }
                                $vals[$cIdx] = $val;
                            }
                        }
                        $rows[$excelRow - 1] = $vals;
                    }
                }
            } else {
                $sxml = @simplexml_load_string($sheetXml);
                if ($sxml && isset($sxml->sheetData->row)) {
                    $seqRow = 0;
                    foreach ($sxml->sheetData->row as $row) {
                        $seqRow++;
                        $rAttr = (int)$row['r'];
                        $excelRow = $rAttr > 0 ? $rAttr : $seqRow;
                        $vals = [];
                        foreach ($row->c as $c) {
                            $idx = $colLetterToIndex((string)$c['r']);
                            if ($idx < 0) {
                                $idx = count($vals);
                            }
                            $type = (string)$c['t'];
                            $val = '';
                            if ($type === 's') {
                                $val = $sharedStrings[(int)$c->v] ?? '';
                            } elseif ($type === 'inlineStr') {
                                if (isset($c->is->t)) {
                                    $val = (string)$c->is->t;
                                } elseif (isset($c->is->r)) {
                                    foreach ($c->is->r as $run) {
                                        $val .= (string)$run->t;
                                    }
                                }
                            } elseif ($type === 'b') {
                                $rawB = trim((string)($c->v ?? ''));
                                $val = $rawB === '1' ? 'TRUE' : ($rawB === '0' ? 'FALSE' : $rawB);
                            } else {
                                $val = (string)($c->v ?? '');
                            }
                            while (count($vals) < $idx) {
                                $vals[] = '';
                            }
                            $vals[$idx] = $val;
                        }
                        $rows[$excelRow - 1] = $vals;
                    }
                }
            }
            $sheets[] = [
                'title' => $entry['title'],
                'is_active' => $entry['is_active'],
                'rows' => $rows,
            ];
        }
        $zip->close();
        return $sheets;
    }

    /**
     * Order extracted sheets cleanly: prefer non-guide question sheets first, ignore guide sheets by default.
     */
    private static function prioritizeWorksheets(array $sheetMatrices): array
    {
        $preferred = [];
        $others = [];
        $guides = [];
        foreach ($sheetMatrices as $sm) {
            $title = (string)($sm['title'] ?? '');
            if (self::isGuideWorksheetTitle($title)) {
                $guides[] = $sm;
            } elseif (!empty($sm['is_active']) || self::isPreferredQuestionWorksheetTitle($title)) {
                if (self::isPreferredQuestionWorksheetTitle($title)) {
                    array_unshift($preferred, $sm);
                } else {
                    $preferred[] = $sm;
                }
            } else {
                $others[] = $sm;
            }
        }
        return [
            'question_sheets' => array_merge($preferred, $others),
            'guide_sheets' => $guides,
        ];
    }

    /**
     * Load all worksheets into clean row matrices, preserving real Excel row numbers (0-indexed array keys = row - 1).
     */
    private static function loadExcelWorksheets(string $tmpPath, bool $forceFallbackXml = false): array
    {
        if (!$forceFallbackXml) {
            try {
                self::bootVendor();
                $reader = SpreadsheetIO::createReader('Xlsx');
                if (method_exists($reader, 'setReadDataOnly')) {
                    $reader->setReadDataOnly(true);
                }
                if (method_exists($reader, 'setReadEmptyCells')) {
                    $reader->setReadEmptyCells(false);
                }
                $spreadsheet = $reader->load($tmpPath);
                $active = $spreadsheet->getActiveSheet();
                $sheetMatrices = [];
                foreach ($spreadsheet->getAllSheets() as $sheet) {
                    $maxRow = min(5000, max(1, (int)$sheet->getHighestDataRow()));
                    $highestColStr = $sheet->getHighestDataColumn() ?: 'A';
                    $maxColIdx = min(50, max(1, (int)Coordinate::columnIndexFromString($highestColStr)));
                    $maxColLetter = Coordinate::stringFromColumnIndex($maxColIdx);
                    $rows = $sheet->rangeToArray("A1:{$maxColLetter}{$maxRow}", null, false, false, false);
                    $sheetMatrices[] = [
                        'title' => (string)$sheet->getTitle(),
                        'is_active' => ($sheet === $active),
                        'rows' => is_array($rows) ? $rows : [],
                    ];
                }
                if (!empty($sheetMatrices)) {
                    return ['mode' => 'phpspreadsheet', 'sheets' => $sheetMatrices];
                }
            } catch (Throwable $e) {
                self::logExcelDiagnostic([
                    'status' => 'phpspreadsheet_fallback',
                    'reader_mode' => 'phpspreadsheet_error',
                    'note' => 'PhpSpreadsheet load failed; falling back to ZipArchive XML parser (' . $e->getMessage() . ')',
                ]);
            }
        }

        $fallbackSheets = self::readXlsxSheetsFallbackXml($tmpPath);
        if (empty($fallbackSheets)) {
            throw new RuntimeException('File Excel kosong, rusak, atau tidak memiliki worksheet yang dapat dibaca.');
        }
        return ['mode' => 'ziparchive_xml_fallback', 'sheets' => $fallbackSheets];
    }

    private static function matchSubjectId(string $subjRaw, array $subjects, int $defaultSubjectId): int
    {
        $clean = preg_replace('/\s+/u', ' ', self::cleanExcelCellText($subjRaw)) ?? '';
        if ($clean === '') {
            return $defaultSubjectId;
        }
        $norm = static function (string $s): string {
            $s = mb_strtolower($s, 'UTF-8');
            $s = str_replace('&', ' dan ', $s);
            $s = preg_replace('/\s+/u', ' ', trim($s)) ?? trim($s);
            return $s;
        };
        $target = $norm($clean);
        // Strip parenthetical suffix e.g. "Administrasi Infrastruktur Jaringan (AIJ)" -> main & inner code
        $strippedMain = $target;
        $innerCode = '';
        if (preg_match('/^(.+?)\s*\(([^)]+)\)\s*$/u', $target, $m)) {
            $strippedMain = trim($m[1]);
            $innerCode = trim($m[2]);
        }

        foreach ($subjects as $s) {
            $n = $norm((string)$s['name']);
            $c = $norm((string)$s['code']);
            if ($target === $n || $target === $c || ($strippedMain !== '' && $strippedMain === $n) || ($innerCode !== '' && $innerCode === $c)) {
                return (int)$s['id'];
            }
        }

        // Unambiguous partial containment fallback before falling back to $defaultSubjectId
        $partialHits = [];
        foreach ($subjects as $s) {
            $n = $norm((string)$s['name']);
            if ($n !== '' && (str_contains($n, $strippedMain) || str_contains($strippedMain, $n))) {
                $partialHits[] = (int)$s['id'];
            }
        }
        if (count($partialHits) === 1) {
            return $partialHits[0];
        }

        return $defaultSubjectId > 0 ? $defaultSubjectId : 0;
    }

    public static function parseExcelForPreview(PDO $pdo, string $tmpPath, array $subjects, int $defaultSubjectId = 0): array
    {
        $loaded = self::loadExcelWorksheets($tmpPath, false);
        $readerMode = $loaded['mode'];
        $sheetMatrices = $loaded['sheets'];

        $scanSheets = static function (array $matrices): array {
            $grouped = self::prioritizeWorksheets($matrices);
            $chosen = null;
            $checkedNames = [];
            $skippedGuides = array_map(static fn($g) => (string)$g['title'], $grouped['guide_sheets']);
            $sheetStats = [];
            foreach ($matrices as $sm) {
                $sheetStats[] = [
                    'title' => (string)$sm['title'],
                    'rows' => is_array($sm['rows'] ?? null) ? count($sm['rows']) : 0,
                    'is_guide' => self::isGuideWorksheetTitle((string)$sm['title']),
                ];
            }
            foreach ($grouped['question_sheets'] as $sm) {
                $checkedNames[] = (string)$sm['title'];
                $det = self::detectExcelHeaderRow($sm['rows']);
                if ($det !== null) {
                    $chosen = [
                        'rows' => $sm['rows'],
                        'det' => $det,
                        'title' => (string)$sm['title'],
                    ];
                    break;
                }
            }
            return [
                'chosen' => $chosen,
                'checked_names' => $checkedNames,
                'skipped_guides' => $skippedGuides,
                'sheet_stats' => $sheetStats,
            ];
        };

        $scan = $scanSheets($sheetMatrices);

        // If PhpSpreadsheet did not find a header (e.g. quirky XML styles/merged ranges on host), retry via pure XML fallback reader
        if ($scan['chosen'] === null && $readerMode === 'phpspreadsheet') {
            try {
                $fallbackLoaded = self::loadExcelWorksheets($tmpPath, true);
                $fallbackScan = $scanSheets($fallbackLoaded['sheets']);
                if ($fallbackScan['chosen'] !== null) {
                    $readerMode = $fallbackLoaded['mode'];
                    $sheetMatrices = $fallbackLoaded['sheets'];
                    $scan = $fallbackScan;
                }
            } catch (Throwable) {
                // Keep primary diagnostics below
            }
        }

        if ($scan['chosen'] === null) {
            self::logExcelDiagnostic([
                'status' => 'header_not_found',
                'reader_mode' => $readerMode,
                'sheet_count' => count($sheetMatrices),
                'sheets_read' => $scan['sheet_stats'],
                'skipped_guide_sheets' => $scan['skipped_guides'],
                'note' => 'Kolom Jenis Soal dan Pertanyaan tidak ditemukan pada baris 1-50.',
            ]);
            $checkedLabel = !empty($scan['checked_names']) ? implode(', ', $scan['checked_names']) : 'Tidak ada worksheet soal';
            throw new RuntimeException(
                'Header kolom Excel tidak sesuai template. Pastikan tersedia kolom "Jenis Soal" dan "Pertanyaan". (Worksheet diperiksa: '
                . $checkedLabel . ')'
            );
        }

        $chosen = $scan['chosen'];
        $preview = self::parseMatrixForPreview(
            $pdo,
            $chosen['rows'],
            $subjects,
            $defaultSubjectId,
            $chosen['title'],
            $chosen['det']
        );

        $preview['summary']['sheet_name'] = $chosen['title'];
        $preview['summary']['sheet_count'] = count($sheetMatrices);
        $preview['summary']['header_row'] = (int)$chosen['det']['header_idx'] + 1;
        $preview['summary']['columns_detected'] = $chosen['det']['raw_headers'] ?? array_keys($chosen['det']['col_map']);
        $preview['summary']['reader_mode'] = $readerMode;

        $rowFailures = [];
        foreach ($preview['items'] as $it) {
            if (empty($it['valid'])) {
                $rowFailures[] = [
                    'row' => $it['row_number'] ?? null,
                    'reasons' => $it['errors'] ?? [],
                ];
            }
        }
        self::logExcelDiagnostic([
            'status' => 'parsed_ok',
            'reader_mode' => $readerMode,
            'sheet_count' => count($sheetMatrices),
            'sheets_read' => $scan['sheet_stats'],
            'skipped_guide_sheets' => $scan['skipped_guides'],
            'chosen_sheet' => $chosen['title'],
            'header_row' => (int)$chosen['det']['header_idx'] + 1,
            'columns_read' => $preview['summary']['columns_detected'],
            'data_rows' => $preview['summary']['total'],
            'valid_count' => $preview['summary']['valid'],
            'invalid_count' => $preview['summary']['invalid'],
            'duplicate_count' => $preview['summary']['duplicates'],
            'row_failures' => $rowFailures,
        ]);

        return $preview;
    }

    public static function parseMatrixForPreview(
        PDO $pdo,
        array $chosenRows,
        array $subjects,
        int $defaultSubjectId = 0,
        string $chosenSheetTitle = 'Sheet1',
        ?array $preDetectedHeader = null
    ): array {
        $det = $preDetectedHeader ?? self::detectExcelHeaderRow($chosenRows);
        if ($det === null) {
            throw new RuntimeException('Header kolom tidak sesuai template. Pastikan tersedia kolom "Jenis Soal" dan "Pertanyaan".');
        }
        $headerIdx = (int)$det['header_idx'];
        $colMap = $det['col_map'];

        $pick = static function (array $row, string $canonicalKey) use ($colMap): string {
            if (!isset($colMap[$canonicalKey])) {
                return '';
            }
            $idx = $colMap[$canonicalKey];
            return self::cleanExcelCellText($row[$idx] ?? '');
        };

        $existingFp = self::existingQuestionFingerprints($pdo);
        $batchFp = [];
        $items = [];

        $rowKeys = array_keys($chosenRows);
        sort($rowKeys);
        foreach ($rowKeys as $r) {
            if (!is_int($r) || $r <= $headerIdx) {
                continue;
            }
            $row = $chosenRows[$r];
            if (!is_array($row)) {
                continue;
            }
            $joined = implode('', array_map(static fn($v) => self::cleanExcelCellText($v), $row));
            if ($joined === '') {
                continue;
            }

            $typeRaw = $pick($row, 'jenis_soal');
            $qType = self::normalizeQuestionType($typeRaw);
            $subjName = preg_replace('/\s+/u', ' ', $pick($row, 'mata_pelajaran')) ?? '';
            $subjectId = self::matchSubjectId($subjName, $subjects, $defaultSubjectId);

            $rawQuestion = $pick($row, 'pertanyaan');
            $optA = $pick($row, 'pilihan_a');
            $optB = $pick($row, 'pilihan_b');
            $optC = $pick($row, 'pilihan_c');
            $optD = $pick($row, 'pilihan_d');
            $optE = $pick($row, 'pilihan_e');
            $kunci = $pick($row, 'kunci_jawaban');
            $pembahasan = $pick($row, 'pembahasan');
            $poinRaw = $pick($row, 'poin');
            if ($poinRaw === '') {
                $weight = 1.0;
            } else {
                $numStr = preg_replace('/[^0-9.\-]/', '', str_replace(',', '.', $poinRaw)) ?? '';
                $weight = ($numStr !== '' && is_numeric($numStr)) ? (float)$numStr : 0.0;
            }

            $options = [];
            $tableRows = [];
            $invalidKeyTokens = [];
            $cleanQuestion = $rawQuestion;

            if ($qType === 'true_false') {
                $tok = strtoupper(trim($kunci));
                $isA = in_array($tok, ['A', 'BENAR', 'TRUE', 'T'], true);
                $isB = in_array($tok, ['B', 'SALAH', 'FALSE', 'F', 'S'], true);
                $options = [
                    ['label' => 'A', 'text' => $optA !== '' ? $optA : 'Benar', 'is_correct' => $isA],
                    ['label' => 'B', 'text' => $optB !== '' ? $optB : 'Salah', 'is_correct' => $isB],
                ];
            } elseif ($qType === 'true_false_table') {
                $promptLines = [];
                foreach (preg_split('/\r\n|\n|\r/', $rawQuestion) ?: [] as $line) {
                    $trimL = trim($line);
                    if ($trimL === '') {
                        continue;
                    }
                    if (preg_match('/^\|?\s*(.+?)\s*\|\s*(BENAR|SALAH|TRUE|FALSE|B|S)\s*\|?$/i', $trimL, $m)) {
                        if (strtoupper(trim($m[1])) === 'PERNYATAAN') {
                            continue;
                        }
                        $tableRows[] = ['statement' => trim($m[1]), 'correct' => strtoupper(trim($m[2]))];
                    } else {
                        $promptLines[] = $trimL;
                    }
                }
                if (empty($tableRows)) {
                    $kunciParts = array_values(array_filter(array_map('trim', preg_split('/[,;\r\n]+/', $kunci) ?: [])));
                    foreach ([$optA, $optB, $optC, $optD, $optE] as $idx => $cell) {
                        if ($cell === '') {
                            continue;
                        }
                        if (preg_match('/^(.+?)\s*(?:=>|\|)\s*(BENAR|SALAH|TRUE|FALSE|B|S)$/i', $cell, $m)) {
                            $tableRows[] = ['statement' => trim($m[1]), 'correct' => strtoupper(trim($m[2]))];
                        } else {
                            $tableRows[] = ['statement' => $cell, 'correct' => strtoupper($kunciParts[$idx] ?? '')];
                        }
                    }
                }
                $cleanQuestion = !empty($promptLines)
                    ? implode("\n", $promptLines)
                    : 'Tentukan Benar atau Salah untuk setiap pernyataan berikut:';
            } elseif ($qType !== 'essay') {
                $rawTokens = preg_split('/[,;|\s]+/', $kunci) ?: [];
                $correctTokens = [];
                foreach ($rawTokens as $rt) {
                    $cleanTok = strtoupper(trim($rt, " \t\n\r\0\x0B.,()[]{}"));
                    if ($cleanTok !== '') {
                        $correctTokens[] = $cleanTok;
                    }
                }
                $correctTokens = array_values(array_unique($correctTokens));
                $filledMap = [];
                foreach (['A' => $optA, 'B' => $optB, 'C' => $optC, 'D' => $optD, 'E' => $optE] as $lbl => $txt) {
                    if ($txt !== '') {
                        $filledMap[$lbl] = true;
                        $options[] = ['label' => $lbl, 'text' => $txt, 'is_correct' => in_array($lbl, $correctTokens, true)];
                    }
                }
                foreach ($correctTokens as $tok) {
                    if (!isset($filledMap[$tok])) {
                        $invalidKeyTokens[] = $tok;
                    }
                }
            }

            $resolvedSubjectName = $subjName;
            if ($subjectId > 0) {
                foreach ($subjects as $s) {
                    if ((int)$s['id'] === $subjectId) {
                        $resolvedSubjectName = (string)$s['name'];
                        break;
                    }
                }
            }

            $candidate = [
                'row_number' => $r + 1,
                'sheet_name' => $chosenSheetTitle,
                'header_row' => $headerIdx + 1,
                'subject_id' => $subjectId,
                'subject_name' => $resolvedSubjectName,
                'question_type_raw' => $typeRaw,
                'question_type' => $qType ?? '',
                'category' => 'Import Excel',
                'question_text' => $cleanQuestion,
                'options' => $options,
                'table_rows' => $tableRows,
                'invalid_key_tokens' => $invalidKeyTokens,
                'internal_explanation' => $pembahasan,
                'weight' => $weight,
            ];
            $items[] = self::validateNormalizedQuestion($candidate, $existingFp, $batchFp);
        }

        if (empty($items)) {
            throw new RuntimeException(
                'Header kolom valid ditemukan pada baris ' . ($headerIdx + 1) . ' ("' . $chosenSheetTitle . '"), namun belum ada baris data soal di bawahnya.'
            );
        }

        return self::summarizePreview($items);
    }

    public static function streamExcelExport(
        PDO $pdo,
        array $questions,
        bool $includeKeys,
        string $filterLabel
    ): void {
        self::bootVendor();
        $schoolName = ExamEngineService::getSetting($pdo, 'school_name', 'SMK PATRIOT 1 BEKASI');
        $schoolAddr = ExamEngineService::getSetting($pdo, 'school_address', 'Kota Bekasi');
        $logoPath = self::resolveLogoPath($pdo);

        $spreadsheet = new Spreadsheet();
        $sheet = $spreadsheet->getActiveSheet();
        $sheet->setTitle('Bank Soal');

        $lastCol = $includeKeys ? 'L' : 'J';
        $sheet->mergeCells("B1:{$lastCol}1");
        $sheet->mergeCells("B2:{$lastCol}2");
        $sheet->mergeCells("B3:{$lastCol}3");
        $sheet->setCellValue('B1', "BANK SOAL SMART EXAM — {$schoolName}");
        $sheet->setCellValue('B2', $schoolAddr);
        $sheet->setCellValue('B3', "Filter: {$filterLabel} | Total: " . count($questions) . ' soal | Tanggal: ' . date('d-m-Y H:i') . ' WIB');
        $sheet->getStyle('B1')->getFont()->setBold(true)->setSize(14)->getColor()->setRGB('0F2D6B');
        $sheet->getStyle('B2')->getFont()->setSize(10)->getColor()->setRGB('334155');
        $sheet->getStyle('B3')->getFont()->setItalic(true)->setSize(9)->getColor()->setRGB('64748B');
        $sheet->getRowDimension(1)->setRowHeight(22);
        $sheet->getRowDimension(2)->setRowHeight(18);
        $sheet->getRowDimension(3)->setRowHeight(18);

        if ($logoPath !== null) {
            $info = @getimagesize($logoPath);
            $drawing = new Drawing();
            $drawing->setName('Logo Sekolah');
            $drawing->setPath($logoPath);
            $drawing->setCoordinates('A1');
            $drawing->setOffsetX(8);
            $drawing->setOffsetY(2);
            $drawing->setHeight(48);
            if ($info && !empty($info[0]) && !empty($info[1])) {
                $drawing->setWidth((int)round(48 * ($info[0] / $info[1])));
            }
            $drawing->setWorksheet($sheet);
        }

        $headers = [
            'No', 'Mata Pelajaran', 'Jenis Soal', 'Pertanyaan & Rumus',
            'Pilihan A / Baris 1', 'Pilihan B / Baris 2', 'Pilihan C / Baris 3', 'Pilihan D / Baris 4', 'Pilihan E / Baris 5',
        ];
        if ($includeKeys) {
            $headers[] = 'Kunci Jawaban';
            $headers[] = 'Pembahasan';
        }
        $headers[] = 'Poin';

        foreach ($headers as $idx => $h) {
            $col = Coordinate::stringFromColumnIndex($idx + 1);
            $sheet->setCellValue($col . '5', $h);
        }
        $sheet->getStyle("A5:{$lastCol}5")->applyFromArray([
            'font' => ['bold' => true, 'color' => ['rgb' => 'FFFFFF'], 'size' => 10],
            'fill' => ['fillType' => Fill::FILL_SOLID, 'startColor' => ['rgb' => '0F2D6B']],
            'alignment' => ['horizontal' => Alignment::HORIZONTAL_CENTER, 'vertical' => Alignment::VERTICAL_CENTER, 'wrapText' => true],
            'borders' => ['allBorders' => ['borderStyle' => Border::BORDER_THIN, 'color' => ['rgb' => 'CBD5E1']]],
        ]);
        $sheet->getRowDimension(5)->setRowHeight(26);

        $rowNum = 6;
        foreach ($questions as $qIdx => $q) {
            $qType = (string)$q['question_type'];
            $qText = (string)$q['question_text'];
            if (!empty($q['math_formula'])) {
                $qText .= "\nRumus: " . $q['math_formula'];
            }
            $colsOpts = ['', '', '', '', ''];
            $keyStr = '';

            if ($qType === 'true_false_table') {
                $tbl = is_array($q['table_json'] ?? null)
                    ? $q['table_json']
                    : (json_decode((string)($q['table_json'] ?? '[]'), true) ?: []);
                $lines = [];
                $keyLines = [];
                foreach ($tbl as $rIdx => $tr) {
                    $st = (string)($tr['statement'] ?? ($tr[0] ?? ''));
                    $ans = strtoupper((string)($tr['correct'] ?? ($tr[1] ?? '')));
                    $lineText = ($rIdx + 1) . '. ' . $st;
                    if ($rIdx < 5) {
                        $colsOpts[$rIdx] = $lineText;
                    } else {
                        $lines[] = $lineText;
                    }
                    $keyLines[] = ($rIdx + 1) . ':' . $ans;
                }
                if (!empty($lines)) {
                    $colsOpts[4] .= "\n" . implode("\n", $lines);
                }
                $keyStr = implode(', ', $keyLines);
            } elseif ($qType !== 'essay') {
                $byLbl = ['A' => 0, 'B' => 1, 'C' => 2, 'D' => 3, 'E' => 4];
                $cors = [];
                foreach ($q['options'] ?? [] as $o) {
                    $lbl = strtoupper((string)$o['option_label']);
                    if (isset($byLbl[$lbl])) {
                        $colsOpts[$byLbl[$lbl]] = (string)$o['option_text'];
                    }
                    if ((int)($o['is_correct'] ?? 0) === 1) {
                        $cors[] = $qType === 'true_false' ? strtoupper((string)$o['option_text']) : $lbl;
                    }
                }
                $keyStr = implode(', ', $cors);
            } else {
                $keyStr = '(Penilaian Esai Manual)';
            }

            $rowVals = [
                $qIdx + 1,
                (string)$q['subject_name'],
                self::questionTypeDisplay($qType),
                $qText,
                $colsOpts[0], $colsOpts[1], $colsOpts[2], $colsOpts[3], $colsOpts[4],
            ];
            if ($includeKeys) {
                $rowVals[] = $keyStr;
                $rowVals[] = (string)($q['internal_explanation'] ?? '');
            }
            $rowVals[] = (float)($q['weight'] ?? 1);

            foreach ($rowVals as $cIdx => $v) {
                $col = Coordinate::stringFromColumnIndex($cIdx + 1);
                $sheet->setCellValue($col . $rowNum, $v);
            }
            $sheet->getStyle("A{$rowNum}:{$lastCol}{$rowNum}")->getAlignment()->setWrapText(true)->setVertical(Alignment::VERTICAL_TOP);
            $sheet->getStyle("A{$rowNum}:{$lastCol}{$rowNum}")->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB('E2E8F0');
            $rowNum++;
        }

        $colWidths = ['A' => 10, 'B' => 24, 'C' => 22, 'D' => 44, 'E' => 22, 'F' => 22, 'G' => 20, 'H' => 20, 'I' => 20];
        if ($includeKeys) {
            $colWidths['J'] = 18;
            $colWidths['K'] = 32;
            $colWidths['L'] = 10;
        } else {
            $colWidths['J'] = 10;
        }
        foreach ($colWidths as $c => $w) {
            $sheet->getColumnDimension($c)->setWidth($w);
        }
        $sheet->freezePane('A6');

        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="bank-soal-smart-exam.xlsx"');
        header('Cache-Control: max-age=0, no-store');
        $writer = SpreadsheetIO::createWriter($spreadsheet, 'Xlsx');
        $writer->save('php://output');
        exit;
    }

    // ==================== WORD (.docx) TEMPLATE, IMPORT, EXPORT via PHPWord ====================

    public static function streamWordTemplate(PDO $pdo): void
    {
        self::bootVendor();
        $schoolName = ExamEngineService::getSetting($pdo, 'school_name', 'SMK PATRIOT 1 BEKASI');
        $logoPath = self::resolveLogoPath($pdo);

        $phpWord = new PhpWord();
        $phpWord->setDefaultFontName('Calibri');
        $phpWord->setDefaultFontSize(11);
        $section = $phpWord->addSection(['marginTop' => 900, 'marginBottom' => 900, 'marginLeft' => 1000, 'marginRight' => 1000]);

        self::addWordSchoolHeader($section, $schoolName, 'Template Resmi Import Bank Soal (.docx)', $logoPath);

        $section->addText('Petunjuk: Salin pola SOAL 1–SOAL 4 di bawah ini. Setiap soal wajib diawali "SOAL <nomor>" dan baris "JENIS:".', ['italic' => true, 'size' => 10, 'color' => '475569']);
        $section->addTextBreak(1);

        $blocks = [
            ['SOAL 1', 'JENIS: PILIHAN GANDA', 'Pertanyaan:', 'Perintah CMD untuk memeriksa konektivitas jaringan?', 'A. ipconfig', 'B. ping', 'C. format', 'D. mkdir', 'E. cls', 'KUNCI: B', 'PEMBAHASAN: Perintah ping mengirim paket ICMP Echo.', 'POIN: 2'],
            ['SOAL 2', 'JENIS: ESAI', 'Pertanyaan:', 'Jelaskan fungsi DHCP dalam jaringan komputer!', 'PEMBAHASAN: Mengalokasikan IP Address secara otomatis kepada klien.', 'POIN: 5'],
            ['SOAL 3', 'JENIS: BENAR_SALAH', 'Pertanyaan:', 'IP Address merupakan identitas perangkat dalam jaringan.', 'KUNCI: BENAR', 'POIN: 1'],
        ];
        foreach ($blocks as $b) {
            foreach ($b as $idx => $ln) {
                $style = $idx === 0 ? ['bold' => true, 'color' => '0F2D6B'] : [];
                $section->addText($ln, $style, ['spaceAfter' => 40]);
            }
            $section->addTextBreak(1);
        }

        $section->addText('SOAL 4', ['bold' => true, 'color' => '0F2D6B'], ['spaceAfter' => 40]);
        $section->addText('JENIS: TABEL_BENAR_SALAH', [], ['spaceAfter' => 40]);
        $section->addText('Pertanyaan: Tentukan Benar atau Salah untuk pernyataan berikut:', [], ['spaceAfter' => 60]);
        $tbl = $section->addTable(['borderSize' => 6, 'borderColor' => 'CBD5E1', 'cellMargin' => 80]);
        $tbl->addRow();
        $tbl->addCell(6500, ['bgColor' => '0F2D6B'])->addText('Pernyataan', ['bold' => true, 'color' => 'FFFFFF']);
        $tbl->addCell(2500, ['bgColor' => '0F2D6B'])->addText('Jawaban', ['bold' => true, 'color' => 'FFFFFF']);
        $tbl->addRow();
        $tbl->addCell(6500)->addText('Router menghubungkan jaringan berbeda');
        $tbl->addCell(2500)->addText('BENAR');
        $tbl->addRow();
        $tbl->addCell(6500)->addText('Switch bekerja berdasarkan IP saja');
        $tbl->addCell(2500)->addText('SALAH');

        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        header('Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        header('Content-Disposition: attachment; filename="template-bank-soal-smart-exam.docx"');
        header('Cache-Control: max-age=0, no-store');
        $writer = WordIO::createWriter($phpWord, 'Word2007');
        $writer->save('php://output');
        exit;
    }

    /**
     * Extract ordered document elements (lines + tables) from a .docx file using XML/PHPWord safely.
     */
    private static function extractDocxElements(string $tmpPath): array
    {
        self::bootVendor();
        // Validate readability via PHPWord first
        try {
            WordIO::load($tmpPath, 'Word2007');
        } catch (Throwable $e) {
            throw new RuntimeException('Dokumen Word gagal dibaca oleh PHPWord: ' . $e->getMessage());
        }

        $zip = new ZipArchive();
        if ($zip->open($tmpPath) !== true) {
            throw new RuntimeException('File .docx tidak dapat dibuka.');
        }
        $xmlContent = $zip->getFromName('word/document.xml');
        $zip->close();
        if ($xmlContent === false) {
            throw new RuntimeException('Isi word/document.xml tidak ditemukan.');
        }

        $dom = new DOMDocument();
        $prevUseErrors = libxml_use_internal_errors(true);
        $ok = $dom->loadXML($xmlContent);
        libxml_clear_errors();
        libxml_use_internal_errors($prevUseErrors);
        if (!$ok) {
            throw new RuntimeException('Struktur XML dokumen Word rusak.');
        }

        $xpath = new DOMXPath($dom);
        $xpath->registerNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');
        $body = $xpath->query('/w:document/w:body')->item(0);
        if (!$body) {
            return [];
        }

        $extractParagraphText = static function (DOMNode $pNode) use ($xpath): string {
            $buf = '';
            $runs = $xpath->query('.//w:t | .//w:br | .//w:tab', $pNode);
            foreach ($runs as $node) {
                if ($node->localName === 'br') {
                    $buf .= "\n";
                } elseif ($node->localName === 'tab') {
                    $buf .= ' ';
                } else {
                    $buf .= $node->textContent;
                }
            }
            return trim($buf);
        };

        $elements = [];
        foreach ($body->childNodes as $child) {
            if ($child->localName === 'p') {
                $txt = $extractParagraphText($child);
                if ($txt !== '') {
                    foreach (preg_split('/\r\n|\n|\r/', $txt) ?: [] as $ln) {
                        $t = trim($ln);
                        if ($t !== '') {
                            $elements[] = ['kind' => 'line', 'text' => $t];
                        }
                    }
                }
            } elseif ($child->localName === 'tbl') {
                $rows = [];
                $trNodes = $xpath->query('./w:tr', $child);
                foreach ($trNodes as $tr) {
                    $cells = [];
                    $tcNodes = $xpath->query('./w:tc', $tr);
                    foreach ($tcNodes as $tc) {
                        $cellParts = [];
                        $pNodes = $xpath->query('./w:p', $tc);
                        foreach ($pNodes as $pn) {
                            $pt = $extractParagraphText($pn);
                            if ($pt !== '') {
                                $cellParts[] = $pt;
                            }
                        }
                        $cells[] = trim(implode("\n", $cellParts));
                    }
                    if (!empty(array_filter($cells, static fn($c) => $c !== ''))) {
                        $rows[] = $cells;
                    }
                }
                if (!empty($rows)) {
                    $elements[] = ['kind' => 'table', 'rows' => $rows];
                }
            }
        }
        return $elements;
    }

    public static function parseWordForPreview(PDO $pdo, string $tmpPath, int $subjectId, array $subjects): array
    {
        $elements = self::extractDocxElements($tmpPath);
        if (empty($elements)) {
            throw new RuntimeException('Dokumen Word kosong atau tidak memiliki teks soal.');
        }

        // Split elements into SOAL blocks
        $blocks = [];
        $current = null;
        foreach ($elements as $el) {
            if ($el['kind'] === 'line' && preg_match('/^SOAL\s*#?\s*(\d+)\b[:.\-]?\s*(.*)$/i', $el['text'], $m)) {
                if ($current !== null) {
                    $blocks[] = $current;
                }
                $current = ['num' => (int)$m[1], 'lines' => [], 'tables' => []];
                if (trim($m[2]) !== '') {
                    $current['lines'][] = trim($m[2]);
                }
                continue;
            }
            if ($current !== null) {
                if ($el['kind'] === 'line') {
                    $current['lines'][] = $el['text'];
                } else {
                    $current['tables'][] = $el['rows'];
                }
            }
        }
        if ($current !== null) {
            $blocks[] = $current;
        }

        if (empty($blocks)) {
            throw new RuntimeException('Format dokumen Word tidak sesuai. Setiap soal wajib diawali baris "SOAL 1", "SOAL 2", dst.');
        }

        $subjName = '';
        foreach ($subjects as $s) {
            if ((int)$s['id'] === $subjectId) {
                $subjName = (string)$s['name'];
                break;
            }
        }

        $existingFp = self::existingQuestionFingerprints($pdo);
        $batchFp = [];
        $items = [];

        foreach ($blocks as $bIdx => $blk) {
            $typeRaw = '';
            $kunci = '';
            $pembahasan = '';
            $weight = 1.0;
            $qLines = [];
            $optTexts = [];
            $tableRows = [];
            $mode = 'header'; // header | question | options | pembahasan

            foreach ($blk['lines'] as $line) {
                if (preg_match('/^JENIS(?:\s+SOAL)?\s*[:\-]\s*(.+)$/i', $line, $m)) {
                    $typeRaw = trim($m[1]);
                    continue;
                }
                if (preg_match('/^PERTANYAAN\s*[:\-]?\s*(.*)$/i', $line, $m)) {
                    $mode = 'question';
                    if (trim($m[1]) !== '') {
                        $qLines[] = trim($m[1]);
                    }
                    continue;
                }
                if (preg_match('/^([A-E])\s*[.)]\s*(.+)$/i', $line, $m)) {
                    $mode = 'options';
                    $optTexts[strtoupper($m[1])] = trim($m[2]);
                    continue;
                }
                if (preg_match('/^(?:KUNCI(?:\s+JAWABAN)?|JAWABAN)\s*[:\-]\s*(.+)$/i', $line, $m)) {
                    $kunci = trim($m[1]);
                    $mode = 'header';
                    continue;
                }
                if (preg_match('/^(?:PEMBAHASAN|PENJELASAN)\s*[:\-]\s*(.*)$/i', $line, $m)) {
                    $pembahasan = trim($m[1]);
                    $mode = 'pembahasan';
                    continue;
                }
                if (preg_match('/^(?:POIN|BOBOT|SKOR)\s*[:\-]\s*([0-9.,]+)$/i', $line, $m)) {
                    $weight = (float)str_replace(',', '.', $m[1]);
                    continue;
                }
                if (preg_match('/^\|?\s*(.+?)\s*\|\s*(BENAR|SALAH|TRUE|FALSE|B|S|JAWABAN)\s*\|?$/i', $line, $m)) {
                    if (strtoupper(trim($m[1])) === 'PERNYATAAN' && strtoupper(trim($m[2])) === 'JAWABAN') {
                        continue;
                    }
                    $tableRows[] = ['statement' => trim($m[1]), 'correct' => strtoupper(trim($m[2]))];
                    continue;
                }

                if ($mode === 'pembahasan') {
                    $pembahasan = trim($pembahasan . ' ' . $line);
                } else {
                    $qLines[] = $line;
                }
            }

            // Read native Word tables attached to this SOAL block
            foreach ($blk['tables'] as $tbl) {
                foreach ($tbl as $rIdx => $cells) {
                    $c0 = trim((string)($cells[0] ?? ''));
                    $c1 = trim((string)($cells[1] ?? ''));
                    if ($rIdx === 0 && (strcasecmp($c0, 'Pernyataan') === 0 || strcasecmp($c0, 'No') === 0)) {
                        // header row; check if 3-col table [No, Pernyataan, Jawaban]
                        continue;
                    }
                    if (count($cells) >= 3 && is_numeric(trim((string)$cells[0]))) {
                        $c0 = trim((string)$cells[1]);
                        $c1 = trim((string)$cells[2]);
                    }
                    if ($c0 !== '') {
                        $tableRows[] = ['statement' => $c0, 'correct' => strtoupper($c1)];
                    }
                }
            }

            $qType = self::normalizeQuestionType($typeRaw);
            $qText = trim(implode("\n", $qLines));
            if ($qType === 'true_false_table' && $qText === '' && !empty($tableRows)) {
                $qText = 'Tentukan Benar atau Salah untuk setiap pernyataan berikut:';
            }

            $options = [];
            if ($qType === 'true_false') {
                $tok = strtoupper(trim($kunci));
                $isA = in_array($tok, ['A', 'BENAR', 'TRUE', 'T'], true);
                $isB = in_array($tok, ['B', 'SALAH', 'FALSE', 'F'], true);
                $options = [
                    ['label' => 'A', 'text' => $optTexts['A'] ?? 'Benar', 'is_correct' => $isA],
                    ['label' => 'B', 'text' => $optTexts['B'] ?? 'Salah', 'is_correct' => $isB],
                ];
            } elseif ($qType !== 'essay' && $qType !== 'true_false_table') {
                $correctTokens = array_filter(array_map('strtoupper', array_map('trim', preg_split('/[,;|\s]+/', $kunci) ?: [])));
                foreach (['A', 'B', 'C', 'D', 'E'] as $lbl) {
                    if (isset($optTexts[$lbl]) && $optTexts[$lbl] !== '') {
                        $options[] = ['label' => $lbl, 'text' => $optTexts[$lbl], 'is_correct' => in_array($lbl, $correctTokens, true)];
                    }
                }
            }

            $candidate = [
                'row_number' => $blk['num'] ?: ($bIdx + 1),
                'subject_id' => $subjectId,
                'subject_name' => $subjName,
                'question_type_raw' => $typeRaw ?: '(Tidak disebutkan)',
                'question_type' => $qType ?? '',
                'category' => 'Import Word',
                'question_text' => $qText,
                'options' => $options,
                'table_rows' => $tableRows,
                'internal_explanation' => $pembahasan,
                'weight' => $weight,
            ];
            $items[] = self::validateNormalizedQuestion($candidate, $existingFp, $batchFp);
        }

        return self::summarizePreview($items);
    }

    public static function streamWordExport(
        PDO $pdo,
        array $questions,
        bool $includeKeys,
        string $filterLabel
    ): void {
        self::bootVendor();
        $schoolName = ExamEngineService::getSetting($pdo, 'school_name', 'SMK PATRIOT 1 BEKASI');
        $schoolAddr = ExamEngineService::getSetting($pdo, 'school_address', 'Kota Bekasi');
        $logoPath = self::resolveLogoPath($pdo);

        $phpWord = new PhpWord();
        $phpWord->setDefaultFontName('Calibri');
        $phpWord->setDefaultFontSize(11);
        $section = $phpWord->addSection(['marginTop' => 850, 'marginBottom' => 850, 'marginLeft' => 950, 'marginRight' => 950]);

        self::addWordSchoolHeader($section, $schoolName, $schoolAddr, $logoPath);

        $metaRun = $section->addTextRun(['spaceAfter' => 140]);
        $metaRun->addText('Dokumen Bank Soal: ', ['bold' => true, 'size' => 10, 'color' => '0F2D6B']);
        $metaRun->addText($filterLabel . '   |   ', ['size' => 10]);
        $metaRun->addText('Total: ', ['bold' => true, 'size' => 10]);
        $metaRun->addText(count($questions) . ' soal   |   ', ['size' => 10]);
        $metaRun->addText('Mode: ', ['bold' => true, 'size' => 10]);
        $metaRun->addText($includeKeys ? 'Dengan Kunci Jawaban' : 'Tanpa Kunci Jawaban (Naskah Soal)', ['size' => 10, 'color' => $includeKeys ? '166534' : '334155']);

        foreach ($questions as $idx => $q) {
            $num = $idx + 1;
            $qType = (string)$q['question_type'];

            $qHead = $section->addTextRun(['spaceBefore' => 120, 'spaceAfter' => 50]);
            $qHead->addText("{$num}. ", ['bold' => true, 'color' => '0F2D6B']);
            $qHead->addText((string)$q['question_text'], ['bold' => false]);
            $qHead->addText('  [' . self::questionTypeDisplay($qType) . ' · ' . (float)$q['weight'] . ' poin]', ['size' => 9, 'color' => '64748B']);

            if (!empty($q['math_formula'])) {
                $section->addText('Rumus: ' . (string)$q['math_formula'], ['name' => 'Consolas', 'size' => 10, 'color' => '0F2D6B'], ['indentation' => ['left' => 360], 'spaceAfter' => 50]);
            }

            if (!empty($q['media_url'])) {
                $imgPath = realpath(__DIR__ . '/../../' . ltrim((string)$q['media_url'], '/'));
                if ($imgPath && is_file($imgPath) && ($imgInfo = @getimagesize($imgPath)) !== false) {
                    $wPx = min(260, (int)$imgInfo[0]);
                    $hPx = max(40, (int)round($wPx * ($imgInfo[1] / max(1, $imgInfo[0]))));
                    $section->addImage($imgPath, ['width' => $wPx, 'height' => $hPx, 'wrappingStyle' => 'inline']);
                }
            }

            if ($qType === 'multiple_choice' || $qType === 'complex_multiple_choice') {
                foreach ($q['options'] ?? [] as $o) {
                    $oRun = $section->addTextRun(['indentation' => ['left' => 360], 'spaceAfter' => 30]);
                    $isCor = $includeKeys && ((int)($o['is_correct'] ?? 0) === 1);
                    $oRun->addText((string)$o['option_label'] . '. ', ['bold' => true, 'color' => $isCor ? '166534' : '0F172A']);
                    $oRun->addText((string)$o['option_text'], ['bold' => $isCor, 'color' => $isCor ? '166534' : '0F172A']);
                    if ($isCor) {
                        $oRun->addText('  [KUNCI]', ['bold' => true, 'size' => 9, 'color' => '166534']);
                    }
                    if (!empty($o['media_url'])) {
                        $optImg = realpath(__DIR__ . '/../../' . ltrim((string)$o['media_url'], '/'));
                        if ($optImg && is_file($optImg) && ($oInfo = @getimagesize($optImg)) !== false) {
                            $ow = min(140, (int)$oInfo[0]);
                            $oh = max(30, (int)round($ow * ($oInfo[1] / max(1, $oInfo[0]))));
                            $section->addImage($optImg, ['width' => $ow, 'height' => $oh, 'marginLeft' => 360]);
                        }
                    }
                }
            } elseif ($qType === 'true_false') {
                $tfRun = $section->addTextRun(['indentation' => ['left' => 360], 'spaceAfter' => 40]);
                foreach ($q['options'] ?? [] as $o) {
                    $isCor = $includeKeys && ((int)($o['is_correct'] ?? 0) === 1);
                    $tfRun->addText('[ ' . ($isCor ? '✓' : '  ') . ' ] ' . strtoupper((string)$o['option_text']) . '      ', ['bold' => $isCor, 'color' => $isCor ? '166534' : '0F172A']);
                }
            } elseif ($qType === 'true_false_table') {
                $tblData = is_array($q['table_json'] ?? null)
                    ? $q['table_json']
                    : (json_decode((string)($q['table_json'] ?? '[]'), true) ?: []);
                $tbl = $section->addTable(['borderSize' => 6, 'borderColor' => 'CBD5E1', 'cellMargin' => 70, 'indent' => Converter::inchToTwip(0.25)]);
                $tbl->addRow();
                $tbl->addCell(600, ['bgColor' => '0F2D6B'])->addText('No', ['bold' => true, 'color' => 'FFFFFF', 'size' => 10]);
                $tbl->addCell(5600, ['bgColor' => '0F2D6B'])->addText('Pernyataan', ['bold' => true, 'color' => 'FFFFFF', 'size' => 10]);
                $tbl->addCell(1300, ['bgColor' => '0F2D6B'])->addText('BENAR', ['bold' => true, 'color' => 'FFFFFF', 'size' => 10], ['alignment' => Jc::CENTER]);
                $tbl->addCell(1300, ['bgColor' => '0F2D6B'])->addText('SALAH', ['bold' => true, 'color' => 'FFFFFF', 'size' => 10], ['alignment' => Jc::CENTER]);
                if ($includeKeys) {
                    $tbl->addCell(1300, ['bgColor' => '0F2D6B'])->addText('Kunci', ['bold' => true, 'color' => 'FFFFFF', 'size' => 10], ['alignment' => Jc::CENTER]);
                }
                foreach ($tblData as $rIdx => $tr) {
                    $st = (string)($tr['statement'] ?? ($tr[0] ?? ''));
                    $ans = strtoupper((string)($tr['correct'] ?? ($tr[1] ?? '')));
                    $tbl->addRow();
                    $tbl->addCell(600)->addText((string)($rIdx + 1), ['size' => 10], ['alignment' => Jc::CENTER]);
                    $tbl->addCell(5600)->addText($st, ['size' => 10]);
                    $tbl->addCell(1300)->addText($includeKeys && $ans === 'BENAR' ? '✓' : '☐', ['size' => 10], ['alignment' => Jc::CENTER]);
                    $tbl->addCell(1300)->addText($includeKeys && $ans === 'SALAH' ? '✓' : '☐', ['size' => 10], ['alignment' => Jc::CENTER]);
                    if ($includeKeys) {
                        $tbl->addCell(1300)->addText($ans, ['bold' => true, 'size' => 10, 'color' => '166534'], ['alignment' => Jc::CENTER]);
                    }
                }
            } elseif ($qType === 'essay') {
                if (!$includeKeys) {
                    $ansBox = $section->addTable(['borderSize' => 4, 'borderColor' => 'CBD5E1', 'cellMargin' => 100]);
                    $ansBox->addRow(900);
                    $ansBox->addCell(9000)->addText('Jawaban: ................................................................................................................................................', ['size' => 10, 'color' => '94A3B8']);
                }
            }

            if ($includeKeys && !empty($q['internal_explanation'])) {
                $expRun = $section->addTextRun(['indentation' => ['left' => 360], 'spaceBefore' => 40, 'spaceAfter' => 60]);
                $expRun->addText('Pembahasan: ', ['bold' => true, 'size' => 9.5, 'color' => '0F2D6B']);
                $expRun->addText((string)$q['internal_explanation'], ['size' => 9.5, 'color' => '334155']);
            }
        }

        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        header('Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        header('Content-Disposition: attachment; filename="bank-soal-smart-exam.docx"');
        header('Cache-Control: max-age=0, no-store');
        $writer = WordIO::createWriter($phpWord, 'Word2007');
        $writer->save('php://output');
        exit;
    }

    private static function addWordSchoolHeader($section, string $schoolName, string $subtitle, ?string $logoPath): void
    {
        $hdrTable = $section->addTable(['borderBottomSize' => 14, 'borderBottomColor' => '0F2D6B', 'cellMargin' => 60]);
        $hdrTable->addRow();
        $logoCell = $hdrTable->addCell(1300);
        if ($logoPath !== null && ($info = @getimagesize($logoPath)) !== false) {
            $hPt = 52;
            $wPt = max(36, (int)round($hPt * ($info[0] / max(1, $info[1]))));
            $logoCell->addImage($logoPath, ['width' => $wPt, 'height' => $hPt]);
        }
        $txtCell = $hdrTable->addCell(8200);
        $txtCell->addText('SMART EXAM — SISTEM UJIAN SEKOLAH', ['bold' => true, 'size' => 13, 'color' => '0F2D6B'], ['spaceAfter' => 20]);
        $txtCell->addText($schoolName, ['bold' => true, 'size' => 14, 'color' => '0F172A'], ['spaceAfter' => 20]);
        $txtCell->addText($subtitle, ['size' => 9.5, 'color' => '475569'], ['spaceAfter' => 40]);
        $section->addTextBreak(1);
    }

    private static function summarizePreview(array $items): array
    {
        $valid = 0;
        $invalid = 0;
        $duplicates = 0;
        foreach ($items as $it) {
            if (!empty($it['valid'])) {
                $valid++;
            } else {
                $invalid++;
                if (!empty($it['is_duplicate'])) {
                    $duplicates++;
                }
            }
        }
        return [
            'items' => $items,
            'summary' => [
                'total' => count($items),
                'valid' => $valid,
                'invalid' => $invalid,
                'duplicates' => $duplicates,
            ],
        ];
    }
}
