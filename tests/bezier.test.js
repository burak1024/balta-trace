import { describe, it, expect } from 'vitest';
import { pointOnPath } from '../src/core/bezier.js';

const path = { waypoints: [
  { anchor: { x: 0, y: 0 }, prevControl: null, nextControl: { x: 1, y: 0 } },
  { anchor: { x: 3, y: 0 }, prevControl: { x: 2, y: 0 }, nextControl: { x: 3, y: 1 } },
  { anchor: { x: 3, y: 3 }, prevControl: { x: 3, y: 2 }, nextControl: null },
] };

describe('pointOnPath', () => {
  it('pos 0 = first anchor', () => expect(pointOnPath(path, 0)).toEqual({ x: 0, y: 0 }));
  it('pos 0.5 on straight segment = midpoint', () => { const p = pointOnPath(path, 0.5); expect(p.x).toBeCloseTo(1.5); expect(p.y).toBeCloseTo(0); });
  it('pos 1 = second anchor', () => { const p = pointOnPath(path, 1); expect(p.x).toBeCloseTo(3); expect(p.y).toBeCloseTo(0); });
  it('pos at end and beyond clamps to last anchor', () => { expect(pointOnPath(path, 2)).toEqual({ x: 3, y: 3 }); expect(pointOnPath(path, 9)).toEqual({ x: 3, y: 3 }); });
});
