// God's Eye View desktop shell: starts the local Vite server (the whole app,
// client plus API proxies) in Electron's bundled Node and shows it in a window.
const { app, BrowserWindow, shell, session, dialog, Menu } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const ROOT = app.isPackaged
  ? path.join(process.resourcesPath, 'gev')
  : path.resolve(__dirname, '..');
const START_SCRIPT = path.join(__dirname, 'start-server.mjs');

let server = null;
let serverUrl = null;
let mainWindow = null;
let quitting = false;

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

function stopServer() {
  if (!server || server.exitCode !== null) return;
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

async function boot() {
  Menu.setApplicationMenu(null);
  const log = logStream();
  persistKeys();

  mainWindow = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#05070b',
    title: "God's Eye View",
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  mainWindow.maximize();
  mainWindow.loadFile(path.join(__dirname, 'loading.html'));
  mainWindow.on('closed', () => { mainWindow = null; });

  // Voice control needs the microphone; everything stays on 127.0.0.1.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const allowed = ['media', 'fullscreen', 'clipboard-read', 'clipboard-sanitized-write', 'notifications', 'geolocation', 'pointerLock'];
    callback(sameOrigin(details.requestingUrl || wc.getURL()) && allowed.includes(permission));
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
