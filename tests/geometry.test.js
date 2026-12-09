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
