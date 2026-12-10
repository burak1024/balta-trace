// Talking to the robot's BaltaTraceBridge (robot code) or the practice robot over NetworkTables,
// and red/blue alliance handling.
//
// PathPlanner paths are always stored from the BLUE side; on red, PathPlannerLib flips them.
// For 2026 PathPlannerLib flips by rotation (FlippingUtil.symmetryType = kRotational):
//   x -> fieldLength - x,  y -> fieldWidth - y,  heading -> heading + 180 deg.

export const BRIDGE = { target: '/BaltaTrace/Target', request: '/BaltaTrace/Request', status: '/BaltaTrace/Status' };
export const ALLIANCE_TOPIC = '/FMSInfo/IsRedAlliance';
export const ALLIANCES = [['auto', 'Auto (from robot)'], ['blue', 'Blue'], ['red', 'Red']];

const wrapDeg = (d) => { let a = ((d + 180) % 360 + 360) % 360 - 180; if (a === -180) a = 180; return a; };

export function flipPose(p, field) {
  return { ...p, x: field.w - p.x, y: field.h - p.y, rotDeg: wrapDeg((p.rotDeg || 0) + 180) };
}

export function flipRecording(rec, field) {
  return { ...rec, samples: rec.samples.map((s) => flipPose(s, field)), events: rec.events };
}

// choice: 'auto' | 'blue' | 'red'; robotIsRed: the robot's /FMSInfo/IsRedAlliance (undefined if unknown)
export function effectiveAlliance(choice, robotIsRed) {
  if (choice === 'red' || choice === 'blue') return choice;
  return robotIsRed === true ? 'red' : 'blue';
}

export const requestText = (seq, action) => `${seq} ${action}`;
