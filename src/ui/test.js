// Test tab: send an auto and its paths to the robot (no deploy), run it, and compare what the robot drove with the plan.
import { store, status, renderSide, currentField, showTab } from './app.js';
import { setPath } from './edit.js';
import { autoLimit, limitInput, wireLimit } from './autolimit.js';
import { saveProj } from './projects.js';
import { drawTrail, drawRoute, drawMarkers, drawSpawn } from './field.js';
import { onAuto, sendAuto, robotLink, bridgeRequest, alliance, latestPose, clearance } from './robot.js';
import { AUTO, autoPaths, expectedEvents, plannedPoints, autoStartPose, autoEndPose, flipStart, buildUpload, runMetrics, estimateAutoSeconds } from '../core/autotest.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HISTORY = 20;

let autos = [];          // [{ name }]
let sel = null;          // selected auto name
let loaded = null;       // { name, auto, paths, texts, autoText, error }
let run = null;          // { phase, name, id, samples, events, t0, timer }
let shown = null;        // history entry drawn on the field (null = the live/last run)
let reqSeq = Date.now();
let host = null;

const red = () => alliance() === 'red';
// Paths of the loaded auto that drive into a wall: [{ name, spots }]
const wallHits = () => { if (!loaded || !loaded.paths) return []; const c = clearance(); return Object.entries(loaded.paths).map(([name, p]) => ({ name, spots: p && Array.isArray(p.waypoints) && p.waypoints.length > 1 ? c.hits(p).length + c.turnHits(p).length : 0 })).filter((h) => h.spots); };
const ppDir = (...p) => window.balta.joinPath(store.project.dir, 'src', 'main', 'deploy', 'pathplanner', ...p);
const history = (name) => ((store.proj && store.proj.autoTests) || {})[name] || [];

async function listAutos() {
  if (!store.project.dir) { autos = []; return; }
  autos = (await window.balta.listDir(await ppDir('autos'))).filter((f) => f.endsWith('.auto')).map((f) => ({ name: f.replace(/\.auto$/, '') })).sort((a, b) => a.name.localeCompare(b.name));
  if (sel && !autos.some((a) => a.name === sel)) sel = null;
  if (!sel && autos.length) sel = autos[0].name;
}

// Read the auto and every path it uses from disk, as they are now.
async function loadAuto(name) {
  const out = { name, paths: {}, texts: {}, error: null };
  out.autoText = await window.balta.readText(await ppDir('autos', `${name}.auto`));
  try { out.auto = JSON.parse(out.autoText); } catch { out.error = `${name}.auto could not be read`; return out; }
  for (const p of autoPaths(out.auto)) {
    const t = await window.balta.readText(await ppDir('paths', `${p}.path`));
    if (t == null) { out.error = `Missing path: ${p}.path`; return out; }
    try { out.paths[p] = JSON.parse(t); out.texts[p] = t; } catch { out.error = `${p}.path could not be read`; return out; }
  }
  if (!autoPaths(out.auto).length) out.error = 'This auto has no paths';
  return out;
}

function planned() {
  if (!loaded || loaded.error) return [];
  return plannedPoints(autoPaths(loaded.auto), loaded.paths, 20, currentField(), red());
}
function startOf() {
  if (!loaded || loaded.error) return null;
  const s = autoStartPose(loaded.auto, loaded.paths);
  return red() ? flipStart(s, currentField()) : s;
}
function endOf() {
  if (!loaded || loaded.error) return null;
  const e = autoEndPose(loaded.auto, loaded.paths);
  return red() ? flipStart(e, currentField()) : e;
}

// ---------------- running ----------------

function waitFor(pred, ms) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const iv = setInterval(() => { const r = pred(); if (r || Date.now() - t0 > ms) { clearInterval(iv); resolve(r || null); } }, 30);
  });
}
const startHeartbeat = () => { sendAuto(AUTO.heartbeat, Date.now()); return setInterval(() => sendAuto(AUTO.heartbeat, Date.now()), 100); };

async function sendAndRun() {
  if (run && (run.phase === 'sending' || run.phase === 'running')) return;
  const link = robotLink();
  if (link === 'none') return status('Not connected to a robot', true);
  if (link === 'nobridge') return status('The robot code has no BaltaTraceBridge with the Test tab yet (see README: Testing autos)', true);
  loaded = await loadAuto(sel);
  if (loaded.error) { renderSide(); return status(loaded.error, true); }
  const open = store.path && store.pathName && loaded.paths[store.pathName];
  if (open && JSON.stringify(store.path) !== JSON.stringify(loaded.paths[store.pathName])
    && !(await window.balta.confirm(`"${store.pathName}" has changes in the Edit tab that are not saved.\n\nThe robot runs the saved file. Run it anyway?`))) return;
  const bad = wallHits();
  if (bad.length && !(await window.balta.confirm(`${bad.map((h) => h.name).join(', ')} drive${bad.length > 1 ? '' : 's'} into a wall, so the robot will stop there.\n\nRun it anyway?`))) return;
  let up;
  try { up = buildUpload(sel, loaded.autoText, loaded.texts); } catch (e) { return status(e.message, true); }
  run = { phase: 'sending', name: sel, id: up.id, samples: [], events: [], t0: 0, timer: startHeartbeat(), result: null };
  shown = null; renderSide();
  const before = store.autoStatus ? store.autoStatus.seq : -1;
  sendAuto(AUTO.upload, JSON.stringify({ ...up, sent: Date.now() })); // "sent" makes every upload new to the robot
  const ok = await waitFor(() => store.autoStatus && store.autoStatus.seq !== before && ((store.autoStatus.kind === 'uploaded' && store.autoStatus.id === up.id) || store.autoStatus.kind === 'error' || store.autoStatus.kind === 'refused') && store.autoStatus, 3000);
  if (!ok || ok.kind !== 'uploaded') return finish('stopped', ok ? ok.reason || ok.text : 'the robot did not answer the upload');
  run.limitS = autoLimit();
  sendAuto(AUTO.request, `${++reqSeq} run:${sel}:${up.id}:${run.limitS}`);
  let st = await waitFor(() => store.autoStatus && ['running', 'refused', 'error'].includes(store.autoStatus.kind) && store.autoStatus.seq > ok.seq && store.autoStatus, 3000);
  if (st && st.kind === 'error' && /unknown request/.test(st.text || '')) {
    // an older bridge on the robot doesn't know the time limit: run without it, the app stops it instead
    sendAuto(AUTO.request, `${++reqSeq} run:${sel}:${up.id}`);
    st = await waitFor(() => store.autoStatus && ['running', 'refused', 'error'].includes(store.autoStatus.kind) && store.autoStatus.seq > ok.seq + 1 && store.autoStatus, 3000);
    if (st && st.kind === 'running') status('The robot code has an older BaltaTraceBridge: the app enforces the time limit. Deploy the new one.', true);
  }
  if (!st || st.kind !== 'running') return finish('refused', st ? st.reason || st.text : 'the robot did not start the auto');
  run.phase = 'running'; run.t0 = performance.now();
  const p0 = latestPose(); if (p0) run.samples.push({ t: 0, x: p0.x, y: p0.y, rotDeg: p0.rotDeg });
  run.sampler = setInterval(() => { sample(); checkLimit(); }, 20);
  status(`Running ${sel}… sticks or ■ Stop stop it`);
  renderSide();
}

// The app also stops the run when time is up (the robot normally does it first), so an older robot bridge is covered too.
function checkLimit() {
  if (!run || run.phase !== 'running' || !run.limitS || run.limitHit) return;
  if ((performance.now() - run.t0) / 1000 >= run.limitS + 0.25) { run.limitHit = true; sendAuto(AUTO.request, `${++reqSeq} stop`); }
}

function stopRun() {
  if (run && run.phase === 'running') sendAuto(AUTO.request, `${++reqSeq} stop`);
  else if (run && run.phase === 'sending') finish('stopped', 'stop button');
}

function finish(kind, why, seconds) {
  if (!run || run.phase === 'done') return;
  clearInterval(run.timer); clearInterval(run.sampler);
  sample(); run.phase = 'done';
  if (kind === 'refused' || (kind === 'stopped' && !run.samples.length)) {
    run.result = { status: kind, why };
    status(`${kind === 'refused' ? 'Refused' : 'Stopped'}: ${why}`, true);
    if (/not at start/.test(why || '')) status(`Refused: ${why}. Use ⟲ Back to start first.`, true);
    renderSide(); return;
  }
  const expected = expectedEvents(loaded.auto, loaded.paths);
  const m = runMetrics({ samples: run.samples, planned: planned(), end: endOf(), events: run.events, expected });
  if (seconds != null) m.durationS = seconds;
  const step = Math.max(1, Math.ceil(run.samples.length / 400));
  const entry = { at: new Date().toISOString(), id: run.id, status: kind, why: why || '', alliance: alliance(), limitS: autoLimit(), ...m,
    samples: run.samples.filter((_, i) => i % step === 0 || i === run.samples.length - 1).map((s) => [+s.x.toFixed(3), +s.y.toFixed(3)]),
    events: run.events.map((e) => ({ name: e.name, x: +e.x.toFixed(3), y: +e.y.toFixed(3), t: +e.t.toFixed(2) })) };
  run.result = entry;
  if (store.proj) {
    store.proj.autoTests ||= {};
    store.proj.autoTests[run.name] = [entry, ...history(run.name)].slice(0, HISTORY);
    saveProj();
  }
  status(kind === 'done' ? `${run.name}: ended ${fmtCm(m.endErrCm)} / ${fmtDeg(m.endErrDeg)} off in ${m.durationS.toFixed(2)} s` : `${run.name} stopped: ${why}`, kind !== 'done');
  renderSide();
}

onAuto((what, v) => {
  if (!run || run.phase === 'done') return;
  if (what === 'conn' && v !== 'connected') return finish('stopped', 'connection lost');
  if (run.phase !== 'running') return;
  if (what === 'event') {
    const p = latestPose() || { x: NaN, y: NaN };
    run.events.push({ name: v.name, x: p.x, y: p.y, t: (performance.now() - run.t0) / 1000 });
  } else if (what === 'status') {
    if (v.kind === 'done') finish('done', '', v.seconds);
    else if (v.kind === 'stopped' || v.kind === 'error') finish('stopped', run.limitHit ? `time limit (${run.limitS} s)` : v.reason || v.text);
  }
});

let lastLine = null;
export function tick() {
  if (store.tab === 'test') { const l = `${robotLine()}|${run ? run.phase : ''}`; if (l !== lastLine) { lastLine = l; renderSide(); } }
  if (store.tab === 'test' && run && run.phase === 'running') setHud(`<span class="chip rec">▶ ${esc(run.name)} ${((performance.now() - run.t0) / 1000).toFixed(1)} s</span><span class="chip">${run.events.length} events</span>`);
}
// Sample the robot pose every 20 ms on a timer, so the run is recorded even when the window isn't drawing.
function sample() {
  const p = latestPose();
  if (!run || run.phase !== 'running' || !p) return;
  const t = (performance.now() - run.t0) / 1000;
  const l = run.samples.at(-1);
  if (!l || l.x !== p.x || l.y !== p.y || l.rotDeg !== p.rotDeg) run.samples.push({ t, x: p.x, y: p.y, rotDeg: p.rotDeg });
}

function backToStart() {
  const s = startOf();
  if (!s) return status('Pick an auto first', true);
  const err = bridgeRequest('goto', s);
  status(err || `Driving to the start of ${sel}…`, !!err);
}

// ---------------- panel ----------------

const fmtCm = (v) => (v == null ? '—' : `${v.toFixed(1)} cm`);
const fmtDeg = (v) => (v == null ? '—' : `${v.toFixed(1)}°`);
const grade = (cm) => (cm == null ? '' : cm <= 10 ? 'ok' : cm <= 30 ? 'warn' : 'bad');

function resultCard(r) {
  if (!r) return '';
  if (r.status === 'refused' || (r.status === 'stopped' && r.endErrCm == null)) return `<div class="msg">${r.status === 'refused' ? 'Refused' : 'Stopped'}: ${esc(r.why)}</div>`;
  return `<div class="result">
    ${r.status !== 'done' ? `<div class="msg">Stopped: ${esc(r.why)}</div>` : ''}
    <div class="kv"><span>End position off by</span><b class="${grade(r.endErrCm)}">${fmtCm(r.endErrCm)}</b></div>
    <div class="kv"><span>End angle off by</span><b>${fmtDeg(r.endErrDeg)}</b></div>
    <div class="kv"><span>Time</span><b class="${r.limitS && r.durationS > r.limitS - 0.05 ? 'bad' : ''}">${r.durationS.toFixed(2)} s${r.limitS ? ` of ${r.limitS} s` : ''}</b></div>
    <div class="kv"><span>Farthest from the path</span><b class="${grade(r.maxDevCm)}">${fmtCm(r.maxDevCm)}</b></div>
    <div class="kv"><span>Events fired</span><b>${r.fired.length ? esc(r.fired.join(', ')) : 'none'}</b></div>
    ${r.missed.length ? `<div class="kv"><span>Events that didn't fire</span><b class="bad">${esc(r.missed.join(', '))}</b></div>` : ''}
  </div>`;
}

function robotLine() {
  const link = robotLink(), s = store.autoStatus;
  if (link === 'none') return '🔴 Not connected to a robot';
  if (link === 'nobridge') return "⚠️ The robot code's BaltaTraceBridge is missing or old: copy robot/BaltaTraceBridge.java from Balta Trace (README: Testing autos) and deploy once.";
  const who = link === 'practice' ? 'Practice robot' : 'Robot';
  return `${who}: ${s ? esc(s.text) : 'ready'}${link === 'bridge' ? ' · runs only while enabled in teleop' : ''}`;
}

// List the project's autos and read the selected one (async), then draw the panel again.
let autosFor = null, refreshing = false;
async function refresh() {
  if (refreshing) return; refreshing = true;
  try { await listAutos(); if (sel && (!loaded || loaded.name !== sel)) loaded = await loadAuto(sel); } finally { refreshing = false; }
  if (store.tab === 'test') renderSide();
}

export function render(el) {
  host = el;
  if (!store.proj) { el.innerHTML = '<h2>Test autos</h2><p class="sub">Open a project first.</p>'; return; }
  if (autosFor !== store.project.dir) { autosFor = store.project.dir; refresh(); }
  if (sel && loaded && loaded.name !== sel) loaded = null;
  const busy = run && (run.phase === 'sending' || run.phase === 'running');
  const hist = sel ? history(sel) : [];
  const exp = loaded && !loaded.error ? expectedEvents(loaded.auto, loaded.paths) : [];
  const last = run && run.name === sel && run.result ? run.result : null;
  el.innerHTML = `
    <h2>Test autos</h2>
    <p class="sub">Sends the auto and its paths to the robot (no deploy), runs it, and draws what the robot really drove over the plan. A normal deploy replaces what was sent.</p>
    <div class="section"><div class="sub">${robotLine()}</div></div>
    <div class="section"><h3>Autos</h3>
      ${autos.map((a) => `<div class="list-item ${a.name === sel ? 'sel' : ''}" data-auto="${esc(a.name)}"><span>${esc(a.name)}</span><span class="sub">${history(a.name).length ? `${history(a.name).length} run${history(a.name).length === 1 ? '' : 's'}` : ''}</span></div>`).join('') || '<div class="sub">No autos yet. Save a path with "Also create .auto" in the Edit tab.</div>'}
    </div>
    ${sel ? `<div class="section"><h3>${esc(sel)}</h3>
      ${!loaded ? '<div class="sub">Loading…</div>' : loaded.error ? `<div class="msg">${esc(loaded.error)}</div>` : `
        <div class="sub">Paths: ${esc(autoPaths(loaded.auto).join(' → '))}</div>
        <div class="sub">Events: ${exp.length ? esc(exp.join(', ')) : 'none'}</div>
        ${wallHits().map((h) => `<div class="zw error"><span>⛔</span><div>${esc(h.name)} drives into a wall in ${h.spots} spot${h.spots > 1 ? 's' : ''}: the robot would stop there. <div><button class="btn" data-openpath="${esc(h.name)}">Open in Edit to fix</button></div></div></div>`).join('')}
        ${(() => { const est = estimateAutoSeconds(loaded.auto, loaded.paths), L = autoLimit(); return `<div class="sub">Estimated time: <b class="${est > L ? 'bad' : est > L - 2 ? 'warn' : 'ok'}">about ${est.toFixed(1)} s</b> of ${L} s${est > L ? ' — too long, the robot is stopped when time is up' : ''}</div>`; })()}
        <div class="sub">Alliance: <span class="tag ally ${alliance()}">${alliance() === 'red' ? 'RED' : 'BLUE'}</span></div>`}
      <div class="row" style="margin-top:8px">
        <button class="btn primary" id="tRun" ${busy || !loaded || loaded.error ? 'disabled' : ''}>${run && run.phase === 'sending' ? 'Sending…' : run && run.phase === 'running' ? 'Running…' : '▶ Send &amp; Run'}</button>
        <button class="btn" id="tStart" ${busy ? 'disabled' : ''} title="Drive to the start of this auto">⟲ Back to start</button>
        <button class="btn" id="tStop" ${busy ? '' : 'disabled'}>■ Stop</button>
      </div>
      ${limitInput('tLimit')}
      <p class="sub">The robot stops when the time is up, like in a match. It must be within ${AUTO.startTolM} m and ${AUTO.startTolDeg}° of the start. Sticks, ■ Stop or disabling stop it. Someone stays at the disable button.</p>
    </div>` : ''}
    <div class="section"><h3>${shown ? `Run of ${new Date(shown.at).toLocaleString()}` : 'Last run'}</h3>${resultCard(shown || last || hist[0]) || '<div class="sub">No runs yet</div>'}</div>
    ${hist.length ? `<div class="section"><h3>History</h3><table class="hist"><tr><th>When</th><th>End off</th><th>Max off</th><th>Time</th><th>Events</th></tr>
      ${hist.map((h, i) => `<tr data-h="${i}" class="${shown === h ? 'active' : ''}"><td>${new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${h.status !== 'done' ? ' ■' : ''}</td><td class="${grade(h.endErrCm)}">${fmtCm(h.endErrCm)}</td><td class="${grade(h.maxDevCm)}">${fmtCm(h.maxDevCm)}</td><td class="${h.limitS && h.durationS > h.limitS - 0.05 ? 'bad' : ''}">${h.durationS.toFixed(1)} s</td><td>${h.fired.length}/${h.fired.length + h.missed.length}</td></tr>`).join('')}
      </table><p class="sub">Click a row to draw that run. Version ids: ${esc([...new Set(hist.map((h) => h.id))].slice(0, 4).join(', '))}${hist.length > 1 && hist[0].id !== hist[1].id ? ' (the auto changed between the last two runs)' : ''}</p></div>` : ''}`;
  el.querySelectorAll('[data-auto]').forEach((n) => n.addEventListener('click', () => { if (busy) return; sel = n.dataset.auto; shown = null; loaded = null; refresh(); renderSide(); }));
  el.querySelectorAll('[data-h]').forEach((n) => n.addEventListener('click', () => { const h = hist[+n.dataset.h]; shown = shown === h ? null : h; renderSide(); }));
  const on = (id, f) => { const b = el.querySelector(id); if (b) b.addEventListener('click', f); };
  on('#tRun', sendAndRun); on('#tStart', backToStart); on('#tStop', stopRun);
  el.querySelectorAll('[data-openpath]').forEach((b) => b.addEventListener('click', () => { const n = b.dataset.openpath; setPath(JSON.parse(JSON.stringify(loaded.paths[n])), n); showTab('edit'); status(`${n}: press "Move the path off the walls" under Trench & bump, then Save`); }));
  wireLimit(el, 'tLimit');
}

export function draw(ctx, v) {
  if (!loaded || loaded.error) return;
  drawRoute(ctx, v, planned(), 'rgba(220,220,220,.75)');
  drawSpawn(ctx, v, startOf(), null, 'Start');
  const live = run && run.name === sel && (run.phase === 'running' || (!shown && run.phase === 'done' && run.samples.length));
  const pts = shown ? shown.samples.map(([x, y]) => ({ x, y })) : live ? run.samples : (history(sel)[0] || { samples: [] }).samples.map(([x, y]) => ({ x, y }));
  drawTrail(ctx, v, pts, '#CB8E00', 4);
  const evs = shown ? shown.events : live ? run.events : ((history(sel)[0] || {}).events || []);
  drawMarkers(ctx, v, evs.filter((e) => Number.isFinite(e.x)).map((e) => ({ x: e.x, y: e.y, name: e.name })));
}

export function key(e) {
  if (e.key === 'Escape' && run && (run.phase === 'running' || run.phase === 'sending')) { stopRun(); e.preventDefault(); }
}
export function leave() { shown = null; lastLine = null; autosFor = null; loaded = run && (run.phase === 'sending' || run.phase === 'running') ? loaded : null; }
