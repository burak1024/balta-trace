// Edit tab: PathPlanner-style editor for the recorded path, plus Save to the robot project.
import { store, status, renderSide, currentField } from './app.js';
import { saveProj } from './projects.js';
import { pathHits } from '../core/obstacles.js';
import { obstacles, robotHalf, clearance } from './robot.js';
import { fieldZones, zoneWarnings, slowZoneFor, TRENCH_CLEARANCE_CM, BUMP_HEIGHT_CM, BUMP_SLOW_MPS } from '../core/zones.js';
import { drawPath, drawTrail, drawMarkers, drawRobot } from './field.js';
import { fieldToCanvas, canvasToField } from '../core/geometry.js';
import { pointOnPath } from '../core/bezier.js';
import { sanitizeName, makeAuto, namedCommandsSnippet, planSave } from '../core/ppfiles.js';
import { shiftForInsert, shiftForDelete } from '../core/editops.js';
import { DEFAULT_CONSTRAINTS, refitPath } from '../core/pathfit.js';
import { eventNames } from './events.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r4 = (v) => Math.round(v * 1e4) / 1e4;
let sel = null;          // { i, k: 'anchor'|'prevControl'|'nextControl' } or { marker: idx }
let drag = null;
let undo = [];
let snippet = '';
let alsoAuto = true;

export function setPath(path, name) {
  store.path = path;
  if (name) store.pathName = name;
  sel = null; undo = []; snippet = '';
}

function snapshot() {
  undo.push(JSON.stringify(store.path));
  if (undo.length > 50) undo.shift();
}

function segs() { return store.path.waypoints.length - 1; }

// ---------- canvas ----------
export function draw(ctx, v) {
  drawTrail(ctx, v, store.liveTrail, 'rgba(203,142,0,.35)', 2);
  const p = store.path;
  if (!p) return;
  // rotation previews: start, targets, end
  const ghost = (pos, rot) => { const pt = pointOnPath(p, pos); drawRobot(ctx, v, { ...pt, rotDeg: rot }, 'rgba(255,255,255,.5)'); };
  ghost(0, p.idealStartingState.rotation);
  for (const t of p.rotationTargets) ghost(t.waypointRelativePos, t.rotationDegrees);
  ghost(segs(), p.goalEndState.rotation);
  drawPath(ctx, v, p, sel && sel.k ? sel : null);
  for (const [idx, m] of p.eventMarkers.entries()) {
    if (m.endWaypointRelativePos == null) continue;
    const pts = [];
    for (let k = 0; k <= 40; k++) pts.push(pointOnPath(p, m.waypointRelativePos + (m.endWaypointRelativePos - m.waypointRelativePos) * k / 40));
    drawTrail(ctx, v, pts, sel && sel.marker === idx ? 'rgba(255,255,255,.8)' : 'rgba(245,180,0,.75)', 9);
  }
  drawMarkers(ctx, v, p.eventMarkers.map((m, idx) => ({ ...pointOnPath(p, m.waypointRelativePos), name: m.endWaypointRelativePos != null ? `━ ${m.name}` : m.name, selected: sel && sel.marker === idx })));
}

function hit(pt) {
  const v = store.view, p = store.path;
  const near = (f) => { if (!f) return false; const c = fieldToCanvas(f, v); return Math.hypot(c.px - pt.px, c.py - pt.py) <= 10; };
  for (let idx = 0; idx < p.eventMarkers.length; idx++) if (near(pointOnPath(p, p.eventMarkers[idx].waypointRelativePos))) return { marker: idx };
  for (let i = 0; i < p.waypoints.length; i++) {
    const w = p.waypoints[i];
    if (near(w.anchor)) return { i, k: 'anchor' };
  }
  for (let i = 0; i < p.waypoints.length; i++) {
    const w = p.waypoints[i];
    for (const k of ['prevControl', 'nextControl']) if (near(w[k])) return { i, k };
  }
  return null;
}

export function pointer(type, pt) {
  if (!store.path) return;
  if (type === 'pointerdown') {
    const h = hit(pt);
    sel = h;
    if (h && h.k) { snapshot(); drag = h; }
    renderSide();
  } else if (type === 'pointermove' && drag) {
    const f = canvasToField(pt, store.view);
    const w = store.path.waypoints[drag.i];
    const x = r4(Math.min(Math.max(f.x, 0), store.view.fieldW)), y = r4(Math.min(Math.max(f.y, 0), store.view.fieldH));
    if (drag.k === 'anchor') {
      const dx = x - w.anchor.x, dy = y - w.anchor.y;
      w.anchor = { x, y };
      for (const k of ['prevControl', 'nextControl']) if (w[k]) w[k] = { x: r4(w[k].x + dx), y: r4(w[k].y + dy) };
    } else {
      w[drag.k] = { x, y };
      // keep the opposite handle collinear so the curve stays smooth
      const other = drag.k === 'prevControl' ? 'nextControl' : 'prevControl';
      if (w[other]) {
        const len = Math.hypot(w[other].x - w.anchor.x, w[other].y - w.anchor.y);
        const ang = Math.atan2(w.anchor.y - y, w.anchor.x - x);
        w[other] = { x: r4(w.anchor.x + Math.cos(ang) * len), y: r4(w.anchor.y + Math.sin(ang) * len) };
      }
    }
  } else if (type === 'pointerup' && drag) {
    drag = null; renderSide();
  }
}

export function key(e) {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && undo.length) {
    store.path = JSON.parse(undo.pop()); sel = null; renderSide(); status('Undo');
  } else if (e.key === 'Delete' && sel) {
    if (sel.marker !== undefined) removeMarker(sel.marker);
    else if (sel.k === 'anchor') removeWaypoint(sel.i);
  }
}

// ---------- edits ----------
function removeWaypoint(i) {
  const p = store.path;
  if (p.waypoints.length <= 2) { status('A path needs at least 2 waypoints', true); return; }
  snapshot();
  p.waypoints.splice(i, 1);
  const last = p.waypoints.length - 1;
  p.waypoints[0].prevControl = null; p.waypoints[last].nextControl = null;
  // make sure the new ends/neighbors have the controls they need
  p.waypoints.forEach((w, j) => {
    if (j > 0 && !w.prevControl) w.prevControl = mid(w.anchor, p.waypoints[j - 1].anchor, 1 / 3);
    if (j < last && !w.nextControl) w.nextControl = mid(w.anchor, p.waypoints[j + 1].anchor, 1 / 3);
  });
  const shift = (pos) => shiftForDelete(pos, i, last + 1);
  p.eventMarkers.forEach((m) => { m.waypointRelativePos = r4(shift(m.waypointRelativePos)); if (m.endWaypointRelativePos != null) { m.endWaypointRelativePos = r4(shift(m.endWaypointRelativePos)); if (m.endWaypointRelativePos <= m.waypointRelativePos) m.endWaypointRelativePos = null; } });
  p.rotationTargets = p.rotationTargets.map((t) => ({ ...t, waypointRelativePos: r4(shift(t.waypointRelativePos)) })).filter((t) => t.waypointRelativePos > 0 && t.waypointRelativePos < last);
  shiftZones(p, shift);
  sel = null; renderSide();
}
function shiftZones(p, shift) {
  p.constraintZones = (p.constraintZones || []).map((z) => ({ ...z, minWaypointRelativePos: r4(shift(z.minWaypointRelativePos)), maxWaypointRelativePos: r4(shift(z.maxWaypointRelativePos)) }))
    .filter((z) => z.maxWaypointRelativePos > z.minWaypointRelativePos);
}
const mid = (a, b, f) => ({ x: r4(a.x + (b.x - a.x) * f), y: r4(a.y + (b.y - a.y) * f) });

function insertWaypointAfter(i) {
  const p = store.path;
  if (i >= p.waypoints.length - 1) return;
  snapshot();
  const c = pointOnPath(p, i + 0.5);
  const a = p.waypoints[i].anchor, b = p.waypoints[i + 1].anchor;
  const tx = b.x - a.x, ty = b.y - a.y, L = Math.hypot(tx, ty) || 1, k = L / 6;
  const w = { anchor: { x: r4(c.x), y: r4(c.y) }, prevControl: { x: r4(c.x - tx / L * k), y: r4(c.y - ty / L * k) }, nextControl: { x: r4(c.x + tx / L * k), y: r4(c.y + ty / L * k) }, isLocked: false, linkedName: null };
  p.waypoints.splice(i + 1, 0, w);
  const shift = (pos) => shiftForInsert(pos, i);
  p.eventMarkers.forEach((m) => { m.waypointRelativePos = r4(shift(m.waypointRelativePos)); if (m.endWaypointRelativePos != null) { m.endWaypointRelativePos = r4(shift(m.endWaypointRelativePos)); if (m.endWaypointRelativePos <= m.waypointRelativePos) m.endWaypointRelativePos = null; } });
  p.rotationTargets.forEach((t) => { t.waypointRelativePos = r4(shift(t.waypointRelativePos)); });
  shiftZones(p, shift);
  sel = { i: i + 1, k: 'anchor' }; renderSide();
}

function removeMarker(idx) { snapshot(); store.path.eventMarkers.splice(idx, 1); sel = null; renderSide(); }

// ---------- side panel ----------
// ---------- trench & bump (2026) ----------
const ZICON = { ok: '✅', warn: '⚠️', error: '⛔' };
let zoneWarns = [];
function zonesSection(p) {
  if (!fieldZones(currentField()).length) return '';
  const h = store.proj && store.proj.robotHeightCm;
  zoneWarns = zoneWarnings(p, currentField(), { robotHeightCm: h });
  const HIT_TEXT = {
    wall: () => 'Leaves the field: the robot would hit the guardrail or ALLIANCE WALL.',
    hub: (s) => `Drives into the ${s} HUB.`,
    'tower-upright': (s) => `Drives into an upright of the ${s} TOWER.`,
    'tower-roof': (s) => `Drives under the ${s} TOWER, but its supports start 72 cm up and the robot is taller.`,
    'trench-wall': (s) => `Runs into the side of the ${s} TRENCH. Robots only go straight through the TRENCH; they can't move sideways between it and the BUMP.`,
  };
  const WALL_NAME = { wall: 'guardrail', hub: 'HUB', 'tower-upright': 'TOWER upright', 'tower-roof': 'TOWER', 'trench-wall': 'TRENCH side' };
  const hits = [
    ...pathHits(p, currentField(), obstacles(), robotHalf()).filter((x) => HIT_TEXT[x.kind])
      .map((x) => ({ level: 'error', text: `${x.startPos.toFixed(2)}–${x.endPos.toFixed(2)}: ${HIT_TEXT[x.kind](x.side ? `${x.side}-side` : '')}` })),
    ...clearance().turnHits(p).map((x) => ({ level: 'error', text: `${x.startPos.toFixed(2)}–${x.endPos.toFixed(2)}: Turned this way, the robot's corners hit the ${x.side ? `${x.side}-side ` : ''}${WALL_NAME[x.wall] || 'wall'}. Keep it straight there.` })),
  ];
  zoneWarns = [...hits, ...zoneWarns];
  const fixBtn = hits.length ? '<div class="row" style="margin:4px 0 8px"><button class="btn primary" id="keepClear">Move the path off the walls</button></div><p class="sub">Re-fits the path a little away from every wall it touches; events and slow zones stay. Ctrl+Z undoes it.</p>' : '';
  const zones = p.constraintZones || [];
  return `<div class="section"><h3>Trench &amp; bump</h3>
    <div class="field"><label>Robot height (cm)</label><input type="number" step="1" min="0" id="rHeight" value="${h ? esc(h) : ''}" placeholder="tallest point"></div>
    ${fixBtn}${zoneWarns.map((w, i) => `<div class="zw ${w.level}"><span>${ZICON[w.level]}</span><div>${esc(w.text)}${w.fix === 'slow' ? `<div><button class="btn" data-zfix="${i}">Slow down here (${BUMP_SLOW_MPS} m/s)</button></div>` : ''}</div></div>`).join('')
      || '<div class="sub">This path doesn\'t cross a TRENCH or BUMP or hit a wall.</div>'}
    ${zones.length ? `<h3 style="margin-top:8px">Slow zones</h3>${zones.map((z, i) => `<div class="list-item"><span>${esc(z.name || 'Zone')} · ${esc(z.constraints && z.constraints.maxVelocity)} m/s</span><span><span class="tag">${esc(z.minWaypointRelativePos)}–${esc(z.maxWaypointRelativePos)}</span> <button class="btn" data-zdel="${i}" title="Remove">✕</button></span></div>`).join('')}` : ''}
    <p class="sub">TRENCH opening: ${TRENCH_CLEARANCE_CM} cm (22.25 in) tall, 1.28 m wide. BUMP: ${BUMP_HEIGHT_CM} cm tall, 15° ramps. Areas are drawn on the field; positions are approximate.</p>
  </div>`;
}
function wireZones(el, p) {
  const kc = el.querySelector('#keepClear');
  if (kc) kc.addEventListener('click', () => {
    snapshot();
    try { store.path = refitPath(store.path, clearance()); } catch (e) { undo.pop(); return status(`Could not move the path: ${e.message}`, true); }
    sel = null; renderSide();
    const left = clearance().hits(store.path).length + clearance().turnHits(store.path).length;
    status(left ? `Moved, but ${left} spot(s) still touch a wall: fix them by hand` : 'Path moved off the walls. Save it to keep it.', !!left);
  });
  const hIn = el.querySelector('#rHeight');
  if (hIn) hIn.addEventListener('change', () => { const v = parseFloat(hIn.value); if (store.proj) { store.proj.robotHeightCm = v > 0 ? v : null; saveProj(); } renderSide(); });
  el.querySelectorAll('[data-zfix]').forEach((b) => b.addEventListener('click', () => {
    const w = zoneWarns[+b.dataset.zfix];
    snapshot();
    (p.constraintZones ||= []).push(slowZoneFor(p, w));
    status('Added a slow zone over the BUMP'); renderSide();
  }));
  el.querySelectorAll('[data-zdel]').forEach((b) => b.addEventListener('click', () => { snapshot(); p.constraintZones.splice(+b.dataset.zdel, 1); renderSide(); }));
}

export function render(el) {
  const p = store.path;
  if (!p) {
    el.innerHTML = `<h2>Edit</h2><p class="sub">Record a drive first, or open a path from the project.</p><div id="existing"></div>`;
    listExisting(el.querySelector('#existing'));
    return;
  }
  const names = [...new Set([...eventNames(), ...p.eventMarkers.map((m) => m.name)])];
  const gc = p.globalConstraints;
  const w = sel && sel.k ? p.waypoints[sel.i] : null;
  const m = sel && sel.marker !== undefined ? p.eventMarkers[sel.marker] : null;
  el.innerHTML = `
    <h2>Edit Path</h2>
    <p class="sub">Drag points on the field. <span class="btnkey">Del</span> removes the selection, <span class="btnkey">Ctrl+Z</span> undoes. Paths are shown from the blue side; on red PathPlanner flips them.</p>
    ${w ? `<div class="section"><h3>Waypoint ${sel.i + 1} of ${p.waypoints.length}</h3>
      <div class="field"><label>X (m)</label><input type="number" step="0.01" id="wx" value="${esc(w.anchor.x)}"></div>
      <div class="field"><label>Y (m)</label><input type="number" step="0.01" id="wy" value="${esc(w.anchor.y)}"></div>
      <div class="row"><button class="btn" id="wIns" ${sel.i >= p.waypoints.length - 1 ? 'disabled' : ''}>Insert after</button><button class="btn" id="wDel">Delete</button></div></div>` : ''}
    ${m ? `<div class="section"><h3>Event marker</h3>
      <div class="field"><label>Event</label><select id="mName">${names.map((n) => `<option ${n === m.name ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      <div class="field"><label>Start</label><input type="number" step="0.05" min="0" max="${segs()}" id="mPos" value="${esc(m.waypointRelativePos)}"></div>
      <div class="field"><label>End (blank = point)</label><input type="number" step="0.05" min="0" max="${segs()}" id="mEnd" value="${m.endWaypointRelativePos == null ? '' : esc(m.endWaypointRelativePos)}"></div>
      <button class="btn" id="mDel">Delete marker</button></div>` : ''}
    <div class="section"><h3>Event markers (${p.eventMarkers.length})</h3>
      ${p.eventMarkers.map((mk, i) => `<div class="list-item ${sel && sel.marker === i ? 'sel' : ''}" data-m="${i}"><span>${mk.endWaypointRelativePos != null ? '━' : '●'} ${esc(mk.name)}</span><span class="tag">@ ${esc(mk.waypointRelativePos)}${mk.endWaypointRelativePos != null ? `–${esc(mk.endWaypointRelativePos)}` : ''}</span></div>`).join('') || '<div class="sub">None</div>'}
      <div class="row" style="margin-top:6px"><select class="input" id="addName">${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select><button class="btn" id="addMk" ${names.length ? '' : 'disabled'}>Add</button></div>
    </div>
    <div class="section"><h3>Rotation</h3>
      <div class="field"><label>Start (°)</label><input type="number" step="1" id="rStart" value="${esc(p.idealStartingState.rotation)}"></div>
      <div class="field"><label>End (°)</label><input type="number" step="1" id="rEnd" value="${esc(p.goalEndState.rotation)}"></div>
      ${p.rotationTargets.map((t, i) => `<div class="field"><label>Target @ ${esc(t.waypointRelativePos)}</label><div class="row"><input type="number" step="1" data-rt="${i}" value="${esc(t.rotationDegrees)}"><button class="btn" data-rtdel="${i}" title="Remove">✕</button></div></div>`).join('')}
    </div>
    ${zonesSection(p)}
    <div class="section"><h3>Constraints</h3>
      <div class="field"><label>Max vel (m/s)</label><input type="number" step="0.1" data-gc="maxVelocity" value="${esc(gc.maxVelocity)}"></div>
      <div class="field"><label>Max accel (m/s²)</label><input type="number" step="0.1" data-gc="maxAcceleration" value="${esc(gc.maxAcceleration)}"></div>
      <div class="field"><label>Max ang vel (°/s)</label><input type="number" step="10" data-gc="maxAngularVelocity" value="${esc(gc.maxAngularVelocity)}"></div>
      <div class="field"><label>Max ang accel (°/s²)</label><input type="number" step="10" data-gc="maxAngularAcceleration" value="${esc(gc.maxAngularAcceleration)}"></div>
    </div>
    <div class="section"><h3>Save to robot project</h3>
      <input class="input" id="pName" value="${esc(store.pathName)}" placeholder="Path name">
      <label class="row" style="margin:8px 0"><input type="checkbox" id="alsoAuto" ${alsoAuto ? 'checked' : ''}> Also create .auto</label>
      <button class="btn primary block" id="save" ${store.project.dir ? '' : 'disabled'}>Save</button>
      ${store.project.dir ? '' : '<div class="msg">Open a project first (Project tab).</div>'}
      ${snippet ? `<div style="margin-top:10px"><h3>Paste into RobotContainer (before AutoBuilder is built)</h3><pre class="snippet">${esc(snippet)}</pre><button class="btn" id="copy">Copy</button></div>` : ''}
    </div>
    <div class="section"><button class="btn block" id="close">Close path</button></div>`;

  const on = (id, ev, fn) => { const n = el.querySelector(id); if (n) n.addEventListener(ev, fn); };
  const num = (id) => parseFloat(el.querySelector(id).value);
  on('#wx', 'change', () => { const v = num('#wx'); if (Number.isFinite(v)) { snapshot(); moveAnchor(w, v, w.anchor.y); } });
  on('#wy', 'change', () => { const v = num('#wy'); if (Number.isFinite(v)) { snapshot(); moveAnchor(w, w.anchor.x, v); } });
  on('#wDel', 'click', () => removeWaypoint(sel.i));
  on('#wIns', 'click', () => insertWaypointAfter(sel.i));
  on('#mName', 'change', (e) => { snapshot(); m.name = e.target.value; m.command = { type: 'named', data: { name: m.name } }; renderSide(); });
  on('#mPos', 'change', () => { const v = num('#mPos'); if (Number.isFinite(v)) { snapshot(); m.waypointRelativePos = r4(Math.min(Math.max(v, 0), segs())); if (m.endWaypointRelativePos != null && m.endWaypointRelativePos <= m.waypointRelativePos) m.endWaypointRelativePos = null; renderSide(); } });
  on('#mEnd', 'change', (e) => {
    snapshot();
    const v = parseFloat(e.target.value);
    m.endWaypointRelativePos = Number.isFinite(v) && v > m.waypointRelativePos ? r4(Math.min(v, segs())) : null;
    renderSide();
  });
  on('#mDel', 'click', () => removeMarker(sel.marker));
  el.querySelectorAll('[data-m]').forEach((n) => n.addEventListener('click', () => { sel = { marker: +n.dataset.m }; renderSide(); }));
  on('#addMk', 'click', () => {
    snapshot();
    const name = el.querySelector('#addName').value;
    p.eventMarkers.push({ name, waypointRelativePos: r4(segs() / 2), endWaypointRelativePos: null, command: { type: 'named', data: { name } } });
    sel = { marker: p.eventMarkers.length - 1 }; renderSide();
  });
  on('#rStart', 'change', () => { const v = num('#rStart'); if (Number.isFinite(v)) { snapshot(); p.idealStartingState.rotation = v; } });
  on('#rEnd', 'change', () => { const v = num('#rEnd'); if (Number.isFinite(v)) { snapshot(); p.goalEndState.rotation = v; } });
  el.querySelectorAll('[data-rt]').forEach((n) => n.addEventListener('change', () => { const v = parseFloat(n.value); if (Number.isFinite(v)) { snapshot(); p.rotationTargets[+n.dataset.rt].rotationDegrees = v; } }));
  el.querySelectorAll('[data-rtdel]').forEach((n) => n.addEventListener('click', () => { snapshot(); p.rotationTargets.splice(+n.dataset.rtdel, 1); renderSide(); }));
  el.querySelectorAll('[data-gc]').forEach((n) => n.addEventListener('change', () => { const v = parseFloat(n.value); if (v > 0) { snapshot(); gc[n.dataset.gc] = v; } else n.value = gc[n.dataset.gc]; }));
  on('#pName', 'change', (e) => { store.pathName = sanitizeName(e.target.value); e.target.value = store.pathName; });
  on('#alsoAuto', 'change', (e) => { alsoAuto = e.target.checked; });
  on('#save', 'click', save);
  wireZones(el, p);
  on('#copy', 'click', () => { navigator.clipboard.writeText(snippet); status('Copied NamedCommands to clipboard'); });
  on('#close', 'click', async () => { if (await window.balta.confirm('Close this path? Unsaved changes are lost.')) { store.path = null; store.liveTrail = []; store.liveMarkers = []; sel = null; renderSide(); } });
}

function moveAnchor(w, x, y) {
  const dx = x - w.anchor.x, dy = y - w.anchor.y;
  w.anchor = { x: r4(x), y: r4(y) };
  for (const k of ['prevControl', 'nextControl']) if (w[k]) w[k] = { x: r4(w[k].x + dx), y: r4(w[k].y + dy) };
}

async function save() {
  const name = sanitizeName(store.pathName);
  store.pathName = name;
  const fs = { exists: window.balta.exists, join: (...parts) => parts.join(store.project.dir.includes('\\') ? '\\' : '/') };
  const plan = await planSave(store.project.dir, name, { auto: alsoAuto }, fs);
  if (plan.conflicts.length) {
    const ok = await window.balta.confirm(`These files already exist and will be overwritten:\n\n${plan.conflicts.join('\n')}\n\nOverwrite?`);
    if (!ok) { status('Save cancelled'); return; }
  }
  try {
    await window.balta.writeText(plan.pathFile, JSON.stringify(store.path, null, 2));
    if (plan.autoFile) await window.balta.writeText(plan.autoFile, JSON.stringify(makeAuto(name), null, 2));
  } catch (err) {
    snippet = '';
    status(`Save failed: ${String(err && err.message || err).replace(/^Error invoking remote method '\w+': /, '')}`, true);
    renderSide();
    return;
  }
  snippet = namedCommandsSnippet(store.path.eventMarkers.map((mk) => mk.name), store.project.bindings);
  status(`Saved ${name}.path${plan.autoFile ? ` and ${name}.auto` : ''}`);
  renderSide();
}

async function listExisting(host) {
  if (!store.project.dir) { host.innerHTML = ''; return; }
  const dir = await window.balta.joinPath(store.project.dir, 'src', 'main', 'deploy', 'pathplanner', 'paths');
  const files = (await window.balta.listDir(dir)).filter((f) => f.endsWith('.path'));
  host.innerHTML = `<div class="section"><h3>Paths in project</h3>${files.map((f) => `<div class="list-item" data-f="${esc(f)}"><span>${esc(f.replace(/\.path$/, ''))}</span><button class="btn" data-del="${esc(f)}" title="Move to the Recycle Bin">🗑</button></div>`).join('') || '<div class="sub">No paths yet</div>'}</div>`;
  host.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const name = b.dataset.del.replace(/\.path$/, '');
    const plan = await window.balta.deletePath(store.project.dir, name, false);
    if (plan.error) { status(plan.error, true); return; }
    const lines = [`${name}.path`, ...(plan.autoFile ? [`${name}.auto`] : [])];
    const others = plan.usedBy.length ? `\n\nAlso used by: ${plan.usedBy.join(', ')}. Those autos will stop working until you fix them in PathPlanner.` : '';
    if (!(await window.balta.confirm(`Move to the Recycle Bin?\n\n${lines.join('\n')}${others}`))) return;
    const r = await window.balta.deletePath(store.project.dir, name, true);
    if (r.error) { status(`Could not delete: ${r.error}`, true); return; }
    status(`Moved ${lines.join(' and ')} to the Recycle Bin`);
    listExisting(host);
  }));
  host.querySelectorAll('[data-f]').forEach((n) => n.addEventListener('click', async () => {
    const text = await window.balta.readText(await window.balta.joinPath(dir, n.dataset.f));
    try {
      const path = JSON.parse(text);
      if (!Array.isArray(path.waypoints) || path.waypoints.length < 2) throw new Error('no waypoints');
      path.eventMarkers ||= []; path.rotationTargets ||= [];
      path.globalConstraints = { ...DEFAULT_CONSTRAINTS, ...(path.globalConstraints || {}) };
      path.idealStartingState ||= { velocity: 0, rotation: 0 }; path.goalEndState ||= { velocity: 0, rotation: 0 };
      if (!validNumbers(path)) throw new Error('bad numbers');
      store.liveTrail = []; store.liveMarkers = [];
      setPath(path, n.dataset.f.replace(/\.path$/, ''));
      renderSide();
    } catch { status(`Could not read ${n.dataset.f}`, true); }
  }));
}

// Every numeric field the editor shows must be a finite number (guards against odd or hostile files).
function validNumbers(p) {
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  const pt = (o) => o === null || (o && fin(o.x) && fin(o.y));
  return p.waypoints.every((w) => w.anchor && pt(w.anchor) && pt(w.prevControl ?? null) && pt(w.nextControl ?? null))
    && p.eventMarkers.every((m) => typeof m.name === 'string' && fin(m.waypointRelativePos) && (m.endWaypointRelativePos == null || fin(m.endWaypointRelativePos)))
    && p.rotationTargets.every((t) => fin(t.waypointRelativePos) && fin(t.rotationDegrees))
    && fin(p.idealStartingState.rotation) && fin(p.goalEndState.rotation)
    && ['maxVelocity', 'maxAcceleration', 'maxAngularVelocity', 'maxAngularAcceleration'].every((k) => fin(p.globalConstraints[k]));
}
