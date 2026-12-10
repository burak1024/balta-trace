// Project tab: open the robot code folder, read bindings, and assign each event a controller button + keyboard key + mode.
import { store, status, renderSide } from './app.js';
import { parseBindings, parseControllerPorts, triggerMode, parseSticks, parseWrapperBindings, parseWrapperSticks, parseWrapperPorts, registeredCommands } from '../core/bindings.js';
import { saveProj, showProjectsHome } from './projects.js';
import { renderCheckup } from './checkup.js';
import { describeSticks } from '../core/sticks.js';
import { SPAWN_MODES } from '../core/spawn.js';
import { CHANGEABLE_BUTTONS } from '../core/rewrite.js';
import { showOverlay, hideOverlay } from './overlay.js';
import { canvasToField } from '../core/geometry.js';
import { currentSpawn, sendSpawn, robotDims } from './robot.js';
import { checkSize } from '../core/robotsize.js';
import { TRENCH_CLEARANCE_CM } from '../core/zones.js';
import { commandToEventName } from '../core/names.js';
import { keyLabel, isAssignableKey, inputLabel, buttonLabel, padInputId, isPadInput } from '../core/keys.js';
import { MODE_LABEL, loadCustom, saveCustom, assignDefaultKeys } from './events.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// a row is identified by controller, button and trigger (onTrue and onFalse on one button are two rows)
const rowKey = (b) => `${b.controller}:${b.button}:${b.trigger}`;
let message = '';
let capturing = null; // { kind: 'row'|'custom', index }

function saveMapping() {
  if (!store.proj) return;
  const m = {};
  for (const b of store.project.bindings) m[rowKey(b)] = { event: b.event, use: b.use, key: b.key || '', mode: b.mode };
  store.proj.mapping = m;
  saveProj();
}
const loadMapping = () => (store.proj && store.proj.mapping) || {};

// Scan the open project's robot folder: bindings, sticks, files the checkup needs.
export async function loadRobot() {
  const dir = store.proj && store.proj.robotDir;
  store.robot = dir ? await window.balta.scanRobot(dir) : { robotDir: null, robotDirExists: false };
  store.project = { dir: store.robot.robotDirExists ? dir : null, bindings: [], containerPath: null };
  message = '';
  const containerPath = store.robot.containerPath || null;
  let bindings = [];
  store.codeSticks = null;
  if (containerPath) {
    const src = store.robot.containerSrc || '';
    const extra = store.robot.extraSrc || '';
    const ws = parseWrapperSticks(src, extra), cs = parseSticks(src);
    const sticks = { drive: cs.drive || ws.drive, rotate: cs.rotate || ws.rotate };
    const portsAll = { ...parseWrapperPorts(src, store.robot.constantsSrc || ''), ...parseControllerPorts(src) };
    if (sticks.drive && sticks.rotate) store.codeSticks = { drive: { pad: portsAll[sticks.drive.controller] ?? 0, stick: sticks.drive.stick }, rotate: { pad: portsAll[sticks.rotate.controller] ?? 0, axis: sticks.rotate.axis } };
    if (/CommandPS[45]Controller/.test(src) && store.proj && !store.proj.controllerTypeSet) store.proj.controllerType = 'ps4';
    const ports = portsAll;
    const parsed = [...parseBindings(src), ...parseWrapperBindings(src, extra, (store.proj && store.proj.controllerType) || 'xbox')];
    const names = [...new Set(parsed.map((b) => b.controller))];
    // a binding that runs the same command as a registered NamedCommand gets that name (e.g. "Intake")
    const named = new Map(registeredCommands(src).map((r) => [r.expr, r.name]));
    bindings = parsed.map((b) => ({
      ...b,
      pad: ports[b.controller] ?? Math.max(0, names.indexOf(b.controller)),
      event: named.get(b.command) || (b.wrapperCase ? b.wrapperCase.charAt(0).toUpperCase() + b.wrapperCase.slice(1) : commandToEventName(b.command)),
      mode: triggerMode(b.trigger),
      key: '',
    }));
    if (!bindings.length) message = `No button bindings found in ${store.robot.setupInRobot ? 'Robot.java' : 'RobotContainer.java'} — use custom events below.`;
  } else if (dir) {
    message = 'RobotContainer.java not found — see Checkup.';
  }
  const saved = loadMapping();
  for (const b of bindings) { const s = saved[rowKey(b)]; if (s) Object.assign(b, { event: s.event, use: s.use, key: s.key, mode: s.mode || b.mode }); }
  store.project = { dir: store.project.dir, bindings, containerPath };
  assignDefaultKeys();
  saveMapping();
  status(containerPath ? `${store.proj.name}: ${bindings.length} bindings from ${containerPath.split(/[\\/]/).pop()}` : (message || store.proj.name), !containerPath);
  renderSide();
}

export function init() {
  // key capture for the Key buttons
  window.addEventListener('keydown', (e) => {
    if (!capturing) return;
    e.preventDefault(); e.stopPropagation();
    const target = capturing; capturing = null;
    let code = e.code;
    if (code === 'Escape') { renderSide(); return; }
    if (code === 'Backspace' || code === 'Delete') code = '';
    else if (!isAssignableKey(code) && !isPadInput(code)) { status(`${keyLabel(code)} can't be used (R starts recording)`, true); renderSide(); return; }
    assign(target, code);
  }, true);
}

// Poll controllers while the assign box waits: the first newly pressed button is assigned.
let padBaseline = null;
function pollCapture() {
  if (!capturing) { padBaseline = null; return; }
  const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
  const now = new Set();
  for (const p of pads) p.buttons.forEach((b, i) => { if (b.pressed) now.add(padInputId(p.index, i)); });
  if (!padBaseline) { padBaseline = now; return requestAnimationFrame(pollCapture); }
  const hit = [...now].find((id) => id && !padBaseline.has(id));
  padBaseline = new Set([...now].filter((id) => padBaseline.has(id)));
  if (hit) { const target = capturing; capturing = null; padBaseline = null; assign(target, hit); return; }
  requestAnimationFrame(pollCapture);
}

function assign(target, code) {
  {
    if (target.kind === 'row') {
      const row = store.project.bindings[target.index];
      // every row of the same controller button shares the key
      for (const b of store.project.bindings) if (b.controller === row.controller && b.button === row.button) b.key = code;
      saveMapping();
    } else {
      const list = loadCustom(); list[target.index].key = code; saveCustom(list);
    }
    const clash = clashes(code);
    const label = inputLabel(code, store.padStyle);
    status(code ? (clash.length > 1 ? `${label} is shared by: ${clash.join(', ')}` : `Assigned ${label}`) : 'Cleared', clash.length > 1);
    renderSide();
  }
}

function clashes(code) {
  if (!code) return [];
  const names = new Set();
  const groups = new Set();
  for (const b of store.project.bindings) if (b.use && b.key === code) { groups.add(`${b.controller}:${b.button}`); names.add(b.event); }
  for (const c of loadCustom()) if (c.key === code) { groups.add(`custom:${c.event}`); names.add(c.event); }
  return groups.size > 1 ? [...names] : [];
}

const keyBtn = (code, attrs) => `<button class="btn keybtn" ${attrs}>${capturing && attrs.includes(`"${capturing.kind}:${capturing.index}"`) ? 'Press…' : esc(inputLabel(code, store.padStyle))}</button>`;
const modeSelect = (mode, attrs) => `<select class="input mode" ${attrs}>${Object.entries(MODE_LABEL).map(([m, l]) => `<option value="${m}" ${m === mode ? 'selected' : ''}>${l}</option>`).join('')}</select>`;

export function render(el) {
  const pr = store.proj;
  if (!pr) { el.innerHTML = '<h2>No project</h2><button class="btn primary block" id="pj">Open projects…</button>'; el.querySelector('#pj').addEventListener('click', showProjectsHome); return; }
  const padName = (p) => (p === 0 ? 'driver' : p === 1 ? 'operator' : `pad ${p}`);
  el.innerHTML = `
    <div class="projhead"><div><h2>${esc(pr.name)}</h2><p class="sub">${pr.controllerType === 'ps4' ? 'PS4' : 'Xbox'} controller · <a href="#" id="pj">switch project</a></p></div>
      <button class="btn" id="setup" title="Run setup again">Setup</button></div>
    <div class="section"><h3>Checkup</h3><div id="checkup"></div></div>
    <div class="section"><h3>Robot code</h3><div class="path">${esc(pr.robotDir || 'none')}</div>
      ${store.project.containerPath ? `<div class="path" style="margin-top:6px">✓ ${esc(store.project.containerPath.slice((pr.robotDir || '').length + 1))}</div>` : ''}
      <div class="row" style="margin-top:6px"><button class="btn" id="rescan">Rescan</button><button class="btn" id="open">Change folder…</button></div></div>
    <div class="section"><h3>Robot</h3><div id="robotSize"></div></div>
    <div class="section"><h3>Drive sticks (swerve)</h3><div class="sub">${esc(describeSticks(pr.sticks, padName))}</div></div>
    <div class="section"><h3>Practice robot</h3><p class="sub">No robot? Start a fake swerve robot on this computer and drive it with your controller.</p><div id="practice"></div><div id="spawn"></div></div>
    ${message ? `<div class="msg">${esc(message)}</div>` : ''}
    <div class="section"><h3>From robot code</h3><div id="tbl"></div></div>
    <div class="section"><h3>Custom events</h3><div id="custom"></div></div>
    <p class="sub">● = one marker. ━ = one zone (the command runs while the robot is inside it). The mode comes from the trigger in your code. Click the input box, then press a key or a controller button. Backspace clears it.</p>`;
  el.querySelector('#pj').addEventListener('click', (e) => { e.preventDefault(); showProjectsHome(); });
  el.querySelector('#setup').addEventListener('click', async () => { const { openWizard } = await import('./wizard.js'); openWizard(1); });
  el.querySelector('#rescan').addEventListener('click', () => loadRobot());
  el.querySelector('#open').addEventListener('click', async () => {
    const r = await window.balta.pickProject();
    if (r) { pr.robotDir = r.dir; saveProj(); loadRobot(); }
  });
  renderCheckup(el.querySelector('#checkup'));
  renderRobotSize(el.querySelector('#robotSize'));
  renderPractice(el.querySelector('#practice'));
  renderSpawn(el.querySelector('#spawn'));
  renderEvents(el.querySelector('#tbl'), el.querySelector('#custom'));
}

export function renderEvents(tbl, custom) {
  renderTable(tbl);
  renderCustom(custom);
}

async function renderPractice(host) {
  const running = await window.balta.fakeRobotRunning();
  const local = (store.settings.address || '').trim().startsWith('localhost');
  host.innerHTML = running || (local && store.fakeRobot)
    ? `<div class="row"><span>🟢 Practice robot running${store.fakeRobot ? ' — drive with your sticks' : ''}</span><span class="spacer"></span>${running ? '<button class="btn" id="stopFake">Stop</button>' : ''}</div>`
    : '<button class="btn block" id="startFake">▶ Start practice robot</button>';
  const s = host.querySelector('#startFake');
  if (s) s.addEventListener('click', startPractice);
  const t = host.querySelector('#stopFake');
  if (t) t.addEventListener('click', async () => {
    await window.balta.stopFakeRobot();
    // back to the real robot (address from the team number)
    if ((store.settings.address || '').trim().startsWith('localhost')) {
      store.settings.address = '';
      const { saveSettings } = await import('./app.js'); saveSettings();
      const { onTopicChange } = await import('./settings.js'); for (const fn of onTopicChange) fn();
    }
    status('Practice robot stopped — connecting to the real robot (team number)');
    renderSide();
  });
}

// ---- robot size (Project → Robot) ----
function renderRobotSize(host) {
  const pr = store.proj, s = robotDims(), pp = store.robot && store.robot.ppSettings;
  const fromPp = pp && +pp.robotWidth > 0 ? `${Math.round(pp.robotWidth * 1000) / 10} × ${Math.round(pp.robotLength * 1000) / 10} cm` : null;
  const typed = (k) => (pr[k] != null && pr[k] !== '' ? esc(pr[k]) : '');
  const ppDiffers = pp && +pp.robotWidth > 0 && (Math.abs(pp.robotWidth * 100 - s.widthCm) > 0.5 || Math.abs(pp.robotLength * 100 - s.lengthCm) > 0.5);
  host.innerHTML = `
    <div class="sizegrid">
      <label for="rsW">Width</label><input class="input" id="rsW" type="number" step="0.5" min="30" max="200" value="${typed('robotWidthCm')}" placeholder="${s.widthCm}"><span>cm</span>
      <label for="rsL">Length</label><input class="input" id="rsL" type="number" step="0.5" min="30" max="200" value="${typed('robotLengthCm')}" placeholder="${s.lengthCm}"><span>cm</span>
      <label for="rsH">Height</label><input class="input" id="rsH" type="number" step="0.5" min="10" max="250" value="${typed('robotHeightCm')}" placeholder="tallest point"><span>cm</span>
    </div>
    <p class="sub">Width and length with bumpers. Height at the tallest point, with everything that sticks up. ${s.source === 'pathplanner' ? `Empty boxes use PathPlanner's settings.json (${esc(fromPp)}).` : s.source === 'default' ? 'Empty boxes use 90 × 90 cm.' : ''}</p>
    <p class="sub">Used for the walls, <b>Drive there</b> routes, the path checks, <code>navgrid.json</code>, and whether the robot fits under the TRENCH (${TRENCH_CLEARANCE_CM} cm) and the TOWER supports (72 cm).${s.heightCm ? ` Your robot ${s.heightCm < TRENCH_CLEARANCE_CM ? 'fits under the TRENCH' : s.heightCm <= 72.1 ? "doesn't fit under the TRENCH but fits under the TOWER" : "doesn't fit under the TRENCH or the TOWER"}.` : ''}</p>
    ${ppDiffers && store.robot && store.robot.deployDir ? `<div class="row"><button class="btn" id="rsPp" title="Write robotWidth and robotLength into deploy/pathplanner/settings.json">Save size to PathPlanner settings.json</button></div>` : ''}`;
  for (const [id, key, kind] of [['rsW', 'robotWidthCm', 'width'], ['rsL', 'robotLengthCm', 'length'], ['rsH', 'robotHeightCm', 'height']]) {
    const inp = host.querySelector('#' + id);
    inp.addEventListener('change', () => {
      const raw = inp.value.trim(), err = checkSize(kind, raw);
      if (err) { status(err, true); inp.value = typed(key); return; }
      pr[key] = raw === '' ? null : +raw;
      saveProj(); status(raw === '' ? `Robot ${kind} cleared` : `Robot ${kind}: ${+raw} cm`); renderSide();
    });
  }
  const b = host.querySelector('#rsPp');
  if (b) b.addEventListener('click', async () => {
    const plan = await window.balta.writePpSize(store.project.dir, s.widthCm, s.lengthCm, false);
    if (plan.error) { status(plan.error, true); return; }
    const msg = `Write the robot size into deploy/pathplanner/settings.json?\n\nNow: ${plan.old.w * 100} × ${plan.old.l * 100} cm\nNew: ${s.widthCm} × ${s.lengthCm} cm\n\nOnly robotWidth and robotLength change. The PathPlanner app shows the robot with this size.`;
    if (!(await window.balta.confirm(msg))) return;
    const r = await window.balta.writePpSize(store.project.dir, s.widthCm, s.lengthCm, true);
    if (r.error) { status(`Could not write settings.json: ${r.error}`, true); return; }
    store.robot.ppSettings = r.settings; status('Saved the robot size to PathPlanner settings.json'); renderSide();
  });
}

// ---- spawn point ----
let placing = null; // null | 'wait' | 'drag'
function spawnChanged(msg) {
  saveProj();
  const moved = sendSpawn();
  if (msg || moved) status(msg || 'Practice robot moved to the spawn point');
  renderSide();
}
export function renderSpawn(host) {
  const pr = store.proj;
  const sp = pr.spawn || { mode: 'sim' };
  const at = currentSpawn();
  const custom = sp.mode === 'custom';
  const numIn = (id, val, step) => `<input class="input" id="${id}" type="number" step="${step}" value="${val}">`;
  host.innerHTML = `
    <div class="spawnbox">
      <div class="row"><label>Spawn</label><select class="input" id="spMode">${SPAWN_MODES.map(([m, l]) => `<option value="${m}" ${m === (sp.mode || 'sim') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${custom ? `<div class="row spawnxy"><span>X</span>${numIn('spX', at.x.toFixed(2), 0.1)}<span>Y</span>${numIn('spY', at.y.toFixed(2), 0.1)}<span>°</span>${numIn('spR', at.rotDeg.toFixed(0), 5)}</div>` : ''}
      <div class="sub">${placing ? '<b>Click on the field</b> to place the robot, drag to aim it. Esc cancels.' : `Starts at ${at.x.toFixed(2)}, ${at.y.toFixed(2)} m · ${at.rotDeg.toFixed(0)}°${sp.mode === 'path' && !store.path ? ' (no path open — using the simulation start)' : ''}`}</div>
      <div class="row"><button class="btn" id="spPlace">${placing ? 'Cancel' : 'Place on field'}</button><button class="btn" id="spReset" title="Put the practice robot back on the spawn point">Reset to spawn</button></div>
    </div>`;
  host.querySelector('#spMode').addEventListener('change', (e) => {
    const mode = e.target.value;
    pr.spawn = mode === 'custom' ? { mode, ...currentSpawn() } : { ...sp, mode };
    spawnChanged();
  });
  for (const [id, k] of [['spX', 'x'], ['spY', 'y'], ['spR', 'rotDeg']]) {
    const inp = host.querySelector('#' + id);
    if (inp) inp.addEventListener('change', () => { const n = parseFloat(inp.value); if (Number.isFinite(n)) { pr.spawn = { ...currentSpawn(), ...pr.spawn, mode: 'custom', [k]: n }; spawnChanged(); } else renderSide(); });
  }
  host.querySelector('#spPlace').addEventListener('click', () => { placing = placing ? null : 'wait'; renderSide(); });
  host.querySelector('#spReset').addEventListener('click', () => { if (!sendSpawn()) status('Start the practice robot first', true); else status('Practice robot moved to the spawn point'); });
}

// canvas input while placing the spawn point (Project tab)
export function pointer(type, pt) {
  if (!placing || !store.view) return;
  const f = canvasToField(pt, store.view);
  const r2 = (n) => Math.round(n * 100) / 100;
  if (type === 'pointerdown') {
    store.proj.spawn = { mode: 'custom', x: r2(f.x), y: r2(f.y), rotDeg: (store.proj.spawn && store.proj.spawn.mode === 'custom' && store.proj.spawn.rotDeg) || 0 };
    placing = 'drag';
  } else if (type === 'pointermove' && placing === 'drag') {
    const s = store.proj.spawn, dx = f.x - s.x, dy = f.y - s.y;
    if (Math.hypot(dx, dy) > 0.25) s.rotDeg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
  } else if (type === 'pointerup' && placing === 'drag') {
    placing = null;
    spawnChanged('Spawn point set');
  }
}
export function key(e) {
  if (placing && e.key === 'Escape') { placing = null; renderSide(); }
}

export async function startPractice() {
  const r = await window.balta.startFakeRobot();
  if (!r.ok) { status(`Could not start practice robot: ${r.error}`, true); return; }
  const want = r.port && r.port !== 5810 ? `localhost:${r.port}` : 'localhost';
  if ((store.settings.address || '').trim() !== want) {
    store.settings.address = want;
    const { saveSettings } = await import('./app.js'); saveSettings();
    const { onTopicChange } = await import('./settings.js'); for (const fn of onTopicChange) fn();
  }
  status(r.already ? 'A practice robot / simulator is already running on this computer — connected to it' : 'Practice robot started — move your drive stick to drive it');
  setTimeout(renderSide, 800);
}

// ---- changing a button in the robot code ----
const projStyle = () => (store.proj && /^ps/.test(store.proj.controllerType || '') ? 'ps' : 'xbox');
function codeButton(b, i) {
  const label = esc(buttonLabel(b.button, projStyle()));
  if (b.button.includes('+') || !CHANGEABLE_BUTTONS.includes(b.button)) return `<span class="btnkey ${b.isDrive ? 'drive' : ''}" title="Change this one in the code by hand">${label}</span>`;
  return `<select class="btnsel ${b.isDrive ? 'drive' : ''}" data-cb="${i}" title="The button in your robot code. Pick another to change the code.">${CHANGEABLE_BUTTONS.map((x) => `<option value="${x}" ${x === b.button ? 'selected' : ''}>${esc(buttonLabel(x, projStyle()))}</option>`).join('')}</select>`;
}

async function changeCodeButton(b, newButton) {
  if (newButton === b.button) return;
  const style = projStyle(), name = (x) => buttonLabel(x, style);
  const clash = store.project.bindings.find((o) => o !== b && o.pad === b.pad && o.button === newButton);
  if (clash) { status(`${name(newButton)} is already used by "${clash.event}" on this controller. Change that one first.`, true); renderSide(); return; }
  const req = b.wrapperCase
    ? { kind: 'wrapper', caseName: b.wrapperCase, family: store.proj.controllerType || 'xbox' }
    : { kind: 'command', file: store.project.containerPath, binding: { controller: b.controller, button: b.button, trigger: b.trigger, command: b.command } };
  Object.assign(req, { dir: store.proj.robotDir, newButton });
  const preview = await window.balta.changeCodeButton({ ...req, apply: false });
  if (preview.error) { status(`Could not change the code: ${preview.error}`, true); renderSide(); return; }
  const rel = preview.file.slice((store.proj.robotDir || '').length + 1);
  const box = showOverlay(`
    <h2>Change the robot code?</h2>
    <p class="sub"><b>${esc(b.event)}</b>: ${esc(name(b.button))} → <b>${esc(name(newButton))}</b>${b.wrapperCase ? ` (${style === 'ps' ? 'PS4/PS5' : 'Xbox'} lines only)` : ''}</p>
    <div class="path">${esc(rel)}</div>
    <div class="diff">${preview.changes.map((c) => `<div class="ln">line ${c.line}</div><div class="del">− ${esc(c.before.trim())}</div><div class="add">+ ${esc(c.after.trim())}</div>`).join('')}</div>
    <p class="sub">Balta Trace edits only these lines. Deploy the code afterwards so the robot uses the new button.</p>
    <div class="row" style="justify-content:flex-end"><button class="btn" id="cbNo">Cancel</button><button class="btn primary" id="cbYes">Change code</button></div>`);
  box.querySelector('#cbNo').addEventListener('click', () => { hideOverlay(); renderSide(); });
  box.querySelector('#cbYes').addEventListener('click', async () => {
    const r = await window.balta.changeCodeButton({ ...req, apply: true });
    hideOverlay();
    if (r.error) { status(`Could not change the code: ${r.error}`, true); renderSide(); return; }
    // keep the event name, key and mode saved for this row under its new button
    const map = store.proj.mapping || (store.proj.mapping = {});
    const oldKey = rowKey(b), newKey = rowKey({ ...b, button: newButton });
    if (map[oldKey]) { map[newKey] = map[oldKey]; delete map[oldKey]; }
    saveProj();
    await loadRobot();
    status(`Robot code changed: ${b.event} is now ${name(newButton)} (${rel}, line ${r.changes[0].line}). Deploy to update the robot.`);
  });
}

function renderTable(host) {
  const list = store.project.bindings;
  if (!store.project.containerPath) { host.innerHTML = '<div class="sub">No RobotContainer.java yet — add events below.</div>'; return; }
  if (!list.length) { host.innerHTML = '<div class="sub">No bindings found.</div>'; return; }
  host.innerHTML = list.map((b, i) => `
    <div class="evrow ${b.use ? '' : 'off'}" title="${esc(b.controller)}.${esc(b.button)}().${esc(b.trigger)}(${esc(b.command)})">
      <input type="checkbox" data-i="${i}" data-f="use" ${b.use ? 'checked' : ''}>
      <div class="evmain">
        <input type="text" class="input" data-i="${i}" data-f="event" value="${esc(b.event)}">
        <div class="evmeta">${codeButton(b, i)} ${esc(b.controller)} · pad ${b.pad} · <code>${esc(b.trigger)}</code></div>
      </div>
      ${keyBtn(b.key, `data-cap="row:${i}"`)}
      ${modeSelect(b.mode, `data-i="${i}" data-f="mode"`)}
    </div>`).join('');
  host.querySelectorAll('[data-f]').forEach((inp) => inp.addEventListener('change', () => {
    const b = list[+inp.dataset.i];
    if (inp.dataset.f === 'use') { b.use = inp.checked; if (b.use) assignDefaultKeys(); renderSide(); }
    else if (inp.dataset.f === 'mode') b.mode = inp.value;
    else b.event = inp.value.trim().replace(/[^\w -]/g, '') || b.event;
    saveMapping();
  }));
  host.querySelectorAll('[data-cb]').forEach((sel) => sel.addEventListener('change', () => changeCodeButton(list[+sel.dataset.cb], sel.value)));
  bindCapture(host);
}

function renderCustom(host) {
  const list = loadCustom();
  host.innerHTML = list.map((c, i) => `
    <div class="evrow">
      <button class="btn" data-del="${i}" title="Remove" style="padding:6px 8px">✕</button>
      <div class="evmain"><input type="text" class="input" data-ci="${i}" data-f="event" value="${esc(c.event)}"></div>
      ${keyBtn(c.key, `data-cap="custom:${i}"`)}
      ${modeSelect(c.mode, `data-ci="${i}" data-f="mode"`)}
    </div>`).join('') + `
    <div class="row" style="margin-top:8px"><input class="input" id="newEv" placeholder="New event name"><button class="btn" id="addEv">Add</button></div>`;
  host.querySelectorAll('[data-ci]').forEach((inp) => inp.addEventListener('change', () => {
    const l = loadCustom(); const c = l[+inp.dataset.ci];
    if (inp.dataset.f === 'mode') c.mode = inp.value; else c.event = inp.value.trim().replace(/[^\w -]/g, '') || c.event;
    saveCustom(l);
  }));
  host.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { const l = loadCustom(); l.splice(+b.dataset.del, 1); saveCustom(l); renderSide(); }));
  const add = () => {
    const name = host.querySelector('#newEv').value.trim().replace(/[^\w -]/g, '');
    if (!name) return;
    const l = loadCustom();
    if (!l.some((c) => c.event === name)) { l.push({ event: name, mode: 'press', key: '' }); saveCustom(l); assignDefaultKeys(); }
    renderSide();
  };
  host.querySelector('#addEv').addEventListener('click', add);
  host.querySelector('#newEv').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  bindCapture(host);
}

function bindCapture(host) {
  host.querySelectorAll('[data-cap]').forEach((b) => b.addEventListener('click', () => {
    const [kind, index] = b.dataset.cap.split(':');
    capturing = { kind, index: +index };
    b.textContent = 'Press…';
    padBaseline = null; requestAnimationFrame(pollCapture);
    status('Press a keyboard key or a controller button (Esc cancels, Backspace clears)');
  }));
}
