// Balta Trace renderer entry: shared store, tabs, render loop.
import { makeView } from '../core/geometry.js';
import { FIELDS, getField } from '../core/fields.js';
import { drawField, drawTrail, drawMarkers, drawRobot, drawPath, drawSpawn, drawZones, drawObstacles, drawRoute, setLogo, setRobotBox } from './field.js';
import { fieldZones } from '../core/zones.js';
import * as projectPanel from './project.js';
import * as recordPanel from './record.js';
import * as editPanel from './edit.js';
import * as testPanel from './test.js';
import * as settingsPanel from './settings.js';
import * as robot from './robot.js';
import * as checkup from './checkup.js';
import { bootProjects, showProjectsHome, saveProj } from './projects.js';
import { showTutorial } from './tutorial.js';

const PANELS = { project: projectPanel, record: recordPanel, edit: editPanel, test: testPanel, settings: settingsPanel };
const MODULES = [robot, ...Object.values(PANELS), checkup]; // robot first so panels see fresh pose

function loadSettings() {
  const d = { team: 10213, address: '', poseTopic: '/DriveState/Pose', eps: 0.15, maxVelocity: 3.0, maxAcceleration: 3.0, maxAngularVelocity: 540, maxAngularAcceleration: 720 };
  try { return { ...d, ...JSON.parse(localStorage.getItem('bt.settings') || '{}') }; } catch { return d; }
}

export const store = {
  tab: 'project',
  view: null,
  settings: loadSettings(),
  project: { dir: null, bindings: [], containerPath: null },
  proj: null,      // open Balta Trace project (projects.js)
  robot: null,     // scan of its robot code folder
  codeSticks: null,
  fakeRobot: false,
  conn: 'disconnected',
  poseStatus: 'stale',
  pose: null,
  padConnected: false,
  padStyle: 'xbox',
  liveTrail: [],
  liveMarkers: [],
  path: null,      // PathPlanner path JSON being edited
  pathName: 'Recorded Path',
};

// The field being shown: the open project's choice, else the last one picked.
export function currentField() { return getField((store.proj && store.proj.field) || store.settings.field); }
export function setField(id) {
  if (store.proj) { store.proj.field = id; saveProj(); }
  store.settings.field = id; saveSettings();
  resize();
}
const fieldImgs = {};
function fieldImage(f) {
  if (!f.image) return null;
  if (!fieldImgs[f.id]) { const img = new Image(); img.src = f.image; fieldImgs[f.id] = img; }
  return fieldImgs[f.id];
}

export function saveSettings() {
  try { localStorage.setItem('bt.settings', JSON.stringify(store.settings)); } catch { /* ignore */ }
}

const $ = (id) => document.getElementById(id);
const canvas = $('field');
const ctx = canvas.getContext('2d');

export function status(msg, warn = false) {
  const el = $('stMsg');
  el.textContent = msg || '';
  el.className = warn ? 'warn' : '';
}

export function setHud(html) { $('hud').innerHTML = html; }

export function showTab(tab) {
  const prev = PANELS[store.tab];
  if (prev && prev.leave) prev.leave();
  store.tab = tab;
  for (const b of document.querySelectorAll('#rail button')) b.classList.toggle('active', b.dataset.tab === tab);
  setHud('');
  renderSide();
}

export const afterRender = [];
export function renderSide() {
  const side = $('side');
  const y = side.scrollTop;
  side.innerHTML = '';
  PANELS[store.tab].render(side);
  side.scrollTop = y;
  for (const fn of afterRender) fn();
}

export function refreshStatus() {
  $('stProject').textContent = store.proj ? `Project: ${store.proj.name}` : 'No project';
  $('projBtn').textContent = store.proj ? store.proj.name : 'Projects';
  const pose = store.pose;
  const poseEl = $('stPose');
  if (store.poseStatus === 'ok' && pose) {
    poseEl.textContent = `Pose: ${pose.x.toFixed(2)}, ${pose.y.toFixed(2)} m · ${pose.rotDeg.toFixed(0)}°`;
    poseEl.className = '';
  } else {
    poseEl.textContent = store.conn === 'connected' ? `No pose data on ${store.settings.poseTopic}` : 'Pose: —';
    poseEl.className = store.conn === 'connected' ? 'warn' : '';
  }
  const fs = $('fieldSel'), fid = currentField().id;
  if (fs.value !== fid && document.activeElement !== fs) fs.value = fid;
  $('stPad').textContent = (store.padConnected ? 'Controller: connected' : 'No controller') + (store.fakeRobot ? ' · driving practice robot' : '');
  const dot = $('connDot');
  dot.className = `dot ${store.conn}`;
  $('connText').textContent = { connected: 'Connected', connecting: 'Connecting…', disconnected: 'Disconnected' }[store.conn];
}

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = r.width * dpr; canvas.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const f = currentField();
  store.view = { ...makeView(r.width, r.height, 28, f.w, f.h, !!store.settings.vertical), fieldId: f.id };
}

function frame() {
  if (store.view && (store.view.fieldId !== currentField().id || store.view.vertical !== !!store.settings.vertical)) resize();
  const v = store.view;
  if (v) {
    const d = robot.robotDims(); setRobotBox({ l: d.lengthCm / 100, w: d.widthCm / 100 });
    const f = currentField();
    drawField(ctx, v, f, fieldImage(f));
    if (store.tab === 'edit' || store.tab === 'record') drawZones(ctx, v, fieldZones(f), store.tab === 'edit');
    drawObstacles(ctx, v, robot.obstacles());
    const panel = PANELS[store.tab];
    if (panel.draw) panel.draw(ctx, v);
    else {
      drawTrail(ctx, v, store.liveTrail);
      drawMarkers(ctx, v, store.liveMarkers);
      if (store.path) drawPath(ctx, v, store.path, null);
    }
    if (store.tab === 'project' && store.proj) drawSpawn(ctx, v, robot.startPose());
    if (store.tab === 'record' && store.proj) { drawSpawn(ctx, v, robot.startPose(), null, 'Start'); if (store.conn === 'connected') drawRoute(ctx, v, robot.plannedRoute()); }
    if (store.poseStatus === 'ok') drawRobot(ctx, v, store.pose);
  }
  for (const p of MODULES) if (p.tick) p.tick();
  refreshStatus();
  requestAnimationFrame(frame);
}

// canvas pointer events go to the active panel
for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
  canvas.addEventListener(type, (e) => {
    const panel = PANELS[store.tab];
    const r = canvas.getBoundingClientRect();
    if (panel.pointer) panel.pointer(type, { px: e.clientX - r.left, py: e.clientY - r.top }, e);
  });
}
window.addEventListener('keydown', (e) => { const p = PANELS[store.tab]; if (p.key) p.key(e); });

// boot
const logo = new Image(); logo.src = 'assets/logo.svg'; setLogo(logo);
$('team').value = store.settings.team;
$('fieldSel').innerHTML = FIELDS.map((f) => `<option value="${f.id}">${f.name}</option>`).join('');
$('fieldSel').value = currentField().id;
$('fieldSel').addEventListener('change', () => { setField($('fieldSel').value); $('fieldSel').blur(); });
const turnBtn = () => { $('turnBtn').textContent = store.settings.vertical ? '⇄' : '⇅'; $('turnBtn').title = store.settings.vertical ? 'Show the field horizontal' : 'Show the field vertical (blue at the bottom)'; };
turnBtn();
$('turnBtn').addEventListener('click', () => { store.settings.vertical = !store.settings.vertical; saveSettings(); turnBtn(); $('turnBtn').blur(); });
$('team').addEventListener('change', () => {
  const t = parseInt($('team').value, 10);
  if (t > 0) { store.settings.team = t; saveSettings(); for (const p of MODULES) if (p.onTeamChange) p.onTeamChange(); }
});
for (const b of document.querySelectorAll('#rail button')) b.addEventListener('click', () => showTab(b.dataset.tab));
new ResizeObserver(resize).observe(canvas.parentElement);
resize();
for (const p of MODULES) if (p.init) p.init();
$('projBtn').addEventListener('click', showProjectsHome);
$('helpBtn').addEventListener('click', () => showTutorial());
showTab('project');
requestAnimationFrame(frame);
let tutDone = false;
try { tutDone = !!localStorage.getItem('bt.tutorialDone'); } catch { /* ignore */ }
if (tutDone) bootProjects(); else showTutorial();
