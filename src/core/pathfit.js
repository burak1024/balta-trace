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

export function recordingToPath(rec, { eps = 0.15, constraints = {} } = {}) {
  const raw = (rec && rec.samples) || [];
  // drop samples where the robot barely moved; remember old index -> new index for events
  const pts = [], map = [];
  for (const s of raw) {
    if (!pts.length || dist(pts[pts.length - 1], s) >= 0.01) pts.push(s);
    map.push(pts.length - 1);
  }
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  if (pts.length < 2 || total < 0.1) throw new Error('Recording too short');

  const kept = simplify(pts, eps);
  const anchors = kept.map((i) => ({ x: r4(pts[i].x), y: r4(pts[i].y) }));
  const n = anchors.length;
  const waypoints = anchors.map((P, j) => {
    const prev = anchors[j - 1], next = anchors[j + 1];
    const a = prev || P, b = next || P;
    let tx = b.x - a.x, ty = b.y - a.y;
    const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const ctl = (other, sign) => {
      const k = dist(P, other) / 3;
      return { x: r4(P.x + sign * tx * k), y: r4(P.y + sign * ty * k) };
    };
    return { anchor: P, prevControl: prev ? ctl(prev, -1) : null, nextControl: next ? ctl(next, 1) : null, isLocked: false, linkedName: null };
  });

  // rotation targets: whenever heading drifts >15° from the last target (not right at the ends)
  const rotationTargets = [];
  let lastHeading = pts[0].rotDeg;
  for (let i = 1; i < pts.length; i++) {
    if (angDiff(lastHeading, pts[i].rotDeg) > 15) {
      const pos = relPos(i, kept);
      if (pos > 0.05 && pos < n - 1 - 0.05) rotationTargets.push({ waypointRelativePos: pos, rotationDegrees: r1(pts[i].rotDeg) });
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

  return {
    version: '2025.0',
    waypoints,
    rotationTargets,
    constraintZones: [],
    pointTowardsZones: [],
    eventMarkers,
    globalConstraints: { ...DEFAULT_CONSTRAINTS, ...constraints },
    goalEndState: { velocity: 0, rotation: r1(pts[pts.length - 1].rotDeg) },
    reversed: false,
    folder: null,
    idealStartingState: { velocity: 0, rotation: r1(pts[0].rotDeg) },
    useDefaultConstraints: false,
  };
}
