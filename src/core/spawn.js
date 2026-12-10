// Where the practice robot starts. 'sim' matches a fresh WPILib/CTRE swerve simulation,
// whose odometry starts at the field origin facing 0°.
export const SIM_START = Object.freeze({ x: 0, y: 0, rotDeg: 0 });
export const SPAWN_MODES = [['sim', 'Simulation start (0, 0, 0°)'], ['path', 'Start of the path'], ['custom', 'Custom point']];

const num = (v) => typeof v === 'number' && Number.isFinite(v);

export function resolveSpawn(spawn, path) {
  const mode = (spawn && spawn.mode) || 'sim';
  if (mode === 'path') {
    const a = path && path.waypoints && path.waypoints[0] && path.waypoints[0].anchor;
    if (!a || !num(a.x) || !num(a.y)) return { ...SIM_START };
    const r = path.idealStartingState && path.idealStartingState.rotation;
    return { x: a.x, y: a.y, rotDeg: num(r) ? r : 0 };
  }
  if (mode === 'custom' && num(spawn.x) && num(spawn.y)) return { x: spawn.x, y: spawn.y, rotDeg: num(spawn.rotDeg) ? spawn.rotDeg : 0 };
  return { ...SIM_START };
}

export function spawnMessage(p, field) {
  return { x: p.x, y: p.y, heading: (p.rotDeg * Math.PI) / 180, field: { w: field.w, h: field.h } };
}
