// The robot's size: typed in the project (Project → Robot), else PathPlanner's settings.json, else 90 x 90 cm.
const LIMITS = { width: [30, 200], length: [30, 200], height: [10, 250] };

const ok = (v, [lo, hi]) => Number.isFinite(+v) && +v >= lo && +v <= hi && v !== '' && v !== null;

// Problem with a typed value, or null when it's fine (empty means "not set").
export function checkSize(kind, v) {
  if (v === '' || v === null || v === undefined) return null;
  const [lo, hi] = LIMITS[kind];
  return ok(v, LIMITS[kind]) ? null : `${kind[0].toUpperCase()}${kind.slice(1)} must be between ${lo} and ${hi} cm`;
}

export function robotSize(proj, pp) {
  const p = proj || {}, s = pp || {};
  const fromPp = (m) => (ok(+m * 100, LIMITS.width) ? Math.round(+m * 1000) / 10 : null);
  const pick = (typed, kind, ppVal) => (ok(typed, LIMITS[kind]) ? { v: +typed, src: 'project' } : ppVal != null ? { v: ppVal, src: 'pathplanner' } : { v: 90, src: 'default' });
  const w = pick(p.robotWidthCm, 'width', fromPp(s.robotWidth)), l = pick(p.robotLengthCm, 'length', fromPp(s.robotLength));
  const source = [w.src, l.src].includes('project') ? 'project' : [w.src, l.src].includes('pathplanner') ? 'pathplanner' : 'default';
  return {
    widthCm: w.v, lengthCm: l.v,
    heightCm: ok(p.robotHeightCm, LIMITS.height) ? +p.robotHeightCm : null,
    half: Math.max(w.v, l.v) / 200,
    source,
  };
}

// PathPlanner settings with only robotWidth / robotLength changed (meters).
export function withPpSize(settings, { widthCm, lengthCm }) {
  return { ...settings, robotWidth: Math.round(widthCm * 10) / 1000, robotLength: Math.round(lengthCm * 10) / 1000 };
}
