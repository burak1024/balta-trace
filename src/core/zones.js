// 2026 REBUILT TRENCH and BUMP areas, where a path crosses them, and what to watch out for.
// Numbers from the 2026 Game Manual, sections 5.4-5.6:
//   BUMP:   73.0 in (1.854 m) wide, 44.4 in (1.128 m) deep, 6.513 in (16.5 cm) tall, 15 degree ramps
//   TRENCH: 65.65 in (1.668 m) wide, 47.0 in (1.194 m) deep; opening 50.34 in (1.279 m) wide, 22.25 in (56.5 cm) tall
//   Each HUB sits between two BUMPS, 158.6 in (4.03 m) from its ALLIANCE WALL; TRENCHES run from the
//   BUMP to the guardrail. Positions across the field are approximate (the HUB width is assumed 47 in).
import { pointOnPath } from './bezier.js';

export const TRENCH_CLEARANCE_CM = 56.5;
export const BUMP_HEIGHT_CM = 16.5;
const BUMP_DEPTH = 1.128, TRENCH_DEPTH = 1.194, BUMP_WIDTH = 1.854, HUB_HALF = 0.597, FROM_WALL = 4.03;
export const BUMP_SLOW_MPS = 1.5;

export function fieldZones(field) {
  if (!field || !/^2026-rebuilt/.test(field.id)) return [];
  const cx = FROM_WALL + BUMP_DEPTH / 2, cy = field.h / 2;
  const out = [];
  for (const side of ['blue', 'red']) {
    const mid = side === 'blue' ? cx : field.w - cx;
    const bx = [mid - BUMP_DEPTH / 2, mid + BUMP_DEPTH / 2], tx = [mid - TRENCH_DEPTH / 2, mid + TRENCH_DEPTH / 2];
    out.push({ kind: 'bump', side, x0: bx[0], x1: bx[1], y0: cy - HUB_HALF - BUMP_WIDTH, y1: cy - HUB_HALF });
    out.push({ kind: 'bump', side, x0: bx[0], x1: bx[1], y0: cy + HUB_HALF, y1: cy + HUB_HALF + BUMP_WIDTH });
    out.push({ kind: 'trench', side, x0: tx[0], x1: tx[1], y0: 0, y1: cy - HUB_HALF - BUMP_WIDTH });
    out.push({ kind: 'trench', side, x0: tx[0], x1: tx[1], y0: cy + HUB_HALF + BUMP_WIDTH, y1: field.h });
  }
  return out;
}

const inside = (z, p) => p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1;
const angDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };

// Heading the path asks for at a waypoint position (start, rotation targets and end, linearly in between).
function rotationAt(path, pos) {
  const last = path.waypoints.length - 1;
  const pts = [{ p: 0, r: path.idealStartingState?.rotation ?? 0 },
    ...[...path.rotationTargets].sort((a, b) => a.waypointRelativePos - b.waypointRelativePos).map((t) => ({ p: t.waypointRelativePos, r: t.rotationDegrees })),
    { p: last, r: path.goalEndState?.rotation ?? 0 }];
  for (let i = 1; i < pts.length; i++) {
    if (pos <= pts[i].p) {
      const a = pts[i - 1], b = pts[i], t = b.p > a.p ? (pos - a.p) / (b.p - a.p) : 1;
      let d = ((b.r - a.r) % 360 + 540) % 360 - 180;
      return a.r + d * t;
    }
  }
  return pts[pts.length - 1].r;
}

// [{ kind, side, startPos, endPos, angleDeg (0 = straight along the field), turnDeg }]
export function pathCrossings(path, field, step = 0.005) {
  const zones = fieldZones(field);
  if (!zones.length || !path || path.waypoints.length < 2) return [];
  const last = path.waypoints.length - 1;
  const out = [];
  for (const z of zones) {
    let run = null;
    const close = () => {
      const a = pointOnPath(path, run.s), b = pointOnPath(path, run.e);
      const ang = Math.abs(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI);
      const along = Math.min(ang, 180 - ang); // 0 = parallel to the field's long side
      let turn = 0, prev = rotationAt(path, run.s);
      for (let q = run.s; q <= run.e; q += step) { const r = rotationAt(path, q); turn += angDiff(prev, r); prev = r; }
      out.push({ kind: z.kind, side: z.side, startPos: +run.s.toFixed(3), endPos: +run.e.toFixed(3), angleDeg: along, turnDeg: turn });
      run = null;
    };
    for (let pos = 0; pos <= last + 1e-9; pos += step) {
      const inZ = inside(z, pointOnPath(path, pos));
      if (inZ && !run) run = { s: pos, e: pos };
      else if (inZ) run.e = pos;
      else if (run) close();
    }
    if (run) close();
  }
  return out.sort((a, b) => a.startPos - b.startPos);
}

export function slowZoneFor(path, c, maxVelocity = BUMP_SLOW_MPS) {
  const last = path.waypoints.length - 1, g = path.globalConstraints;
  return {
    name: `${c.kind === 'bump' ? 'Bump' : 'Trench'} (${c.side}) slow`,
    minWaypointRelativePos: Math.max(0, +(c.startPos - 0.1).toFixed(3)),
    maxWaypointRelativePos: Math.min(last, +(c.endPos + 0.1).toFixed(3)),
    constraints: { ...g, maxVelocity: Math.min(maxVelocity, g.maxVelocity), maxAcceleration: Math.min(2, g.maxAcceleration) },
  };
}

const covered = (path, c) => (path.constraintZones || []).some((z) => z.minWaypointRelativePos <= c.startPos
  && z.maxWaypointRelativePos >= c.endPos && z.constraints && z.constraints.maxVelocity <= 2);

// [{ level: 'ok'|'warn'|'error', kind, side, text, startPos, endPos, fix?: 'slow' }]
export function zoneWarnings(path, field, { robotHeightCm } = {}) {
  const out = [];
  const markers = path.eventMarkers || [];
  for (const c of pathCrossings(path, field)) {
    const base = { kind: c.kind, side: c.side, startPos: c.startPos, endPos: c.endPos };
    const where = `${c.kind === 'bump' ? 'BUMP' : 'TRENCH'} (${c.side} side, at ${c.startPos.toFixed(2)}–${c.endPos.toFixed(2)})`;
    if (c.kind === 'trench') {
      if (!(robotHeightCm > 0)) out.push({ ...base, level: 'warn', text: `${where}: the opening is ${TRENCH_CLEARANCE_CM} cm (22.25 in) tall. Make sure the robot, with hood/turret and anything raised, is lower than that here. Set the robot height to check.` });
      else if (robotHeightCm > TRENCH_CLEARANCE_CM) out.push({ ...base, level: 'error', text: `${where}: the robot is ${robotHeightCm} cm tall and won't fit under the TRENCH (${TRENCH_CLEARANCE_CM} cm). Lower it first or go over a BUMP.` });
      else out.push({ ...base, level: 'ok', text: `${where}: robot fits (${robotHeightCm} cm < ${TRENCH_CLEARANCE_CM} cm).` });
      if (c.angleDeg > 25) out.push({ ...base, level: 'warn', text: `${where}: drive in straight, the opening is only 1.28 m wide (now ${c.angleDeg.toFixed(0)}° off).` });
    } else {
      if (c.angleDeg > 20) out.push({ ...base, level: 'warn', text: `${where}: cross straight along the field, not diagonally (now ${c.angleDeg.toFixed(0)}° off). One side climbs first and the robot twists and slides.` });
      if (c.turnDeg > 20) out.push({ ...base, level: 'warn', text: `${where}: the robot turns ${c.turnDeg.toFixed(0)}° on the BUMP. Turn before or after it; wheels slip on the ramps.` });
      const active = markers.filter((m) => (m.endWaypointRelativePos ?? m.waypointRelativePos) >= c.startPos && m.waypointRelativePos <= c.endPos).map((m) => m.name);
      if (active.length) out.push({ ...base, level: 'warn', text: `${where}: ${[...new Set(active)].join(', ')} runs on the BUMP. Shooting while tilted misses and the pose drifts; move it before or after.` });
      if (!covered(path, c) && path.globalConstraints.maxVelocity > 2) out.push({ ...base, level: 'warn', fix: 'slow', text: `${where}: ${BUMP_HEIGHT_CM} cm tall with 15° ramps. Slow down to ${BUMP_SLOW_MPS} m/s over it so the robot doesn't jump and lose its pose.` });
    }
  }
  return out;
}
