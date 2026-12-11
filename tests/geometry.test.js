import { describe, it, expect } from 'vitest';
import { fieldToCanvas, canvasToField, makeView, FIELD_W, FIELD_H } from '../src/core/geometry.js';

const view = makeView(1000, 600, 20);

describe('geometry', () => {
  it('field size is the 2026 field', () => {
    expect(FIELD_W).toBe(16.541);
    expect(FIELD_H).toBe(8.069);
  });
  it('origin maps to bottom-left inside padding', () => {
    const p = fieldToCanvas({ x: 0, y: 0 }, view);
    expect(p.px).toBeGreaterThanOrEqual(20);
    expect(p.py).toBeLessThanOrEqual(600 - 20);
    expect(p.px).toBeLessThan(500);
    expect(p.py).toBeGreaterThan(300);
  });
  it('far corner maps to top-right', () => {
    const p = fieldToCanvas({ x: FIELD_W, y: FIELD_H }, view);
    expect(p.px).toBeLessThanOrEqual(1000 - 20);
    expect(p.py).toBeGreaterThanOrEqual(20);
    expect(p.px).toBeGreaterThan(500);
    expect(p.py).toBeLessThan(300);
  });
  it('keeps aspect ratio', () => {
    const a = fieldToCanvas({ x: 0, y: 0 }, view);
    const b = fieldToCanvas({ x: 1, y: 1 }, view);
    expect(b.px - a.px).toBeCloseTo(a.py - b.py, 9);
  });
  it('round trips', () => {
    const f = { x: 3.21, y: 7.5 };
    const back = canvasToField(fieldToCanvas(f, view), view);
    expect(back.x).toBeCloseTo(f.x, 9);
    expect(back.y).toBeCloseTo(f.y, 9);
  });
});

import { makeView as mv, fieldToCanvas as f2c, canvasToField as c2f, canvasAngle } from '../src/core/geometry.js';
describe('vertical view', () => {
  const v = mv(500, 1000, 20, 16, 8, true);
  it('fits the field turned 90 degrees, blue wall at the bottom', () => {
    expect(v.scale).toBeCloseTo(Math.min(460 / 8, 960 / 16), 9);
    const blueLeft = f2c({ x: 0, y: 8 }, v), redRight = f2c({ x: 16, y: 0 }, v);
    expect(blueLeft.py).toBeGreaterThan(redRight.py);   // x grows upward
    expect(blueLeft.px).toBeLessThan(redRight.px);      // y grows to the left
  });
  it('round-trips points', () => {
    const p = c2f(f2c({ x: 3.2, y: 5.1 }, v), v);
    expect(p.x).toBeCloseTo(3.2, 9); expect(p.y).toBeCloseTo(5.1, 9);
  });
  it('turns headings with the field', () => {
    expect(canvasAngle(0, mv(1000, 500))).toBeCloseTo(0, 9);
    expect(canvasAngle(0, v)).toBeCloseTo(-Math.PI / 2, 9);     // facing red = up
    expect(canvasAngle(90, v)).toBeCloseTo(-Math.PI, 9);        // facing +y = left
  });
});
