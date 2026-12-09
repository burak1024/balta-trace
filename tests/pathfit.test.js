import { describe, it, expect } from 'vitest';
import { simplify, recordingToPath } from '../src/core/pathfit.js';

const line = (n, len = 4.9) => Array.from({ length: n }, (_, i) => ({ t: i * 20, x: 1 + (len * i) / (n - 1), y: 2, rotDeg: 0 }));
const L = () => [
  ...Array.from({ length: 25 }, (_, i) => ({ t: i * 20, x: 1 + i * 0.125, y: 1, rotDeg: 0 })),
  ...Array.from({ length: 25 }, (_, i) => ({ t: 500 + i * 20, x: 4, y: 1 + (i + 1) * 0.125, rotDeg: 90 })),
];

describe('simplify', () => {
  it('straight line keeps endpoints only', () => {
    expect(simplify(line(50), 0.15)).toEqual([0, 49]);
  });
  it('L keeps the corner', () => {
    const idx = simplify(L(), 0.15);
    expect(idx).toHaveLength(3);
    expect(idx[0]).toBe(0); expect(idx[2]).toBe(49);
    expect(idx[1]).toBe(24);
  });
});

describe('recordingToPath', () => {
  it('straight line → 2 waypoints with correct null controls', () => {
    const p = recordingToPath({ samples: line(50), events: [] });
    expect(p.waypoints).toHaveLength(2);
    expect(p.waypoints[0].prevControl).toBeNull();
    expect(p.waypoints[1].nextControl).toBeNull();
    expect(p.waypoints[0].anchor).toEqual({ x: 1, y: 2 });
    expect(p.waypoints[0].nextControl.y).toBeCloseTo(2, 9);
    expect(p.waypoints[0].nextControl.x).toBeGreaterThan(1);
  });
  it('L → 3 waypoints, corner at index 1, rotation target there', () => {
    const p = recordingToPath({ samples: L(), events: [] });
    expect(p.waypoints).toHaveLength(3);
    expect(p.waypoints[1].anchor).toEqual({ x: 4, y: 1 });
    expect(p.idealStartingState.rotation).toBe(0);
    expect(p.goalEndState.rotation).toBe(90);
    expect(p.rotationTargets.length).toBeGreaterThanOrEqual(1);
  });
  it('event at middle of straight line has waypointRelativePos ≈ 0.5', () => {
    const p = recordingToPath({ samples: line(51), events: [{ t: 500, name: 'intake', sampleIndex: 25 }] });
    expect(p.eventMarkers).toHaveLength(1);
    expect(p.eventMarkers[0]).toEqual({ name: 'intake', waypointRelativePos: 0.5, endWaypointRelativePos: null, command: { type: 'named', data: { name: 'intake' } } });
  });
  it('tooShortRecording throws', () => {
    expect(() => recordingToPath({ samples: [{ t: 0, x: 1, y: 1, rotDeg: 0 }], events: [] })).toThrow('Recording too short');
    expect(() => recordingToPath({ samples: line(10, 0.05), events: [] })).toThrow('Recording too short');
  });
  it('has PathPlanner 2025 shape and default constraints', () => {
    const p = recordingToPath({ samples: line(20), events: [] });
    expect(p.version).toBe('2025.0');
    for (const k of ['waypoints', 'rotationTargets', 'constraintZones', 'pointTowardsZones', 'eventMarkers', 'globalConstraints', 'goalEndState', 'reversed', 'folder', 'idealStartingState', 'useDefaultConstraints']) {
      expect(p).toHaveProperty(k);
    }
    expect(p.globalConstraints).toEqual({ maxVelocity: 3.0, maxAcceleration: 3.0, maxAngularVelocity: 540, maxAngularAcceleration: 720, nominalVoltage: 12.0, unlimited: false });
    expect(p.goalEndState.velocity).toBe(0);
    expect(p.waypoints.every((w) => w.isLocked === false && w.linkedName === null)).toBe(true);
  });
  it('drops duplicate stationary samples (robot sat still)', () => {
    const s = [...Array(30).fill(0).map((_, i) => ({ t: i, x: 1, y: 1, rotDeg: 0 })), ...line(20).map((p) => ({ ...p, y: 1 }))];
    const p = recordingToPath({ samples: s, events: [] });
    expect(p.waypoints.length).toBeGreaterThanOrEqual(2);
    expect(Number.isFinite(p.waypoints[0].nextControl.x)).toBe(true);
  });
});

describe('zone markers', () => {
  it('event with endSampleIndex becomes a zoned marker', () => {
    const p = recordingToPath({ samples: line(51), events: [{ t: 0, name: 'shoot', sampleIndex: 10, endT: 1, endSampleIndex: 40 }] });
    expect(p.eventMarkers[0]).toEqual({ name: 'shoot', waypointRelativePos: 0.2, endWaypointRelativePos: 0.8, command: { type: 'named', data: { name: 'shoot' } } });
  });
  it('zero-length zone collapses to a point marker', () => {
    const p = recordingToPath({ samples: line(51), events: [{ t: 0, name: 'shoot', sampleIndex: 10, endT: 0, endSampleIndex: 10 }] });
    expect(p.eventMarkers[0].endWaypointRelativePos).toBeNull();
  });
});
