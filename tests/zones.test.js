import { describe, it, expect } from 'vitest';
import { fieldZones, pathCrossings, zoneWarnings, slowZoneFor, TRENCH_CLEARANCE_CM } from '../src/core/zones.js';
import { getField } from '../src/core/fields.js';

const F26 = getField('2026-rebuilt');
const straight = (y, x0 = 1, x1 = 8) => ({
  waypoints: [
    { anchor: { x: x0, y }, prevControl: null, nextControl: { x: x0 + (x1 - x0) / 3, y } },
    { anchor: { x: x1, y }, prevControl: { x: x1 - (x1 - x0) / 3, y }, nextControl: null },
  ],
  rotationTargets: [], constraintZones: [], eventMarkers: [],
  globalConstraints: { maxVelocity: 3, maxAcceleration: 3, maxAngularVelocity: 540, maxAngularAcceleration: 720, nominalVoltage: 12, unlimited: false },
  idealStartingState: { velocity: 0, rotation: 0 }, goalEndState: { velocity: 0, rotation: 0 },
});

describe('2026 trench and bump zones', () => {
  it('has 4 trenches and 4 bumps on REBUILT and none on other fields', () => {
    const z = fieldZones(F26);
    expect(z.filter((r) => r.kind === 'trench')).toHaveLength(4);
    expect(z.filter((r) => r.kind === 'bump')).toHaveLength(4);
    expect(fieldZones(getField('2025-reefscape'))).toEqual([]);
  });
  it('places blue zones 4.03 m from the blue wall and red ones mirrored', () => {
    const blue = fieldZones(F26).filter((r) => r.side === 'blue');
    for (const r of blue) { expect(r.x0).toBeGreaterThan(3.9); expect(r.x1).toBeLessThan(5.3); }
    const red = fieldZones(F26).filter((r) => r.side === 'red');
    for (const r of red) { expect(r.x0).toBeGreaterThan(F26.w - 5.3); expect(r.x1).toBeLessThan(F26.w - 3.9); }
  });
});

describe('finding where a path crosses them', () => {
  it('a straight run along y = 2.5 goes over the blue bump', () => {
    const c = pathCrossings(straight(2.5), F26);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: 'bump', side: 'blue' });
    expect(c[0].angleDeg).toBeLessThan(1);
    expect(c[0].startPos).toBeGreaterThan(0.3); expect(c[0].endPos).toBeLessThan(0.7);
  });
  it('a run along y = 0.7 goes under the blue trench', () => {
    expect(pathCrossings(straight(0.7), F26).map((c) => c.kind)).toEqual(['trench']);
  });
  it('a path that stays in the alliance zone crosses nothing', () => {
    expect(pathCrossings(straight(2.5, 1, 3.5), F26)).toEqual([]);
  });
});

describe('warnings', () => {
  it('trench: unknown height asks to check, too tall is an error, short enough is fine', () => {
    const p = straight(0.7);
    expect(zoneWarnings(p, F26, {}).find((w) => w.kind === 'trench').level).toBe('warn');
    const tall = zoneWarnings(p, F26, { robotHeightCm: 70 }).find((w) => w.kind === 'trench');
    expect(tall.level).toBe('error'); expect(tall.text).toMatch(String(TRENCH_CLEARANCE_CM));
    expect(zoneWarnings(p, F26, { robotHeightCm: 50 }).find((w) => w.kind === 'trench').level).toBe('ok');
  });
  it('bump: fast crossing offers a slow zone; an active event on the bump is flagged', () => {
    const p = straight(2.5);
    p.eventMarkers = [{ name: 'SOTM', waypointRelativePos: 0.3, endWaypointRelativePos: 0.7, command: { type: 'named', data: { name: 'SOTM' } } }];
    const ws = zoneWarnings(p, F26, {}).filter((w) => w.kind === 'bump');
    expect(ws.some((w) => w.fix === 'slow')).toBe(true);
    expect(ws.some((w) => /SOTM/.test(w.text))).toBe(true);
  });
  it('bump: diagonal crossing and turning on the bump are flagged', () => {
    const diag = straight(1.7, 3.6, 5.6); diag.waypoints[1].anchor.y = 3.3; diag.waypoints[1].prevControl.y = 2.8; diag.waypoints[0].nextControl.y = 2.2;
    expect(zoneWarnings(diag, F26, {}).some((w) => w.kind === 'bump' && /straight/i.test(w.text))).toBe(true);
    const turn = straight(2.5); turn.rotationTargets = [{ waypointRelativePos: 0.45, rotationDegrees: 0 }, { waypointRelativePos: 0.55, rotationDegrees: 90 }];
    expect(zoneWarnings(turn, F26, {}).some((w) => w.kind === 'bump' && /turn/i.test(w.text))).toBe(true);
  });
  it('a slow zone covers the crossing and silences the speed warning', () => {
    const p = straight(2.5);
    const c = pathCrossings(p, F26)[0];
    const z = slowZoneFor(p, c);
    expect(z.minWaypointRelativePos).toBeLessThanOrEqual(c.startPos); expect(z.maxWaypointRelativePos).toBeGreaterThanOrEqual(c.endPos);
    expect(z.constraints.maxVelocity).toBe(1.5);
    p.constraintZones.push(z);
    expect(zoneWarnings(p, F26, {}).some((w) => w.fix === 'slow')).toBe(false);
  });
});
