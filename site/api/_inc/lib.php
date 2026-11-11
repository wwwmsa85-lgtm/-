<?php
// Общие функции личного кабинета: база, ответы, вход по cookie, лимиты попыток.

function cfg(): array {
    static $c = null;
    if ($c === null) $c = require __DIR__ . '/config.php';
    return $c;
}

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $c = cfg()['db'];
    $opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC];
    if ($c['driver'] === 'mysql') {
        $pdo = new PDO("mysql:host={$c['host']};dbname={$c['name']};charset=utf8mb4", $c['user'], $c['pass'], $opts);
    } else {
        $dir = dirname($c['path']);
        if (!is_dir($dir)) mkdir($dir, 0700, true);
        $pdo = new PDO('sqlite:' . $c['path'], null, null, $opts);
        $pdo->exec('PRAGMA foreign_keys = ON');
    }
    migrate($pdo, $c['driver']);
    return $pdo;
}

function migrate(PDO $pdo, string $drv): void {
    $my = $drv === 'mysql';
    $id = $my ? 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $fk = $my ? 'INT UNSIGNED' : 'INTEGER';
    $text = $my ? 'MEDIUMTEXT' : 'TEXT';
    $end = $my ? ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : ')';
    $pdo->exec("CREATE TABLE IF NOT EXISTS users (
        id $id,
        email VARCHAR(254) NOT NULL UNIQUE,
        pass_hash VARCHAR(255) NOT NULL,
        created_at INT NOT NULL,
        consent_at INT NOT NULL,
        consent_version VARCHAR(20) NOT NULL,
        sub_until INT NULL
    $end");
    $pdo->exec("CREATE TABLE IF NOT EXISTS tokens (
        hash CHAR(64) NOT NULL PRIMARY KEY,
        user_id $fk NOT NULL,
        expires_at INT NOT NULL,
        created_at INT NOT NULL
        " . ($my ? ', INDEX (user_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE' : ', FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE') . "
    $end");
    $pdo->exec("CREATE TABLE IF NOT EXISTS library (
        user_id $fk NOT NULL PRIMARY KEY,
        data $text NOT NULL,
        updated_at INT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    $end");
    $pdo->exec("CREATE TABLE IF NOT EXISTS attempts (
        id $id,
        k VARCHAR(190) NOT NULL,
        ts INT NOT NULL
        " . ($my ? ', INDEX (k, ts)' : '') . "
    $end");
    if (!$my) $pdo->exec('CREATE INDEX IF NOT EXISTS attempts_k ON attempts (k, ts)');
    // Сколько раз включали каждую сказку (по дням, без данных о слушателях)
    $pdo->exec("CREATE TABLE IF NOT EXISTS plays (
        tale VARCHAR(80) NOT NULL,
        day INT NOT NULL,
        n INT NOT NULL DEFAULT 0,
        PRIMARY KEY (tale, day)
    $end");
}

/* ---------- ответы ---------- */
function out($data, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $msg, int $code = 400): void { out(['error' => $msg], $code); }

function body(): array {
    $raw = file_get_contents('php://input', false, null, 0, 300000);
    $data = json_decode($raw ?: '[]', true);
    return is_array($data) ? $data : [];
}

/* ---------- безопасность ---------- */
// Запросы, меняющие данные, должны приходить с нашего сайта: браузер не отправит
// заголовок X-Skazki с чужого сайта без разрешения CORS (а мы его не даём).
function require_post(): void {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Нужен POST-запрос', 405);
    if (($_SERVER['HTTP_X_SKAZKI'] ?? '') !== '1') fail('Запрос отклонён', 403);
}

function is_https(): bool {
    $s = cfg()['cookie_secure'];
    if ($s !== null) return (bool)$s;
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strtolower($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}

function client_ip(): string { return substr($_SERVER['REMOTE_ADDR'] ?? '0', 0, 64); }

// Не больше $max попыток с ключом $key за $window секунд.
function rate_limit(string $key, int $max, int $window): void {
    $now = time();
    $pdo = db();
    $pdo->prepare('DELETE FROM attempts WHERE ts < ?')->execute([$now - 86400]);
    $st = $pdo->prepare('SELECT COUNT(*) FROM attempts WHERE k = ? AND ts > ?');
    $st->execute([$key, $now - $window]);
    if ((int)$st->fetchColumn() >= $max) {
        fail('Слишком много попыток. Подождите немного и попробуйте снова.', 429);
    }
    $pdo->prepare('INSERT INTO attempts (k, ts) VALUES (?, ?)')->execute([$key, $now]);
}

function norm_email($e): string { return mb_strtolower(trim((string)$e)); }

/* ---------- вход по cookie ---------- */
const AUTH_COOKIE = 'skazki_auth';

function set_auth_cookie(string $value, int $expires): void {
    setcookie(AUTH_COOKIE, $value, [
        'expires' => $expires, 'path' => '/', 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Lax',
    ]);
}

function login_user(int $uid): void {
    $token = bin2hex(random_bytes(32));
    $exp = time() + cfg()['auth_days'] * 86400;
    db()->prepare('INSERT INTO tokens (hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
        ->execute([hash('sha256', $token), $uid, $exp, time()]);
    db()->prepare('DELETE FROM tokens WHERE expires_at < ?')->execute([time()]);
    set_auth_cookie($token, $exp);
}

function current_user(): ?array {
    $t = $_COOKIE[AUTH_COOKIE] ?? '';
    if (!preg_match('/^[a-f0-9]{64}$/', $t)) return null;
    $st = db()->prepare('SELECT u.id, u.email, u.sub_until FROM tokens t JOIN users u ON u.id = t.user_id
                         WHERE t.hash = ? AND t.expires_at > ?');
    $st->execute([hash('sha256', $t), time()]);
    return $st->fetch() ?: null;
}

function logout_user(): void {
    $t = $_COOKIE[AUTH_COOKIE] ?? '';
    if (preg_match('/^[a-f0-9]{64}$/', $t)) {
        db()->prepare('DELETE FROM tokens WHERE hash = ?')->execute([hash('sha256', $t)]);
    }
    set_auth_cookie('', time() - 3600);
}

function is_admin(?array $u): bool {
    if (!$u) return false;
    $list = array_map('norm_email', (array)(cfg()['admin_emails'] ?? []));
    return in_array(norm_email($u['email']), $list, true);
}

function public_user(array $u): array {
    $sub = isset($u['sub_until']) && $u['sub_until'] > time();
    $r = ['email' => $u['email'], 'subscription' => $sub, 'sub_until' => $sub ? (int)$u['sub_until'] : null];
    if (is_admin($u)) $r['admin'] = true;
    return $r;
}
