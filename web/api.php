<?php
require __DIR__ . '/lib.php';
ensure_data();
boot_session();

$me = current_user();
if (!$me) json_out(['error' => 'login'], 401);
$u = $me['username'];
$a = $_GET['a'] ?? '';
$in = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    require_csrf();
    $in = json_decode(file_get_contents('php://input'), true);
    if (!is_array($in)) $in = [];
}
function fail($m) { json_out(['error' => $m]); }
function need_admin($me) { if (empty($me['admin'])) json_out(['error' => 'Administrators only.'], 403); }

switch ($a) {

case 'list': {
    $dir = rel_to_abs($u, $_GET['dir'] ?? '');
    if ($dir === null || !is_dir($dir)) fail('Folder not found.');
    $dirs = []; $files = [];
    foreach (scandir($dir) as $f) {
        if ($f[0] === '.') continue;
        $p = "$dir/$f";
        if (is_dir($p)) { $dirs[] = $f; continue; }
        $ext = strtolower(pathinfo($f, PATHINFO_EXTENSION));
        if (in_array($ext, EXTS, true)) $files[] = ['name' => $f, 'ext' => $ext, 'size' => filesize($p), 'time' => filemtime($p)];
    }
    natcasesort($dirs);
    usort($files, function ($x, $y) { return strcasecmp($x['name'], $y['name']); });
    json_out(['dirs' => array_values($dirs), 'files' => $files]);
}

case 'read': {
    $p = file_path($u, $_GET['dir'] ?? '', $_GET['name'] ?? '');
    if (!$p || !is_file($p)) fail('File not found.');
    $data = file_get_contents($p);
    if (strtolower(pathinfo($p, PATHINFO_EXTENSION)) === 'png') json_out(['content' => 'data:image/png;base64,' . base64_encode($data)]);
    json_out(['content' => $data]);
}

case 'download': {
    $p = file_path($u, $_GET['dir'] ?? '', $_GET['name'] ?? '');
    if (!$p || !is_file($p)) { http_response_code(404); echo 'Not found'; exit; }
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . basename($p) . '"');
    header('Content-Length: ' . filesize($p));
    readfile($p);
    exit;
}

case 'save': {
    $dir = rel_to_abs($u, $in['dir'] ?? '');
    if ($dir === null) fail('Bad folder.');
    $ext = (string)($in['ext'] ?? '');
    if (!in_array($ext, EXTS, true)) fail('Unknown file type.');
    $name = clean_base($in['name'] ?? '') . '.' . $ext;
    $content = (string)($in['content'] ?? '');
    if ($ext === 'png') {
        if (!preg_match('#^data:image/png;base64,#', $content)) fail('Bad picture.');
        $content = base64_decode(substr($content, strpos($content, ',') + 1), true);
        if ($content === false || substr($content, 0, 4) !== "\x89PNG") fail('Bad picture.');
    }
    if (strlen($content) > MAX_FILE_BYTES) fail('That file is too big (3 MB max).');
    $path = $dir . '/' . $name;
    // Sync safety: a client that sends "base" (the server time it last saw) must not overwrite a newer file.
    if (array_key_exists('base', $in) && empty($in['force']) && is_file($path)) {
        clearstatcache(true, $path);
        $b = $in['base'] === null ? null : (int)$in['base'];
        if ($b === null || filemtime($path) > $b) {
            json_out(['error' => 'This file was changed somewhere else.', 'conflict' => true, 'time' => filemtime($path)]);
        }
    }
    $quota = USER_QUOTA_MB * 1048576;
    $old = is_file($path) ? filesize($path) : 0;
    if (dir_size(user_fs($u)) - $old + strlen($content) > $quota) fail('Your storage is full. Delete some files first.');
    if (!is_dir($dir)) @mkdir($dir, 0755, true);
    if (file_put_contents($path, $content) === false) fail('Could not save the file.');
    clearstatcache(true, $path);
    json_out(['ok' => true, 'name' => $name, 'time' => filemtime($path), 'size' => filesize($path)]);
}

case 'tree': {   // everything in the user's file system, for syncing
    $root = user_fs($u);
    $dirs = []; $files = [];
    if (is_dir($root)) {
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::SELF_FIRST);
        $it->setMaxDepth(9);
        foreach ($it as $f) {
            $rel = str_replace('\\', '/', substr($f->getPathname(), strlen($root) + 1));
            if ($f->isDir()) { $dirs[] = $rel; if (count($dirs) > 1000) break; continue; }
            $ext = strtolower($f->getExtension());
            if (!in_array($ext, EXTS, true)) continue;
            $d = dirname($rel); if ($d === '.') $d = '';
            $files[] = ['dir' => $d, 'name' => $f->getFilename(), 'ext' => $ext, 'size' => $f->getSize(), 'time' => $f->getMTime()];
            if (count($files) > 3000) break;
        }
    }
    json_out(['dirs' => $dirs, 'files' => $files, 'server_time' => time()]);
}

case 'mkdir': {
    $dir = rel_to_abs($u, $in['dir'] ?? '');
    $n = clean_seg($in['name'] ?? '');
    if ($dir === null || !is_dir($dir)) fail('Bad folder.');
    if ($n === null) fail('Use letters, numbers, spaces, - or _ for folder names.');
    if (!empty($in['exist_ok']) && is_dir("$dir/$n")) json_out(['ok' => true]);
    if (file_exists("$dir/$n")) fail('That name already exists.');
    if (count(glob("$dir/*") ?: []) >= 300) fail('Too many items in this folder.');
    if (!@mkdir("$dir/$n", 0755)) fail('Could not create the folder.');
    json_out(['ok' => true]);
}

case 'delete': {
    $dir = rel_to_abs($u, $in['dir'] ?? '');
    if ($dir === null) fail('Bad folder.');
    if (!empty($in['isDir'])) {
        $n = clean_seg($in['name'] ?? '');
        if ($n !== null && !is_dir("$dir/$n") && !empty($in['idem'])) json_out(['ok' => true]);
        if ($n === null || !is_dir("$dir/$n")) fail('Folder not found.');
        rrmdir("$dir/$n");
        json_out(['ok' => true]);
    }
    $p = file_path($u, $in['dir'] ?? '', $in['name'] ?? '');
    if ($p && !is_file($p) && !empty($in['idem'])) json_out(['ok' => true]);
    if (!$p || !is_file($p)) fail('File not found.');
    unlink($p);
    json_out(['ok' => true]);
}

case 'rename': {
    $dir = rel_to_abs($u, $in['dir'] ?? '');
    if ($dir === null) fail('Bad folder.');
    if (!empty($in['isDir'])) {
        $old = clean_seg($in['name'] ?? ''); $new = clean_seg($in['newname'] ?? '');
        if ($old === null || $new === null || !is_dir("$dir/$old")) fail('Bad name.');
        if (file_exists("$dir/$new")) fail('That name already exists.');
        rename("$dir/$old", "$dir/$new");
        json_out(['ok' => true]);
    }
    $p = file_path($u, $in['dir'] ?? '', $in['name'] ?? '');
    if (!$p || !is_file($p)) fail('File not found.');
    $ext = strtolower(pathinfo($p, PATHINFO_EXTENSION));
    $new = $dir . '/' . clean_base($in['newname'] ?? '') . '.' . $ext;
    if (file_exists($new) && realpath($new) !== realpath($p)) fail('That name already exists.');
    rename($p, $new);
    json_out(['ok' => true, 'name' => basename($new)]);
}

case 'prefs': {
    $file = user_root($u) . '/prefs.json';
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $p = get_prefs($u);
        if (isset($in['theme']) && in_array($in['theme'], ['light', 'dark'], true)) $p['theme'] = $in['theme'];
        if (isset($in['wallpaper'])) $p['wallpaper'] = max(0, min(20, (int)$in['wallpaper']));
        if (isset($in['accent']) && preg_match('/^#[0-9a-fA-F]{6}$/', (string)$in['accent'])) $p['accent'] = $in['accent'];
        if (isset($in['welcomed'])) $p['welcomed'] = (bool)$in['welcomed'];
        @mkdir(user_root($u), 0755, true);
        file_put_contents($file, json_encode($p));
        json_out(['ok' => true, 'prefs' => $p]);
    }
    json_out(['prefs' => get_prefs($u)]);
}

case 'sysinfo': {
    $files = 0; $folders = 0;
    $root = user_fs($u);
    if (is_dir($root)) {
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::SELF_FIRST);
        foreach ($it as $f) { if ($f->isDir()) $folders++; else $files++; }
    }
    json_out([
        'php' => PHP_VERSION, 'version' => APP_VERSION, 'time' => date('Y-m-d H:i:s'), 'tz' => date_default_timezone_get(),
        'used' => dir_size($root), 'quota' => USER_QUOTA_MB * 1048576, 'files' => $files, 'folders' => $folders,
        'created' => $me['created'] ?? null, 'users' => count(users_all()),
    ]);
}

case 'profile': {
    $dn = trim(strip_tags((string)($in['display'] ?? '')));
    if ($dn === '') fail('Please type a name.');
    $dn = function_exists('mb_substr') ? mb_substr($dn, 0, 30) : substr($dn, 0, 30);
    mutate_json(USERS_FILE, ['users' => []], function (&$d) use ($u, $dn) { if (isset($d['users'][$u])) $d['users'][$u]['display'] = $dn; });
    json_out(['ok' => true, 'display' => $dn]);
}

case 'password': {
    $old = (string)($in['old'] ?? ''); $new = (string)($in['new'] ?? '');
    if (strlen($new) < 6) fail('New password must be at least 6 characters.');
    if (!password_verify($old, $me['hash'])) fail('Your current password is wrong.');
    mutate_json(USERS_FILE, ['users' => []], function (&$d) use ($u, $new) { if (isset($d['users'][$u])) $d['users'][$u]['hash'] = password_hash($new, PASSWORD_DEFAULT); });
    json_out(['ok' => true]);
}

case 'users': {
    need_admin($me);
    $out = [];
    foreach (users_all() as $un => $v) $out[] = ['username' => $un, 'display' => $v['display'], 'admin' => !empty($v['admin']), 'created' => $v['created'] ?? null];
    json_out(['users' => $out]);
}

case 'user_delete': {
    need_admin($me);
    $t = strtolower((string)($in['username'] ?? ''));
    if ($t === $u) fail('You cannot delete your own account here.');
    if (!valid_username($t) || !isset(users_all()[$t])) fail('No such user.');
    mutate_json(USERS_FILE, ['users' => []], function (&$d) use ($t) { unset($d['users'][$t]); });
    rrmdir(user_root($t));
    json_out(['ok' => true]);
}

case 'user_reset': {
    need_admin($me);
    $t = strtolower((string)($in['username'] ?? '')); $new = (string)($in['new'] ?? '');
    if (strlen($new) < 6) fail('Password must be at least 6 characters.');
    if (!valid_username($t) || !isset(users_all()[$t])) fail('No such user.');
    mutate_json(USERS_FILE, ['users' => []], function (&$d) use ($t, $new) { $d['users'][$t]['hash'] = password_hash($new, PASSWORD_DEFAULT); });
    json_out(['ok' => true]);
}

default:
    fail('Unknown action.');
}
