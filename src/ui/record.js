// Record tab: drive the robot; controller buttons and keyboard keys drop event markers / zones; then make a path.
import { store, status, setHud, renderSide, showTab, currentField } from './app.js';
import { drawTrail, drawMarkers } from './field.js';
import { readGamepads, alliance, bridgeRequest, obstacles, robotHalf, clearance } from './robot.js';
import { buildGrid, toNavgrid } from '../core/obstacles.js';
import { renderSpawn, pointer as spawnPointer, key as spawnKey } from './project.js';
import { saveProj } from './projects.js';
import { ALLIANCES, flipRecording } from '../core/bridge.js';
import { Recorder } from '../core/recorder.js';
import { buttonIndices } from '../core/bindings.js';
import { inputLabel, buttonLabel } from '../core/keys.js';
import { recordingToPath } from '../core/pathfit.js';
import { setPath } from './edit.js';
import { autoLimit, limitInput, wireLimit } from './autolimit.js';
import { recorderBindings, padInputs, isZoneMode, loadCustom } from './events.js';

let rec = null, timer = null, startedAt = 0, last = null, padPrev = new Map(), legend = [];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function padStates() {
  const out = [];
  for (const p of readGamepads()) out[p.index] = p.buttons.map((b) => b.pressed || b.value > 0.5);
  return out;
}
function pollPads(t) {
  const pads = padStates();
  for (const inp of padInputs()) {
    const pad = pads[inp.pad];
    const idx = buttonIndices(inp.button);
    const down = !!pad && idx.length > 0 && idx.every((i) => pad[i]);
    const was = padPrev.get(inp.id) || false;
    if (rec && down && !was) rec.down(t, inp.id);
    if (rec && !down && was) rec.up(t, inp.id);
    padPrev.set(inp.id, down);
  }
}

function startRec() {
  rec = new Recorder({ bindings: recorderBindings() });
  startedAt = performance.now();
  rec.start(startedAt);
  padPrev = new Map(); pollPads(startedAt); // buttons already held at start don't count
  store.liveTrail = []; store.liveMarkers = []; last = null;
  timer = setInterval(() => {
    const now = performance.now();
    const pose = store.poseStatus === 'ok' ? store.pose : null;
    rec.sample(now, pose);
    if ((now - startedAt) / 1000 >= autoLimit()) { pollPads(now); stopRec(`Time's up (${autoLimit()} s): recording stopped, like the end of auto`); return; }
    if (pose) store.liveTrail.push({ x: pose.x, y: pose.y });
    pollPads(now);
  }, 20);
  status('Recording… drive the routine; use controller buttons or keys for events');
  renderSide();
}

function stopRec(why) {
  clearInterval(timer); timer = null;
  last = rec.stop(); rec = null;
  status(why || `Recorded ${last.samples.length} samples, ${last.events.length} events`);
  renderSide();
}

export const isRecording = () => !!rec;

export function init() {
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'KeyR' && store.tab === 'record') { toggle(); return; }
    if (rec) { rec.down(performance.now(), e.code); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => { if (rec) rec.up(performance.now(), e.code); });
  window.addEventListener('blur', () => { if (rec) for (const id of [...rec.inputDown]) if (!id.startsWith('pad')) rec.up(performance.now(), id); });
}

function legendRows() {
  const rows = [];
  for (const b of store.project.bindings) {
    if (!b.use || !b.event) continue;
    rows.push({ name: b.event, key: b.key, pad: `${buttonLabel(b.button, store.padStyle)}${b.pad > 0 ? `·${b.pad + 1}` : ''}`, mode: b.mode, inputs: [`pad${b.pad}:${b.button}`, b.key].filter(Boolean) });
  }
  for (const c of loadCustom()) if (c.event) rows.push({ name: c.event, key: c.key, pad: '', mode: c.mode, inputs: [c.key].filter(Boolean) });
  return rows;
}

export function render(el) {
  const ready = store.poseStatus === 'ok';
  legend = legendRows();
  el.innerHTML = `
    <h2>Record</h2>
    <p class="sub">Drive the auto routine. Press an event's controller button or keyboard key where it should happen. Holding a <b>━</b> event makes one zone, not many markers.</p>
    <div class="section"><h3>Checklist</h3>
      <div>${store.conn === 'connected' ? '✅' : '⬜'} Robot connected</div>
      <div>${ready ? '✅' : '⬜'} Pose data on <code>${esc(store.settings.poseTopic)}</code></div>
      <div>${store.padConnected ? '✅ Controller found' : '⚠️ No controller seen — press any button on it once (keyboard keys still work)'}</div>
      <div>${legend.length ? '✅' : '⚠️'} ${legend.length} event${legend.length === 1 ? '' : 's'}${legend.length ? '' : ' — add some in the Project tab'}</div>
    </div>
    <div class="section">
      <button class="btn primary block big" id="recBtn" ${!rec && !ready ? 'disabled' : ''}>${rec ? '■ STOP' : '● REC'}</button>
      <p class="sub" style="margin-top:6px">Start / stop: <span class="btnkey">R</span>. Recording stops by itself when the auto time is up.</p>
      ${limitInput('rLimit')}
    </div>
    <div class="section"><h3>Events</h3>
      <div class="legend" id="legend">${legend.map((r, i) => `
        <span class="btnkey" data-lk="${i}">${esc(inputLabel(r.key, store.padStyle))}</span>
        <span data-ln="${i}">${isZoneMode(r.mode) ? '━' : '●'} ${esc(r.name)}${r.pad ? ` <span style="color:var(--muted);font-size:10.5px">· ${esc(r.pad)}</span>` : ''}</span>
        <button class="btn" data-mark="${i}" style="padding:3px 8px;font-size:11px" title="Drop a point marker now">+</button>`).join('') || '<span class="sub" style="grid-column:1/-1">No events</span>'}</div>
      <p class="sub" style="margin-top:6px">Change inputs and modes in the Project tab. <b>+</b> drops a one-off marker.</p>
    </div>
    <div class="section"><h3>Start position</h3>
      <div class="row"><label>Alliance</label><select class="input" id="alSel">${ALLIANCES.map(([v, l]) => `<option value="${v}" ${v === ((store.proj && store.proj.alliance) || 'auto') ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span class="tag ally ${alliance()}">${alliance() === 'red' ? 'RED' : 'BLUE'}</span></div>
      ${alliance() === 'red' ? '<p class="sub">Recording on <b>red</b>: the path is saved from the blue side, and PathPlanner flips it back when the robot is red.</p>' : ''}
      <div id="spawnHost"></div>
      <div class="row" style="margin-top:6px">
        <button class="btn" id="brReset" title="Simulation or disabled robot: move the pose estimate to the start">⟲ Reset pose</button>
        <button class="btn" id="brGo" title="Robot enabled in teleop: PathPlanner drives it to the start">➜ Drive there</button>
        <button class="btn" id="brStop" title="Stop driving there">■</button>
      </div>
      <div class="sub" id="brStatus">${esc(bridgeText())}</div>
      <p class="sub"><b>Reset pose</b> works in simulation or on a disabled robot. <b>Drive there</b> needs the robot enabled in teleop; it avoids the HUBs, and touching the sticks stops it.</p>
      ${obstacles().length ? `<p class="sub">Dashed line: the way <b>Drive there</b> goes, through the TRENCH or over the BUMP, around the walls (red). The robot code plans it from <code>navgrid.json</code>.</p>
      ${store.robot && store.robot.deployDir ? '<div class="row"><button class="btn" id="navBtn" title="Write the walls into deploy/pathplanner/navgrid.json">Update robot navgrid.json</button></div>' : ''}` : ''}
    </div>
    <div id="result"></div>`;
  el.querySelector('#recBtn').addEventListener('click', toggle);
  wireLimit(el, 'rLimit');
  if (store.proj) renderSpawn(el.querySelector('#spawnHost'));
  el.querySelector('#alSel').addEventListener('change', (e) => { if (store.proj) { store.proj.alliance = e.target.value; saveProj(); } renderSide(); });
  const ask = (action, done) => { const err = bridgeRequest(action); status(err || done, !!err); };
  el.querySelector('#brReset').addEventListener('click', () => ask('reset', 'Asked the robot to reset its pose to the start'));
  el.querySelector('#brGo').addEventListener('click', () => ask('goto', 'Asked the robot to drive to the start'));
  el.querySelector('#brStop').addEventListener('click', () => ask('cancel', 'Asked the robot to stop'));
  const nb = el.querySelector('#navBtn');
  if (nb) nb.addEventListener('click', updateNavgrid);
  el.querySelectorAll('[data-mark]').forEach((b) => b.addEventListener('click', () => {
    if (!rec) { status('Start recording first (● REC)', true); return; }
    rec.mark(performance.now(), legend[+b.dataset.mark].name);
  }));
  const res = el.querySelector('#result');
  if (last && !rec) {
    const secs = last.samples.length ? (last.samples[last.samples.length - 1].t / 1000).toFixed(1) : '0';
    res.innerHTML = `<div class="section"><h3>Last recording</h3>
      <div>${last.samples.length} samples · ${secs} s · ${last.events.length} events</div>
      ${last.events.map((e) => `<div class="list-item"><span>${e.endSampleIndex != null ? '━' : '●'} ${esc(e.name)}</span><span class="tag">${(e.t / 1000).toFixed(1)}${e.endT != null ? `–${(e.endT / 1000).toFixed(1)}` : ''} s</span></div>`).join('')}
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
  const red = alliance() === 'red';
  try {
    const path = recordingToPath(red ? flipRecording(last, currentField()) : last, { eps: s.eps, constraints: { maxVelocity: s.maxVelocity, maxAcceleration: s.maxAcceleration, maxAngularVelocity: s.maxAngularVelocity, maxAngularAcceleration: s.maxAngularAcceleration }, clear: clearance() });
    setPath(path);
    showTab('edit');
    if (red) status('Recorded on red: saved from the blue side (PathPlanner flips it back on red)');
  } catch (err) {
    status(err.message === 'Recording too short' ? 'Recording too short — drive at least 10 cm and try again' : `Could not make path: ${err.message}`, true);
  }
}

let lastReady = null;
// Write the field walls (sized for this robot) into the robot code's navgrid.json, after asking.
async function updateNavgrid() {
  const f = currentField(), r = robotHalf();
  const text = JSON.stringify(toNavgrid(buildGrid(f, obstacles(), { r, cell: 0.15 }), f));
  const info = await window.balta.writeNavgrid(store.project.dir, text, false);
  if (info.error) { status(info.error, true); return; }
  const was = info.old ? `Now: ${info.old.blocked} of ${info.old.cells} cells blocked, ${info.old.nodeSizeMeters} m cells.` : 'There is no navgrid.json yet.';
  const h = store.proj && store.proj.robotHeightCm;
  const msg = `Write deploy/pathplanner/navgrid.json?\n\n${was}\nNew: ${info.now.blocked} of ${info.now.cells} cells blocked, 0.15 m cells, for a ${(r * 2).toFixed(2)} m robot${h ? ` ${h} cm tall` : ''}.\n\nThe TRENCH and BUMP are open lanes; their sides, the HUBs and the TOWERS are walls, and the lanes are lined up so routes go straight in. Deploy the robot code afterwards.`;
  if (!(await window.balta.confirm(msg))) return;
  const r2 = await window.balta.writeNavgrid(store.project.dir, text, true);
  status(r2.error ? `Could not write navgrid.json: ${r2.error}` : 'Wrote navgrid.json: deploy the robot code to use it', !!r2.error);
}

function bridgeText() {
  if (store.conn !== 'connected') return 'Not connected to a robot.';
  if (store.fakeRobot) return `Practice robot: ${store.bridgeStatus || 'ready'}`;
  if (!store.bridgeSeen) return "⚠️ The robot code has no BaltaTraceBridge, so it can't reset or drive to the start. See README: Start position.";
  return `Robot: ${store.bridgeStatus}`;
}

export function pointer(type, pt) { spawnPointer(type, pt); }
export function key(e) { spawnKey(e); }

export function tick() {
  if (store.tab !== 'record') return;
  const bs = document.getElementById('brStatus');
  if (bs) { const t = bridgeText(); if (bs.textContent !== t) bs.textContent = t; }
  if (rec) {
    const t = (performance.now() - startedAt) / 1000;
    const active = rec.liveZones().map((z) => z.name);
    const L = autoLimit(), left = L - t;
    setHud(`<span class="chip rec">● REC ${t.toFixed(1)} / ${L} s</span>${left <= 3 ? `<span class="chip" style="color:#E5484D">${Math.max(0, left).toFixed(1)} s left</span>` : ''}<span class="chip">${rec.samples.length} samples · ${rec.events.length} events</span>${active.map((n) => `<span class="chip" style="color:#F5B400">━ ${esc(n)}</span>`).join('')}`);
    // highlight inputs that are down
    document.querySelectorAll('#legend [data-lk]').forEach((n) => {
      const r = legend[+n.dataset.lk];
      n.classList.toggle('on', r.inputs.some((i) => rec.inputDown.has(i)));
    });
  } else setHud('');
  const ready = `${store.conn}|${store.poseStatus}|${store.padConnected}|${alliance()}`;
  if (ready !== lastReady && !rec) { lastReady = ready; renderSide(); }
}

// zones/markers of the current or last recording, as field points
function recordedMarks() {
  const src = rec ? { samples: rec.samples, events: rec.events } : last;
  if (!src) return { points: [], zones: [] };
  const S = src.samples, points = [], zones = [];
  for (const e of src.events) {
    const a = S[e.sampleIndex];
    if (!a) continue;
    const isZone = e.endSampleIndex != null || (rec && rec.open && [...rec.open.values()].includes(e));
    if (isZone) {
      const end = e.endSampleIndex != null ? e.endSampleIndex : S.length - 1;
      zones.push({ name: e.name, pts: S.slice(e.sampleIndex, end + 1).map((s) => ({ x: s.x, y: s.y })), at: a });
    } else points.push({ x: a.x, y: a.y, name: e.name });
  }
  return { points, zones };
}

export function draw(ctx, v) {
  drawTrail(ctx, v, store.liveTrail);
  const { points, zones } = recordedMarks();
  for (const z of zones) drawTrail(ctx, v, z.pts.length > 1 ? z.pts : [z.at, z.at], 'rgba(245,180,0,.85)', 9);
  drawMarkers(ctx, v, [...points, ...zones.map((z) => ({ x: z.at.x, y: z.at.y, name: `━ ${z.name}` }))]);
}

export function leave() { if (rec) stopRec(); }
