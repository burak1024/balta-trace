// Swerve drive sticks: a whole stick drives (X+Y), one axis rotates.
// Gamepad API standard axes: 0 LeftX, 1 LeftY, 2 RightX, 3 RightY.
export const AXIS_NAMES = ['LeftX', 'LeftY', 'RightX', 'RightY'];
export const STANDARD_STICKS = { drive: { pad: 0, stick: 'Left' }, rotate: { pad: 0, axis: 'RightX' } };

export const stickOfAxis = (i) => (i < 2 ? 'Left' : 'Right');

// Which axis moved furthest from its resting value (past threshold)? -1 if none.
export function detectMove(base, now, threshold = 0.5) {
  let best = -1, bestD = threshold;
  for (let i = 0; i < Math.min(4, now.length); i++) {
    const d = Math.abs((now[i] || 0) - (base[i] || 0));
    if (d > bestD) { best = i; bestD = d; }
  }
  return best;
}

export const sticksComplete = (s) => !!(s && s.drive && s.drive.stick && s.rotate && s.rotate.axis);

export function sticksProblem(s) {
  if (!sticksComplete(s)) return 'Both the drive stick and the rotate stick are required';
  if (s.drive.pad === s.rotate.pad && s.rotate.axis.startsWith(s.drive.stick)) return 'Rotate uses the same stick as driving — pick the other stick';
  return null;
}

export function describeSticks(s, padName = (p) => `pad ${p}`) {
  if (!sticksComplete(s)) return 'not set';
  return `drive: ${s.drive.stick} stick (${padName(s.drive.pad)}) · rotate: ${s.rotate.axis} (${padName(s.rotate.pad)})`;
}

// Field-centric swerve command from gamepad axes (arrays per pad, Gamepad API order).
// Stick forward (negative Y) = +x on the field, left = +y, stick right = clockwise (negative omega).
export function driveCommand(padsAxes, s, { maxSpeed = 4, maxRot = 3, deadband = 0.1 } = {}) {
  const stop = { vx: 0, vy: 0, omega: 0 };
  if (!sticksComplete(s)) return stop;
  const db = (v) => (Math.abs(v || 0) < deadband ? 0 : v);
  const d = padsAxes[s.drive.pad], r = padsAxes[s.rotate.pad];
  if (!d || !r) return stop;
  const off = s.drive.stick === 'Left' ? 0 : 2;
  const vx = -db(d[off + 1]) * maxSpeed, vy = -db(d[off]) * maxSpeed;
  const omega = -db(r[AXIS_NAMES.indexOf(s.rotate.axis)]) * maxRot;
  return { vx: vx + 0, vy: vy + 0, omega: omega + 0 };
}

const FIELD = { w: 16.541, h: 8.069, margin: 0.45 };
// Keeps the robot inside the field (minus a margin). A robot that already sits outside that,
// e.g. spawned at the origin like the WPILib sim, is left where it is and just can't go further out.
export function stepPose(p, c, dt, field = FIELD) {
  const m = field.margin ?? FIELD.margin;
  const keep = (v, nv, lo, hi) => Math.min(Math.max(hi, v), Math.max(Math.min(lo, v), nv));
  return {
    x: keep(p.x, p.x + c.vx * dt, m, field.w - m),
    y: keep(p.y, p.y + c.vy * dt, m, field.h - m),
    heading: p.heading + c.omega * dt,
  };
}
