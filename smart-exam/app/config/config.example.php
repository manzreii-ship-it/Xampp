<?php
declare(strict_types=1);

// Copy this file to config.php or run /installer/ to generate automatically.
return [
    'db' => [
        'host'     => 'sqlXXX.infinityfree.com',
        'port'     => '3306',
        'database' => 'if0_XXXXXXXX_smart_exam',
        'username' => 'if0_XXXXXXXX',
        'password' => 'CHANGE_THIS_DB_PASSWORD',
        'charset'  => 'utf8mb4',
    ],
    'app' => [
        'name'            => 'SMART EXAM',
        'school'          => 'SMK PATRIOT 1 BEKASI',
        'base_url'        => '', // Optional e.g. https://ujian.smkpatriot1bekasi.sch.id
        'session_name'    => 'SMARTEXAM_SESSID',
        'session_minutes' => 180,
        'upload_max_bytes'=> 2097152, // 2 MB
    ],
];
