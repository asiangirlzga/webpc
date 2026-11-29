<?php
require __DIR__ . '/lib.php';
ensure_data();
boot_session();

function set_remember($un, $on) {
    setcookie('webpc_user', $on ? $un : '', [
        'expires' => $on ? time() + 86400 * REMEMBER_DAYS : time() - 3600,
        'path' => cookie_path(), 'httponly' => true, 'samesite' => 'Lax', 'secure' => is_https(),
    ]);
}

if (isset($_GET['logout'])) {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', time() - 3600, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
    }
    session_destroy();
    header('Location: index.php'); exit;
}
if (isset($_GET['other'])) { set_remember('', false); header('Location: index.php'); exit; }

$users = users_all();
$first = !$users;
$canReg = $first || ALLOW_REGISTRATION;
$err = '';
$postMode = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $postMode = $_POST['do'] ?? '';
    if (empty($_POST['csrf']) || !hash_equals($_SESSION['csrf'], (string)$_POST['csrf'])) {
        $err = 'Please try again.';
    } elseif ($postMode === 'login') {
        $un = strtolower(trim((string)($_POST['username'] ?? '')));
        $pw = (string)($_POST['password'] ?? '');
        $key = throttle_key($un);
        if (throttle_locked($key)) {
            $err = 'Too many tries. Please wait 5 minutes and try again.';
        } else {
            $u = $users[$un] ?? null;
            if ($u && password_verify($pw, $u['hash'])) {
                throttle_clear($key);
                session_regenerate_id(true);
                $_SESSION['user'] = $un;
                set_remember($un, !empty($_POST['remember']));
                header('Location: index.php'); exit;
            }
            throttle_fail($key);
            $err = 'Wrong username or password.';
        }
    } elseif ($postMode === 'register') {
        $un = strtolower(trim((string)($_POST['username'] ?? '')));
        $dn = trim(strip_tags((string)($_POST['display'] ?? '')));
        $pw = (string)($_POST['password'] ?? '');
        if (!$canReg) $err = 'Sign-ups are closed on this site.';
        elseif (!$first && INVITE_CODE !== '' && !hash_equals(INVITE_CODE, (string)($_POST['invite'] ?? ''))) $err = 'That invite code is not right.';
        elseif (!valid_username($un)) $err = 'Username must be 3-20 letters, numbers or _ (no spaces).';
        elseif (strlen($pw) < 6) $err = 'Password must be at least 6 characters.';
        elseif ($pw !== (string)($_POST['password2'] ?? '')) $err = 'The two passwords do not match.';
        else {
            if ($dn === '') $dn = $un;
            $dn = function_exists('mb_substr') ? mb_substr($dn, 0, 30) : substr($dn, 0, 30);
            $r = add_user($un, $dn, $pw);
            if ($r === true) {
                if ($first) import_legacy($un);
                session_regenerate_id(true);
                $_SESSION['user'] = $un;
                set_remember($un, !empty($_POST['remember']));
                header('Location: index.php'); exit;
            }
            $err = $r;
        }
    }
}

$me = current_user();
$site = h(SITE_NAME);

/* ======================= LOGIN / SIGN-UP PAGE ======================= */
if (!$me):
    $users = users_all();
    $first = !$users;
    $canReg = $first || ALLOW_REGISTRATION;
    $mode = (($first || (($_GET['m'] ?? '') === 'register') || ($err && $postMode === 'register')) && $canReg) ? 'register' : 'login';
    $rem = (string)($_COOKIE['webpc_user'] ?? '');
    $remUser = (valid_username($rem) && isset($users[$rem])) ? $users[$rem] : null;
    $useCard = $mode === 'login' && $remUser && !isset($_GET['other'])
        && (!isset($_POST['username']) || strtolower((string)$_POST['username']) === $rem);
?>
<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title><?= $site ?> - Sign in</title>
<link rel="stylesheet" href="style.css?v=<?= filemtime(__DIR__ . '/style.css') ?>"></head>
<body class="loginpage">
  <form class="login" method="post" autocomplete="on">
    <input type="hidden" name="csrf" value="<?= h($_SESSION['csrf']) ?>">
    <div class="logo">🚀</div>
    <h1><?= $site ?></h1>

<?php if ($mode === 'register'): ?>
    <p><?= $first ? 'Welcome! Create the first account. It will be the <b>administrator</b>.' : 'Create your own account to get your personal computer.' ?></p>
    <input type="hidden" name="do" value="register">
    <input name="display" placeholder="Your name (e.g. Aarav)" maxlength="30" value="<?= h($_POST['display'] ?? '') ?>" required>
    <input name="username" placeholder="Username (a-z, 0-9, _)" maxlength="20" autocapitalize="none" autocomplete="username" value="<?= h($_POST['username'] ?? '') ?>" required>
    <input type="password" name="password" placeholder="Password (6+ characters)" autocomplete="new-password" required>
    <input type="password" name="password2" placeholder="Repeat password" autocomplete="new-password" required>
    <?php if (!$first && INVITE_CODE !== ''): ?><input name="invite" placeholder="Invite code" required><?php endif; ?>
    <label class="chk"><input type="checkbox" name="remember" value="1" checked> Remember my username on this device</label>
    <button type="submit" class="pri">Create account</button>
    <?php if ($err): ?><div class="err"><?= h($err) ?></div><?php endif; ?>
    <?php if (!$first): ?><div class="alt">Already have an account? <a href="index.php">Sign in</a></div><?php endif; ?>

<?php elseif ($useCard): ?>
    <input type="hidden" name="do" value="login">
    <input type="hidden" name="username" value="<?= h($rem) ?>">
    <div class="avatar"><?= h(strtoupper(mb_substr($remUser['display'], 0, 1))) ?></div>
    <p>Welcome back, <b><?= h($remUser['display']) ?></b>!<br><small>Enter your password to continue.</small></p>
    <input type="password" name="password" placeholder="Password" autocomplete="current-password" autofocus required>
    <label class="chk"><input type="checkbox" name="remember" value="1" checked> Remember me on this device</label>
    <button type="submit" class="pri">Sign in</button>
    <?php if ($err): ?><div class="err"><?= h($err) ?></div><?php endif; ?>
    <div class="alt">Not <?= h($remUser['display']) ?>? <a href="index.php?other=1">Use another account</a></div>
    <?php if ($canReg): ?><div class="alt"><a href="index.php?other=1&m=register">Create a new account</a></div><?php endif; ?>

<?php else: ?>
    <p>Sign in to your computer.</p>
    <input type="hidden" name="do" value="login">
    <input name="username" placeholder="Username" autocapitalize="none" autocomplete="username" value="<?= h($_POST['username'] ?? '') ?>" autofocus required>
    <input type="password" name="password" placeholder="Password" autocomplete="current-password" required>
    <label class="chk"><input type="checkbox" name="remember" value="1" checked> Remember my username on this device</label>
    <button type="submit" class="pri">Sign in</button>
    <?php if ($err): ?><div class="err"><?= h($err) ?></div><?php endif; ?>
    <?php if ($canReg): ?><div class="alt">New here? <a href="index.php?m=register">Create an account</a></div><?php endif; ?>
<?php endif; ?>
  </form>
  <script>
  /* Keep a fingerprint of the password you type, so this device can unlock your computer when it is offline.
     The password itself is never stored; the server still checks it as usual. */
  (function () {
    var f = document.querySelector('form.login');
    if (!f || !window.crypto || !crypto.subtle || !window.TextEncoder) return;
    f.addEventListener('submit', function (ev) {
      var pw = f.elements.password, un = f.elements.username;
      if (!pw || !un || f.dataset.done) return;
      ev.preventDefault();
      var u = String(un.value).trim().toLowerCase(), salt = crypto.getRandomValues(new Uint8Array(16)), iter = 150000;
      function hex(a) { return Array.prototype.map.call(new Uint8Array(a), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
      crypto.subtle.importKey('raw', new TextEncoder().encode(pw.value), 'PBKDF2', false, ['deriveBits'])
        .then(function (k) { return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' }, k, 256); })
        .then(function (bits) { try { sessionStorage.setItem('webpc_pw_pending', JSON.stringify({ u: u, salt: hex(salt), iter: iter, hash: hex(bits) })); } catch (e) {} })
        .catch(function () {})
        .then(function () { f.dataset.done = 1; f.submit(); });
    });
  })();
  </script>
</body></html>
<?php exit; endif;

/* ======================= DESKTOP ======================= */
$prefs = get_prefs($me['username']);
$plugins = [];
foreach (glob(__DIR__ . '/apps/*/app.js') ?: [] as $f) {
    $id = basename(dirname($f));
    if (preg_match('/^[a-z0-9_\-]{1,40}$/', $id)) $plugins[] = 'apps/' . $id . '/app.js?v=' . filemtime($f);
}
$cfg = [
    'site' => SITE_NAME,
    'csrf' => $_SESSION['csrf'],
    'me' => ['username' => $me['username'], 'display' => $me['display'], 'admin' => !empty($me['admin'])],
    'prefs' => $prefs,
    'showBoot' => (bool)SHOW_BOOT,
    'quotaMB' => USER_QUOTA_MB,
    'browser' => ['mode' => BROWSER_MODE, 'allowed' => BROWSER_ALLOWED_SITES],
    'version' => APP_VERSION,
];
function asset($f) { return $f . '?v=' . filemtime(__DIR__ . '/' . $f); }
?>
<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title><?= h($me['display']) ?> - <?= $site ?></title>
<meta name="theme-color" content="#6c5ce7">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="<?= asset('style.css') ?>"></head>
<body>
  <?php if (SHOW_BOOT): ?>
  <div id="boot">
    <div class="bootlogo">🚀</div>
    <div class="bootname"><?= $site ?></div>
    <div class="bootbar"><div class="bootfill"></div></div>
    <div class="bootmsg">Starting up…</div>
    <div class="bootskip">Click or press any key to skip</div>
  </div>
  <?php endif; ?>
  <div id="desk"><div id="icons"></div></div>
  <div id="startmenu" class="hide"></div>
  <div id="taskbar">
    <button id="startbtn">🚀 Start</button>
    <div id="tasks"></div>
    <button id="syncbtn" title="Sync status">☁️</button>
    <div id="clock"></div>
  </div>
  <script>window.WEBPC = <?= json_encode($cfg, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE) ?>;</script>
  <script src="<?= asset('core.js') ?>"></script>
  <script src="<?= asset('offline.js') ?>"></script>
  <script src="<?= asset('sheet_engine.js') ?>"></script>
  <script src="<?= asset('apps_basic.js') ?>"></script>
  <script src="<?= asset('apps_office.js') ?>"></script>
<?php foreach ($plugins as $p): ?>
  <script src="<?= h($p) ?>"></script>
<?php endforeach; ?>
  <script src="<?= asset('boot.js') ?>"></script>
  <script>
  /* Offline support: register the service worker, then ask it to save a copy of this desktop and its scripts right away,
     so the very first visit already works offline afterwards. */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { scope: './' })
        .then(function () { return navigator.serviceWorker.ready; })
        .then(function (reg) { if (reg && reg.active) reg.active.postMessage('cache-shell'); })
        .catch(function () {});
    });
  }
  </script>
</body></html>
