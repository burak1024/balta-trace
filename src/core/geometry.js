// Field <-> canvas coordinate transforms. Field: meters, origin bottom-left (blue wall), y up.
export const FIELD_W = 16.541;
export const FIELD_H = 8.069;

export function makeView(width, height, pad = 20, fieldW = FIELD_W, fieldH = FIELD_H) {
  const scale = Math.min((width - 2 * pad) / fieldW, (height - 2 * pad) / fieldH);
  const ox = (width - fieldW * scale) / 2;
  const oy = (height - fieldH * scale) / 2;
  return { width, height, pad, fieldW, fieldH, scale, ox, oy };
}

export function fieldToCanvas({ x, y }, v) {
  return { px: v.ox + x * v.scale, py: v.oy + (v.fieldH - y) * v.scale };
}

export function canvasToField({ px, py }, v) {
  return { x: (px - v.ox) / v.scale, y: v.fieldH - (py - v.oy) / v.scale };
}
