// Auto test bench: read PathPlanner .auto files, pack them for the robot, and measure a run.
import { pointOnPath } from './bezier.js';
import { headingAt } from './pathfit.js';

export const AUTO = {
  upload: '/BaltaTrace/Upload',          // string JSON {id, files:[{kind, name, text}]}   app -> robot
  request: '/BaltaTrace/AutoRequest',    // string "<seq> run:<auto>:<id>" | "<seq> stop" | "<seq> start:<auto>"
  heartbeat: '/BaltaTrace/Heartbeat',    // double, app's clock (ms) every 100 ms while a run is going
  status: '/BaltaTrace/AutoStatus',      // string "<seq> uploaded:<id>" | running:<auto> | done:<auto>:<s> | stopped:<why> | refused:<why> | error:<text>
  event: '/BaltaTrace/Event',            // string "<seq>:<eventName>"
  maxUploadBytes: 256 * 1024,
  startTolM: 0.5, startTolDeg: 15,
};

function walk(cmd, fn) {
  if (!cmd || typeof cmd !== 'object') return;
  fn(cmd);
  for (const c of (cmd.data && Array.isArray(cmd.data.commands) ? cmd.data.commands : [])) walk(c, fn);
}
const uniq = (a) => [...new Set(a)];

export function autoPaths(auto) {
  const out = [];
  walk(auto && auto.command, (c) => { if (c.type === 'path' && c.data && c.data.pathName) out.push(String(c.data.pathName)); });
  return uniq(out);
}
export function autoNamedCommands(auto) {
  const out = [];
  walk(auto && auto.command, (c) => { if (c.type === 'named' && c.data && c.data.name) out.push(String(c.data.name)); });
  return uniq(out);
}
// Event markers of every path, in run order. (The robot reports markers; named commands in the
// auto itself run too, but PathPlannerLib gives no hook to see them, so they aren't checked.)
export function expectedEvents(auto, paths) {
  const out = [];
  for (const n of autoPaths(auto)) for (const m of ((paths[n] && paths[n].eventMarkers) || [])) if (m && m.name) out.push(String(m.name));
  return uniq(out);
}

const flip = (p, f) => ({ x: f.w - p.x, y: f.h - p.y });
// Planned route through all of the auto's paths, `per` samples per bezier segment, flipped for red.
export function plannedPoints(names, paths, per = 20, field = null, red = false) {
  const pts = [];
  for (const n of names) {
    const p = paths[n]; if (!p || !Array.isArray(p.waypoints) || p.waypoints.length < 2) continue;
    const segs = p.waypoints.length - 1;
    for (let i = 0; i <= segs * per; i++) { const q = pointOnPath(p, i / per); pts.push(red && field ? flip(q, field) : q); }
  }
  return pts;
}
export function autoStartPose(auto, paths) {
  const p = paths[autoPaths(auto)[0]];
  if (!p || !p.waypoints || !p.waypoints.length) return null;
  const a = p.waypoints[0].anchor;
  return { x: a.x, y: a.y, rotDeg: +((p.idealStartingState && p.idealStartingState.rotation) || 0) };
}
export function autoEndPose(auto, paths) {
  const p = paths[autoPaths(auto).at(-1)];
  if (!p || !p.waypoints || !p.waypoints.length) return null;
  const a = p.waypoints.at(-1).anchor;
  return { x: a.x, y: a.y, rotDeg: +((p.goalEndState && p.goalEndState.rotation) || 0) };
}
export function flipStart(p, field) { return p && { ...flip(p, field), rotDeg: wrapDeg(p.rotDeg + 180) }; }

const okName = (n) => typeof n === 'string' && n.trim() !== '' && n.length <= 100 && !/[\\/:*?"<>|\x00-\x1f]/.test(n) && !n.includes('..');
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }
// What the app sends to /BaltaTrace/Upload. id = content hash, so the robot can say which version it runs.
export function buildUpload(autoName, autoText, pathTexts) {
  const files = [{ kind: 'auto', name: autoName, text: String(autoText) }, ...Object.entries(pathTexts).map(([name, text]) => ({ kind: 'path', name, text: String(text) }))];
  for (const f of files) if (!okName(f.name)) throw new Error(`Bad file name: ${f.name}`);
  const size = files.reduce((s, f) => s + f.text.length + f.name.length, 0);
  if (size > AUTO.maxUploadBytes) throw new Error(`Auto is too big to send (${Math.round(size / 1024)} KB, max ${AUTO.maxUploadBytes / 1024} KB)`);
  return { id: fnv(files.map((f) => `${f.kind}|${f.name}|${f.text}`).join('\n')), files };
}

export function parseAutoStatus(s) {
  const m = /^(\d+)\s+([a-z]+)(?::(.*))?$/.exec(String(s || '').trim());
  if (!m) return null;
  const seq = +m[1], kind = m[2], rest = m[3] || '', out = { seq, kind, text: `${kind}${m[3] != null ? ':' + rest : ''}` };
  if (kind === 'uploaded') out.id = rest;
  else if (kind === 'running' || kind === 'start') out.auto = rest;
  else if (kind === 'done') { const i = rest.lastIndexOf(':'); out.auto = i < 0 ? rest : rest.slice(0, i); out.seconds = i < 0 ? null : +rest.slice(i + 1); }
  else out.reason = rest;
  return out;
}
export function parseEvent(s) {
  const m = /^(\d+):(.+)$/.exec(String(s || ''));
  return m ? { seq: +m[1], name: m[2] } : null;
}

export function distToPolyline(p, line) {
  if (!line.length) return Infinity;
  if (line.length === 1) return Math.hypot(p.x - line[0].x, p.y - line[0].y);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}
const wrapDeg = (d) => ((d % 360) + 540) % 360 - 180;

// samples [{t s, x, y, rotDeg}], planned [{x,y}], end {x,y,rotDeg}, events [{t,name,x,y}], expected [names]
export function runMetrics({ samples, planned, end, events, expected }) {
  const last = samples.at(-1);
  const endErrCm = last && end ? Math.round(Math.hypot(last.x - end.x, last.y - end.y) * 1000) / 10 : null;
  const endErrDeg = last && end ? Math.abs(wrapDeg(last.rotDeg - end.rotDeg)) : null;
  const durationS = samples.length > 1 ? last.t - samples[0].t : 0;
  const maxDevCm = samples.length && planned.length ? Math.round(Math.max(...samples.map((s) => distToPolyline(s, planned))) * 1e5) / 1e3 : null;
  const fired = uniq(events.map((e) => e.name));
  return { endErrCm, endErrDeg, durationS, maxDevCm, fired, missed: expected.filter((n) => !fired.includes(n)) };
}

// The run as a list of steps for a simple follower (the practice robot): paths in order, with the
// named commands of a group fired when the group starts. Markers fire at their waypoint position.
// -> [{ points:[{x,y}], events:[{at, name}], maxV, startDeg, endDeg } | { event: name }]
export function runSteps(auto, paths, per = 20) {
  const steps = [];
  const pathStep = (n) => {
    const p = paths[n]; if (!p || !Array.isArray(p.waypoints) || p.waypoints.length < 2) return;
    const points = plannedPoints([n], paths, per);
    const events = ((p.eventMarkers) || []).filter((m) => m && m.name).map((m) => ({ at: Math.round(Math.max(0, +m.waypointRelativePos || 0) * per), name: String(m.name) }));
    const maxV = Math.min(3, +((p.globalConstraints && p.globalConstraints.maxVelocity) || 2)) || 2;
    const h = headingAt(p), headings = points.map((_, k) => h(k / per));
    steps.push({ points, events, maxV, headings, startDeg: +((p.idealStartingState && p.idealStartingState.rotation) || 0), endDeg: +((p.goalEndState && p.goalEndState.rotation) || 0) });
  };
  const visit = (c) => {
    if (!c || typeof c !== 'object') return;
    if (c.type === 'path') return pathStep(c.data && c.data.pathName);
    if (c.type === 'named') return void steps.push({ event: String(c.data && c.data.name) });
    const kids = (c.data && Array.isArray(c.data.commands)) ? c.data.commands : [];
    if (c.type === 'sequential') return kids.forEach(visit);
    kids.filter((k) => k.type === 'named').forEach(visit); // parallel / deadline / race
    kids.filter((k) => k.type !== 'named').forEach(visit);
  };
  visit(auto && auto.command);
  return steps;
}

// Rough time of one path: length over a trapezoid speed profile (start and end at rest).
export function estimatePathSeconds(path, per = 20) {
  const pts = plannedPoints(['p'], { p: path }, per);
  let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const g = path.globalConstraints || {}, v = +g.maxVelocity || 3, a = +g.maxAcceleration || 3;
  return L > (v * v) / a ? L / v + v / a : 2 * Math.sqrt(L / a);
}
// Rough time of an auto: its paths and waits one after another (parallel groups count their longest part).
export function estimateAutoSeconds(auto, paths) {
  const t = (c) => {
    if (!c || typeof c !== 'object') return 0;
    if (c.type === 'path') { const p = paths[c.data && c.data.pathName]; return p && Array.isArray(p.waypoints) && p.waypoints.length > 1 ? estimatePathSeconds(p) : 0; }
    if (c.type === 'wait') return Math.max(0, +(c.data && c.data.waitTime) || 0);
    const kids = (c.data && Array.isArray(c.data.commands)) ? c.data.commands.map(t) : [];
    if (!kids.length) return 0;
    return c.type === 'sequential' ? kids.reduce((s, x) => s + x, 0) : Math.max(...kids);
  };
  return t(auto && auto.command);
}
