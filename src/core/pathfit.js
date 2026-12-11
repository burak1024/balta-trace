import { pointOnPath } from './bezier.js';
// Turn a driven recording into a PathPlanner 2025 path: dedupe -> RDP simplify -> Bézier waypoints,
// with rotation targets from the recorded heading and event markers from button presses.
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const r1 = (v) => Math.round(v * 10) / 10; // rotations: 0.1 degree is plenty
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const angDiff = (a, b) => { let d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return Math.abs(d); };

function perpDist(p, a, b) {
  const L = dist(a, b);
  if (L === 0) return dist(p, a);
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L;
}

// Ramer–Douglas–Peucker; returns kept indices (always first and last).
export function simplify(points, eps) {
  if (points.length < 2) return points.map((_, i) => i);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let maxD = -1, idx = -1;
    for (let i = s + 1; i < e; i++) { const d = perpDist(points[i], points[s], points[e]); if (d > maxD) { maxD = d; idx = i; } }
    if (maxD > eps) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  const out = [];
  keep.forEach((k, i) => k && out.push(i));
  return out;
}

export const DEFAULT_CONSTRAINTS = { maxVelocity: 3.0, maxAcceleration: 3.0, maxAngularVelocity: 540, maxAngularAcceleration: 720, nominalVoltage: 12.0, unlimited: false };

// Fractional waypoint position for a (deduped) sample index, given kept indices.
function relPos(i, kept) {
  for (let j = 0; j < kept.length - 1; j++) {
    if (i < kept[j + 1]) return r4(j + Math.max(0, i - kept[j]) / (kept[j + 1] - kept[j]));
  }
  return kept.length - 1;
}

const wrapDeg = (d) => { let v = ((d + 180) % 360 + 360) % 360 - 180; if (v === -180) v = 180; return v; };

// Move a point out of every wall (and off the field edge) by the robot's half size plus a little room.
// Walls closer together than the robot is wide count as one block (the robot can't pass between them).
function mergeTight(obstacles, R) {
  const out = obstacles.filter((o) => o.kind !== 'trench-wall').map((o) => ({ ...o }));
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < out.length && !changed; i++) for (let j = i + 1; j < out.length && !changed; j++) {
      const a = out[i], b = out[j];
      const gx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1), gy = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
      if (gx < 2 * R && gy < 2 * R) { out[i] = { kind: 'merged', x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }; out.splice(j, 1); changed = true; }
    }
  }
  return [...out, ...obstacles.filter((o) => o.kind === 'trench-wall')];
}

function pushOut(p, { field, obstacles: obs0, r }, room = 0.04, funnel = 0.6) {
  const R = r + room, q = { ...p }, obstacles = mergeTight(obs0, R);
  for (let k = 0; k < 4; k++) {
    q.x = Math.min(Math.max(q.x, R), field.w - R); q.y = Math.min(Math.max(q.y, R), field.h - R);
    let moved = false;
    for (const o0 of obstacles) {
      // TRENCH walls are lane sides: line up with the lane a little before it (like the route planner),
      // and move sideways out of them, never back along the lane
      const lane = o0.kind === 'trench-wall', o = lane ? { ...o0, x0: o0.x0 - funnel, x1: o0.x1 + funnel } : o0;
      if (!(q.x > o.x0 - R && q.x < o.x1 + R && q.y > o.y0 - R && q.y < o.y1 + R)) continue;
      const fits = ([dx, dy]) => q.x + dx >= R && q.x + dx <= field.w - R && q.y + dy >= R && q.y + dy <= field.h - R;
      const side = [[0, o.y0 - R - q.y], [0, o.y1 + R - q.y]].filter(fits);
      const opts = (lane && side.length ? side : [[o.x0 - R - q.x, 0], [o.x1 + R - q.x, 0], ...side].filter(fits))
        .sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
      if (opts.length) { q.x += opts[0][0]; q.y += opts[0][1]; moved = true; }
    }
    if (!moved) break;
  }
  return q;
}

// True when the robot is clear standing straight here but its corners would hit a wall at its heading.
function needsStraight(p, { field, obstacles, r }) {
  const h = (p.rotDeg * Math.PI) / 180, e = r * (Math.abs(Math.cos(h)) + Math.abs(Math.sin(h)));
  const bad = (rr) => p.x < rr || p.y < rr || p.x > field.w - rr || p.y > field.h - rr
    || obstacles.some((o) => p.x > o.x0 - rr && p.x < o.x1 + rr && p.y > o.y0 - rr && p.y < o.y1 + rr);
  return e > r + 1e-6 && bad(e + 0.02) && !bad(r);
}

// The corner of a wall (with room for the robot) to go through when the straight line a→b cuts through it.
function cornerBetween(a, b, { field, obstacles, r }, room = 0.04) {
  const R = r + room;
  for (const o of mergeTight(obstacles, R)) {
    let inside = false;
    for (let k = 1; k < 8 && !inside; k++) { const t = k / 8, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; inside = x > o.x0 - R + 1e-6 && x < o.x1 + R - 1e-6 && y > o.y0 - R + 1e-6 && y < o.y1 + R - 1e-6; }
    if (!inside) continue;
    const corners = [[o.x0 - R, o.y0 - R], [o.x0 - R, o.y1 + R], [o.x1 + R, o.y0 - R], [o.x1 + R, o.y1 + R]]
      .filter(([x, y]) => x >= R && x <= field.w - R && y >= R && y <= field.h - R)
      .sort((p, q) => (dist(a, { x: p[0], y: p[1] }) + dist({ x: p[0], y: p[1] }, b)) - (dist(a, { x: q[0], y: q[1] }) + dist({ x: q[0], y: q[1] }, b)));
    if (corners.length) return { ...a, t: (a.t + b.t) / 2, x: corners[0][0], y: corners[0][1], rotDeg: a.rotDeg };
  }
  return null;
}

// clear: { field, obstacles, r, hits(path) } keeps the path off walls: recorded points are moved out of
// walls first, then segments that still bulge into a wall get more waypoints or straighter handles.
export function recordingToPath(rec, { eps = 0.15, constraints = {}, clear = null } = {}) {
  const raw = (rec && rec.samples) || [];
  // drop samples where the robot barely moved; remember old index -> new index for events
  // with clear: move recorded points out of walls, and where two points in a row went around a wall's
  // corner, add the corner between them so the line doesn't cut through it
  let src = raw, idx = raw.map((_, i) => i);
  if (clear) {
    const pushed = raw.map((s0) => ({ ...s0, ...pushOut(s0, clear) }));
    src = []; idx = [];
    pushed.forEach((s, i) => { idx.push(src.length); src.push(s); if (i + 1 < pushed.length) { const c = cornerBetween(s, pushed[i + 1], clear); if (c) src.push(c); } });
  }
  const pts = [], srcMap = [];
  for (const s of src) {
    if (!pts.length || dist(pts[pts.length - 1], s) >= 0.01) pts.push(s);
    srcMap.push(pts.length - 1);
  }
  const map = idx.map((k) => srcMap[k]);
  // where the turned robot's corners would hit a wall, keep it straight (nearest 0/90/180/270°)
  const straight = pts.map((p) => (clear ? needsStraight(p, clear) : false));
  if (clear) pts.forEach((p, i) => { if (straight[i]) pts[i] = { ...p, rotDeg: Math.round(p.rotDeg / 90) * 90 }; });
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  if (pts.length < 2 || total < 0.1) throw new Error('Recording too short');

  let kept = simplify(pts, eps);
  const tight = new Set(); // segments whose handles are pulled in
  const build = () => {
    const anchors = kept.map((i) => ({ x: r4(pts[i].x), y: r4(pts[i].y) }));
    return anchors.map((P, j) => {
      const prev = anchors[j - 1], next = anchors[j + 1];
      const a = prev || P, b = next || P;
      let tx = b.x - a.x, ty = b.y - a.y;
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const ctl = (other, sign, seg) => {
        const k = dist(P, other) / (tight.has(seg) ? 12 : 3);
        return { x: r4(P.x + sign * tx * k), y: r4(P.y + sign * ty * k) };
      };
      return { anchor: P, prevControl: prev ? ctl(prev, -1, j - 1) : null, nextControl: next ? ctl(next, 1, j) : null, isLocked: false, linkedName: null };
    });
  };
  let waypoints = build();
  if (clear && clear.hits) {
    for (let iter = 0; iter < 60; iter++) {
      const hits = clear.hits({ waypoints });
      if (!hits.length) break;
      const add = new Set(); let newTight = false;
      for (const h of hits) {
        for (let j = Math.floor(h.startPos); j <= Math.min(Math.floor(h.endPos), kept.length - 2); j++) {
          const a = kept[j], b = kept[j + 1];
          if (b - a > 1) {
            let best = -1, bi = -1; // the recorded point farthest from the straight line
            for (let i = a + 1; i < b; i++) { const d = perpDist(pts[i], pts[a], pts[b]); if (d > best) { best = d; bi = i; } }
            add.add(best > 0.005 ? bi : Math.floor((a + b) / 2));
          } else if (!tight.has(j)) { tight.add(j); newTight = true; }
        }
      }
      if (!add.size && !newTight) break; // nothing more to try
      if (add.size) { kept = [...new Set([...kept, ...add])].sort((x, y) => x - y); tight.clear(); }
      waypoints = build();
    }
  }
  const n = kept.length;

  // rotation targets: whenever heading drifts >15° from the last target (not right at the ends)
  const rotationTargets = [];
  let lastHeading = pts[0].rotDeg;
  for (let i = 1; i < pts.length; i++) {
    // pin the heading where a straight stretch starts and ends, so the robot turns only where there's room
    const edge = straight[i] !== straight[i - 1] ? (straight[i] ? i : i - 1) : -1;
    if (edge >= 0) {
      const pos = relPos(edge, kept);
      if (pos > 0.05 && pos < n - 1 - 0.05 && !rotationTargets.some((t) => Math.abs(t.waypointRelativePos - pos) < 1e-3)) rotationTargets.push({ waypointRelativePos: pos, rotationDegrees: r1(wrapDeg(pts[edge].rotDeg)) });
      lastHeading = pts[edge].rotDeg;
      if (edge === i) continue;
    }
    if (angDiff(lastHeading, pts[i].rotDeg) > 15) {
      const pos = relPos(i, kept);
      if (pos > 0.05 && pos < n - 1 - 0.05) rotationTargets.push({ waypointRelativePos: pos, rotationDegrees: r1(wrapDeg(pts[i].rotDeg)) });
      lastHeading = pts[i].rotDeg;
    }
  }

  const posOf = (sampleIndex) => relPos(map[Math.min(sampleIndex, map.length - 1)] ?? 0, kept);
  const eventMarkers = ((rec && rec.events) || []).map((e) => {
    const start = posOf(e.sampleIndex);
    const end = e.endSampleIndex != null ? posOf(e.endSampleIndex) : null;
    return {
      name: e.name,
      waypointRelativePos: start,
      endWaypointRelativePos: end != null && end > start ? end : null, // zone (whileTrue/toggle) or point
      command: { type: 'named', data: { name: e.name } },
    };
  });

  rotationTargets.sort((a, b) => a.waypointRelativePos - b.waypointRelativePos);
  // turning between rotation targets can still swing a corner into a wall: hold the robot straight
  // across each spot that does, and check again
  if (clear && clear.turnHits) {
    const probe = () => ({ waypoints, rotationTargets, idealStartingState: { rotation: r1(wrapDeg(pts[0].rotDeg)) }, goalEndState: { rotation: r1(wrapDeg(pts[pts.length - 1].rotDeg)) } });
    const holds = []; // stretches held straight: { lo, hi, H }; neighbours merge so they keep one angle
    for (let iter = 0; iter < 40; iter++) {
      const th = clear.turnHits(probe());
      if (!th.length) break;
      const h = headingAt(probe());
      for (const x of th) {
        let lo = Math.max(0.01, x.startPos - 0.05), hi = Math.min(n - 1 - 0.01, x.endPos + 0.05);
        let H = r1(wrapDeg(Math.round(h((x.startPos + x.endPos) / 2) / 90) * 90));
        for (let k = holds.length - 1; k >= 0; k--) {
          const o = holds[k];
          if (o.hi < lo - 0.15 || o.lo > hi + 0.15) continue;
          lo = Math.min(lo, o.lo); hi = Math.max(hi, o.hi); H = o.H; holds.splice(k, 1);
        }
        holds.push({ lo, hi, H });
        for (let k = rotationTargets.length - 1; k >= 0; k--) if (rotationTargets[k].waypointRelativePos >= lo - 1e-9 && rotationTargets[k].waypointRelativePos <= hi + 1e-9) rotationTargets.splice(k, 1);
        rotationTargets.push({ waypointRelativePos: r4(lo), rotationDegrees: H }, { waypointRelativePos: r4(hi), rotationDegrees: H });
      }
      rotationTargets.sort((a, b) => a.waypointRelativePos - b.waypointRelativePos);
    }
  }
  return {
    version: '2025.0',
    waypoints,
    rotationTargets,
    constraintZones: [],
    pointTowardsZones: [],
    eventMarkers,
    globalConstraints: { ...DEFAULT_CONSTRAINTS, ...constraints },
    goalEndState: { velocity: 0, rotation: r1(wrapDeg(pts[pts.length - 1].rotDeg)) },
    reversed: false,
    folder: null,
    idealStartingState: { velocity: 0, rotation: r1(wrapDeg(pts[0].rotDeg)) },
    useDefaultConstraints: false,
  };
}

// The robot's heading (degrees) at a path position, the way PathPlannerLib turns: between rotation
// targets (and the start and end rotations), the short way round.
export function headingAt(path) {
  const last = path.waypoints.length - 1;
  const rots = [{ pos: 0, deg: (path.idealStartingState && path.idealStartingState.rotation) || 0 },
    ...(path.rotationTargets || []).map((r) => ({ pos: r.waypointRelativePos, deg: r.rotationDegrees })),
    { pos: last, deg: (path.goalEndState && path.goalEndState.rotation) || 0 }].sort((a, b) => a.pos - b.pos);
  const heading = (pos) => {
    let i = 0; while (i < rots.length - 2 && pos > rots[i + 1].pos) i++;
    const a = rots[i], b = rots[i + 1], t = b.pos > a.pos ? Math.min(1, Math.max(0, (pos - a.pos) / (b.pos - a.pos))) : 1;
    let d = ((b.deg - a.deg) % 360 + 540) % 360 - 180; // the short way round, like PathPlannerLib
    return a.deg + d * t;
  };
  return heading;
}

// Turn a saved path back into a dense "recording" (positions, headings, events) so it can be fitted again.
export function pathToRecording(path, per = 40) {
  const last = path.waypoints.length - 1, heading = headingAt(path);
  const samples = [];
  for (let k = 0; k <= last * per; k++) { const pos = k / per, p = pointOnPath(path, pos); samples.push({ t: k * 0.02, x: p.x, y: p.y, rotDeg: heading(pos) }); }
  const idx = (pos) => Math.max(0, Math.min(samples.length - 1, Math.round(pos * per)));
  const events = (path.eventMarkers || []).map((m) => ({ name: m.name, sampleIndex: idx(m.waypointRelativePos), endSampleIndex: m.endWaypointRelativePos != null ? idx(m.endWaypointRelativePos) : null }));
  return { samples, events };
}

// Fit a saved path again so it keeps off the walls (clear: see recordingToPath). Events, slow zones,
// point-toward zones and every other setting are kept; their positions move to the new waypoints.
export function refitPath(path, clear, eps = 0.15) {
  const neu = recordingToPath(pathToRecording(path), { eps, clear, constraints: path.globalConstraints });
  const last = neu.waypoints.length - 1;
  const near = (pos) => { // the new position closest to where the old path was at pos
    const p = pointOnPath(path, pos); let best = 0, bd = Infinity;
    for (let s = 0; s <= last + 1e-9; s += 0.01) { const q = pointOnPath(neu, Math.min(s, last)), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (d < bd) { bd = d; best = s; } }
    return r4(Math.min(best, last));
  };
  const zone = (z) => ({ ...z, minWaypointRelativePos: near(z.minWaypointRelativePos), maxWaypointRelativePos: near(z.maxWaypointRelativePos) });
  return {
    ...path,
    waypoints: neu.waypoints,
    rotationTargets: neu.rotationTargets,
    eventMarkers: (path.eventMarkers || []).map((m, i) => ({ ...m, waypointRelativePos: neu.eventMarkers[i].waypointRelativePos, endWaypointRelativePos: neu.eventMarkers[i].endWaypointRelativePos })),
    constraintZones: (path.constraintZones || []).map(zone),
    pointTowardsZones: (path.pointTowardsZones || []).map(zone),
    goalEndState: { ...path.goalEndState, rotation: neu.goalEndState.rotation },
    idealStartingState: { ...(path.idealStartingState || { velocity: 0 }), rotation: neu.idealStartingState.rotation },
  };
}
