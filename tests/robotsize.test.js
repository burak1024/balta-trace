import { describe, it, expect } from 'vitest';
import { robotSize, checkSize, withPpSize } from '../src/core/robotsize.js';

describe('robot size', () => {
  it('uses the sizes typed in the project first', () => {
    const s = robotSize({ robotWidthCm: 80, robotLengthCm: 96, robotHeightCm: 50 }, { robotWidth: 0.9, robotLength: 0.9 });
    expect(s).toMatchObject({ widthCm: 80, lengthCm: 96, heightCm: 50, source: 'project' });
    expect(s.half).toBeCloseTo(0.48, 9); // the longer side, so a turned robot still fits the checks
  });
  it('falls back to PathPlanner settings.json, then to 90 x 90 cm', () => {
    expect(robotSize({}, { robotWidth: 0.85, robotLength: 0.95 })).toMatchObject({ widthCm: 85, lengthCm: 95, source: 'pathplanner' });
    expect(robotSize(null, null)).toMatchObject({ widthCm: 90, lengthCm: 90, heightCm: null, source: 'default', half: 0.45 });
    expect(robotSize({ robotWidthCm: 80 }, { robotWidth: 0.9, robotLength: 0.9 })).toMatchObject({ widthCm: 80, lengthCm: 90 });
  });
  it('ignores nonsense', () => {
    expect(robotSize({ robotWidthCm: 5, robotLengthCm: 'x' }, null)).toMatchObject({ widthCm: 90, lengthCm: 90, source: 'default' });
  });
  it('says what is wrong with a typed value', () => {
    expect(checkSize('width', 90)).toBe(null);
    expect(checkSize('width', 10)).toMatch(/between/);
    expect(checkSize('height', 300)).toMatch(/between/);
    expect(checkSize('height', '')).toBe(null); // empty = not set
  });
  it('writes only the size into PathPlanner settings, in meters', () => {
    const before = { robotWidth: 0.9, robotLength: 0.9, robotMass: 74.043, holonomicMode: true };
    const after = withPpSize(before, { widthCm: 82.5, lengthCm: 96 });
    expect(after).toEqual({ robotWidth: 0.825, robotLength: 0.96, robotMass: 74.043, holonomicMode: true });
    expect(before.robotWidth).toBe(0.9);
  });
});
