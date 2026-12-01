const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

let mainWindow;
let serverProcess;
let serverUrl;

function getResourcePaths() {
  if (app.isPackaged) {
    return {
      backendDir: path.join(process.resourcesPath, 'backend'),
      userDataDir: app.getPath('userData')
    };
  }
  return {
    backendDir: path.join(__dirname, '../backend'),
    userDataDir: app.getPath('userData')
  };
}

function waitForBackend() {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    let finished = false;
    let retryTimer;

    const finish = error => {
      if (finished) return;
      finished = true;
      clearTimeout(retryTimer);
      serverProcess.removeListener('error', onError);
      serverProcess.removeListener('exit', onExit);
      if (error) reject(error);
      else resolve();
    };

    const onError = error => finish(error);
    const onExit = code => finish(new Error(`The Natlan server stopped during startup (exit ${code}).`));
    const check = () => {
      if (finished) return;
      attempts += 1;
      const request = http.get(`${serverUrl}/api/health`, response => {
        response.resume();
        if (response.statusCode === 200) {
          finish();
        } else if (attempts >= 40) {
          finish(new Error('The Natlan server did not become ready.'));
        } else {
          retryTimer = setTimeout(check, 250);
        }
      });
      request.setTimeout(1000, () => request.destroy(new Error('Health check timed out')));
      request.on('error', error => {
        if (attempts >= 40) finish(error);
        else retryTimer = setTimeout(check, 250);
      });
    };

    serverProcess.once('error', onError);
    serverProcess.once('exit', onExit);
    check();
  });
}

async function startBackend() {
  const { backendDir, userDataDir } = getResourcePaths();
  const port = Number(process.env.NATLAN_PORT || 3001);
  serverUrl = `http://127.0.0.1:${port}`;
  const authDataDir = path.join(userDataDir, 'data');
  const uploadDir = path.join(userDataDir, 'uploads');

  serverProcess = spawn(process.execPath, [path.join(backendDir, 'server.js')], {
    cwd: backendDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      HOST: '0.0.0.0',
      PORT: String(port),
      DB_PATH: path.join(authDataDir, 'database.json'),
      AUTH_KEY_PATH: path.join(authDataDir, 'auth.key'),
      BACKUP_DIR: path.join(authDataDir, 'backups'),
      UPLOAD_DIR: uploadDir
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });

  serverProcess.stdout.on('data', data => {
    console.log('[Natlan server]', data.toString().trim());
  });
  serverProcess.stderr.on('data', data => {
    console.error('[Natlan server]', data.toString().trim());
  });
  serverProcess.on('close', code => {
    console.log('[Natlan server] exited with code', code);
    serverProcess = null;
  });

  await waitForBackend();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'Natlan',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    show: false
  });

  mainWindow.loadURL(serverUrl);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function stopBackend() {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
}

ipcMain.handle('get-server-url', () => serverUrl);

app.whenReady().then(async () => {
  try {
    await startBackend();
    createWindow();
  } catch (error) {
    stopBackend();
    dialog.showErrorBox('Natlan could not start', error.message);
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverUrl) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    stopBackend();
    app.quit();
  }
});

app.on('before-quit', stopBackend);
