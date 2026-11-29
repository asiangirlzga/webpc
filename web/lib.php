<?php
require_once __DIR__ . '/config.php';

define('DATA_DIR', __DIR__ . '/data');
define('USERS_FILE', DATA_DIR . '/users.json');
define('ATTEMPTS_FILE', DATA_DIR . '/attempts.json');
const EXTS = ['txt', 'png', 'code', 'doc', 'sheet'];
const MAX_FILE_BYTES = 3000000;
const APP_VERSION = '2.1';

function h($s) { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

function ensure_data() {
    if (!is_dir(DATA_DIR)) @mkdir(DATA_DIR, 0755, true);
    $ht = DATA_DIR . '/.htaccess';
    if (!is_file($ht)) {
        @file_put_contents($ht, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");
    }
    if (!is_file(DATA_DIR . '/index.html')) @file_put_contents(DATA_DIR . '/index.html', '');
}

function is_https() {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
}

function cookie_path() {
    $d = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
    return $d . '/';
}

function boot_session() {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('webpc_sid');
    session_set_cookie_params(['lifetime' => 0, 'path' => cookie_path(), 'httponly' => true, 'samesite' => 'Lax', 'secure' => is_https()]);
    session_start();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

function json_out($arr, $code = 200) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($arr, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function require_csrf() {
    $t = $_SERVER['HTTP_X_CSRF'] ?? '';
    if (empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $t)) {
        json_out(['error' => 'Your session expired. Please reload the page.'], 403);
    }
}

/* ---------- small JSON "database" with locking ---------- */
function read_json($file, $default) {
    if (!is_file($file)) return $default;
    $fp = @fopen($file, 'r');
    if (!$fp) return $default;
    flock($fp, LOCK_SH);
    $raw = stream_get_contents($fp);
    flock($fp, LOCK_UN);
    fclose($fp);
    $d = json_decode($raw, true);
    return is_array($d) ? $d : $default;
}

function mutate_json($file, $default, $fn) {
    $fp = @fopen($file, 'c+');
    if (!$fp) return false;
    flock($fp, LOCK_EX);
    $d = json_decode(stream_get_contents($fp), true);
    if (!is_array($d)) $d = $default;
    $res = $fn($d);
    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($d, JSON_UNESCAPED_UNICODE));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);
    return $res;
}

/* ---------- users ---------- */
function users_all() {
    $d = read_json(USERS_FILE, ['users' => []]);
    return (isset($d['users']) && is_array($d['users'])) ? $d['users'] : [];
}
function valid_username($u) { return (bool)preg_match('/^[a-z0-9_]{3,20}$/', (string)$u); }
function user_root($u) { return DATA_DIR . '/users/' . $u; }
function user_fs($u) { return user_root($u) . '/fs'; }

function current_user() {
    boot_session();
    if (empty($_SESSION['user'])) return null;
    $all = users_all();
    $u = $_SESSION['user'];
    if (!isset($all[$u])) { unset($_SESSION['user']); return null; }
    return ['username' => $u] + $all[$u];
}

function create_user_dirs($u) {
    foreach (['Documents', 'Pictures', 'Projects'] as $d) @mkdir(user_fs($u) . '/' . $d, 0755, true);
}

function add_user($username, $display, $password) {
    $res = mutate_json(USERS_FILE, ['users' => []], function (&$d) use ($username, $display, $password) {
        if (!isset($d['users']) || !is_array($d['users'])) $d['users'] = [];
        if (isset($d['users'][$username])) return 'That username is already taken.';
        if (count($d['users']) >= MAX_USERS) return 'This site has reached its user limit.';
        $d['users'][$username] = [
            'display' => $display,
            'hash' => password_hash($password, PASSWORD_DEFAULT),
            'admin' => count($d['users']) === 0,
            'created' => time(),
        ];
        return true;
    });
    if ($res === false) return 'Could not save. Is the "data" folder writable?';
    if ($res === true) create_user_dirs($username);
    return $res;
}

/* ---------- login throttling ---------- */
function throttle_key($user) { return hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '?') . '|' . $user); }
function throttle_locked($key) {
    $a = read_json(ATTEMPTS_FILE, []);
    return isset($a[$key]) && $a[$key]['n'] >= 5 && time() - $a[$key]['t'] < 300;
}
function throttle_fail($key) {
    mutate_json(ATTEMPTS_FILE, [], function (&$a) use ($key) {
        $now = time();
        foreach ($a as $k => $v) { if ($now - $v['t'] > 900) unset($a[$k]); }
        $e = $a[$key] ?? ['n' => 0, 't' => $now];
        if ($now - $e['t'] > 300) $e = ['n' => 0, 't' => $now];
        $e['n']++; $e['t'] = $now;
        $a[$key] = $e;
    });
}
function throttle_clear($key) {
    mutate_json(ATTEMPTS_FILE, [], function (&$a) use ($key) { unset($a[$key]); });
}

/* ---------- prefs ---------- */
function default_prefs() { return ['theme' => 'light', 'wallpaper' => 0, 'accent' => '#6c5ce7', 'welcomed' => false]; }
function get_prefs($u) {
    $p = read_json(user_root($u) . '/prefs.json', []);
    return array_merge(default_prefs(), array_intersect_key($p, default_prefs()));
}

/* ---------- safe paths inside a user's own file system ---------- */
function clean_seg($s) {
    $s = trim((string)$s);
    if (!preg_match('/^[A-Za-z0-9][A-Za-z0-9 _.\-]{0,59}$/', $s)) return null;
    $last = substr($s, -1);
    if ($last === '.' || $last === ' ') return null;
    return $s;
}
function clean_base($n) {
    $n = preg_replace('/\.(txt|png|code|doc|sheet)$/i', '', (string)$n);
    $n = preg_replace('/[^A-Za-z0-9 _\-]/', '', $n);
    $n = substr(trim($n), 0, 50);
    return $n === '' ? 'Untitled' : $n;
}
function rel_to_abs($u, $rel) {
    $rel = trim((string)$rel, '/');
    $base = user_fs($u);
    if ($rel === '') return $base;
    $parts = [];
    foreach (explode('/', $rel) as $p) {
        $c = clean_seg($p);
        if ($c === null) return null;
        $parts[] = $c;
    }
    if (count($parts) > 8) return null;
    return $base . '/' . implode('/', $parts);
}
function file_path($u, $dir, $name) {
    $d = rel_to_abs($u, $dir);
    if ($d === null) return null;
    $n = clean_seg($name);
    if ($n === null) return null;
    $ext = strtolower(pathinfo($n, PATHINFO_EXTENSION));
    if (!in_array($ext, EXTS, true)) return null;
    return $d . '/' . $n;
}

function dir_size($dir) {
    $t = 0;
    if (!is_dir($dir)) return 0;
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $f) { if ($f->isFile()) $t += $f->getSize(); }
    return $t;
}
function rrmdir($dir) {
    if (!is_dir($dir)) return;
    foreach (scandir($dir) as $f) {
        if ($f === '.' || $f === '..') continue;
        $p = $dir . '/' . $f;
        if (is_dir($p) && !is_link($p)) rrmdir($p); else @unlink($p);
    }
    @rmdir($dir);
}

/* ---------- plugin helper ---------- */
function plugin_dir($u, $id) {
    $id = preg_replace('/[^a-z0-9_\-]/', '', strtolower((string)$id));
    $d = user_root($u) . '/plugins/' . $id;
    if (!is_dir($d)) @mkdir($d, 0755, true);
    return $d;
}

/* ---------- import data from the old single-user "KidOS" version ---------- */
function import_legacy($u) {
    $old = DATA_DIR . '/files';
    if (!is_dir($old)) return;
    $map = ['txt' => 'Documents', 'png' => 'Pictures', 'code' => 'Projects'];
    foreach (scandir($old) as $f) {
        if ($f[0] === '.') continue;
        $ext = strtolower(pathinfo($f, PATHINFO_EXTENSION));
        if (!isset($map[$ext]) || !is_file("$old/$f")) continue;
        @copy("$old/$f", user_fs($u) . '/' . $map[$ext] . '/' . $f);
    }
}
