<?php
// Настройки личного кабинета «Сказочного домика».
// По умолчанию (на этом компьютере) — база SQLite в api/data/.
// На хостинге создайте рядом файл config.local.php (по образцу config.local.example.php) с данными MySQL.
// config.local.php НЕ попадает в git и в архив для загрузки — его заполняют один раз прямо на хостинге.

$cfg = [
    'db' => [
        'driver' => 'sqlite',
        'path'   => __DIR__ . '/../data/skazki.sqlite',
    ],
    'auth_days'       => 30,        // сколько дней помнить вход
    'consent_version' => '2026-11-06',
    'cookie_secure'   => null,      // null — автоматически (https → да)
    'base_url'        => 'https://xn----7sbnkhdegqgke4a2gxc.xn--p1ai',   // адрес сайта (для sitemap и ссылок)
    // Админка (/admin/): почты аккаунтов с правами администратора. Заполняется в config.local.php.
    'admin_emails'    => [],
    // Озвучка из админки. Ключ MiniMax — только в config.local.php на хостинге.
    'minimax' => [
        'key'   => '',
        'voice' => 'Russian_Gentle_Storyteller_v3',
        'model' => 'speech-2.8-hd',
        'speed' => 0.9,
    ],
    // Озвучка Яндекс SpeechKit. Ключ (API-ключ сервисного аккаунта) — только в config.local.php на хостинге.
    'yandex' => [
        'key' => '',
        'url' => 'https://tts.api.cloud.yandex.net/tts/v3/utteranceSynthesis',
    ],
];

$local = __DIR__ . '/config.local.php';
if (is_file($local)) {
    $cfg = array_replace_recursive($cfg, require $local);
}
return $cfg;
