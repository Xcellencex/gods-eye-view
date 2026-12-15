# God's Eye View for Windows (desktop wrapper)

A double-clickable Windows app. It starts the same local server that
`npm run dev` starts (bound to 127.0.0.1 only) inside Electron's bundled
Node 24, then shows the app in its own window. No terminal, no separate
Node install.

## Build

From the repo root, once: `npm ci` (with `PUPPETEER_SKIP_DOWNLOAD=1`).
Then in `desktop/`:

    npm install
    npm run dist        # installer: dist/GodsEyeView-Setup-<version>.exe
    npm run dist:dir    # unpacked app only: dist/win-unpacked/GodsEyeView.exe
    npm start           # run from source without packaging

If Windows locks files in `dist/` during a build, pass another output folder:
`npx electron-builder --win nsis -c.directories.output=<folder>`.

## How it behaves

- Installs per user (no admin) to `%LOCALAPPDATA%\Programs\GodsEyeView`,
  with Desktop and Start Menu shortcuts.
- Uses port 4173, or a free port if that one is taken.
- API keys are never bundled. Keys saved in the app's Provider Settings go to
  `.env` inside the install folder, and a copy is kept at
  `%APPDATA%\God's Eye View\provider-keys.env` so reinstalling keeps them.
- Server log: `%APPDATA%\God's Eye View\logs\server.log`.
- Keys: F11 full screen, F5 or Ctrl+R reload, F12 developer tools.
- The installer is unsigned, so Windows SmartScreen shows "More info, Run anyway".
- To update the app, pull the repo, `npm ci` at the root, and rebuild.
