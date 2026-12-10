// Electron main process: window + file system bridge for the renderer.
const { app, BrowserWindow, ipcMain, dialog, nativeTheme, clipboard, shell } = require('electron');
const { pathToFileURL } = require('url');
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

// ---- projects: Documents/Balta Trace/Projects/<name>/project.json ----
const projectsRoot = () => process.env.BT_PROJECTS_DIR || path.join(app.getPath('documents'), 'Balta Trace', 'Projects');
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
function projName(name) {
  const n = String(name || '').replace(/[^\w \-]/g, '').trim().slice(0, 60);
  if (!n || RESERVED.test(n)) throw new Error('Invalid project name');
  return n;
}
ipcMain.handle('projectsRoot', () => projectsRoot());
ipcMain.handle('listProjects', () => {
  const root = projectsRoot();
  let dirs = [];
  try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return []; }
  const out = [];
  for (const d of dirs) {
    try { out.push({ name: d.name, data: JSON.parse(fs.readFileSync(path.join(root, d.name, 'project.json'), 'utf8')) }); } catch { /* not a project */ }
  }
  return out;
});
ipcMain.handle('saveProject', (_e, name, data) => {
  const dir = path.join(projectsRoot(), projName(name));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(data, null, 2), 'utf8');
  return dir;
});
ipcMain.handle('projectExists', (_e, name) => { try { return fs.existsSync(path.join(projectsRoot(), projName(name), 'project.json')); } catch { return false; } });
// "I don't have robot code yet": a robot folder inside the Balta Trace project
ipcMain.handle('makeProjectRobotDir', (_e, name) => {
  const dir = path.join(projectsRoot(), projName(name), 'robot');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
});
ipcMain.handle('openFolder', (_e, p) => require('electron').shell.openPath(String(p)));

// ---- robot project scan + safe fixes ----
const readOr = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
ipcMain.handle('scanRobot', (_e, dir) => {
  const f = { robotDir: dir, robotDirExists: !!dir && fs.existsSync(dir) };
  if (!f.robotDirExists) return f;
  f.hasBuildGradle = fs.existsSync(path.join(dir, 'build.gradle'));
  // search the project's own sources first, so a nested copy of the project is never picked
  const javaRoot = fs.existsSync(path.join(dir, 'src', 'main', 'java')) ? path.join(dir, 'src', 'main', 'java') : dir;
  const find = (name) => findFile(javaRoot, name);
  const rcPath = find('RobotContainer.java');
  const robotPath = find('Robot.java');
  const robotSrc = robotPath ? readOr(robotPath) : '';
  // Some teams set the robot up in Robot.java and have no (or an unused) RobotContainer
  f.setupInRobot = !!robotPath && !/new\s+RobotContainer\s*\(/.test(robotSrc) && /setDefaultCommand|\.onTrue\(|\.whileTrue\(/.test(robotSrc);
  f.containerPath = f.setupInRobot ? robotPath : rcPath;
  f.unusedContainer = f.setupInRobot && rcPath ? rcPath : null;
  f.containerSrc = f.containerPath ? readOr(f.containerPath) : '';
  // controller wrapper classes (switch over Xbox/PS4/PS5) and constants, for ports
  f.extraSrc = '';
  const walk = (d, depth = 0) => {
    if (depth > 8) return;
    let es = [];
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith('.java')) {
        const t = readOr(p);
        if (/getHID\(\)/.test(t) && /switch\s*\(/.test(t)) f.extraSrc += '\n' + t;
        if (e.name === 'Constants.java') f.constantsSrc = t;
      }
    }
  };
  if (javaRoot !== dir) walk(javaRoot);
  // another robot project copy inside this one (e.g. OffSeasonCode/OffSeasonCode)
  try { f.nestedCopy = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'build.gradle'))).map((e) => path.join(dir, e.name))[0] || null; } catch { f.nestedCopy = null; }
  const pkgOf = (p) => (p ? (readOr(p).match(/^\s*package\s+([\w.]+)\s*;/m) || [])[1] : null);
  const tunerPath = find('TunerConstants.java');
  f.hasTuner = !!tunerPath;
  f.tunerPkg = pkgOf(tunerPath);
  const dt = find('CommandSwerveDrivetrain.java');
  f.drivetrainPkg = pkgOf(dt);
  f.hasDrivetrain = !!dt;
  f.autoBuilderConfigured = /AutoBuilder\s*\.\s*configure/.test((dt ? readOr(dt) : '') + f.containerSrc);
  let deps = [];
  try { deps = fs.readdirSync(path.join(dir, 'vendordeps')); } catch { /* none */ }
  f.hasPhoenix6 = deps.some((d) => /phoenix6/i.test(d));
  f.hasPathplannerLib = deps.some((d) => /pathplanner/i.test(d));
  const pp = path.join(dir, 'src', 'main', 'deploy', 'pathplanner');
  f.deployDirs = fs.existsSync(path.join(pp, 'paths')) && fs.existsSync(path.join(pp, 'autos'));
  f.deployDir = pp;
  try { f.ppSettings = JSON.parse(readOr(path.join(pp, 'settings.json')) || 'null'); } catch { f.ppSettings = null; }
  f.hasNavgrid = fs.existsSync(path.join(pp, 'navgrid.json'));
  return f;
});
ipcMain.handle('createDeployDirs', (_e, dir) => {
  if (!dir || !fs.statSync(dir).isDirectory()) throw new Error('Robot folder not found');
  const pp = path.join(dir, 'src', 'main', 'deploy', 'pathplanner');
  for (const sub of ['paths', 'autos']) fs.mkdirSync(path.join(pp, sub), { recursive: true });
  return pp;
});
// Writes RobotContainer.java ONLY when the project has none, after the user confirms.
// Change the controller button of one binding in the robot's Java code.
// req: { dir, kind: 'command' | 'wrapper', file (command), caseName + family (wrapper), binding, newButton, apply }
// Without apply it only returns the changes it would make; with apply it writes the file.
ipcMain.handle('changeCodeButton', async (_e, req) => {
  try {
    const javaRoot = path.join(req.dir, 'src', 'main', 'java');
    const inside = (p) => { const r = path.relative(javaRoot, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r) && p.endsWith('.java'); };
    const rw = await import(pathToFileURL(path.join(__dirname, 'src/core/rewrite.js')).href);
    let file = null;
    if (req.kind === 'command') file = path.resolve(req.file || '');
    else {
      const re = new RegExp(String.raw`case\s+${String(req.caseName).replace(/\W/g, '')}\s*->\s*switch`);
      const found = [];
      const walk = (d, depth = 0) => {
        if (depth > 8) return;
        let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
        for (const e of es) {
          const p = path.join(d, e.name);
          if (e.isDirectory() && !SKIP_DIRS.has(e.name)) walk(p, depth + 1);
          else if (e.isFile() && e.name.endsWith('.java')) { const t = readOr(p); if (/getHID\(\)/.test(t) && re.test(t)) found.push(p); }
        }
      };
      walk(javaRoot);
      if (found.length !== 1) return { error: found.length ? 'More than one controller class has this state; change it by hand.' : 'Could not find the controller class for this button.' };
      file = found[0];
    }
    if (!inside(file)) return { error: 'That file is not inside the robot project.' };
    const src = fs.readFileSync(file, 'utf8');
    const r = req.kind === 'command' ? rw.rewriteCommandBinding(src, req.binding, req.newButton) : rw.rewriteWrapperCase(src, req.caseName, req.newButton, req.family);
    if (r.error) return { error: r.error, file };
    if (req.apply) fs.writeFileSync(file, r.src, 'utf8');
    return { ok: true, file, changes: r.changes, applied: !!req.apply };
  } catch (err) { return { error: err.message }; }
});

// Delete a path (and its own .auto) by moving them to the Recycle Bin. apply=false only reports
// what would happen: { autoFile: bool, usedBy: [other autos that use this path] }.
ipcMain.handle('deletePath', async (_e, dir, name, apply) => {
  try {
    name = String(name);
    if (!name || /[\\/]|\.\./.test(name)) return { error: 'Bad path name' };
    const pp = path.join(path.resolve(String(dir)), 'src', 'main', 'deploy', 'pathplanner');
    const pathFile = path.join(pp, 'paths', `${name}.path`);
    if (!fs.existsSync(pathFile)) return { error: `${name}.path not found` };
    const autosDir = path.join(pp, 'autos');
    let autoFile = null;
    const usedBy = [];
    const pathsIn = (node, out = []) => {
      if (Array.isArray(node)) node.forEach((n) => pathsIn(n, out));
      else if (node && typeof node === 'object') {
        if (node.type === 'path' && node.data && typeof node.data.pathName === 'string') out.push(node.data.pathName);
        for (const v of Object.values(node)) pathsIn(v, out);
      }
      return out;
    };
    let autos = [];
    try { autos = fs.readdirSync(autosDir).filter((f) => f.endsWith('.auto')); } catch { /* no autos */ }
    for (const f of autos) {
      let names = [];
      try { names = pathsIn(JSON.parse(readOr(path.join(autosDir, f)))); } catch { continue; }
      if (!names.includes(name)) continue;
      if (f === `${name}.auto` && names.every((n) => n === name)) autoFile = path.join(autosDir, f);
      else usedBy.push(f.replace(/\.auto$/, ''));
    }
    if (apply) {
      await shell.trashItem(pathFile);
      if (autoFile) await shell.trashItem(autoFile);
    }
    return { ok: true, autoFile: !!autoFile, usedBy };
  } catch (err) { return { error: err.message }; }
});

// navgrid.json is what PathPlanner pathfinding (Drive there on the robot) plans around.
// apply=false only reports what is there now.
ipcMain.handle('writeNavgrid', async (_e, dir, text, apply) => {
  try {
    const file = path.join(path.resolve(String(dir)), 'src', 'main', 'deploy', 'pathplanner', 'navgrid.json');
    const n = JSON.parse(String(text));
    if (!n || !n.field_size || !(n.nodeSizeMeters > 0) || !Array.isArray(n.grid) || !n.grid.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'boolean'))) return { error: 'Bad navgrid' };
    const count = (g) => g.grid.reduce((a, r) => a + r.filter(Boolean).length, 0);
    let old = null;
    try { const o = JSON.parse(fs.readFileSync(file, 'utf8')); old = { nodeSizeMeters: o.nodeSizeMeters, blocked: count(o), cells: o.grid.length * (o.grid[0] || []).length }; } catch { /* none yet */ }
    if (!fs.existsSync(path.dirname(file))) return { error: 'No deploy/pathplanner folder in the robot code' };
    if (apply) fs.writeFileSync(file, JSON.stringify(n));
    return { ok: true, file, old, now: { nodeSizeMeters: n.nodeSizeMeters, blocked: count(n), cells: n.grid.length * n.grid[0].length } };
  } catch (err) { return { error: err.message }; }
});

// Robot width/length (cm) into PathPlanner's settings.json; nothing else in it changes. apply=false only reads.
ipcMain.handle('writePpSize', async (_e, dir, widthCm, lengthCm, apply) => {
  try {
    const w = +widthCm, l = +lengthCm;
    if (!(w >= 30 && w <= 200 && l >= 30 && l <= 200)) return { error: 'Size must be between 30 and 200 cm' };
    const file = path.join(path.resolve(String(dir)), 'src', 'main', 'deploy', 'pathplanner', 'settings.json');
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    const old = { w: s.robotWidth, l: s.robotLength };
    const next = { ...s, robotWidth: Math.round(w * 10) / 1000, robotLength: Math.round(l * 10) / 1000 };
    if (apply) fs.writeFileSync(file, JSON.stringify(next, null, 2));
    return { ok: true, old, settings: next };
  } catch (err) { return { error: err.code === 'ENOENT' ? 'No deploy/pathplanner/settings.json in the robot code' : err.message }; }
});

ipcMain.handle('writeRobotContainer', async (e, dir, text) => {
  if (!dir || !fs.statSync(dir).isDirectory()) throw new Error('Robot folder not found');
  const jr = fs.existsSync(path.join(dir, 'src', 'main', 'java')) ? path.join(dir, 'src', 'main', 'java') : dir;
  if (findFile(jr, 'RobotContainer.java')) throw new Error('RobotContainer.java already exists — Balta Trace never overwrites it');
  const target = path.join(dir, 'src', 'main', 'java', 'frc', 'robot', 'RobotContainer.java');
  const r = process.env.BT_AUTOCONFIRM ? { response: 1 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(e.sender), {
    type: 'question', buttons: ['Cancel', 'Write file'], defaultId: 1, cancelId: 0, title: 'Balta Trace',
    message: 'Write a new RobotContainer.java?', detail: target,
  });
  if (r.response !== 1 && !process.env.BT_AUTOCONFIRM) return null;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text, 'utf8');
  return target;
});
ipcMain.handle('copyText', (_e, text) => { clipboard.writeText(String(text)); return true; });

// ---- practice (fake) robot ----
let fake = null;
const FAKE_PORT = +process.env.BT_FAKE_PORT || 5810;
ipcMain.handle('startFakeRobot', async () => {
  if (fake) return { ok: true, port: FAKE_PORT };
  try {
    const { startFakeRobot } = await import(pathToFileURL(path.join(__dirname, 'src/fake/server.mjs')).href);
    fake = await startFakeRobot({ port: FAKE_PORT });
    return { ok: true, port: FAKE_PORT };
  } catch (err) {
    return { ok: err.code === 'EADDRINUSE', already: err.code === 'EADDRINUSE', port: FAKE_PORT, error: err.message };
  }
});
ipcMain.handle('stopFakeRobot', () => { if (fake) { fake.close(); fake = null; } return true; });
ipcMain.handle('fakeRobotRunning', () => !!fake);

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
