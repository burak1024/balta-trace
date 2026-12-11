// Things a robot can't drive through on the 2026 REBUILT field, collisions, and routes around them.
// Game Manual 5.4-5.8: HUB 47 x 47 in, 158.6 in (4.03 m) from its ALLIANCE WALL between two BUMPS.
// The TRENCH runs from the guardrail to the BUMP; robots drive under its 50.34 in (1.279 m) wide,
// 22.25 in (56.5 cm) tall opening. Its sides are walls, so a robot can't move sideways between the
// TRENCH and the BUMP. TOWER: 49.25 x 45 in, built into the ALLIANCE WALL between DRIVER STATIONS 2 and 3.
// Its base is a floor plate (0.2-0.3 in edges) robots drive onto; only its two uprights (1.5 x 3.5 in,
// 32.25 in apart) stand on the floor, and its supports to the wall start 28.4 in (72 cm) up.
// The manual gives no exact positions across the field or wall thickness: those are approximate.
// Robots are squares of half-size r. Collisions use the turned square; routes and path checks treat it as
// lined up with the field.
import { pointOnPath } from './bezier.js';
import { headingAt } from './pathfit.js';
import { TRENCH_CLEARANCE_CM } from './zones.js';

const FROM_WALL = 4.03, BUMP_DEPTH = 1.128, TRENCH_DEPTH = 1.194, HUB = 1.19, BUMP_WIDTH = 1.854;
const OPENING = 1.279, OUTER_LEG = 0.15;
const TOWER_W = 1.251, TOWER_D = 1.143, TOWER_Y0 = 3.115; // blue tower: centered at y 3.74 like the field image
const UPRIGHT_T = 0.0381, UPRIGHT_D = 0.0889, UPRIGHT_GAP = 0.8192, TOWER_CLEARANCE_CM = 72.1;

export function fieldObstacles(field, { robotHeightCm } = {}) {
  if (!field || !/^2026-rebuilt/.test(field.id)) return [];
  const W = field.w, H = field.h, mid = FROM_WALL + BUMP_DEPTH / 2, cy = H / 2;
  const trenchW = cy - HUB / 2 - BUMP_WIDTH; // guardrail to bump
  const tall = Number(robotHeightCm) > TRENCH_CLEARANCE_CM, tallTower = Number(robotHeightCm) > TOWER_CLEARANCE_CM;
  const tyc = TOWER_Y0 + TOWER_W / 2;
  const blue = [
    { kind: 'hub', x0: mid - HUB / 2, x1: mid + HUB / 2, y0: cy - HUB / 2, y1: cy + HUB / 2 },
    { kind: 'tower-upright', x0: TOWER_D - UPRIGHT_D, x1: TOWER_D, y0: tyc - UPRIGHT_GAP / 2 - UPRIGHT_T, y1: tyc - UPRIGHT_GAP / 2 },
    { kind: 'tower-upright', x0: TOWER_D - UPRIGHT_D, x1: TOWER_D, y0: tyc + UPRIGHT_GAP / 2, y1: tyc + UPRIGHT_GAP / 2 + UPRIGHT_T },
  ];
  if (tallTower) blue.push({ kind: 'tower-roof', x0: 0, x1: TOWER_D, y0: TOWER_Y0, y1: TOWER_Y0 + TOWER_W });
  const tx0 = mid - TRENCH_DEPTH / 2, tx1 = mid + TRENCH_DEPTH / 2;
  for (const low of [true, false]) {
    const band = (a, b) => (low ? { y0: a, y1: b } : { y0: H - b, y1: H - a });
    blue.push({ kind: 'trench-wall', role: 'outer', x0: tx0, x1: tx1, ...band(0, OUTER_LEG) });
    blue.push({ kind: 'trench-wall', role: 'divider', x0: tx0, x1: tx1, ...band(OUTER_LEG + OPENING, trenchW) });
    if (tall) blue.push({ kind: 'trench-roof', x0: tx0, x1: tx1, ...band(0, trenchW) });
  }
  const out = [];
  for (const o of blue) {
    out.push({ ...o, side: 'blue' });
    out.push({ ...o, side: 'red', x0: W - o.x1, x1: W - o.x0, y0: H - o.y1, y1: H - o.y0 }); // rotated 180°
  }
  return out;
}

const hit = (o, p, r) => p.x > o.x0 - r && p.x < o.x1 + r && p.y > o.y0 - r && p.y < o.y1 + r;
const outside = (p, r, f) => p.x < r || p.y < r || p.x > f.w - r || p.y > f.h - r;

export function blockedAt(p, obstacles, r, field) {
  return outside(p, r, field) || obstacles.some((o) => hit(o, p, r));
}

// How far a square robot of half-size r reaches along x and y when turned by `heading` (radians).
const reach = (heading, r) => r * (Math.abs(Math.cos(heading || 0)) + Math.abs(Math.sin(heading || 0)));

// One step of a robot from p toward next. Uses the robot's turned outline, so its corners never go
// through a wall: it moves up to the wall and slides along it, and a turn that would hit a wall is refused.
export function moveWithCollisions(p, next, obstacles, r, field) {
  const free = (q) => { const e = reach(q.heading, r); return !outside(q, e, field) && !obstacles.some((o) => hit(o, q, e)); };
  if (!free(p)) { // already overlapping something (spawned there): let it move, only keep it on the field
    const keep = (v, nv, lo, hi) => Math.min(Math.max(hi, v), Math.max(Math.min(lo, v), nv));
    return { x: keep(p.x, next.x, r, field.w - r), y: keep(p.y, next.y, r, field.h - r), heading: next.heading };
  }
  // the farthest free point from `from` along (dx, dy)
  const along = (from, dx, dy, h) => {
    if (free({ x: from.x + dx, y: from.y + dy, heading: h })) return { x: from.x + dx, y: from.y + dy, heading: h };
    let lo = 0, hi = 1;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (free({ x: from.x + dx * m, y: from.y + dy * m, heading: h })) lo = m; else hi = m; }
    return { x: from.x + dx * lo, y: from.y + dy * lo, heading: h };
  };
  const dx = next.x - p.x, dy = next.y - p.y;
  for (const h of [next.heading, p.heading]) {
    if (!free({ x: p.x, y: p.y, heading: h })) continue; // this turn would hit a wall: try without turning
    return along(along(p, dx, 0, h), 0, dy, h);
  }
  return { ...p };
}

// Occupancy grid for route planning. The walls between the TRENCH and the BUMP are made `funnel` m
// longer, so routes line up before they enter a lane instead of cutting the corner into the wall.
export function buildGrid(field, obstacles, { r = 0.45, cell = 0.1, margin = 0.05, funnel = 0.6 } = {}) {
  const obs = obstacles.map((o) => (o.role === 'divider' ? { ...o, x0: o.x0 - funnel, x1: o.x1 + funnel } : o));
  const R = r + margin, nx = Math.ceil(field.w / cell), ny = Math.ceil(field.h / cell);
  const blocked = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    blocked[j * nx + i] = blockedAt({ x: (i + 0.5) * cell, y: (j + 0.5) * cell }, obs, R, field) ? 1 : 0;
  }
  return { field, cell, nx, ny, blocked, obs, R };
}

function lineFree(g, a, b) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.03));
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    if (blockedAt({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, g.obs, g.R, g.field)) return false;
  }
  return true;
}

// Route from a to b as a list of points (a and b included), or null when b can't be reached.
export function findRoute(g, a, b) {
  const { nx, ny, cell, blocked } = g;
  const idx = (p) => Math.min(ny - 1, Math.max(0, Math.floor(p.y / cell))) * nx + Math.min(nx - 1, Math.max(0, Math.floor(p.x / cell)));
  const nearestFree = (s) => {
    if (!blocked[s]) return s;
    const seen = new Uint8Array(nx * ny), q = [s]; seen[s] = 1;
    for (let h = 0; h < q.length; h++) {
      const c = q[h], ci = c % nx, cj = (c - ci) / nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        const k = j * nx + i; if (seen[k]) continue; seen[k] = 1;
        if (!blocked[k]) return k; q.push(k);
      }
    }
    return -1;
  };
  const s = nearestFree(idx(a)), t = nearestFree(idx(b));
  if (s < 0 || t < 0) return null;
  if (lineFree(g, a, b)) return [{ ...a }, { ...b }];
  // A* over 8 neighbours, no cutting corners
  const gScore = new Float64Array(nx * ny).fill(Infinity), from = new Int32Array(nx * ny).fill(-1), done = new Uint8Array(nx * ny);
  const ti = t % nx, tj = (t - ti) / nx;
  const hEst = (k) => { const i = k % nx, j = (k - i) / nx, dx = Math.abs(i - ti), dy = Math.abs(j - tj); return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy); };
  const heap = []; // [f, k]
  const push = (f, k) => { heap.push([f, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  gScore[s] = 0; push(hEst(s), s);
  while (heap.length) {
    const [, c] = pop();
    if (done[c]) continue; done[c] = 1;
    if (c === t) break;
    const ci = c % nx, cj = (c - ci) / nx;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      const k = j * nx + i; if (blocked[k] || done[k]) continue;
      if (di && dj && (blocked[cj * nx + i] || blocked[j * nx + ci])) continue;
      const ng = gScore[c] + (di && dj ? Math.SQRT2 : 1);
      if (ng < gScore[k]) { gScore[k] = ng; from[k] = c; push(ng + hEst(k), k); }
    }
  }
  if (!done[t]) return null;
  const cells = [];
  for (let k = t; k !== -1; k = from[k]) cells.push({ x: ((k % nx) + 0.5) * cell, y: (Math.floor(k / nx) + 0.5) * cell });
  cells.reverse();
  const pts = [{ ...a }, ...cells, { ...b }];
  // keep only the corners: jump to the farthest point still in a straight line of sight
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1;) {
    let j = i + 1;
    for (let k = pts.length - 1; k > i + 1; k--) if (lineFree(g, pts[i], pts[k])) { j = k; break; }
    out.push(pts[j]); i = j;
  }
  return out;
}

export function routeIsClear(route, obstacles, r, field) {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02));
    for (let k = 0; k <= n; k++) if (blockedAt({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n }, obstacles, r, field)) return false;
  }
  return true;
}

// PathPlanner navgrid.json (grid[row][col], row 0 along y = 0, true = blocked)
export function toNavgrid(g, field) {
  const grid = [];
  for (let j = 0; j < g.ny; j++) grid.push(Array.from(g.blocked.subarray(j * g.nx, (j + 1) * g.nx), (v) => v === 1));
  return { field_size: { x: field.w, y: field.h }, nodeSizeMeters: g.cell, grid };
}

// Where a path runs into a wall: [{ kind: 'wall'|'hub'|'tower-upright'|'tower-roof'|'trench-wall'|'trench-roof', side, startPos, endPos }]
export function pathHits(path, field, obstacles, r, step = 0.005) {
  if (!path || path.waypoints.length < 2) return [];
  const last = path.waypoints.length - 1;
  const things = [{ kind: 'wall', side: '', test: (p) => outside(p, r, field) }, ...obstacles.map((o) => ({ kind: o.kind, side: o.side, test: (p) => hit(o, p, r) }))];
  const out = [];
  for (const th of things) {
    let run = null;
    for (let s = 0; s <= last + 1e-9; s += step) {
      const inn = th.test(pointOnPath(path, Math.min(s, last)));
      if (inn && !run) run = { kind: th.kind, side: th.side, startPos: +s.toFixed(3), endPos: +s.toFixed(3) };
      else if (inn) run.endPos = +Math.min(s, last).toFixed(3);
      else if (run) { out.push(run); run = null; }
    }
    if (run) out.push(run);
  }
  return out.sort((a, b) => a.startPos - b.startPos);
}

// Where the robot's corners hit a wall because of how it is turned (its centre is clear, but turned it
// sticks out). Same shape as pathHits, with kind 'turn' and the wall it would hit in 'wall'.
export function turnHits(path, field, obstacles, r, step = 0.01, room = 0.02) {
  if (!path || path.waypoints.length < 2) return [];
  const last = path.waypoints.length - 1, heading = headingAt(path), out = [];
  let run = null;
  for (let s = 0; s <= last + 1e-9; s += step) {
    const pos = Math.min(s, last), p = pointOnPath(path, pos);
    const e = reach((heading(pos) * Math.PI) / 180, r) + room; // turned corners get a little room too
    const straight = outside(p, r, field) || obstacles.some((o) => hit(o, p, r));
    const what = straight || e <= r + room + 1e-6 ? null : outside(p, e, field) ? { kind: 'wall', side: '' } : obstacles.find((o) => hit(o, p, e));
    if (what && !run) run = { kind: 'turn', wall: what.kind, side: what.side || '', startPos: +pos.toFixed(3), endPos: +pos.toFixed(3) };
    else if (what) run.endPos = +pos.toFixed(3);
    else if (run) { out.push(run); run = null; }
  }
  if (run) out.push(run);
  return out;
}
