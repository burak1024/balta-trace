// How marker / rotation-target positions move when waypoints are inserted or deleted.

// A new waypoint is inserted at the middle of segment i (becoming waypoint i+1).
export function shiftForInsert(pos, i) {
  if (pos <= i) return pos;
  if (pos <= i + 0.5) return i + (pos - i) * 2;
  if (pos <= i + 1) return i + 1 + (pos - i - 0.5) * 2;
  return pos + 1;
}

// Waypoint i is removed from a path whose old last index is `last`.
export function shiftForDelete(pos, i, last) {
  if (i === 0) return pos <= 1 ? 0 : pos - 1;
  if (i === last) return Math.min(pos, last - 1);
  if (pos <= i - 1) return pos;
  if (pos <= i) return i - 1 + (pos - (i - 1)) / 2;   // old segment i-1 -> first half
  if (pos <= i + 1) return i - 0.5 + (pos - i) / 2;   // old segment i   -> second half
  return pos - 1;
}
