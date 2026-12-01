# Natlan

Natlan is a self-hosted library for photos, books, and music.

## Start Natlan

From the project directory, run:

```sh
docker compose up -d --build
```

Open [http://localhost:3000](http://localhost:3000). On first launch, create the owner account directly in the setup screen. Choose a username with 3–32 letters, numbers, dots, underscores, or hyphens and a password of at least 6 characters. There is no default password and public sign-up is disabled.

On later visits, sign in with that account. Use **Account** in the top bar to change the password or create/revoke a view-only access code. Share the generated code with someone who should be able to browse without changing your library. Revoking or replacing a code also signs out active view-only sessions. A server restart signs all sessions out.

## Install on Android or Windows

The GitHub Actions release workflow builds an Android APK and a Windows portable app whenever a `v*` version tag is pushed. Download them from the repository's **Releases** page. Running the workflow manually builds downloadable workflow artifacts but does not publish a release.

- **Android:** install `Natlan-Android.apk` from a GitHub Release, open Natlan, and enter the root URL of your Natlan server. The APK is a client; your library stays on the server. Use HTTPS when available, or connect to a home server while your phone is on the same trusted Wi-Fi or VPN. Android may ask you to allow installation from the browser or file manager that opened the APK.
- **Windows:** download and run the `Natlan-...-x64.exe` portable app. It starts its own server on port `3001` and keeps its library under `%APPDATA%\Natlan`. To connect an Android phone to this library, use the laptop's private network address, for example `http://192.168.1.20:3001`, and allow Natlan through the Windows firewall on private networks only.

The Windows app is unsigned and may show a SmartScreen warning. The Android APK is debug-signed for direct sideloading; it is not a Play Store build. For a browser-based laptop install, open your self-hosted Natlan site in a supported browser and use its **Install app** option.

## Customization

Natlan is a responsive web app for managing a self-hosted media library on desktop and mobile browsers. Open **Settings** in the header to choose light, dark, or device-matched colors; Classic, Liquid Glass, or Colored Glass styling; font family and size; and custom accent, background, panel, and text colors. Navigation spacing, control size, gallery density, default section and sort, descriptions, header totals, and motion can also be adjusted. Preferences are saved in that browser and do not automatically sync to other devices.

**Settings → Advanced settings** includes Screen privacy, which covers the app with a neutral screen; use **Ctrl+Shift+P** to toggle it quickly. It only obscures this device's display—it does not lock the account, sign out, or hide activity from the server.

**Settings → Backups** lets the owner create and download a server-side ZIP archive. It includes the library database, `auth.key`, and uploaded files, and is stored in `data/backups/` for Docker deployments. Backups are protected by owner authentication. Keep the archive private and copy it to a separate device or location; a backup on the same disk does not protect against disk failure.

To restore a Docker backup, stop Natlan, extract the archive into the project's `data/` directory, then start Natlan again. For the Windows desktop app, stop the app and restore `database.json` and `auth.key` into `%APPDATA%\Natlan\data\`, and the archive's `uploads/` contents into `%APPDATA%\Natlan\uploads\`.

## Library features

- Upload photos, books, and music, including drag-and-drop.
- Search filenames and descriptions, then sort by date, name, or file size.
- Upload up to 10 files at once, preview photos and audio, and download files.
- Add searchable tags, mark favorites, and filter directly to favorite items.
- Select and remove multiple items, and edit descriptions and tags.
- View library item counts and storage totals.
- Delete files from their details or gallery cards.
- View-only sessions can browse media, but cannot upload, edit, favorite, delete, or use Natlan's download links. PDF books can be previewed; other book formats are unavailable to viewers.

Your account and library metadata are stored in `data/database.json`; uploaded files are stored under `data/uploads/`. Natlan encrypts usernames with AES-256-GCM and stores a separate keyed lookup value for sign-in. Passwords and view-only codes are stored as salted scrypt hashes, not reversible encryption. The encryption key is created at `data/auth.key`. Back up the database, this key, and uploads together; without the key, usernames cannot be decrypted. Keep backups private.

View-only access cannot prevent screenshots, copying content shown on screen, or all browser-level capture options. It restricts server operations and removes built-in mutation and download controls; it is not DRM.

## Network security

To access Natlan from other devices, the host laptop must remain on and reachable. Use a private VPN or HTTPS reverse proxy; do not expose the app directly to the public internet over plain HTTP. When TLS is terminated by a reverse proxy, set `COOKIE_SECURE=true` in the Compose `.env` file so session cookies are only sent over HTTPS. Keep the data directory private and back it up securely.
