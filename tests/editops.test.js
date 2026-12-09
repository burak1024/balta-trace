import { describe, it, expect } from 'vitest';
import { shiftForInsert, shiftForDelete } from '../src/core/editops.js';

describe('shiftForInsert (new waypoint at middle of segment i)', () => {
  it('before segment unchanged', () => expect(shiftForInsert(0.7, 1)).toBe(0.7));
  it('first half stretches', () => expect(shiftForInsert(1.25, 1)).toBeCloseTo(1.5));
  it('second half: i+0.6 -> i+1.2', () => expect(shiftForInsert(1.6, 1)).toBeCloseTo(2.2));
  it('segment end -> i+2', () => expect(shiftForInsert(2, 1)).toBeCloseTo(3));
  it('after shifts by 1', () => expect(shiftForInsert(2.5, 1)).toBeCloseTo(3.5));
});

describe('shiftForDelete (remove waypoint i; last = old last index)', () => {
  it('neighbours keep their order (interior)', () => {
    expect(shiftForDelete(1.5, 2, 4)).toBeCloseTo(1.25);
    expect(shiftForDelete(2.5, 2, 4)).toBeCloseTo(1.75);
  });
  it('before untouched, after shifts down', () => {
    expect(shiftForDelete(0.5, 2, 4)).toBe(0.5);
    expect(shiftForDelete(3.5, 2, 4)).toBeCloseTo(2.5);
  });
  it('deleting first waypoint clamps segment 0 to 0', () => {
    expect(shiftForDelete(0.6, 0, 3)).toBe(0);
    expect(shiftForDelete(1.5, 0, 3)).toBeCloseTo(0.5);
  });
  it('deleting last waypoint clamps last segment to new end', () => {
    expect(shiftForDelete(2.5, 3, 3)).toBe(2);
    expect(shiftForDelete(1.5, 3, 3)).toBe(1.5);
  });
});
