<?php
// ================= WebPC settings (edit, then re-upload this file) =================

define('SITE_NAME', 'WebPC');          // name shown on the login and startup screens

// Accounts
define('ALLOW_REGISTRATION', true);    // true = anyone can create an account, false = only the admin's existing users
define('INVITE_CODE', '');             // optional: if set (e.g. 'family2026'), new accounts must type this code
define('MAX_USERS', 50);               // safety limit for free hosting
define('USER_QUOTA_MB', 50);           // storage per user
define('REMEMBER_DAYS', 365);          // how long the browser remembers the USERNAME (the password is always asked)

// Look
define('SHOW_BOOT', true);             // startup logo + loading bar before the desktop

// Web browser app
//   'open'      = visit any website
//   'allowlist' = only the sites listed below (good for kids)
//   'off'       = browser app is disabled
define('BROWSER_MODE', 'open');
define('BROWSER_ALLOWED_SITES', ['wikipedia.org', 'duckduckgo.com', 'nasa.gov', 'kids.nationalgeographic.com']);
