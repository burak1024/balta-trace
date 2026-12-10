// Balta Trace renderer entry: shared store, tabs, render loop.
import { makeView } from '../core/geometry.js';
import { drawField, drawTrail, drawMarkers, drawRobot, drawPath, setLogo } from './field.js';
import * as projectPanel from './project.js';
import * as recordPanel from './record.js';
import * as editPanel from './edit.js';
import * as settingsPanel from './settings.js';
import * as robot from './robot.js';
import * as checkup from './checkup.js';
import { bootProjects, showProjectsHome } from './projects.js';
import { showTutorial } from './tutorial.js';

const PANELS = { project: projectPanel, record: recordPanel, edit: editPanel, settings: settingsPanel };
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
  store.view = makeView(r.width, r.height, 28);
}

function frame() {
  const v = store.view;
  if (v) {
    drawField(ctx, v);
    const panel = PANELS[store.tab];
    if (panel.draw) panel.draw(ctx, v);
    else {
      drawTrail(ctx, v, store.liveTrail);
      drawMarkers(ctx, v, store.liveMarkers);
      if (store.path) drawPath(ctx, v, store.path, null);
    }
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
