// Canvas drawing for the field, trails, paths, markers and the robot.
import { fieldToCanvas, canvasAngle } from '../core/geometry.js';
import { imageRect } from '../core/fields.js';

const C = { carpet: '#16191D', grid: '#22272E', line: '#E8E8E8', red: '#E30A17', blue: '#2F6BFF', accent: '#CB8E00', text: '#FFFFFF', muted: '#9AA3AD' };

let logoImg = null;
export function setLogo(img) { logoImg = img; }
// Robot outline in meters (length along its heading, width across), from Project → Robot.
let robotBox = { l: 0.9, w: 0.9 };
export function setRobotBox(b) { if (b && b.l > 0 && b.w > 0) robotBox = b; }
const box = (size, v) => { const b = typeof size === 'number' ? { l: size, w: size } : size || robotBox; return { L: b.l * v.scale, W: b.w * v.scale }; };

// The field is drawn the normal (landscape) way around its center, turned 90 degrees in the vertical view.
export function drawField(ctx, v, field = null, img = null) {
  ctx.fillStyle = '#0C0E10';
  ctx.fillRect(0, 0, v.width, v.height);
  const W = v.fieldW * v.scale, H = v.fieldH * v.scale, c = fieldToCanvas({ x: v.fieldW / 2, y: v.fieldH / 2 }, v);
  ctx.save();
  ctx.translate(c.px, c.py);
  if (v.vertical) ctx.rotate(-Math.PI / 2);
  drawFieldLandscape(ctx, { ...v, vertical: false, ox: -W / 2, oy: -H / 2 }, field, img);
  ctx.restore();
  drawAxisLabels(ctx, v);
}

function drawFieldLandscape(ctx, v, field, img) {
  const a = fieldToCanvas({ x: 0, y: v.fieldH }, v);
  const w = v.fieldW * v.scale, h = v.fieldH * v.scale;
  if (field && field.corners && img && img.complete && img.naturalWidth) {
    // real field render, lined up on the field corners (walls show around the edge)
    const r = imageRect(field, v, img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, r.x, r.y, r.w, r.h);
    ctx.fillStyle = 'rgba(12,14,16,.22)'; // dim a little so paths and markers stand out
    ctx.fillRect(a.px, a.py, w, h);
    ctx.strokeStyle = 'rgba(232,232,232,.5)'; ctx.lineWidth = 1;
    ctx.strokeRect(a.px, a.py, w, h);
    return;
  }
  ctx.fillStyle = C.carpet;
  ctx.fillRect(a.px, a.py, w, h);

  // 1 m grid
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 1; x < v.fieldW; x++) { const p = fieldToCanvas({ x, y: 0 }, v); ctx.moveTo(p.px, a.py); ctx.lineTo(p.px, a.py + h); }
  for (let y = 1; y < v.fieldH; y++) { const p = fieldToCanvas({ x: 0, y }, v); ctx.moveTo(a.px, p.py); ctx.lineTo(a.px + w, p.py); }
  ctx.stroke();

  // alliance zones
  const zone = 4.03 * v.scale;
  ctx.fillStyle = 'rgba(47,107,255,.10)'; ctx.fillRect(a.px, a.py, zone, h);
  ctx.fillStyle = 'rgba(227,10,23,.10)'; ctx.fillRect(a.px + w - zone, a.py, zone, h);
  ctx.lineWidth = 3;
  ctx.strokeStyle = C.blue; ctx.beginPath(); ctx.moveTo(a.px + zone, a.py); ctx.lineTo(a.px + zone, a.py + h); ctx.stroke();
  ctx.strokeStyle = C.red; ctx.beginPath(); ctx.moveTo(a.px + w - zone, a.py); ctx.lineTo(a.px + w - zone, a.py + h); ctx.stroke();
  // center line
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; ctx.setLineDash([8, 8]);
  ctx.beginPath(); ctx.moveTo(a.px + w / 2, a.py); ctx.lineTo(a.px + w / 2, a.py + h); ctx.stroke();
  ctx.setLineDash([]);

  // watermark
  if (logoImg && logoImg.complete) {
    const s = Math.min(w, h) * 0.32;
    ctx.globalAlpha = 0.06;
    ctx.drawImage(logoImg, a.px + w / 2 - s / 2, a.py + h / 2 - s / 2, s, s);
    ctx.globalAlpha = 1;
  }
  // border
  ctx.strokeStyle = C.line; ctx.lineWidth = 2;
  ctx.strokeRect(a.px, a.py, w, h);
}

// meter marks along the field's length: under it, or left of it in the vertical view
function drawAxisLabels(ctx, v) {
  ctx.fillStyle = C.muted; ctx.font = '11px Segoe UI';
  for (let x = 0; x <= Math.floor(v.fieldW); x += 2) {
    if (v.vertical) { const p = fieldToCanvas({ x, y: v.fieldH }, v); ctx.fillText(`${x}m`, p.px - 26, p.py - 2); }
    else { const p = fieldToCanvas({ x, y: 0 }, v); ctx.fillText(`${x}m`, p.px + 2, p.py + 13); }
  }
}

export function drawTrail(ctx, v, points, color = C.accent, width = 3) {
  if (!points || points.length < 2) return;
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  points.forEach((pt, i) => { const p = fieldToCanvas(pt, v); i ? ctx.lineTo(p.px, p.py) : ctx.moveTo(p.px, p.py); });
  ctx.stroke();
}

export function drawMarkers(ctx, v, markers) {
  ctx.font = '600 12px Segoe UI';
  for (const m of markers || []) {
    const p = fieldToCanvas(m, v);
    ctx.fillStyle = m.selected ? '#FFFFFF' : '#F5B400';
    ctx.beginPath(); ctx.arc(p.px, p.py, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#121417'; ctx.lineWidth = 2; ctx.stroke();
    const label = m.name;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(18,20,23,.85)'; ctx.fillRect(p.px + 10, p.py - 18, tw + 10, 18);
    ctx.fillStyle = '#F5B400'; ctx.fillText(label, p.px + 15, p.py - 5);
  }
}

// 2026 TRENCH (purple) and BUMP (amber) areas; labelled when strong.
export function drawZones(ctx, v, zones, strong = false) {
  for (const z of zones) {
    const a = fieldToCanvas({ x: z.x0, y: z.y0 }, v), b = fieldToCanvas({ x: z.x1, y: z.y1 }, v);
    const x = Math.min(a.px, b.px), y = Math.min(a.py, b.py), w = Math.abs(a.px - b.px), h = Math.abs(a.py - b.py);
    const rgb = z.kind === 'bump' ? '245,180,0' : '170,120,255';
    ctx.save();
    ctx.fillStyle = `rgba(${rgb},${strong ? 0.2 : 0.08})`; ctx.fillRect(x, y, w, h);
    ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = `rgba(${rgb},${strong ? 0.9 : 0.45})`; ctx.strokeRect(x, y, w, h);
    if (strong) {
      ctx.translate(x + w / 2, y + h / 2); if (!v.vertical) ctx.rotate(-Math.PI / 2);
      ctx.font = '700 10px Segoe UI'; ctx.fillStyle = `rgba(${rgb},1)`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(z.kind === 'bump' ? 'BUMP' : 'TRENCH', 0, 0);
    }
    ctx.restore();
  }
}

// Walls the robot can't drive through (HUB, TRENCH sides, TOWER): solid, hatched.
export function drawObstacles(ctx, v, obstacles) {
  for (const o of obstacles) {
    const a = fieldToCanvas({ x: o.x0, y: o.y0 }, v), b = fieldToCanvas({ x: o.x1, y: o.y1 }, v);
    const x = Math.min(a.px, b.px), y = Math.min(a.py, b.py), w = Math.abs(a.px - b.px), h = Math.abs(a.py - b.py);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = /roof$/.test(o.kind) ? 'rgba(229,72,77,.18)' : 'rgba(229,72,77,.32)'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(229,72,77,.55)'; ctx.lineWidth = 1;
    for (let d = -h; d < w; d += 6) { ctx.beginPath(); ctx.moveTo(x + d, y + h); ctx.lineTo(x + d + h, y); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = '#E5484D'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, h);
  }
}

// Planned route (Drive there): dashed line with an arrow at the end.
export function drawRoute(ctx, v, pts, color = '#2ECC71') {
  if (!pts || pts.length < 2) return;
  const c = pts.map((p) => fieldToCanvas(p, v));
  ctx.save();
  ctx.setLineDash([8, 6]); ctx.lineWidth = 2.5; ctx.strokeStyle = color;
  ctx.beginPath(); ctx.moveTo(c[0].px, c[0].py); for (const p of c.slice(1)) ctx.lineTo(p.px, p.py); ctx.stroke();
  ctx.restore();
}

// Ghost robot where the practice robot will start.
export function drawSpawn(ctx, v, pose, size = null, label = 'Spawn') {
  if (!pose) return;
  const p = fieldToCanvas(pose, v);
  const { L, W } = box(size, v), s = Math.min(L, W), r = Math.hypot(L, W) / 2;
  ctx.save();
  ctx.translate(p.px, p.py);
  ctx.rotate(canvasAngle(pose.rotDeg, v));
  ctx.setLineDash([5, 4]); ctx.strokeStyle = '#2ECC71'; ctx.lineWidth = 2;
  ctx.fillStyle = 'rgba(46,204,113,.15)';
  ctx.fillRect(-L / 2, -W / 2, L, W); ctx.strokeRect(-L / 2, -W / 2, L, W);
  ctx.setLineDash([]);
  ctx.fillStyle = '#2ECC71';
  ctx.beginPath(); ctx.moveTo(L / 2 + 6, 0); ctx.lineTo(L / 2 - s * 0.2, -s * 0.18); ctx.lineTo(L / 2 - s * 0.2, s * 0.18); ctx.fill();
  ctx.restore();
  ctx.font = '600 12px Segoe UI'; ctx.fillStyle = '#2ECC71';
  ctx.fillText(label, p.px + r + 6, p.py - r * 0.7);
}

export function drawRobot(ctx, v, pose, color = C.accent, size = null) {
  if (!pose) return;
  const p = fieldToCanvas(pose, v);
  const { L, W } = box(size, v), s = Math.min(L, W);
  ctx.save();
  ctx.translate(p.px, p.py);
  ctx.rotate(canvasAngle(pose.rotDeg, v));
  ctx.fillStyle = 'rgba(203,142,0,.25)'; ctx.strokeStyle = color; ctx.lineWidth = 2;
  ctx.fillRect(-L / 2, -W / 2, L, W); ctx.strokeRect(-L / 2, -W / 2, L, W);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(L / 2, 0); ctx.lineTo(L / 2 - s * 0.25, -s * 0.15); ctx.lineTo(L / 2 - s * 0.25, s * 0.15); ctx.fill();
  ctx.restore();
}

// Draw a PathPlanner path (cubic Bézier between waypoints) plus handles.
export function drawPath(ctx, v, path, sel) {
  if (!path || path.waypoints.length < 2) return;
  const wps = path.waypoints;
  ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < wps.length - 1; i++) {
    const a = fieldToCanvas(wps[i].anchor, v), b = fieldToCanvas(wps[i].nextControl, v);
    const c = fieldToCanvas(wps[i + 1].prevControl, v), d = fieldToCanvas(wps[i + 1].anchor, v);
    if (i === 0) ctx.moveTo(a.px, a.py);
    ctx.bezierCurveTo(b.px, b.py, c.px, c.py, d.px, d.py);
  }
  ctx.stroke();
  // handles
  wps.forEach((w, i) => {
    const a = fieldToCanvas(w.anchor, v);
    for (const k of ['prevControl', 'nextControl']) {
      if (!w[k]) continue;
      const c = fieldToCanvas(w[k], v);
      ctx.strokeStyle = 'rgba(154,163,173,.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(c.px, c.py); ctx.stroke();
      ctx.fillStyle = sel && sel.i === i && sel.k === k ? '#fff' : '#9AA3AD';
      ctx.beginPath(); ctx.arc(c.px, c.py, 5, 0, Math.PI * 2); ctx.fill();
    }
    const first = i === 0, last = i === wps.length - 1;
    ctx.fillStyle = first ? '#2ECC71' : last ? C.accent : '#FFFFFF';
    if (sel && sel.i === i && sel.k === 'anchor') ctx.fillStyle = '#F5B400';
    ctx.beginPath(); ctx.arc(a.px, a.py, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#121417'; ctx.lineWidth = 2; ctx.stroke();
  });
}
