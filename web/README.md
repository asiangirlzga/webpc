# WebPC: a personal computer in the browser (PHP)

Anyone with a phone, tablet or borrowed computer can sign in and get their own desktop:
Files and folders, a Word-style document editor, an Excel-style spreadsheet, a web browser,
Paint, Notepad, Calculator, coding and typing lessons for kids, and Settings (including an "About this PC" page).
Each person has a private account and private storage. No database is needed.

Needs PHP 7.4 or newer (InfinityFree offers this), with the standard `cURL` and `DOM` extensions for the browser app.

## Put it on InfinityFree

1. In InfinityFree open **File Manager** (or use FTP such as FileZilla) and go to **htdocs**.
2. Upload the whole **webpc** folder. You should end up with `htdocs/webpc/index.php`, `api.php`, `data/`, `apps/` and so on.
3. Open `config.php` and change the settings you want (site name, invite code, browser mode, etc.).
4. Visit `https://yourdomain/webpc/`. The **first account you create becomes the administrator**.
5. Make sure the hidden file `data/.htaccess` uploaded too. It blocks direct web access to saved files and passwords.
   (The app also re-creates it automatically when it runs.)

Upgrading from the old single-user "KidOS"? Upload this version, then create the first account: your old notes, pictures and
turtle programs in `data/files` are copied into that account's folders automatically.

## Accounts and "remember me"

- Everyone signs in with a username and password. Passwords are stored hashed, never as plain text.
- The browser remembers only the **username** (a cookie for `REMEMBER_DAYS`). On the next visit the person sees
  "Welcome back, Name" and just types their password. The password itself is never stored in the browser.
- "Not you? Use another account" clears the remembered username.
- Five wrong passwords lock that login for 5 minutes.
- Admins can reset passwords and delete users in **Settings → Users**.
- To close sign-ups, set `ALLOW_REGISTRATION` to `false`, or require an `INVITE_CODE`.

## Browser app

- **Reader view** loads the page on your server, removes scripts and forms, and shows clean text and images.
  It works with most news and reference sites, but not with sites that need logging in, video, or heavy scripts.
- **Live view** shows the real site in a sandboxed frame. Many sites (Google, YouTube, Facebook) refuse to be framed,
  so use the ↗ button to open those in a normal browser tab.
- For children set `BROWSER_MODE` to `'allowlist'` and list the allowed sites in `BROWSER_ALLOWED_SITES`, or `'off'` to disable it.
- Reader view needs the host to allow outgoing web requests from PHP. Some free hosts restrict this. Live view always works.

## Add your own apps

Make a folder `apps/<name>/` with an `app.js` file. It is loaded automatically for every user.

```js
registerApp({ id: 'myapp', name: 'My App', icon: '⭐', group: 'Other',
  open() { openWin('My App', '⭐', 400, 300, (body, win) => { body.textContent = 'Hello!'; }); } });
```

If your app needs PHP, add `apps/<name>/server.php` and call it from JavaScript with `await pluginApi('<name>', {x: 1})`.
Your PHP file runs for signed-in users only and can use `$me` (the user), `plugin_dir($me['username'], '<name>')` (private storage)
and `echo json_encode([...])`. See `apps/hello/` for a working example, and delete that folder if you do not want it.

Helpers available to apps: `openWin`, `api`, `toast`, `saveAs`, `makeDocIO`, `filesApp`, `esc`, `$`, `el`.

## Limits and notes

- Storage: `USER_QUOTA_MB` per user (default 50 MB), 3 MB per file, 50 users.
- File types saved: `.txt`, `.doc` (HTML, opens in Word), `.sheet`, `.png`, `.code`. Use the ⬇️ buttons to download.
- Back up the `data/` folder from time to time. That is where all accounts and files live.
- This is a web desktop, not a real operating system. It cannot run Windows programs.

## Offline mode and the Android app (version 2.1)

- After one online sign-in, a browser (or the Android app) keeps a copy of the desktop and of your files, and everything except
  the Web Browser works without internet. Changes are uploaded automatically when the connection returns (☁️ button in the taskbar).
- Offline start asks for the account password (checked on the device only, as a salted fingerprint).
- Settings → Storage shows what is saved on the device and can remove it.
- The Android app lives in the repository next to this folder (`android/`). It opens the live website, so uploading new website
  files updates the app automatically.

### Upgrading an existing site

Upload everything in this folder **except `config.php` and the `data/` folder**, replacing the old files. Then reload the site once
while online on each device so it can save the new offline copy.
