<?php
// Содержимое сайта для админки: сказки, подборки, озвучка, ударения.
// Хранится в api/data/content.json (закрыто от интернета). После каждого сохранения
// сайт пересобирается: js/data.js, audio/manifest.js, skazka/*.html, список на главной, sitemap.xml.

const SITE_DIR = __DIR__ . '/../..';
const CONTENT_FILE = __DIR__ . '/../data/content.json';
const BACKUP_DIR = __DIR__ . '/../data/backups';
const ID_RE = '/^[a-z0-9][a-z0-9-]{0,78}$/';
const BG_LIST = ['bg-1', 'bg-2', 'bg-3', 'bg-4', 'bg-5', 'bg-6'];

/* ---------- чтение и запись ---------- */

function content_load(): array {
    if (is_file(CONTENT_FILE)) {
        $c = json_decode((string)file_get_contents(CONTENT_FILE), true);
        if (is_array($c) && isset($c['stories'])) return content_seed($c);
        throw new RuntimeException('Файл данных сказок повреждён (api/data/content.json)');
    }
    $c = content_import();
    content_save($c, false);
    return content_seed($c);
}

// Новые разделы (басни, загадки) приходят с обновлением кода в api/_inc/seed-*.json — добавляем их один раз.
function content_seed(array $c): array {
    $changed = false;
    $seed = fn($name) => is_file(__DIR__ . "/seed-$name.json") ? (array)json_decode((string)file_get_contents(__DIR__ . "/seed-$name.json"), true) : [];
    foreach (['fables', 'rhymes', 'lullabies'] as $name) {   // басни, потешки, колыбельные — добавляются один раз
        if (!empty($c['seeded'][$name])) continue;
        $have = array_column($c['stories'], 'id');
        foreach ($seed($name) as $f) if (is_array($f) && !in_array($f['id'] ?? '', $have, true)) $c['stories'][] = $f;
        $c['seeded'][$name] = true; $changed = true;
    }
    if (isset($c['riddles']) && !isset($c['extras']['riddles'])) { $c['extras']['riddles'] = $c['riddles']; }
    unset($c['riddles']);
    foreach (array_keys(EXTRA_SECTIONS) as $sec) {
        if (!isset($c['extras'][$sec])) {
            $c['extras'][$sec] = array_values(array_filter($seed($sec), 'is_array'));
            $changed = true;
        }
    }
    if ($changed && is_dir(dirname(CONTENT_FILE))) content_save($c, false);
    return $c;
}

// Виды аудио-записей (раздел сайта): сказки, басни, колыбельные, звуки для сна, потешки и стихи
const KINDS = ['tale' => 'Сказка', 'fable' => 'Басня', 'lullaby' => 'Колыбельная', 'sleep' => 'Звуки для сна', 'rhyme' => 'Потешка / стих'];
// Разделы-карточки: загадки, алфавит, цифры, голоса животных, раскраски
const EXTRA_SECTIONS = ['riddles' => 'Загадки', 'alphabet' => 'Алфавит', 'numbers' => 'Цифры', 'animals' => 'Голоса животных', 'coloring' => 'Раскраски'];
// Слова для страниц: [Заголовок, «слушать …», подпись]
const KIND_WORDS = ['tale' => ['Аудиосказка', 'аудиосказку', 'аудиосказка', 'Слушать сказку'],
    'fable' => ['Басня', 'басню', 'басня', 'Слушать басню'], 'lullaby' => ['Колыбельная', 'колыбельную', 'колыбельная', 'Слушать колыбельную'],
    'sleep' => ['Звуки для сна', 'звуки для сна', 'звуки для сна', 'Включить'], 'rhyme' => ['Стихи для детей', 'стихи', 'стихи для детей', 'Слушать']];
function kind_of(array $s): string { return isset(KINDS[$s['kind'] ?? '']) ? $s['kind'] : 'tale'; }

// Первый запуск: берём то, что уже лежит на сайте (js/data.js, audio/manifest.js, словарь ударений).
function content_import(): array {
    $data = (string)@file_get_contents(SITE_DIR . '/js/data.js');
    $man = (string)@file_get_contents(SITE_DIR . '/audio/manifest.js');
    $col = preg_match('/const COLLECTIONS = (\[.*?\]);/s', $data, $m) ? json_decode($m[1], true) : null;
    $st = preg_match('/const STORIES = (\[.*\]);\s*\/\/ END STORIES/s', $data, $m) ? json_decode($m[1], true) : null;
    $au = preg_match('/const AUDIO = (\{.*\});/s', $man, $m) ? json_decode($m[1], true) : [];
    if (!is_array($col) || !is_array($st)) throw new RuntimeException('Не удалось прочитать js/data.js');
    $stress = [];
    $sf = __DIR__ . '/udareniya.json';
    if (is_file($sf)) {
        foreach ((array)json_decode((string)file_get_contents($sf), true) as $k => $v) {
            if ($k !== '' && $k[0] !== '_' && is_string($v)) $stress[mb_strtolower($k)] = $v;
        }
    }
    return ['version' => 1, 'updated_at' => time(), 'collections' => $col, 'stories' => $st,
            'audio' => is_array($au) ? $au : [], 'stress' => $stress];
}

function write_atomic(string $path, string $text): void {
    $dir = dirname($path);
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $tmp = $path . '.tmp' . bin2hex(random_bytes(3));
    if (file_put_contents($tmp, $text) === false) throw new RuntimeException('Не удалось записать ' . basename($path));
    @chmod($tmp, 0644);
    if (!@rename($tmp, $path)) {
        // Windows не даёт заменить открытый файл — тогда пишем поверх (на хостинге Linux сработает rename)
        @unlink($tmp);
        if (file_put_contents($path, $text, LOCK_EX) === false) throw new RuntimeException('Не удалось заменить ' . basename($path));
    }
}

function jenc($v, bool $pretty = true): string {
    return json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | ($pretty ? JSON_PRETTY_PRINT : 0));
}

function content_save(array $c, bool $backup = true): void {
    if ($backup && is_file(CONTENT_FILE)) {
        if (!is_dir(BACKUP_DIR)) mkdir(BACKUP_DIR, 0700, true);
        copy(CONTENT_FILE, BACKUP_DIR . '/content-' . date('Ymd-His') . '.json');
        $old = glob(BACKUP_DIR . '/content-*.json') ?: [];
        sort($old);
        foreach (array_slice($old, 0, max(0, count($old) - 40)) as $f) @unlink($f);   // храним 40 последних копий
    }
    $c['updated_at'] = time();
    write_atomic(CONTENT_FILE, jenc($c));
}

// Изменение содержимого под замком: две вкладки админки не перезапишут друг друга.
function content_update(callable $fn): array {
    $dir = dirname(CONTENT_FILE);
    if (!is_dir($dir)) mkdir($dir, 0700, true);
    $lock = fopen($dir . '/content.lock', 'c');
    flock($lock, LOCK_EX);
    try {
        $c = content_load();
        $c = $fn($c);
        content_save($c);
        site_build($c);
        return $c;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function story_index(array $c, string $id): int {
    foreach ($c['stories'] as $i => $s) if ($s['id'] === $id) return $i;
    return -1;
}

/* ---------- ударения ---------- */

function mb_ucfirst1(string $s): string { return mb_strtoupper(mb_substr($s, 0, 1)) . mb_substr($s, 1); }
function is_upper1(string $s): bool { $f = mb_substr($s, 0, 1); return $f !== mb_strtolower($f); }

function apply_stress(string $text, array $stress): string {
    if (!$stress) return $text;
    foreach ($stress as $key => $repl) {                       // сочетания с дефисом/пробелом
        if (preg_match('/[-\s]/u', (string)$key)) {
            $text = preg_replace_callback('/' . preg_quote((string)$key, '/') . '/iu',
                fn($m) => is_upper1($m[0]) ? mb_ucfirst1($repl) : $repl, $text);
        }
    }
    return preg_replace_callback('/[А-Яа-яЁё]+(?!\x{0301})/u', function ($m) use ($stress) {
        $w = $m[0];
        $r = $stress[mb_strtolower($w)] ?? null;
        if (!$r) return $w;
        return is_upper1($w) ? mb_ucfirst1($r) : $r;
    }, $text);
}

/* ---------- озвучка MiniMax ---------- */

function tts_chunks(array $story, array $stress): array {
    $max = 8000;   // MiniMax принимает до 10 000 символов за раз — берём с запасом
    $title = $story['tts_title'] ?? $story['title'];
    $parts = [apply_stress("$title.", $stress), '<#0.8#>', apply_stress($story['author'] . '.', $stress), '<#1.5#>'];
    foreach ($story['text'] as $i => $p) {
        if ($i) $parts[] = '<#1.0#>';
        $parts[] = apply_stress($p, $stress);
    }
    $chunks = []; $cur = '';
    foreach ($parts as $part) {
        if ($cur !== '' && mb_strlen($cur) + mb_strlen($part) + 1 > $max) {
            $chunks[] = trim(preg_replace('/<#1\.0#>\s*$/', '', trim($cur)));
            $cur = '';
        }
        $cur .= $part . "\n";
    }
    if (trim($cur) !== '') $chunks[] = trim($cur);
    return $chunks;
}

function tts_length(array $story): int {
    $n = mb_strlen(($story['tts_title'] ?? $story['title']) . $story['author']) + 2;
    foreach ($story['text'] as $p) $n += mb_strlen($p);
    return $n;
}

function minimax_synth(string $text, array $mm): array {
    $body = [
        'model' => $mm['model'], 'text' => $text, 'stream' => false, 'language_boost' => 'Russian', 'output_format' => 'hex',
        'voice_setting' => ['voice_id' => $mm['voice'], 'speed' => $mm['speed'], 'vol' => 1.0, 'pitch' => 0],
        'audio_setting' => ['sample_rate' => 32000, 'bitrate' => 64000, 'format' => 'mp3', 'channel' => 1],
    ];
    $ch = curl_init($mm['url'] ?? 'https://api.minimax.io/v1/t2a_v2');
    curl_setopt_array($ch, [
        CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 300, CURLOPT_CONNECTTIMEOUT => 20,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $mm['key'], 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE),
    ]);
    $raw = curl_exec($ch);
    $err = curl_error($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($raw === false) throw new UserError('Не удалось связаться с MiniMax: ' . $err);
    $r = json_decode((string)$raw, true);
    $st = $r['base_resp']['status_code'] ?? null;
    if ($code !== 200 || $st !== 0) {
        $hints = [1004 => 'ключ не подошёл — проверьте minimax_key в config.local.php',
                  1008 => 'на балансе MiniMax нет денег (или ключ не от M Plan)',
                  1002 => 'слишком частые запросы — подождите минуту', 1039 => 'лимит запросов — подождите минуту',
                  2013 => 'неверные параметры голоса'];
        $msg = 'MiniMax ответил ошибкой ' . ($st ?? "HTTP $code") . (isset($r['base_resp']['status_msg']) ? ': ' . $r['base_resp']['status_msg'] : '');
        throw new UserError($msg . (isset($hints[$st]) ? ' (' . $hints[$st] . ')' : ''));
    }
    $audio = hex2bin((string)($r['data']['audio'] ?? ''));
    if (!$audio) throw new UserError('MiniMax прислал пустую запись');
    return [$audio, ($r['extra_info']['audio_length'] ?? 0) / 1000, (int)($r['extra_info']['usage_characters'] ?? 0)];
}

class UserError extends RuntimeException {}

/* ---------- озвучка Яндекс SpeechKit (API v3) ---------- */

// Голоса для выбора в админке. roles — амплуа голоса (пустое = обычное).
const VOICES = [
    ['provider' => 'yandex', 'voice' => 'alena',  'name' => 'Алёна',  'roles' => ['', 'good']],
    ['provider' => 'yandex', 'voice' => 'marina', 'name' => 'Марина', 'roles' => ['', 'friendly', 'whisper']],
    ['provider' => 'yandex', 'voice' => 'dasha',  'name' => 'Даша',   'roles' => ['', 'good', 'friendly']],
    ['provider' => 'yandex', 'voice' => 'lera',   'name' => 'Лера',   'roles' => ['', 'friendly']],
    ['provider' => 'yandex', 'voice' => 'masha',  'name' => 'Маша',   'roles' => ['good', 'friendly', 'strict']],
    ['provider' => 'yandex', 'voice' => 'julia',  'name' => 'Юлия',   'roles' => ['', 'strict']],
    ['provider' => 'yandex', 'voice' => 'jane',   'name' => 'Джейн',  'roles' => ['', 'good']],
    ['provider' => 'yandex', 'voice' => 'omazh',  'name' => 'Омаж',   'roles' => ['']],
    ['provider' => 'minimax', 'voice' => 'Russian_Gentle_Storyteller_v3', 'name' => 'MiniMax Gentle Storyteller (прежний)', 'roles' => ['']],
];

// Какой голос сейчас выбран для новых озвучек (хранится в content.json → voice).
function voice_settings(array $c): array {
    $v = (array)($c['voice'] ?? []);
    $def = ['provider' => 'minimax', 'voice' => (string)(cfg()['minimax']['voice'] ?? 'Russian_Gentle_Storyteller_v3'), 'role' => '', 'speed' => 0.9];
    return array_merge($def, array_intersect_key($v, $def));
}

function clean_voice(array $v): array {
    foreach (VOICES as $known) {
        if ($known['provider'] === ($v['provider'] ?? '') && $known['voice'] === ($v['voice'] ?? '')) {
            $role = in_array($v['role'] ?? '', $known['roles'], true) ? (string)$v['role'] : $known['roles'][0];
            $speed = max(0.6, min(1.3, round((float)($v['speed'] ?? 0.9), 2)));
            return ['provider' => $known['provider'], 'voice' => $known['voice'], 'role' => $role, 'speed' => $speed];
        }
    }
    throw new UserError('Неизвестный голос');
}

function key_ok(?string $k): bool { return $k !== null && trim($k) !== '' && mb_stripos($k, 'ВСТАВЬТЕ') === false; }

// «лиса́» → «лис+а» (так SpeechKit понимает ударение)
function yandex_markup(string $text): string {
    $text = preg_replace('/([аеёиоуыэюяАЕЁИОУЫЭЮЯ])\x{0301}/u', '+$1', $text);
    return str_replace(["\r", "\n"], ' ', $text);
}

// Текст сказки → куски до ~240 символов по границам предложений; паузы между абзацами — sil<[мс]>.
function yandex_chunks(array $story, array $stress): array {
    $max = 240;
    $title = $story['tts_title'] ?? $story['title'];
    $paras = [[apply_stress("$title.", $stress), 0], [apply_stress($story['author'] . '.', $stress), 800]];
    foreach ($story['text'] as $i => $p) $paras[] = [apply_stress($p, $stress), $i === 0 ? 1500 : 1000];
    $chunks = [];
    foreach ($paras as [$p, $pause]) {
        $p = yandex_markup(trim($p));
        $sentences = preg_split('/(?<=[.!?…»])\s+/u', $p, -1, PREG_SPLIT_NO_EMPTY);
        $cur = $pause ? "sil<[$pause]> " : '';
        foreach ($sentences as $s) {
            while (mb_strlen($s) > $max) {                              // очень длинное предложение — режем по запятой/пробелу
                $cut = mb_substr($s, 0, $max);
                $pos = max((int)mb_strrpos($cut, ', '), (int)mb_strrpos($cut, ' '));
                if ($pos < 40) $pos = $max;
                if (trim($cur) !== '' && $cur !== "sil<[$pause]> ") { $chunks[] = trim($cur); $cur = ''; }
                $chunks[] = trim($cur . mb_substr($s, 0, $pos + 1)); $cur = '';
                $s = ltrim(mb_substr($s, $pos + 1));
            }
            if (mb_strlen($cur) + mb_strlen($s) + 1 > $max && trim(preg_replace('/sil<\[\d+\]>/', '', $cur)) !== '') {
                $chunks[] = trim($cur); $cur = '';
            }
            $cur .= $s . ' ';
        }
        if (trim(preg_replace('/sil<\[\d+\]>/', '', $cur)) !== '') $chunks[] = trim($cur);
    }
    return $chunks;
}

function yandex_synth(string $text, array $v): string {
    $key = (string)(cfg()['yandex']['key'] ?? '');
    if (!key_ok($key)) throw new UserError('Ключ Яндекс SpeechKit не настроен. Впишите его в api/_inc/config.local.php (yandex → key).');
    $hints = [['voice' => $v['voice']], ['speed' => (float)$v['speed']]];
    if ($v['role'] !== '') $hints[] = ['role' => $v['role']];
    $body = ['text' => $text, 'hints' => $hints, 'unsafeMode' => true, 'loudnessNormalizationType' => 'LUFS',
             'outputAudioSpec' => ['containerAudio' => ['containerAudioType' => 'MP3']]];
    $ch = curl_init(cfg()['yandex']['url'] ?? 'https://tts.api.cloud.yandex.net/tts/v3/utteranceSynthesis');
    curl_setopt_array($ch, [
        CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 120, CURLOPT_CONNECTTIMEOUT => 20,
        CURLOPT_HTTPHEADER => ['Authorization: Api-Key ' . $key, 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE),
    ]);
    $raw = curl_exec($ch);
    $err = curl_error($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($raw === false) throw new UserError('Не удалось связаться с Яндекс SpeechKit: ' . $err);
    $audio = '';
    $msg = '';
    // ответ — несколько JSON-объектов подряд (по строкам), в каждом кусок звука в base64
    foreach (preg_split('/\r?\n/', trim((string)$raw)) as $line) {
        $j = json_decode($line, true);
        if (!is_array($j)) continue;
        if (isset($j['result']['audioChunk']['data'])) $audio .= base64_decode($j['result']['audioChunk']['data']);
        if (isset($j['error'])) $msg = (string)($j['error']['message'] ?? json_encode($j['error'], JSON_UNESCAPED_UNICODE));
        if (isset($j['message']) && !isset($j['result'])) $msg = (string)$j['message'];
    }
    if ($code !== 200 || $audio === '') {
        $hint = [401 => 'ключ не подошёл — проверьте yandex → key в config.local.php',
                 403 => 'у сервисного аккаунта нет роли ai.speechkit-tts.user или не подключена оплата',
                 429 => 'слишком частые запросы — подождите минуту'][$code] ?? '';
        throw new UserError("Яндекс SpeechKit ответил ошибкой $code" . ($msg ? ": $msg" : '') . ($hint ? " ($hint)" : ''));
    }
    return $audio;
}

// Длительность mp3 в секундах (по кадрам MPEG Layer III).
function mp3_seconds(string $b): float {
    $n = strlen($b); $p = 0; $sec = 0.0;
    if ($n > 10 && substr($b, 0, 3) === 'ID3') {
        $p = 10 + (((ord($b[6]) & 0x7f) << 21) | ((ord($b[7]) & 0x7f) << 14) | ((ord($b[8]) & 0x7f) << 7) | (ord($b[9]) & 0x7f));
    }
    $br = [1 => [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2 => [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
    $sr = [3 => [44100, 48000, 32000], 2 => [22050, 24000, 16000], 0 => [11025, 12000, 8000]];
    while ($p + 4 <= $n) {
        if (ord($b[$p]) !== 0xFF || (ord($b[$p + 1]) & 0xE0) !== 0xE0) { $p++; continue; }
        $h1 = ord($b[$p + 1]); $h2 = ord($b[$p + 2]);
        $ver = ($h1 >> 3) & 3; $layer = ($h1 >> 1) & 3;
        $bi = ($h2 >> 4) & 15; $si = ($h2 >> 2) & 3; $pad = ($h2 >> 1) & 1;
        if ($ver === 1 || $layer !== 1 || $bi === 0 || $bi === 15 || $si === 3) { $p++; continue; }
        $kbps = $br[$ver === 3 ? 1 : 2][$bi]; $rate = $sr[$ver][$si];
        $spf = $ver === 3 ? 1152 : 576;
        $len = intdiv((int)($spf / 8 * $kbps * 1000), $rate) + $pad;
        if ($len < 4) { $p++; continue; }
        $sec += $spf / $rate;
        $p += $len;
    }
    return $sec;
}

// Озвучить сказку выбранным голосом: [mp3, секунды, символов, narrator]
function synth_story(array $story, array $c): array {
    $v = voice_settings($c);
    $stress = $c['stress'] ?? [];
    if ($v['provider'] === 'yandex') {
        $audio = ''; $chars = 0;
        foreach (yandex_chunks($story, $stress) as $chunk) {
            $audio .= yandex_synth($chunk, $v);
            $chars += mb_strlen(preg_replace('/sil<\[\d+\]>/', '', $chunk));
        }
        return [$audio, mp3_seconds($audio), $chars, 'yandex'];
    }
    $mm = cfg()['minimax'] ?? [];
    if (!key_ok($mm['key'] ?? null)) throw new UserError('Ключ MiniMax не настроен (config.local.php → minimax → key).');
    $mm = array_merge($mm, ['voice' => $v['voice'], 'speed' => $v['speed']]);
    $audio = ''; $seconds = 0.0; $chars = 0;
    foreach (tts_chunks($story, $stress) as $chunk) {
        [$part, $sec, $n] = minimax_synth($chunk, $mm);
        $audio .= $part; $seconds += $sec; $chars += $n;
    }
    return [$audio, $seconds, $chars, 'minimax'];
}

// Озвучить короткий текст выбранным голосом (загадка, буква, цифра, животное): [mp3, секунды, narrator]
function synth_text(string $text, array $c): array {
    $v = voice_settings($c);
    $stress = $c['stress'] ?? [];
    $text = trim(preg_replace('/\s*\n\s*/u', '. ', trim($text)));
    if ($text === '') throw new UserError('Нечего озвучивать — заполните текст');
    if ($v['provider'] === 'yandex') {
        $audio = '';
        foreach (yandex_chunks(['title' => '', 'author' => '', 'text' => [$text]], $stress) as $i => $chunk) {
            $chunk = trim(preg_replace('/^sil<\[\d+\]>\s*/', '', $chunk));
            if ($chunk === '' || $chunk === '.') continue;
            $audio .= yandex_synth($chunk, $v);
        }
        return [$audio, mp3_seconds($audio), 'yandex'];
    }
    $mm = cfg()['minimax'] ?? [];
    if (!key_ok($mm['key'] ?? null)) throw new UserError('Ключ MiniMax не настроен (config.local.php → minimax → key).');
    [$audio, $sec] = minimax_synth(apply_stress($text, $stress), array_merge($mm, ['voice' => $v['voice'], 'speed' => $v['speed']]));
    return [$audio, $sec ?: mp3_seconds($audio), 'minimax'];
}

// Короткая проба голоса (не сохраняется)
function synth_sample(string $text, array $v, array $stress): string {
    $text = mb_substr(trim($text), 0, 400);
    if ($text === '') throw new UserError('Нет текста для пробы');
    if ($v['provider'] === 'yandex') {
        $story = ['title' => '', 'author' => '', 'text' => [$text]];
        $audio = '';
        foreach (array_slice(yandex_chunks($story, $stress), 2) as $chunk) $audio .= yandex_synth(preg_replace('/^sil<\[\d+\]>\s*/', '', $chunk), $v);
        return $audio;
    }
    $mm = cfg()['minimax'] ?? [];
    if (!key_ok($mm['key'] ?? null)) throw new UserError('Ключ MiniMax не настроен (config.local.php → minimax → key).');
    return minimax_synth(apply_stress($text, $stress), array_merge($mm, ['voice' => $v['voice'], 'speed' => $v['speed']]))[0];
}

/* ---------- сборка сайта ---------- */

function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }

function public_stories(array $c): array {
    $out = [];
    foreach ($c['stories'] as $s) {
        if (!empty($s['hidden'])) continue;
        unset($s['hidden']);
        $out[] = $s;
    }
    return $out;
}

function cover_html(array $s, string $class, string $prefix): string {
    if (!empty($s['cover'])) {
        return '<div class="' . $class . ' ' . h($s['bg']) . ' has-cover" style="background-image:url(\'' . h($prefix . $s['cover']) . '\')"></div>';
    }
    return '<div class="' . $class . ' ' . h($s['bg']) . '">' . h($s['emoji']) . '</div>';
}

// Плеер прямо на странице сказки: один тап — и сказка играет здесь же (js/tale.js)
function tale_player(string $sid, string $title, array $a, string $listen, string $ver, string $base): string {
    $sec = (int)($a['seconds'] ?? 0);
    $dur = sprintf('%d:%02d', intdiv($sec, 60), $sec % 60);
    $art = $base ? "$base/icons/icon-512.png" : '../icons/icon-512.png';
    $html = <<<'HTML'
      <div class="tale__listen tp" id="tp" data-id="{sid}" data-title="{title}" data-sec="{sec}" data-art="{art}">
        <audio id="tpAudio" src="../{file}" preload="auto"></audio>
        <button class="btn btn--main tp-play" id="tpPlay" type="button" aria-label="Слушать">
          <svg class="tp-i-play" width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg><svg class="tp-i-pause" width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
          <span id="tpLabel">{listen}</span>
        </button>
        <div class="tp-bar">
          <button class="ctrl" id="tpBack" type="button" aria-label="Назад 15 секунд"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><text x="12" y="15.5" font-size="7" fill="currentColor" stroke="none" text-anchor="middle" font-family="Nunito" font-weight="800">15</text></svg></button>
          <span class="tp-time" id="tpCur">0:00</span>
          <input class="seek tp-seek" id="tpSeek" type="range" min="0" max="1000" value="0" aria-label="Перемотка">
          <span class="tp-time" id="tpDur">{dur}</span>
          <button class="ctrl" id="tpFwd" type="button" aria-label="Вперёд 15 секунд"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/><text x="12" y="15.5" font-size="7" fill="currentColor" stroke="none" text-anchor="middle" font-family="Nunito" font-weight="800">15</text></svg></button>
        </div>
        <a class="tp-more" href="../#{sid}">Слушать на главной — с таймером сна и сказками подряд</a>
      </div>
      <script src="../js/tale.js?v={ver}" defer></script>
HTML;
    return strtr($html, ['{sid}' => h($sid), '{title}' => h($title), '{file}' => h($a['file']), '{sec}' => $sec, '{dur}' => $dur,
                         '{art}' => h($art), '{listen}' => h($listen), '{ver}' => h($ver)]);
}

function site_build(array $c): array {
    $cfg = cfg();
    $base = rtrim((string)($cfg['base_url'] ?? ''), '/');
    $stories = public_stories($c);
    $audio = $c['audio'];

    // данные для страницы
    $js = "/* ===== Данные сайта «Сказочный домик» =====\n"
        . "   Этот файл собирает админка сайта (/admin/) — правьте сказки там.\n"
        . "   Блок STORIES записан в формате JSON. tags — id подборок из COLLECTIONS. */\n\n"
        . 'const COLLECTIONS = ' . jenc($c['collections']) . ";\n\n"
        . 'const STORIES = ' . jenc($stories) . ";\n// END STORIES\n\n"
        . "/* Разделы-карточки: загадки, алфавит, цифры, животные, раскраски (правятся в админке) */\nconst EXTRAS = " . jenc((object)($c['extras'] ?? [])) . ";\n";
    write_atomic(SITE_DIR . '/js/data.js', $js);
    $pub_audio = [];
    foreach ($stories as $s) if (isset($audio[$s['id']])) $pub_audio[$s['id']] = $audio[$s['id']];
    write_atomic(SITE_DIR . '/audio/manifest.js',
        "/* Озвучка сказок. narrator: minimax = нейроголос MiniMax, live = живая запись, tts = временный голос Windows. */\nconst AUDIO = "
        . jenc((object)$pub_audio) . ";\n");

    $index = (string)file_get_contents(SITE_DIR . '/index.html');
    $ver = preg_match('/style\.css\?v=(\d+)/', $index, $m) ? $m[1] : '1';
    $metrika = preg_match('/[ \t]*<!-- Yandex\.Metrika counter.*?<!-- \/metrika-cookie -->/s', $index, $m) ? $m[0] : '';
    $cols = [];
    foreach ($c['collections'] as $col) $cols[$col['id']] = $col;
    $tales = array_values(array_filter($stories, fn($s) => isset($audio[$s['id']])));
    $mins = function ($id) use ($audio) { $sec = (int)($audio[$id]['seconds'] ?? 0); return $sec ? max(1, (int)round($sec / 60)) : null; };

    $dir = SITE_DIR . '/skazka';
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $keep = [];
    foreach ($tales as $s) {
        $sid = $s['id'];
        $keep["$sid.html"] = true;
        $m_ = $mins($sid);
        $plain = str_replace("\n", ' ', implode(' ', $s['text']));
        $cut = mb_substr($plain, 0, 120);
        $cut = mb_strrpos($cut, ' ') !== false ? mb_substr($cut, 0, mb_strrpos($cut, ' ')) : $cut;
        $folk = preg_match('/^(Русская|Украинская)/u', $s['author']);
        $fable = kind_of($s) !== 'tale';
        [$kw1, $kw2, $kw3, $listen] = KIND_WORDS[kind_of($s)];
        $desc = "$kw1 «{$s['title']}» (" . ($folk ? mb_strtolower($s['author']) : $s['author']) . ') — слушать онлайн бесплатно'
              . ($m_ ? ", $m_ мин" : '') . '. ' . $cut . '…';
        $tags = '';
        foreach ($s['tags'] as $t) if (isset($cols[$t])) $tags .= '<span class="chip">' . h($cols[$t]['emoji']) . ' ' . h($cols[$t]['title']) . '</span>';
        $text = '';
        foreach ($s['text'] as $p) $text .= '<p>' . h($p) . '</p>';
        $same = array_values(array_filter($tales, fn($o) => kind_of($o) === kind_of($s)));
        $others = array_values(array_filter($same, fn($o) => $o['id'] !== $sid && ($fable || array_intersect($o['tags'], $s['tags']))));
        $others = array_slice($others, 0, 3);
        foreach ($same as $o) {
            if (count($others) >= 3) break;
            if ($o['id'] !== $sid && !in_array($o, $others, true)) $others[] = $o;
        }
        $more = '';
        foreach ($others as $o) {
            $more .= "\n        <a class=\"story\" href=\"" . h($o['id']) . ".html\">\n          " . cover_html($o, 'story__img', '../')
                . "\n          <div class=\"story__body\"><div class=\"story__title\">" . h($o['title']) . "</div>\n          <div class=\"story__meta\">"
                . ($mins($o['id']) ?? '') . " мин</div></div>\n        </a>";
        }
        $canonical = $base ? "<link rel=\"canonical\" href=\"$base/skazka/$sid.html\">\n  " : '';
        $og_url = $base ? "<meta property=\"og:url\" content=\"$base/skazka/$sid.html\">\n  " : '';
        $img = !empty($s['cover']) ? $s['cover'] : 'icons/icon-512.png';
        $og_img = $base ? "<meta property=\"og:image\" content=\"$base/" . h($img) . "\">\n  " : '';
        $ld = [
            '@context' => 'https://schema.org', '@type' => 'AudioObject', 'name' => $s['title'], 'description' => $desc, 'inLanguage' => 'ru',
            'contentUrl' => ($base ? "$base/" : '../') . $audio[$sid]['file'], 'encodingFormat' => 'audio/mpeg',
            'duration' => 'PT' . (int)($audio[$sid]['seconds'] ?? 0) . 'S',
            'author' => ['@type' => $folk ? 'Organization' : 'Person', 'name' => $s['author']],
            'audience' => ['@type' => 'PeopleAudience', 'suggestedMaxAge' => 7],
        ];
        $ldj = str_replace('</', '<\/', json_encode($ld, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        $title = h($s['title']);
        $page = <<<HTML
<!DOCTYPE html>
<!-- Эта страница создана автоматически админкой сайта — правьте сказку в /admin/, а не этот файл. -->
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#17153a">
  <title>$title — слушать $kw2 онлайн | Сказочный домик</title>
  <meta name="description" content="@@DESC@@">
  {$canonical}<meta property="og:type" content="article">
  <meta property="og:title" content="$title — $kw3 | Сказочный домик">
  <meta property="og:description" content="@@DESC@@">
  {$og_url}{$og_img}<link rel="manifest" href="../manifest.webmanifest">
  <link rel="icon" href="../icons/favicon.png" type="image/png">
  <link rel="apple-touch-icon" href="../icons/apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Comfortaa:wght@700&family=Nunito:wght@400;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../css/style.css?v=$ver">
  <script type="application/ld+json">$ldj</script>
</head>
<body style="padding-bottom: 20px">
$metrika
  <header class="header">
    <div class="container header__inner">
      <a class="logo" href="../">
        <svg class="logo__mark" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M6 19 20 7l14 12" fill="none" stroke="#f5b04a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M10 17v15a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V17" fill="#f1efff"/>
          <rect x="16.5" y="21" width="7" height="7" rx="1.5" fill="#f5b04a"/>
          <path d="M20 21v7M16.5 24.5h7" stroke="#f1efff" stroke-width="1.2"/>
          <path d="M33 3.5a4.5 4.5 0 1 0 3.5 7.3A3.6 3.6 0 0 1 33 3.5z" fill="#f5b04a"/>
        </svg>
        <span class="logo__text">Сказочный <span>домик</span></span>
      </a>
    </div>
  </header>
  <!-- Меню слева (на телефоне — панель внизу) -->
  <nav class="sidebar" id="sidebar" aria-label="Меню">
    <a class="side-link" href="../#/" data-view="home"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/></svg><span>Главная</span></a>
    <a class="side-link" href="../#/my" data-view="my"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.3-8.8-8.5C2 8.4 4 5.5 7 5.5c1.9 0 3.2 1 4 2.2.8-1.2 2.1-2.2 4-2.2 3 0 5 2.9 3.8 6C19 15.7 12 20 12 20z"/></svg><span>Мои сказки</span></a>
    <a class="side-link side-link--cats" href="../#/cats" data-view="cats"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg><span>Категории</span></a>
    <a class="side-link" href="../#/sub" data-view="sub"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/></svg><span>Подписка</span></a>
    <a class="side-link" href="../#/login" data-view="login"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg><span id="accLabel">Войти</span></a>
    <div class="side-cats" aria-label="Категории">
      <div class="side-title">Категории</div>
      <a class="cat-link" href="../#/" data-cat="skazki"><span class="cat-link__ico" aria-hidden="true">📚</span><span>Сказки</span></a>
      <a class="cat-link" href="../#/c/lullabies" data-cat="lullabies"><span class="cat-link__ico" aria-hidden="true">🌙</span><span>Колыбельные</span></a>
      <a class="cat-link" href="../#/c/sleep" data-cat="sleep"><span class="cat-link__ico" aria-hidden="true">🌧</span><span>Звуки для сна</span></a>
      <a class="cat-link" href="../#/c/coloring" data-cat="coloring"><span class="cat-link__ico" aria-hidden="true">🎨</span><span>Раскраски</span></a>
      <a class="cat-link" href="../#/c/riddles" data-cat="riddles"><span class="cat-link__ico" aria-hidden="true">❓</span><span>Загадки</span></a>
      <a class="cat-link" href="../#/c/fables" data-cat="fables"><span class="cat-link__ico" aria-hidden="true">🦊</span><span>Басни</span></a>
      <a class="cat-link" href="../#/c/alphabet" data-cat="alphabet"><span class="cat-link__ico" aria-hidden="true">🔤</span><span>Алфавит</span></a>
      <a class="cat-link" href="../#/c/numbers" data-cat="numbers"><span class="cat-link__ico" aria-hidden="true">🔢</span><span>Цифры</span></a>
      <a class="cat-link" href="../#/c/animals" data-cat="animals"><span class="cat-link__ico" aria-hidden="true">🐮</span><span>Голоса животных</span></a>
      <a class="cat-link" href="../#/c/rhymes" data-cat="rhymes"><span class="cat-link__ico" aria-hidden="true">👐</span><span>Потешки и стихи</span></a>
    </div>
  </nav>
  <main class="container">
    <article class="tale">
      <nav class="crumbs"><a href="../">Все сказки</a> / $title</nav>
      @@COVER@@
      <h1>$title</h1>
      <p class="tale__meta">@@META@@</p>
@@PLAYER@@
      <div class="tale__tags">$tags</div>
      <div class="tale__text">$text</div>
      <aside class="ad-slot" data-ad="tale" hidden aria-label="Реклама"><div class="ad-slot__label">Реклама</div><div class="ad-slot__box"></div></aside>
      <script src="../js/ads.js?v=$ver" defer></script>
      <section class="tale__more">
        <h2>Послушайте ещё</h2>
        <div class="stories">$more
        </div>
      </section>
    </article>
    <footer class="footer">© «Сказочный домик» — аудиосказки для детей на ночь</footer>
  </main>
</body>
</html>

HTML;
        $page = strtr($page, [
            '@@DESC@@' => h($desc),
            '@@COVER@@' => cover_html($s, 'tale__cover', '../'),
            '@@PLAYER@@' => tale_player($sid, $s['title'], $audio[$sid], $listen, $ver, $base),
            '@@META@@' => h($s['author']) . ($m_ ? " · $m_ мин" : '') . " · $kw3",
        ]);
        write_atomic("$dir/$sid.html", $page);
    }
    foreach (glob("$dir/*.html") ?: [] as $f) if (!isset($keep[basename($f)])) @unlink($f);

    // список «Все сказки» на главной
    $items = [];
    foreach ($tales as $s) $items[] = '        <li><a href="skazka/' . h($s['id']) . '.html">' . h($s['title']) . '</a></li>';
    $block = "<!-- TALES-LIST:START (генерирует сборка сайта) -->\n      <ul>\n" . implode("\n", $items) . "\n      </ul>\n      <!-- TALES-LIST:END -->";
    $new = preg_replace_callback('/<!-- TALES-LIST:START.*?<!-- TALES-LIST:END -->/s', fn() => $block, $index, 1, $n);
    if ($n !== 1) $new = $index;
    // Хостинг отдаёт .js с кэшем на год — поэтому у файлов с данными свой номер версии, новый после каждого сохранения
    $dv = substr(md5($js . jenc((object)$pub_audio, false)), 0, 8);
    $new = preg_replace('#(js/data\.js|audio/manifest\.js)\?v=[A-Za-z0-9.-]+#', '$1?v=' . $dv, $new);
    if ($new !== $index) write_atomic(SITE_DIR . '/index.html', $new);

    if ($base) {
        $xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n  <url><loc>$base/</loc></url>\n";
        foreach ($tales as $s) $xml .= "  <url><loc>$base/skazka/{$s['id']}.html</loc></url>\n";
        write_atomic(SITE_DIR . '/sitemap.xml', $xml . "</urlset>\n");
        write_atomic(SITE_DIR . '/robots.txt', "User-agent: *\nDisallow: /tools/\nDisallow: /admin/\nDisallow: /api/\nSitemap: $base/sitemap.xml\n");
    }
    return ['tales' => count($tales), 'built_at' => time()];
}
