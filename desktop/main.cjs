// God's Eye View desktop shell: starts the local Vite server (the whole app,
// client plus API proxies) in Electron's bundled Node and shows it in a window.
const { app, BrowserWindow, shell, session, dialog, Menu, systemPreferences } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { prepareRuntime } = require('./mac-runtime.cjs');

const IS_MAC = process.platform === 'darwin';
// On macOS a packaged build runs from a copy in the user's profile (see
// mac-runtime.cjs); boot() points ROOT at it.
let ROOT = app.isPackaged
  ? path.join(process.resourcesPath, 'gev')
  : path.resolve(__dirname, '..');
const START_SCRIPT = path.join(__dirname, 'start-server.mjs');

let server = null;
let serverUrl = null;
let mainWindow = null;
let quitting = false;

// A separate profile (for testing next to a running copy).
if (process.env.GEV_DESKTOP_PROFILE) app.setPath('userData', process.env.GEV_DESKTOP_PROFILE);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(boot);
}

function logStream() {
  const dir = path.join(app.getPath('userData'), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  return fs.createWriteStream(path.join(dir, 'server.log'), { flags: 'w' });
}

function freePort(preferred) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => {
      const any = net.createServer();
      any.listen(0, '127.0.0.1', () => {
        const { port } = any.address();
        any.close(() => resolve(port));
      });
    });
    probe.listen(preferred, '127.0.0.1', () => probe.close(() => resolve(preferred)));
  });
}

// Keys saved in the app's Provider Settings land in <app>/.env. Keep a copy in
// the user's profile so an update or reinstall does not lose them.
function persistKeys() {
  const live = path.join(ROOT, '.env');
  const saved = path.join(app.getPath('userData'), 'provider-keys.env');
  try {
    if (!fs.existsSync(live) && fs.existsSync(saved)) fs.copyFileSync(saved, live);
  } catch (error) {
    console.error('Could not restore saved keys:', error);
  }
  fs.watchFile(live, { interval: 2000 }, () => {
    try {
      if (fs.existsSync(live)) fs.copyFileSync(live, saved);
    } catch (error) {
      console.error('Could not back up keys:', error);
    }
  });
}

function startServer(port, log) {
  return new Promise((resolve, reject) => {
    server = spawn(process.execPath, [START_SCRIPT], {
      cwd: ROOT,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        GEV_ROOT: ROOT,
        HOST: '127.0.0.1',
        PORT: String(port),
        PUPPETEER_SKIP_DOWNLOAD: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    let tail = '';
    const onData = (chunk) => {
      const text = chunk.toString();
      log.write(text);
      tail = (tail + text).slice(-4000);
      if (/server restarted/.test(text)) scheduleReload();
      const ready = text.match(/\[Desktop\] Ready at (http:\/\/127\.0\.0\.1:\d+\/)/);
      if (ready) resolve(ready[1]);
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.once('error', reject);
    server.once('exit', (code) => {
      server = null;
      if (!serverUrl) reject(new Error(`Server exited (code ${code}).\n\n${tail}`));
      else if (!quitting) {
        dialog.showErrorBox("God's Eye View", `The local server stopped (code ${code}).\n\n${tail.slice(-1500)}`);
        app.quit();
      }
    });
  });
}

// Saving a key makes Vite restart its server, sometimes twice in a row. A page
// that reloads in the middle of that can stall on the bare logo, so reload once
// the restarts have settled, and again if the globe has not appeared.
let reloadTimer = null;
function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    if (mainWindow && serverUrl) mainWindow.webContents.reload();
  }, 4000);
}

let watchdogTimer = null;
let watchdogRetries = 0;
function watchBoot() {
  clearTimeout(watchdogTimer);
  watchdogTimer = setTimeout(async () => {
    if (!mainWindow || !sameOrigin(mainWindow.webContents.getURL())) return;
    try {
      const booted = await mainWindow.webContents.executeJavaScript(
        "!!document.querySelector('canvas') && document.styleSheets.length > 0",
      );
      if (booted) { watchdogRetries = 0; return; }
    } catch {}
    if (watchdogRetries++ < 3) mainWindow.webContents.reload();
  }, 25000);
}

function stopServer() {
  if (!server || server.exitCode !== null) return;
  if (process.platform !== 'win32') {
    server.kill();
    return;
  }
  try {
    execFile('taskkill', ['/pid', String(server.pid), '/T', '/F'], { windowsHide: true });
  } catch {
    server.kill();
  }
}

function sameOrigin(url) {
  try {
    return serverUrl && new URL(url).origin === new URL(serverUrl).origin;
  } catch {
    return false;
  }
}

// macOS routes Cmd+C, Cmd+V, Cmd+Q and the rest through the menu bar, so
// without a menu a key could not be pasted into Provider Settings.
function setMenu() {
  if (!IS_MAC) {
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]));
}

async function boot() {
  setMenu();
  const log = logStream();

  mainWindow = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#05070b',
    title: "God's Eye View",
    ...(IS_MAC ? {} : { icon: path.join(__dirname, 'build', 'icon.ico') }),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  mainWindow.maximize();
  mainWindow.loadFile(path.join(__dirname, 'loading.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.on('did-finish-load', watchBoot);

  // Voice control needs the microphone; everything stays on 127.0.0.1.
  session.defaultSession.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    const allowed = ['media', 'fullscreen', 'clipboard-read', 'clipboard-sanitized-write', 'notifications', 'geolocation', 'pointerLock'];
    const ok = sameOrigin(details.requestingUrl || wc.getURL()) && allowed.includes(permission);
    // macOS asks the person once before any app may use the microphone.
    if (ok && IS_MAC && permission === 'media' && details.mediaTypes?.includes('audio')) {
      callback(await systemPreferences.askForMediaAccess('microphone').catch(() => false));
      return;
    }
    callback(ok);
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => sameOrigin(origin));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (sameOrigin(url)) return { action: 'allow' };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!sameOrigin(url) && !url.startsWith('file:')) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') mainWindow.setFullScreen(!mainWindow.isFullScreen());
    else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) mainWindow.webContents.reload();
    else if (input.key === 'F12') mainWindow.webContents.toggleDevTools();
  });

  try {
    if (IS_MAC && app.isPackaged) {
      ROOT = await prepareRuntime({
        bundled: ROOT,
        userData: app.getPath('userData'),
      });
    }
    persistKeys();
    const port = await freePort(4173);
    serverUrl = await startServer(port, log);
    if (mainWindow) mainWindow.loadURL(serverUrl);
  } catch (error) {
    dialog.showErrorBox("God's Eye View could not start", String(error && error.message ? error.message : error).slice(0, 3000));
    app.quit();
  }
}

app.on('before-quit', () => { quitting = true; stopServer(); });
app.on('window-all-closed', () => app.quit());
process.on('exit', stopServer);
