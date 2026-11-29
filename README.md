# WebPC

A personal computer in the browser (PHP) and its Android app.

| Folder | What it is |
|---|---|
| `web/` | The website (PHP). Upload it to your hosting, e.g. InfinityFree, into `htdocs/`. |
| `android/` | The Android app: a very small WebView shell (no extra libraries) that opens your site. |

## How the app stays in sync with the website

The app does **not** contain a copy of the website. It opens your live address (`https://webpc.free.nf/`), so every
change you upload to the website shows up in the app the next time it starts or reloads. You never need a new APK
for a website change.

## Offline

After you have signed in **once while online** on a phone or browser:

- the desktop and all apps are saved on the device (service worker) and open with no internet;
- your files and folders are kept in the device's local database, so Files, Word, Spreadsheet, Notepad, Paint and the rest
  read and save locally;
- changes made offline are sent to the server automatically when the connection is back (the ☁️ button in the taskbar
  shows the status), and changes from your other devices are downloaded;
- if the same file was changed on two devices, nothing is lost: your offline version is kept as `<name> - offline copy`;
- when the app starts without internet it asks for your password first (checked on the device, using a salted
  fingerprint; the password itself is never stored);
- only the Web Browser app needs the internet.

## Get the APK

1. Push to `main` (or open **Actions → Build Android APK → Run workflow**).
2. When the run is green, open the **Releases** page of this repository and download **WebPC.apk** (also attached to the run as
   an artifact).
3. Open it on the phone. Android will ask to allow installs from your browser or file manager the first time.

To point the app at a different address, run the workflow manually and type it in, or change `startUrl` in `android/app/build.gradle`.

### About the signing key

`android/app/release.keystore` is a throw-away key committed so that every build is signed the same way and a new APK installs over the
old one. Anyone can read it, so do not publish this app on the Play Store with it. For that, make your own key and pass it with the
`KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` and `KEY_PASSWORD` environment variables (for example from GitHub secrets).

## Build locally

```
cd android
./gradlew assembleRelease     # needs JDK 17 and the Android SDK (platform 34)
```
The APK is written to `android/app/build/outputs/apk/release/app-release.apk`.

## Website setup

See `web/README.md`. In short: upload `web/` to `htdocs/`, open it, and create the first account (it becomes the administrator).
When upgrading an existing site, upload everything **except** `config.php` and the `data/` folder.
