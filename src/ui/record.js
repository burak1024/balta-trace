// Record tab: drive the robot, capture its pose and button presses, then turn it into a path.
import { store, status, setHud, renderSide, showTab } from './app.js';
import { drawTrail, drawMarkers } from './field.js';
import { readGamepads } from './robot.js';
import { Recorder } from '../core/recorder.js';
import { buttonIndices } from '../core/bindings.js';
import { recordingToPath } from '../core/pathfit.js';
import { setPath } from './edit.js';

let rec = null, timer = null, startedAt = 0, last = null;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function padStates() {
  const pads = readGamepads().sort((a, b) => a.index - b.index);
  if (!pads.length) return null;
  return pads.map((p) => p.buttons.map((b) => b.pressed || b.value > 0.5));
}

function activeBindings() {
  return store.project.bindings.filter((b) => b.use && b.event).map((b) => ({ pad: b.pad, buttons: buttonIndices(b.button), name: b.event }));
}

function startRec() {
  rec = new Recorder({ bindings: activeBindings() });
  startedAt = performance.now();
  rec.start(startedAt, padStates());
  store.liveTrail = []; store.liveMarkers = []; last = null;
  timer = setInterval(() => {
    const pose = store.poseStatus === 'ok' ? store.pose : null;
    const before = rec.events.length;
    rec.sample(performance.now(), pose, padStates());
    if (pose) store.liveTrail.push({ x: pose.x, y: pose.y });
    for (const e of rec.events.slice(before)) {
      const s = rec.samples[e.sampleIndex];
      if (s) store.liveMarkers.push({ x: s.x, y: s.y, name: e.name });
    }
  }, 20);
  status('Recording… drive the routine, press mechanism buttons where they should happen');
  renderSide();
}

function stopRec() {
  clearInterval(timer); timer = null;
  last = rec.stop(); rec = null;
  status(`Recorded ${last.samples.length} samples, ${last.events.length} events`);
  renderSide();
}

export const isRecording = () => !!rec;

export function render(el) {
  const ready = store.poseStatus === 'ok';
  const used = store.project.bindings.filter((b) => b.use);
  el.innerHTML = `
    <h2>Record</h2>
    <p class="sub">Drive the auto routine with the controller. Pressing a checked button drops an event marker where the robot is.</p>
    <div class="section"><h3>Checklist</h3>
      <div>${store.conn === 'connected' ? '✅' : '⬜'} Robot connected</div>
      <div>${ready ? '✅' : '⬜'} Pose data on <code>${esc(store.settings.poseTopic)}</code></div>
      <div>${store.padConnected ? '✅' : '⚠️'} ${store.padConnected ? 'Controller found' : 'No controller — path only, no markers'}</div>
      <div>${used.length ? '✅' : '⚠️'} ${used.length} event button${used.length === 1 ? '' : 's'} active</div>
    </div>
    <div class="section">
      <button class="btn primary block big" id="recBtn" ${!rec && !ready ? 'disabled' : ''}>${rec ? '■ STOP' : '● REC'}</button>
      <p class="sub" style="margin-top:6px">Shortcut: <span class="btnkey">R</span></p>
    </div>
    <div id="result"></div>`;
  el.querySelector('#recBtn').addEventListener('click', toggle);
  const res = el.querySelector('#result');
  if (last && !rec) {
    const secs = last.samples.length ? (last.samples[last.samples.length - 1].t / 1000).toFixed(1) : '0';
    res.innerHTML = `<div class="section"><h3>Last recording</h3>
      <div>${last.samples.length} samples · ${secs} s · ${last.events.length} events</div>
      ${last.events.map((e) => `<div class="list-item"><span>${esc(e.name)}</span><span class="tag">${(e.t / 1000).toFixed(1)} s</span></div>`).join('')}
      <div class="row" style="margin-top:10px"><button class="btn primary" id="mk">Make path →</button><button class="btn" id="discard">Discard</button></div></div>`;
    res.querySelector('#mk').addEventListener('click', makePath);
    res.querySelector('#discard').addEventListener('click', () => { last = null; store.liveTrail = []; store.liveMarkers = []; renderSide(); });
  }
}

function toggle() {
  if (rec) stopRec();
  else if (store.poseStatus === 'ok') startRec();
}

function makePath() {
  const s = store.settings;
  try {
    const path = recordingToPath(last, { eps: s.eps, constraints: { maxVelocity: s.maxVelocity, maxAcceleration: s.maxAcceleration, maxAngularVelocity: s.maxAngularVelocity, maxAngularAcceleration: s.maxAngularAcceleration } });
    setPath(path);
    showTab('edit');
  } catch (err) {
    status(err.message === 'Recording too short' ? 'Recording too short — drive at least 10 cm and try again' : `Could not make path: ${err.message}`, true);
  }
}

export function key(e) {
  if (e.key === 'r' || e.key === 'R') { if (e.target.tagName !== 'INPUT') toggle(); }
}

let lastReady = null;
export function tick() {
  if (store.tab !== 'record') return;
  if (rec) {
    const t = (performance.now() - startedAt) / 1000;
    setHud(`<span class="chip rec">● REC ${t.toFixed(1)} s</span><span class="chip">${rec.samples.length} samples · ${rec.events.length} events</span>`);
  } else setHud('');
  // re-render checklist when readiness changes
  const ready = `${store.conn}|${store.poseStatus}|${store.padConnected}`;
  if (ready !== lastReady && !rec) { lastReady = ready; renderSide(); }
}

export function draw(ctx, v) {
  drawTrail(ctx, v, store.liveTrail);
  drawMarkers(ctx, v, store.liveMarkers);
}

export function leave() { if (rec) stopRec(); }
