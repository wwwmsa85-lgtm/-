<?php
// Админка «Сказочного домика» — API. Доступ только для аккаунтов из admin_emails (config.local.php).
// Адреса: api/admin.php?a=state | save_story | delete_story | reorder | upload_audio | remove_audio | voice |
//         voice_sample | save_voice | upload_cover | remove_cover | save_collections | save_stress | rebuild | users | delete_user | backup | restore
declare(strict_types=1);
ini_set('display_errors', '0');   // предупреждения — в журнал хостинга, а не в ответ
require __DIR__ . '/_inc/lib.php';
require __DIR__ . '/_inc/content.php';

function need_admin(): array {
    $u = current_user();
    if (!$u) fail('Нужно войти', 401);
    if (!is_admin($u)) fail('У этого аккаунта нет прав администратора', 403);
    return $u;
}

function clean_story(array $b, array $c, bool $isNew): array {
    $s = [];
    $s['id'] = (string)($b['id'] ?? '');
    if (!preg_match(ID_RE, $s['id'])) throw new UserError('Адрес сказки: только латинские буквы, цифры и дефис');
    foreach (['title' => 'Название', 'author' => 'Автор'] as $k => $label) {
        $s[$k] = trim((string)($b[$k] ?? ''));
        if ($s[$k] === '' || mb_strlen($s[$k]) > 150) throw new UserError("$label: заполните (до 150 символов)");
    }
    $s['emoji'] = trim((string)($b['emoji'] ?? '')) ?: '📖';
    if (mb_strlen($s['emoji']) > 8 || preg_match('/[<>&"\'\s]/', $s['emoji'])) throw new UserError('Значок: один смайлик');
    $s['bg'] = in_array($b['bg'] ?? '', BG_LIST, true) ? $b['bg'] : 'bg-5';
    $colIds = array_column($c['collections'], 'id');
    $s['tags'] = array_values(array_unique(array_filter((array)($b['tags'] ?? []),
        fn($t) => is_string($t) && $t !== 'all' && in_array($t, $colIds, true))));
    $text = [];
    foreach ((array)($b['text'] ?? []) as $p) {
        $p = trim(str_replace("\r", '', (string)$p));
        if ($p !== '') $text[] = $p;
    }
    if (!$text) throw new UserError('Текст сказки пустой');
    if (mb_strlen(implode('', $text)) > 60000) throw new UserError('Текст слишком длинный (больше 60 000 символов)');
    $s['text'] = $text;
    $tts = trim((string)($b['tts_title'] ?? ''));
    if ($tts !== '' && $tts !== $s['title']) $s['tts_title'] = mb_substr($tts, 0, 200);
    if (!empty($b['hidden'])) $s['hidden'] = true;
    $kind = (string)($b['kind'] ?? 'tale');
    if (isset(KINDS[$kind]) && $kind !== 'tale') $s['kind'] = $kind;
    $i = story_index($c, $s['id']);
    if ($isNew && $i >= 0) throw new UserError('Сказка с таким адресом уже есть — придумайте другой');
    if (!$isNew && $i < 0) throw new UserError('Сказка не найдена');
    if (!$isNew && !empty($c['stories'][$i]['cover'])) $s['cover'] = $c['stories'][$i]['cover'];
    return $s;
}

// Удалить старый файл озвучки или обложки (только внутри своих папок).
function drop_file(?string $rel): void {
    if (!$rel || !preg_match('#^(audio|covers)/[a-z0-9][a-z0-9.-]*\.(mp3|jpg|png|webp|pdf)$#', $rel)) return;
    $p = SITE_DIR . '/' . $rel;
    if (is_file($p)) @unlink($p);
}

function upload_error(int $code): string {
    $max = ini_get('upload_max_filesize');
    return [UPLOAD_ERR_INI_SIZE => "Файл слишком большой (хостинг принимает до $max)",
            UPLOAD_ERR_FORM_SIZE => 'Файл слишком большой', UPLOAD_ERR_PARTIAL => 'Файл загрузился не полностью — попробуйте ещё раз',
            UPLOAD_ERR_NO_FILE => 'Файл не выбран'][$code] ?? "Ошибка загрузки файла ($code)";
}

function uploaded(): array {
    $f = $_FILES['file'] ?? null;
    if (!$f || is_array($f['error'])) throw new UserError('Файл не выбран');
    if ($f['error'] !== UPLOAD_ERR_OK) throw new UserError(upload_error((int)$f['error']));
    if (!is_uploaded_file($f['tmp_name'])) throw new UserError('Файл не загрузился');
    return $f;
}


/* ---------- разделы-карточки: загадки, алфавит, цифры, животные, раскраски ---------- */
// Поля, которые пишет админка (тексты). Файлы (audio, image, file) ставятся только загрузкой.
const EXTRA_FIELDS = [
    'riddles'  => ['q' => 300, 'a' => 120, 'emoji' => 8, 'theme' => 20],
    'alphabet' => ['label' => 4, 'title' => 120, 'text' => 600, 'emoji' => 8],
    'numbers'  => ['label' => 4, 'title' => 60, 'text' => 600, 'emoji' => 8],
    'animals'  => ['label' => 40, 'title' => 60, 'text' => 600, 'emoji' => 8],
    'coloring' => ['title' => 120, 'emoji' => 8],
];
const EXTRA_FILES = ['audio', 'seconds', 'narrator', 'image', 'file'];

function need_section(string $sec): void {
    if (!isset(EXTRA_FIELDS[$sec])) throw new UserError('Неизвестный раздел');
}

function clean_extras(string $sec, array $items, array $old): array {
    $oldById = [];
    foreach ($old as $o) if (isset($o['id'])) $oldById[$o['id']] = $o;
    $out = []; $seen = [];
    foreach ($items as $it) {
        if (!is_array($it)) continue;
        $id = (string)($it['id'] ?? '');
        if (!preg_match('/^[a-z0-9][a-z0-9-]{0,40}$/', $id)) $id = substr($sec, 0, 1) . bin2hex(random_bytes(4));
        if (isset($seen[$id])) continue;
        $seen[$id] = true;
        $row = ['id' => $id];
        foreach (EXTRA_FIELDS[$sec] as $f => $max) {
            $v = trim(str_replace("\r", '', (string)($it[$f] ?? '')));
            if (mb_strlen($v) > $max) throw new UserError("Слишком длинный текст: «" . mb_substr($v, 0, 30) . "…»");
            if ($f === 'emoji' && preg_match('/[<>&"\']/', $v)) throw new UserError('Значок: только смайлик');
            if ($v !== '') $row[$f] = $v;
        }
        $main = ['riddles' => 'q', 'coloring' => 'title'][$sec] ?? 'label';
        if (!isset($row[$main])) continue;   // пустые строки пропускаем
        foreach (EXTRA_FILES as $f) if (isset($oldById[$id][$f])) $row[$f] = $oldById[$id][$f];
        $out[] = $row;
    }
    return $out;
}

function extra_index(array $c, string $sec, string $id): int {
    foreach ($c['extras'][$sec] ?? [] as $i => $it) if (($it['id'] ?? '') === $id) return $i;
    return -1;
}

// Сохранить файл для карточки и убрать старый
function set_extra_file(string $sec, string $id, string $field, string $rel, array $extra = []): array {
    $old = null;
    try {
        $c = content_update(function ($c) use ($sec, $id, $field, $rel, $extra, &$old) {
            $i = extra_index($c, $sec, $id);
            if ($i < 0) throw new UserError('Карточка не найдена — сначала сохраните раздел');
            $old = $c['extras'][$sec][$i][$field] ?? null;
            $c['extras'][$sec][$i][$field] = $rel;
            foreach ($extra as $k => $v) $c['extras'][$sec][$i][$k] = $v;
            return $c;
        });
    } catch (Throwable $e) { drop_file($rel); throw $e; }
    if ($old !== $rel) drop_file($old);
    return $c;
}

function day_now(): int { return (int)floor(time() / 86400); }

try {
    $a = $_GET['a'] ?? '';
    need_admin();

    switch ($a) {
        case 'state': {
            $c = content_load();
            $today = day_now();
            $plays = [];
            $st = db()->prepare('SELECT tale, day, n FROM plays WHERE day > ?');
            $st->execute([$today - 30]);
            $byDay = array_fill(0, 30, 0);
            foreach ($st->fetchAll() as $r) {
                $d = $today - (int)$r['day'];
                $plays[$r['tale']]['d30'] = ($plays[$r['tale']]['d30'] ?? 0) + (int)$r['n'];
                if ($d < 7) $plays[$r['tale']]['d7'] = ($plays[$r['tale']]['d7'] ?? 0) + (int)$r['n'];
                if ($d >= 0 && $d < 30) $byDay[29 - $d] += (int)$r['n'];
            }
            foreach (db()->query('SELECT tale, SUM(n) AS t FROM plays GROUP BY tale')->fetchAll() as $r) $plays[$r['tale']]['all'] = (int)$r['t'];
            $users = (int)db()->query('SELECT COUNT(*) FROM users')->fetchColumn();
            $users7 = db()->prepare('SELECT COUNT(*) FROM users WHERE created_at > ?');
            $users7->execute([time() - 7 * 86400]);
            $key = (string)(cfg()['minimax']['key'] ?? '');
            out([
                'content' => $c, 'plays' => $plays, 'plays_by_day' => $byDay,
                'users' => ['total' => $users, 'week' => (int)$users7->fetchColumn()],
                'minimax' => key_ok($key), 'yandex' => key_ok((string)(cfg()['yandex']['key'] ?? '')),
                'voices' => VOICES, 'voice' => voice_settings($c), 'kinds' => KINDS, 'sections' => EXTRA_SECTIONS,
                'upload_max' => ini_get('upload_max_filesize'), 'post_max' => ini_get('post_max_size'),
                'writable' => is_writable(SITE_DIR . '/js') && is_writable(SITE_DIR . '/audio') && is_writable(SITE_DIR . '/skazka'),
                'metrika_id' => 114192297,
            ]);
        }

        case 'save_story': {
            require_post();
            $b = body();
            $isNew = !empty($b['is_new']);
            $c = content_update(function ($c) use ($b, $isNew) {
                $s = clean_story((array)($b['story'] ?? []), $c, $isNew);
                if ($isNew) array_unshift($c['stories'], $s);        // новая сказка — первой в каталоге
                else $c['stories'][story_index($c, $s['id'])] = $s;
                return $c;
            });
            out(['ok' => true, 'content' => $c]);
        }

        case 'delete_story': {
            require_post();
            $id = (string)(body()['id'] ?? '');
            $files = [];
            $c = content_update(function ($c) use ($id, &$files) {
                $i = story_index($c, $id);
                if ($i < 0) throw new UserError('Сказка не найдена');
                $files[] = $c['stories'][$i]['cover'] ?? null;
                $files[] = $c['audio'][$id]['file'] ?? null;
                array_splice($c['stories'], $i, 1);
                unset($c['audio'][$id]);
                return $c;
            });
            foreach ($files as $f) drop_file($f);
            out(['ok' => true, 'content' => $c]);
        }

        case 'reorder': {
            require_post();
            $ids = (array)(body()['ids'] ?? []);
            $c = content_update(function ($c) use ($ids) {
                $map = [];
                foreach ($c['stories'] as $s) $map[$s['id']] = $s;
                $out = [];
                foreach ($ids as $id) if (is_string($id) && isset($map[$id])) { $out[] = $map[$id]; unset($map[$id]); }
                $c['stories'] = array_merge($out, array_values($map));
                return $c;
            });
            out(['ok' => true, 'content' => $c]);
        }

        case 'upload_audio': {
            require_post();
            $id = (string)($_POST['id'] ?? '');
            $sec = (float)($_POST['seconds'] ?? 0);
            $narrator = in_array($_POST['narrator'] ?? '', ['live', 'google'], true) ? $_POST['narrator'] : 'live';
            if (!preg_match(ID_RE, $id)) throw new UserError('Нет такой сказки');
            if ($sec <= 0 || $sec > 4 * 3600) throw new UserError('Не удалось определить длительность записи');
            $f = uploaded();
            $head = (string)file_get_contents($f['tmp_name'], false, null, 0, 3);
            if ($head !== 'ID3' && !(strlen($head) >= 2 && ord($head[0]) === 0xFF && (ord($head[1]) & 0xE0) === 0xE0)) {
                throw new UserError('Это не похоже на mp3. Загрузите файл в формате MP3.');
            }
            $rel = "audio/$id-" . date('YmdHis') . '.mp3';
            $old = null;
            if (!move_uploaded_file($f['tmp_name'], SITE_DIR . "/$rel")) throw new UserError('Не удалось сохранить файл на хостинге');
            @chmod(SITE_DIR . "/$rel", 0644);
            try {
                $c = content_update(function ($c) use ($id, $rel, $sec, $narrator, &$old) {
                    if (story_index($c, $id) < 0) throw new UserError('Сказка не найдена');
                    $old = $c['audio'][$id]['file'] ?? null;
                    $c['audio'][$id] = ['file' => $rel, 'seconds' => (int)round($sec), 'narrator' => $narrator];
                    return $c;
                });
            } catch (Throwable $e) { drop_file($rel); throw $e; }
            if ($old !== $rel) drop_file($old);
            out(['ok' => true, 'content' => $c]);
        }

        case 'remove_audio': {
            require_post();
            $id = (string)(body()['id'] ?? '');
            $old = null;
            $c = content_update(function ($c) use ($id, &$old) {
                $old = $c['audio'][$id]['file'] ?? null;
                unset($c['audio'][$id]);
                return $c;
            });
            drop_file($old);
            out(['ok' => true, 'content' => $c]);
        }

        case 'voice': {
            require_post();
            rate_limit('voice', 60, 3600);
            $id = (string)(body()['id'] ?? '');
            $c = content_load();
            $i = story_index($c, $id);
            if ($i < 0) throw new UserError('Сказка не найдена');
            @set_time_limit(900);
            ignore_user_abort(true);   // озвучка доделается, даже если закрыть страницу
            [$audio, $seconds, $used, $narrator] = synth_story($c['stories'][$i], $c);
            if ($seconds <= 0) throw new UserError('Сервис озвучки вернул пустую запись');
            $rel = "audio/$id-" . date('YmdHis') . '.mp3';
            write_atomic(SITE_DIR . "/$rel", $audio);
            $old = null;
            try {
                $c = content_update(function ($c) use ($id, $rel, $seconds, $narrator, &$old) {
                    if (story_index($c, $id) < 0) throw new UserError('Сказку удалили, пока шла озвучка');
                    $old = $c['audio'][$id]['file'] ?? null;
                    $c['audio'][$id] = ['file' => $rel, 'seconds' => (int)round($seconds), 'narrator' => $narrator];
                    return $c;
                });
            } catch (Throwable $e) { drop_file($rel); throw $e; }
            if ($old !== $rel) drop_file($old);
            out(['ok' => true, 'content' => $c, 'chars' => $used, 'seconds' => (int)round($seconds)]);
        }

        case 'voice_sample': {   // проба голоса — не сохраняется
            require_post();
            rate_limit('voice_sample', 60, 3600);
            $b = body();
            $v = clean_voice((array)($b['voice'] ?? []));
            $c = content_load();
            $audio = synth_sample((string)($b['text'] ?? ''), $v, $c['stress'] ?? []);
            out(['ok' => true, 'audio' => base64_encode($audio), 'seconds' => round(mp3_seconds($audio), 1)]);
        }

        case 'save_voice': {
            require_post();
            $v = clean_voice((array)(body()['voice'] ?? []));
            $c = content_update(function ($c) use ($v) { $c['voice'] = $v; return $c; });
            out(['ok' => true, 'content' => $c]);
        }

        case 'upload_cover': {
            require_post();
            $id = (string)($_POST['id'] ?? '');
            if (!preg_match(ID_RE, $id)) throw new UserError('Нет такой сказки');
            $f = uploaded();
            if ($f['size'] > 4 * 1024 * 1024) throw new UserError('Картинка больше 4 МБ — уменьшите её');
            $info = @getimagesize($f['tmp_name']);
            $ext = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'][$info[2] ?? 0] ?? null;
            if (!$ext) throw new UserError('Нужна картинка JPG, PNG или WEBP');
            if (!is_dir(SITE_DIR . '/covers')) mkdir(SITE_DIR . '/covers', 0755, true);
            $rel = "covers/$id-" . date('YmdHis') . ".$ext";
            if (!move_uploaded_file($f['tmp_name'], SITE_DIR . "/$rel")) throw new UserError('Не удалось сохранить картинку');
            @chmod(SITE_DIR . "/$rel", 0644);
            $old = null;
            try {
                $c = content_update(function ($c) use ($id, $rel, &$old) {
                    $i = story_index($c, $id);
                    if ($i < 0) throw new UserError('Сказка не найдена');
                    $old = $c['stories'][$i]['cover'] ?? null;
                    $c['stories'][$i]['cover'] = $rel;
                    return $c;
                });
            } catch (Throwable $e) { drop_file($rel); throw $e; }
            drop_file($old);
            out(['ok' => true, 'content' => $c]);
        }

        case 'remove_cover': {
            require_post();
            $id = (string)(body()['id'] ?? '');
            $old = null;
            $c = content_update(function ($c) use ($id, &$old) {
                $i = story_index($c, $id);
                if ($i < 0) throw new UserError('Сказка не найдена');
                $old = $c['stories'][$i]['cover'] ?? null;
                unset($c['stories'][$i]['cover']);
                return $c;
            });
            drop_file($old);
            out(['ok' => true, 'content' => $c]);
        }

        case 'save_extras': {
            require_post();
            $b = body();
            $sec = (string)($b['section'] ?? '');
            need_section($sec);
            $c = content_update(function ($c) use ($sec, $b) {
                $old = $c['extras'][$sec] ?? [];
                $new = clean_extras($sec, (array)($b['items'] ?? []), $old);
                $keep = array_column($new, 'id');
                foreach ($old as $o) {   // удалённые карточки — удалить и их файлы
                    if (!in_array($o['id'] ?? '', $keep, true)) foreach (['audio', 'image', 'file'] as $f) drop_file($o[$f] ?? null);
                }
                $c['extras'][$sec] = $new;
                return $c;
            });
            out(['ok' => true, 'content' => $c]);
        }

        case 'upload_extra': {   // файл для карточки: audio (mp3), image (картинка), file (раскраска для печати: pdf/картинка)
            require_post();
            $sec = (string)($_POST['section'] ?? '');
            $id = (string)($_POST['id'] ?? '');
            $field = (string)($_POST['field'] ?? '');
            need_section($sec);
            if (!preg_match('/^[a-z0-9][a-z0-9-]{0,40}$/', $id)) throw new UserError('Неверная карточка');
            $f = uploaded();
            $stamp = date('YmdHis');
            if ($field === 'audio') {
                $sec2 = (float)($_POST['seconds'] ?? 0);
                $head = (string)file_get_contents($f['tmp_name'], false, null, 0, 3);
                if ($head !== 'ID3' && !(strlen($head) >= 2 && ord($head[0]) === 0xFF && (ord($head[1]) & 0xE0) === 0xE0)) throw new UserError('Нужен файл MP3');
                $rel = "audio/x-$sec-$id-$stamp.mp3";
                $extra = ['seconds' => max(1, (int)round($sec2)), 'narrator' => in_array($_POST['narrator'] ?? '', ['live', 'google'], true) ? $_POST['narrator'] : 'live'];
            } elseif ($field === 'image' || $field === 'file') {
                if ($f['size'] > 15 * 1024 * 1024) throw new UserError('Файл больше 15 МБ — уменьшите его');
                $head = (string)file_get_contents($f['tmp_name'], false, null, 0, 5);
                if ($field === 'file' && $head === '%PDF-') $ext = 'pdf';
                else {
                    $info = @getimagesize($f['tmp_name']);
                    $ext = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'][$info[2] ?? 0] ?? null;
                    if (!$ext) throw new UserError($field === 'file' ? 'Нужен PDF или картинка JPG/PNG' : 'Нужна картинка JPG, PNG или WEBP');
                }
                $rel = "covers/x-$sec-$id-$field-$stamp.$ext";
                $extra = [];
            } else throw new UserError('Неизвестный тип файла');
            if (!is_dir(dirname(SITE_DIR . "/$rel"))) mkdir(dirname(SITE_DIR . "/$rel"), 0755, true);
            if (!move_uploaded_file($f['tmp_name'], SITE_DIR . "/$rel")) throw new UserError('Не удалось сохранить файл');
            @chmod(SITE_DIR . "/$rel", 0644);
            $c = set_extra_file($sec, $id, $field, $rel, $extra);
            out(['ok' => true, 'content' => $c]);
        }

        case 'remove_extra_file': {
            require_post();
            $b = body();
            $sec = (string)($b['section'] ?? ''); $id = (string)($b['id'] ?? ''); $field = (string)($b['field'] ?? '');
            need_section($sec);
            if (!in_array($field, ['audio', 'image', 'file'], true)) throw new UserError('Неизвестный файл');
            $old = null;
            $c = content_update(function ($c) use ($sec, $id, $field, &$old) {
                $i = extra_index($c, $sec, $id);
                if ($i < 0) throw new UserError('Карточка не найдена');
                $old = $c['extras'][$sec][$i][$field] ?? null;
                unset($c['extras'][$sec][$i][$field]);
                if ($field === 'audio') unset($c['extras'][$sec][$i]['seconds'], $c['extras'][$sec][$i]['narrator']);
                return $c;
            });
            drop_file($old);
            out(['ok' => true, 'content' => $c]);
        }

        case 'voice_extra': {   // озвучить карточку выбранным голосом
            require_post();
            rate_limit('voice', 120, 3600);
            $b = body();
            $sec = (string)($b['section'] ?? ''); $id = (string)($b['id'] ?? '');
            need_section($sec);
            $c = content_load();
            $i = extra_index($c, $sec, $id);
            if ($i < 0) throw new UserError('Карточка не найдена — сначала сохраните раздел');
            $it = $c['extras'][$sec][$i];
            $text = match ($sec) {
                'riddles' => $it['q'] ?? '',
                'animals' => trim(($it['text'] ?? '') !== '' ? $it['text'] : ($it['label'] ?? '') . '. ' . ($it['title'] ?? '')),
                default => trim(($it['label'] ?? '') . '. ' . ($it['title'] ?? '') . '. ' . ($it['text'] ?? '')),
            };
            @set_time_limit(300);
            [$audio, $seconds, $narrator] = synth_text($text, $c);
            if ($audio === '') throw new UserError('Сервис озвучки вернул пустую запись');
            $rel = "audio/x-$sec-$id-" . date('YmdHis') . '.mp3';
            write_atomic(SITE_DIR . "/$rel", $audio);
            $c = set_extra_file($sec, $id, 'audio', $rel, ['seconds' => max(1, (int)round($seconds)), 'narrator' => $narrator]);
            out(['ok' => true, 'content' => $c]);
        }

        case 'save_collections': {
            require_post();
            $list = (array)(body()['collections'] ?? []);
            $c = content_update(function ($c) use ($list) {
                $out = [['id' => 'all', 'title' => 'Все сказки', 'emoji' => '📚', 'bg' => 'bg-6']];
                foreach ($c['collections'] as $col) if ($col['id'] === 'all') $out[0] = $col;
                $seen = ['all' => true];
                foreach ($list as $col) {
                    $id = (string)($col['id'] ?? '');
                    if ($id === 'all') continue;
                    if (!preg_match(ID_RE, $id) || isset($seen[$id])) throw new UserError("Подборка «" . ($col['title'] ?? '') . "»: неверный или повторный адрес");
                    $title = trim((string)($col['title'] ?? ''));
                    $emoji = trim((string)($col['emoji'] ?? '')) ?: '📚';
                    if ($title === '' || mb_strlen($title) > 60) throw new UserError('Название подборки: до 60 символов');
                    if (mb_strlen($emoji) > 8 || preg_match('/[<>&"\'\s]/', $emoji)) throw new UserError('Значок подборки: один смайлик');
                    $seen[$id] = true;
                    $out[] = ['id' => $id, 'title' => $title, 'emoji' => $emoji, 'bg' => in_array($col['bg'] ?? '', BG_LIST, true) ? $col['bg'] : 'bg-5'];
                }
                $c['collections'] = $out;
                foreach ($c['stories'] as &$s) $s['tags'] = array_values(array_filter($s['tags'], fn($t) => isset($seen[$t])));
                unset($s);
                return $c;
            });
            out(['ok' => true, 'content' => $c]);
        }

        case 'save_stress': {
            require_post();
            $list = (array)(body()['stress'] ?? []);
            $c = content_update(function ($c) use ($list) {
                $out = [];
                foreach ($list as $k => $v) {
                    $k = mb_strtolower(trim((string)$k));
                    $v = trim((string)$v);
                    if ($k === '' || $v === '') continue;
                    if (mb_strlen($k) > 80 || mb_strlen($v) > 120) throw new UserError("Слишком длинная запись: $k");
                    if (!preg_match('/^[\p{Cyrillic}\x{0301} -]+$/u', $k . $v)) throw new UserError("Только русские буквы, пробел и дефис: $k");
                    $out[$k] = $v;
                }
                $c['stress'] = $out;
                return $c;
            });
            out(['ok' => true, 'content' => $c]);
        }

        case 'rebuild': {
            require_post();
            $c = content_update(fn($c) => $c);
            out(['ok' => true, 'content' => $c]);
        }

        case 'users': {
            $rows = db()->query('SELECT u.id, u.email, u.created_at, u.sub_until, l.data, l.updated_at AS seen
                                 FROM users u LEFT JOIN library l ON l.user_id = u.id ORDER BY u.created_at DESC')->fetchAll();
            $out = [];
            foreach ($rows as $r) {
                $lib = $r['data'] ? json_decode($r['data'], true) : [];
                $out[] = ['id' => (int)$r['id'], 'email' => $r['email'], 'created_at' => (int)$r['created_at'],
                          'sub_until' => $r['sub_until'] ? (int)$r['sub_until'] : null, 'seen' => $r['seen'] ? (int)$r['seen'] : null,
                          'favs' => count($lib['favs'] ?? []), 'history' => count($lib['history'] ?? []), 'admin' => is_admin($r)];
            }
            out(['users' => $out]);
        }

        case 'delete_user': {
            require_post();
            $id = (int)(body()['id'] ?? 0);
            $st = db()->prepare('SELECT id, email FROM users WHERE id = ?');
            $st->execute([$id]);
            $u = $st->fetch();
            if (!$u) throw new UserError('Пользователь не найден');
            if (is_admin($u)) throw new UserError('Аккаунт администратора здесь удалить нельзя');
            db()->prepare('DELETE FROM users WHERE id = ?')->execute([$id]);
            out(['ok' => true]);
        }

        case 'backup': {
            $c = content_load();
            header('Content-Type: application/json; charset=utf-8');
            header('Content-Disposition: attachment; filename="skazochny-domik-' . date('Y-m-d') . '.json"');
            header('Cache-Control: no-store');
            echo jenc($c);
            exit;
        }

        case 'restore': {
            require_post();
            $f = uploaded();
            $c = json_decode((string)file_get_contents($f['tmp_name']), true);
            if (!is_array($c) || !isset($c['stories'], $c['collections']) || !is_array($c['stories'])) {
                throw new UserError('Это не резервная копия «Сказочного домика»');
            }
            foreach ($c['stories'] as $s) {
                if (!isset($s['id'], $s['title'], $s['text']) || !preg_match(ID_RE, (string)$s['id'])) throw new UserError('В копии есть повреждённая сказка');
            }
            $c += ['audio' => [], 'stress' => []];
            // записи и картинки, которых на хостинге уже нет, не восстанавливаем — иначе плеер сломается
            foreach ((array)$c['audio'] as $id => $a) if (!is_file(SITE_DIR . '/' . ($a['file'] ?? '-'))) unset($c['audio'][$id]);
            foreach ($c['stories'] as &$s) if (!empty($s['cover']) && !is_file(SITE_DIR . '/' . $s['cover'])) unset($s['cover']);
            unset($s);
            $c = content_update(fn() => $c);
            out(['ok' => true, 'content' => $c]);
        }

        default:
            fail('Неизвестное действие', 404);
    }
} catch (UserError $e) {
    fail($e->getMessage(), 400);
} catch (Throwable $e) {
    error_log('skazki admin: ' . $e->getMessage() . ' @' . $e->getFile() . ':' . $e->getLine());
    fail('Ошибка на сервере: ' . $e->getMessage(), 500);
}
