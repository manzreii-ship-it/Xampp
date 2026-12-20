<?php
declare(strict_types=1);

/**
 * SMART EXAM - SMK PATRIOT 1 BEKASI
 * Production PSR-4 Autoloader for Bundled PhpSpreadsheet & PHPWord Libraries
 * Zero Composer runtime dependency on shared hosting (InfinityFree PHP 8.2+).
 */
spl_autoload_register(static function (string $class): void {
    static $prefixes = [
        'PhpOffice\\PhpSpreadsheet\\' => __DIR__ . '/phpoffice/phpspreadsheet/src/PhpSpreadsheet/',
        'PhpOffice\\PhpWord\\'        => __DIR__ . '/phpoffice/phpword/src/PhpWord/',
        'PhpOffice\\Math\\'           => __DIR__ . '/phpoffice/math/src/Math/',
        'Composer\\Pcre\\'            => __DIR__ . '/composer/pcre/src/',
        'ZipStream\\'                 => __DIR__ . '/maennchen/zipstream-php/src/',
        'Complex\\'                   => __DIR__ . '/markbaker/complex/classes/src/',
        'Matrix\\'                    => __DIR__ . '/markbaker/matrix/classes/src/',
        'Psr\\SimpleCache\\'         => __DIR__ . '/psr/simple-cache/src/',
    ];

    foreach ($prefixes as $prefix => $baseDir) {
        $len = strlen($prefix);
        if (strncmp($prefix, $class, $len) !== 0) {
            continue;
        }
        $relativeClass = substr($class, $len);
        $file = $baseDir . str_replace('\\', '/', $relativeClass) . '.php';
        if (is_file($file)) {
            require $file;
            return;
        }
    }
});
