<?php
// Личный кабинет «Сказочного домика» — API.
// Адреса: api/index.php?a=me | register | login | logout | library | delete_account | play
// Админка — api/admin.php
declare(strict_types=1);
require __DIR__ . '/_inc/lib.php';

try {
    $a = $_GET['a'] ?? '';

    switch ($a) {
        case 'me': {
            $u = current_user();
            out(['user' => $u ? public_user($u) : null]);
        }

        case 'register': {
            require_post();
            rate_limit('reg:' . client_ip(), 20, 3600);
            $b = body();
            $email = norm_email($b['email'] ?? '');
            $pass = (string)($b['password'] ?? '');
            if (strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) fail('Проверьте адрес почты');
            if (mb_strlen($pass) < 8) fail('Пароль должен быть не короче 8 символов');
            if (strlen($pass) > 200) fail('Слишком длинный пароль');
            if (($b['consent'] ?? false) !== true) fail('Нужно согласие на обработку персональных данных');
            $st = db()->prepare('SELECT 1 FROM users WHERE email = ?');
            $st->execute([$email]);
            if ($st->fetchColumn()) fail('Этот адрес уже зарегистрирован. Попробуйте войти.', 409);
            $now = time();
            db()->prepare('INSERT INTO users (email, pass_hash, created_at, consent_at, consent_version) VALUES (?, ?, ?, ?, ?)')
                ->execute([$email, password_hash($pass, PASSWORD_DEFAULT), $now, $now, cfg()['consent_version']]);
            $uid = (int)db()->lastInsertId();
            login_user($uid);
            out(['user' => public_user(['email' => $email, 'sub_until' => null])], 201);
        }

        case 'login': {
            require_post();
            $b = body();
            $email = norm_email($b['email'] ?? '');
            $pass = (string)($b['password'] ?? '');
            rate_limit('login-ip:' . client_ip(), 30, 900);
            rate_limit('login-email:' . substr($email, 0, 170), 8, 900);
            $st = db()->prepare('SELECT id, email, pass_hash, sub_until FROM users WHERE email = ?');
            $st->execute([$email]);
            $u = $st->fetch();
            // одинаковое время ответа, есть ли такой адрес или нет
            $hash = $u['pass_hash'] ?? password_hash(bin2hex(random_bytes(8)), PASSWORD_DEFAULT);
            if (!password_verify($pass, $hash) || !$u) fail('Неверная почта или пароль', 401);
            if (password_needs_rehash($u['pass_hash'], PASSWORD_DEFAULT)) {
                db()->prepare('UPDATE users SET pass_hash = ? WHERE id = ?')->execute([password_hash($pass, PASSWORD_DEFAULT), $u['id']]);
            }
            login_user((int)$u['id']);
            out(['user' => public_user($u)]);
        }

        case 'logout': {
            require_post();
            logout_user();
            out(['ok' => true]);
        }

        case 'library': {
            $u = current_user();
            if (!$u) fail('Нужно войти', 401);
            if ($_SERVER['REQUEST_METHOD'] === 'GET') {
                $st = db()->prepare('SELECT data, updated_at FROM library WHERE user_id = ?');
                $st->execute([$u['id']]);
                $row = $st->fetch();
                out(['library' => $row ? json_decode($row['data'], true) : null, 'updated_at' => $row ? (int)$row['updated_at'] : null]);
            }
            require_post();
            $b = body();
            $id = fn($x) => is_string($x) && preg_match('/^[a-z0-9-]{1,80}$/', $x);
            $favs = array_values(array_unique(array_filter((array)($b['favs'] ?? []), $id)));
            $history = array_values(array_unique(array_filter((array)($b['history'] ?? []), $id)));
            $progress = [];
            foreach ((array)($b['progress'] ?? []) as $k => $v) {
                if ($id($k) && is_numeric($v) && $v >= 0 && $v < 86400) $progress[$k] = (int)$v;
            }
            $data = ['favs' => array_slice($favs, 0, 500), 'history' => array_slice($history, 0, 50),
                     'progress' => array_slice($progress, 0, 500, true)];
            $json = json_encode($data, JSON_UNESCAPED_UNICODE);
            $pdo = db();
            $st = $pdo->prepare('UPDATE library SET data = ?, updated_at = ? WHERE user_id = ?');
            $st->execute([$json, time(), $u['id']]);
            if ($st->rowCount() === 0) {
                $pdo->prepare('INSERT INTO library (user_id, data, updated_at) VALUES (?, ?, ?)')->execute([$u['id'], $json, time()]);
            }
            out(['ok' => true]);
        }

        case 'delete_account': {
            require_post();
            $u = current_user();
            if (!$u) fail('Нужно войти', 401);
            rate_limit('del:' . $u['id'], 5, 900);
            $b = body();
            $st = db()->prepare('SELECT pass_hash FROM users WHERE id = ?');
            $st->execute([$u['id']]);
            if (!password_verify((string)($b['password'] ?? ''), (string)$st->fetchColumn())) fail('Неверный пароль', 401);
            db()->prepare('DELETE FROM users WHERE id = ?')->execute([$u['id']]);   // токены и «Мои сказки» удалятся вместе с ним
            set_auth_cookie('', time() - 3600);
            out(['ok' => true]);
        }

        case 'play': {   // сказку включили — считаем для статистики в админке (без данных о слушателе)
            require_post();
            $id = (string)(body()['id'] ?? '');
            if (!preg_match('/^[a-z0-9-]{1,80}$/', $id)) fail('Нет такой сказки');
            rate_limit('play:' . client_ip(), 120, 3600);
            $day = (int)floor(time() / 86400);
            $st = db()->prepare('UPDATE plays SET n = n + 1 WHERE tale = ? AND day = ?');
            $st->execute([$id, $day]);
            if ($st->rowCount() === 0) {
                try { db()->prepare('INSERT INTO plays (tale, day, n) VALUES (?, ?, 1)')->execute([$id, $day]); }
                catch (PDOException $e) { /* одновременная запись — не страшно */ }
            }
            out(['ok' => true]);
        }

        default:
            fail('Неизвестное действие', 404);
    }
} catch (Throwable $e) {
    error_log('skazki api: ' . $e->getMessage());
    fail('Ошибка на сервере. Попробуйте позже.', 500);
}
