import { describe, it, expect } from 'vitest';
import { SIM_START, resolveSpawn, spawnMessage } from '../src/core/spawn.js';
import { stepPose } from '../src/core/sticks.js';

const path = { waypoints: [{ anchor: { x: 2.5, y: 6.1 } }, { anchor: { x: 8, y: 4 } }], idealStartingState: { velocity: 0, rotation: 173.8 } };

describe('spawn point', () => {
  it('defaults to where the WPILib/CTRE simulation starts: origin, facing 0°', () => {
    expect(SIM_START).toEqual({ x: 0, y: 0, rotDeg: 0 });
    expect(resolveSpawn(undefined, null)).toEqual(SIM_START);
    expect(resolveSpawn({ mode: 'sim' }, path)).toEqual(SIM_START);
  });
  it('can start at the first waypoint of the path, facing its start rotation', () => {
    expect(resolveSpawn({ mode: 'path' }, path)).toEqual({ x: 2.5, y: 6.1, rotDeg: 173.8 });
  });
  it('falls back to the simulation start when there is no path to start from', () => {
    expect(resolveSpawn({ mode: 'path' }, null)).toEqual(SIM_START);
  });
  it('uses a custom point, and ignores a broken one', () => {
    expect(resolveSpawn({ mode: 'custom', x: 1.2, y: 3.4, rotDeg: 90 }, path)).toEqual({ x: 1.2, y: 3.4, rotDeg: 90 });
    expect(resolveSpawn({ mode: 'custom', x: 'a', y: 3 }, path)).toEqual(SIM_START);
  });
  it('builds the practice-robot message with heading in radians and the field size', () => {
    const m = spawnMessage({ x: 1, y: 2, rotDeg: 180 }, { w: 17.548, h: 8.052 });
    expect(m.x).toBe(1); expect(m.y).toBe(2); expect(m.heading).toBeCloseTo(Math.PI, 9);
    expect(m.field).toEqual({ w: 17.548, h: 8.052 });
  });
});

describe('driving from a spawn on the field edge', () => {
  it('does not jump a robot that starts at the origin, but stops it going further out', () => {
    const still = stepPose({ x: 0, y: 0, heading: 0 }, { vx: 0, vy: 0, omega: 0 }, 0.02);
    expect([still.x, still.y]).toEqual([0, 0]);
    const out = stepPose({ x: 0, y: 0, heading: 0 }, { vx: -2, vy: -2, omega: 0 }, 0.5);
    expect([out.x, out.y]).toEqual([0, 0]);
    const inward = stepPose({ x: 0, y: 0, heading: 0 }, { vx: 2, vy: 1, omega: 0 }, 0.5);
    expect([inward.x, inward.y]).toEqual([1, 0.5]);
  });
  it('uses the chosen field size as the outer limit', () => {
    const p = stepPose({ x: 17, y: 4, heading: 0 }, { vx: 4, vy: 0, omega: 0 }, 1, { w: 17.548, h: 8.052, margin: 0.45 });
    expect(p.x).toBeCloseTo(17.548 - 0.45, 9);
  });
});
