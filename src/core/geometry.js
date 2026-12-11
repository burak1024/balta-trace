// Field <-> canvas coordinate transforms. Field: meters, origin bottom-left (blue wall), y up.
export const FIELD_W = 16.541;
export const FIELD_H = 8.069;

// vertical: the field turned 90 degrees, blue wall at the bottom (x grows up, y grows left).
export function makeView(width, height, pad = 20, fieldW = FIELD_W, fieldH = FIELD_H, vertical = false) {
  const cw = vertical ? fieldH : fieldW, ch = vertical ? fieldW : fieldH; // field size on screen, in meters
  const scale = Math.min((width - 2 * pad) / cw, (height - 2 * pad) / ch);
  const ox = (width - cw * scale) / 2;
  const oy = (height - ch * scale) / 2;
  return { width, height, pad, fieldW, fieldH, scale, ox, oy, vertical: !!vertical };
}

export function fieldToCanvas({ x, y }, v) {
  if (v.vertical) return { px: v.ox + (v.fieldH - y) * v.scale, py: v.oy + (v.fieldW - x) * v.scale };
  return { px: v.ox + x * v.scale, py: v.oy + (v.fieldH - y) * v.scale };
}

export function canvasToField({ px, py }, v) {
  if (v.vertical) return { x: v.fieldW - (py - v.oy) / v.scale, y: v.fieldH - (px - v.ox) / v.scale };
  return { x: (px - v.ox) / v.scale, y: v.fieldH - (py - v.oy) / v.scale };
}

// Canvas rotation (radians, for ctx.rotate) of a field heading in degrees.
export function canvasAngle(rotDeg, v) {
  return -((rotDeg || 0) * Math.PI) / 180 - (v && v.vertical ? Math.PI / 2 : 0);
}
