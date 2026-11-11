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
        if (is_array($c) && isset($c['stories'])) return $c;
        throw new RuntimeException('Файл данных сказок повреждён (api/data/content.json)');
    }
    $c = content_import();
    content_save($c, false);
    return $c;
}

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
        . 'const STORIES = ' . jenc($stories) . ";\n// END STORIES\n";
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
        $desc = "Аудиосказка «{$s['title']}» (" . ($folk ? mb_strtolower($s['author']) : $s['author']) . ') — слушать онлайн бесплатно'
              . ($m_ ? ", $m_ мин" : '') . '. ' . $cut . '…';
        $tags = '';
        foreach ($s['tags'] as $t) if (isset($cols[$t])) $tags .= '<span class="chip">' . h($cols[$t]['emoji']) . ' ' . h($cols[$t]['title']) . '</span>';
        $text = '';
        foreach ($s['text'] as $p) $text .= '<p>' . h($p) . '</p>';
        $others = array_values(array_filter($tales, fn($o) => $o['id'] !== $sid && array_intersect($o['tags'], $s['tags'])));
        $others = array_slice($others, 0, 3);
        foreach ($tales as $o) {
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
  <title>$title — слушать аудиосказку онлайн | Сказочный домик</title>
  <meta name="description" content="@@DESC@@">
  {$canonical}<meta property="og:type" content="article">
  <meta property="og:title" content="$title — аудиосказка | Сказочный домик">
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
    <a class="side-link" href="../#/sub" data-view="sub"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/></svg><span>Подписка</span></a>
    <a class="side-link" href="../#/login" data-view="login"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg><span id="accLabel">Войти</span></a>
  </nav>
  <main class="container">
    <article class="tale">
      <nav class="crumbs"><a href="../">Все сказки</a> / $title</nav>
      @@COVER@@
      <h1>$title</h1>
      <p class="tale__meta">@@META@@</p>
      <div class="tale__listen">
        <a class="btn btn--main" href="../#$sid">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>
          Слушать сказку
        </a>
      </div>
      <div class="tale__tags">$tags</div>
      <div class="tale__text">$text</div>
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
            '@@META@@' => h($s['author']) . ($m_ ? " · $m_ мин" : '') . ' · аудиосказка',
        ]);
        write_atomic("$dir/$sid.html", $page);
    }
    foreach (glob("$dir/*.html") ?: [] as $f) if (!isset($keep[basename($f)])) @unlink($f);

    // список «Все сказки» на главной
    $items = [];
    foreach ($tales as $s) $items[] = '        <li><a href="skazka/' . h($s['id']) . '.html">' . h($s['title']) . '</a></li>';
    $block = "<!-- TALES-LIST:START (генерирует сборка сайта) -->\n      <ul>\n" . implode("\n", $items) . "\n      </ul>\n      <!-- TALES-LIST:END -->";
    $new = preg_replace_callback('/<!-- TALES-LIST:START.*?<!-- TALES-LIST:END -->/s', fn() => $block, $index, 1, $n);
    if ($n === 1 && $new !== $index) write_atomic(SITE_DIR . '/index.html', $new);

    if ($base) {
        $xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n  <url><loc>$base/</loc></url>\n";
        foreach ($tales as $s) $xml .= "  <url><loc>$base/skazka/{$s['id']}.html</loc></url>\n";
        write_atomic(SITE_DIR . '/sitemap.xml', $xml . "</urlset>\n");
        write_atomic(SITE_DIR . '/robots.txt', "User-agent: *\nDisallow: /tools/\nDisallow: /admin/\nDisallow: /api/\nSitemap: $base/sitemap.xml\n");
    }
    return ['tales' => count($tales), 'built_at' => time()];
}
