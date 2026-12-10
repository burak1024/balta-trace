import { describe, it, expect } from 'vitest';
import { FIELDS, DEFAULT_FIELD, getField, imageRect } from '../src/core/fields.js';
import { makeView } from '../src/core/geometry.js';

describe('field registry', () => {
  it('has 2026 REBUILT (default), 2025 REEFSCAPE, 2024 CRESCENDO and a plain grid', () => {
    expect(FIELDS.map((f) => f.id)).toEqual(['2026-rebuilt', '2026-rebuilt-no-fuel', '2025-reefscape', '2024-crescendo', 'plain']);
    expect(DEFAULT_FIELD).toBe('2026-rebuilt');
  });
  it('uses each game\'s real field size', () => {
    expect([getField('2026-rebuilt').w, getField('2026-rebuilt').h]).toEqual([16.535, 8.069]);
    expect([getField('2025-reefscape').w, getField('2025-reefscape').h]).toEqual([17.548, 8.052]);
    expect([getField('2024-crescendo').w, getField('2024-crescendo').h]).toEqual([16.542, 8.211]);
    expect(getField('plain').image).toBe(null);
  });
  it('falls back to the default for an unknown or missing id', () => {
    expect(getField('2019-deepspace').id).toBe('2026-rebuilt');
    expect(getField(undefined).id).toBe('2026-rebuilt');
  });
  it('places the image so its field corners land on the field rectangle', () => {
    const f = getField('2025-reefscape');
    const v = makeView(1200, 700, 28, f.w, f.h);
    const imgW = 2000, imgH = 810; // downscaled file size
    const r = imageRect(f, v, imgW, imgH);
    const fx = v.ox, fy = v.oy, fw = f.w * v.scale, fh = f.h * v.scale;
    // top-left corner pixel of the field in the image maps to the canvas field origin (top-left)
    expect(r.x + f.corners.tl[0] * r.w).toBeCloseTo(fx, 6);
    expect(r.y + f.corners.tl[1] * r.h).toBeCloseTo(fy, 6);
    expect(r.x + f.corners.br[0] * r.w).toBeCloseTo(fx + fw, 6);
    expect(r.y + f.corners.br[1] * r.h).toBeCloseTo(fy + fh, 6);
  });
});
