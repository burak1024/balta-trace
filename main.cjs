// Electron main process: window + file system bridge for the renderer.
const { app, BrowserWindow, ipcMain, dialog, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');

const SKIP_DIRS = new Set(['build', '.gradle', 'bin', 'node_modules', '.git', '.vscode', 'vendordeps']);

function findFile(dir, name, depth = 0) {
  if (depth > 8) return null;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && e.name === name) return path.join(dir, e.name);
  for (const e of entries) {
    if (e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) {
      const hit = findFile(path.join(dir, e.name), name, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

function createWindow() {
  nativeTheme.themeSource = 'dark';
  const win = new BrowserWindow({
    width: 1440, height: 880, minWidth: 1000, minHeight: 640,
    backgroundColor: '#121417', title: 'Balta Trace',
    icon: path.join(__dirname, 'src/ui/assets/icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: false },
  });
  win.loadFile(path.join(__dirname, 'src/ui/index.html'));

  // Dev aid: BT_SCREENSHOT=<file.png> [BT_EVAL=<js>] captures the window and quits.
  if (process.env.BT_SCREENSHOT) {
    win.webContents.on('console-message', (_e, _lvl, msg) => console.log('[renderer]', msg));
    win.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 800));
      if (process.env.BT_EVAL) {
        try { console.log('[eval]', await win.webContents.executeJavaScript(process.env.BT_EVAL)); } catch (err) { console.log('[eval error]', err.message); }
        await new Promise((r) => setTimeout(r, 600));
      }
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.BT_SCREENSHOT, img.toPNG());
      app.quit();
    });
  }
}

ipcMain.handle('pickProject', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Open robot project folder', properties: ['openDirectory'],
  });
  return r.canceled || !r.filePaths[0] ? null : { dir: r.filePaths[0] };
});
ipcMain.handle('findFile', (_e, dir, name) => findFile(dir, name));
ipcMain.handle('readText', (_e, p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } });
ipcMain.handle('exists', (_e, p) => fs.existsSync(p));
ipcMain.handle('writeText', (_e, p, text) => {
  const norm = path.resolve(String(p));
  const parts = norm.split(path.sep).map((s) => s.toLowerCase());
  const i = parts.lastIndexOf('pathplanner');
  if (i < 1 || parts[i - 1] !== 'deploy' || !/\.(path|auto)$/i.test(norm)) throw new Error('Balta Trace only writes .path/.auto files inside deploy/pathplanner');
  p = norm;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text, 'utf8');
  return true;
});
ipcMain.handle('listDir', (_e, p) => { try { return fs.readdirSync(p); } catch { return []; } });
ipcMain.handle('confirm', async (e, message) => {
  const r = await dialog.showMessageBox(BrowserWindow.fromWebContents(e.sender), {
    type: 'question', buttons: ['Cancel', 'Yes'], defaultId: 0, cancelId: 0, title: 'Balta Trace', message,
  });
  return r.response === 1;
});
ipcMain.handle('joinPath', (_e, ...parts) => path.join(...parts));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
