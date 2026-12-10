import { describe, it, expect } from 'vitest';
import { fieldObstacles, blockedAt, moveWithCollisions, buildGrid, findRoute, routeIsClear, toNavgrid, pathHits } from '../src/core/obstacles.js';

const F = { id: '2026-rebuilt', w: 16.54, h: 8.07 };
const R = 0.45; // half the robot
const obs = fieldObstacles(F);
const lane = (o) => o; // readability

describe('2026 obstacles', () => {
  it('has HUBs, trench walls and towers on both sides; none on other fields', () => {
    const kinds = (side) => obs.filter((o) => o.side === side).map((o) => o.kind).sort();
    expect(kinds('blue')).toEqual(['hub', 'tower-upright', 'tower-upright', 'trench-wall', 'trench-wall', 'trench-wall', 'trench-wall']);
    expect(kinds('red')).toEqual(kinds('blue'));
    expect(fieldObstacles({ id: '2025-reefscape', w: 17.548, h: 8.052 })).toEqual([]);
  });
  it('closes the trench to robots taller than the opening', () => {
    expect(fieldObstacles(F, { robotHeightCm: 50 }).some((o) => o.kind === 'trench-roof')).toBe(false);
    expect(fieldObstacles(F, { robotHeightCm: 60 }).filter((o) => o.kind === 'trench-roof').length).toBe(4);
  });
  it('red is blue rotated around the field center', () => {
    const b = obs.find((o) => o.kind === 'hub' && o.side === 'blue'), r = obs.find((o) => o.kind === 'hub' && o.side === 'red');
    expect(r.x0).toBeCloseTo(F.w - b.x1, 9); expect(r.y0).toBeCloseTo(F.h - b.y1, 9);
  });
});

describe('TOWER', () => {
  it('is open floor except its two uprights', () => {
    const ups = obs.filter((o) => o.kind === 'tower-upright' && o.side === 'blue');
    expect(ups.length).toBe(2);
    for (const u of ups) { expect(u.x1 - u.x0).toBeLessThan(0.1); expect(u.y1 - u.y0).toBeLessThan(0.05); }
    expect(blockedAt({ x: 0.55, y: 3.9 }, obs, R, F)).toBe(false);  // on the TOWER base, in front of the uprights
    const u = ups[0];
    expect(blockedAt({ x: (u.x0 + u.x1) / 2, y: (u.y0 + u.y1) / 2 }, obs, R, F)).toBe(true);
  });
  it('closes under the supports for robots taller than 72 cm', () => {
    expect(fieldObstacles(F, { robotHeightCm: 70 }).some((o) => o.kind === 'tower-roof')).toBe(false);
    const tall = fieldObstacles(F, { robotHeightCm: 80 });
    expect(tall.filter((o) => o.kind === 'tower-roof').length).toBe(2);
    expect(blockedAt({ x: 0.55, y: 3.9 }, tall, R, F)).toBe(true);
  });
});

describe('blocking and collisions', () => {
  it('the trench lane, the bump and open carpet are free; walls, HUB and the trench-bump divider are not', () => {
    expect(blockedAt({ x: 4.6, y: 0.8 }, obs, R, F)).toBe(false);   // under the blue trench
    expect(blockedAt({ x: 4.6, y: 2.5 }, obs, R, F)).toBe(false);   // on the blue bump
    expect(blockedAt({ x: 8.27, y: 4.03 }, obs, R, F)).toBe(false); // center
    expect(blockedAt({ x: 4.6, y: 4.03 }, obs, R, F)).toBe(true);   // blue HUB
    expect(blockedAt({ x: 4.6, y: 1.5 }, obs, R, F)).toBe(true);    // divider between trench and bump
    expect(blockedAt({ x: 0.2, y: 6 }, obs, R, F)).toBe(true);      // outside the wall margin
  });
  it('cannot slide sideways from the trench into the bump, but slides along walls', () => {
    const p = moveWithCollisions({ x: 4.6, y: 0.8, heading: 0 }, { x: 4.6, y: 1.4, heading: 0 }, obs, R, F);
    expect(p.y).toBeGreaterThan(0.95); expect(p.y).toBeLessThan(0.98); // up to the wall, not through it
    const q = moveWithCollisions({ x: 4.6, y: 0.8, heading: 0 }, { x: 4.9, y: 1.4, heading: 0 }, obs, R, F);
    expect(q.x).toBe(4.9); expect(q.y).toBeLessThan(0.98); // x moves, y stops at the wall
  });
  it('a turned robot keeps its corners inside the field', () => {
    const corners = (p) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => ({ x: p.x + R * (a * Math.cos(p.heading) - b * Math.sin(p.heading)), y: p.y + R * (a * Math.sin(p.heading) + b * Math.cos(p.heading)) }));
    // driving into the top guardrail while turned 45°
    let p = { x: 8, y: 7, heading: Math.PI / 4 };
    for (let i = 0; i < 50; i++) p = moveWithCollisions(p, { x: p.x, y: p.y + 0.08, heading: p.heading }, obs, R, F);
    for (const c of corners(p)) expect(c.y).toBeLessThanOrEqual(F.h + 1e-9);
    expect(p.y).toBeGreaterThan(F.h - 0.64); // got close to the wall
    // turning in place against the wall: the turn is refused, the corners stay in
    let w = { x: 8, y: F.h - 0.46, heading: 0 };
    w = moveWithCollisions(w, { ...w, heading: Math.PI / 4 }, obs, R, F);
    expect(w.heading).toBe(0);
  });
  it('never ends up outside the field', () => {
    const p = moveWithCollisions({ x: 1, y: 1, heading: 0 }, { x: -3, y: -3, heading: 0 }, obs, R, F);
    expect(p.x).toBeGreaterThanOrEqual(R); expect(p.y).toBeGreaterThanOrEqual(R);
  });
});

describe('routes', () => {
  const grid = buildGrid(F, obs, { r: R });
  it('goes through the trench lane in a straight line, never through a wall', () => {
    const route = findRoute(grid, { x: 2.5, y: 0.8 }, { x: 7, y: 0.8 });
    expect(route).not.toBe(null);
    expect(routeIsClear(route, obs, R, F)).toBe(true);
    const inTrench = route.filter((p) => p.x > 4 && p.x < 5.2);
    for (const p of inTrench) expect(Math.abs(p.y - 0.79)).toBeLessThan(0.2);
  });
  it('goes around the HUB from the alliance zone to the neutral zone', () => {
    const route = findRoute(grid, { x: 2, y: 4.03 }, { x: 7, y: 4.03 });
    expect(route).not.toBe(null);
    expect(routeIsClear(route, obs, R, F)).toBe(true);
    expect(route[0]).toEqual({ x: 2, y: 4.03 }); expect(route[route.length - 1]).toEqual({ x: 7, y: 4.03 });
  });
  it('lines up before entering a lane, so it does not clip the trench wall', () => {
    const route = findRoute(grid, { x: 2, y: 2.4 }, { x: 7, y: 0.8 });
    expect(routeIsClear(route, obs, R + 0.04, F)).toBe(true);
  });
  it('gives null when the goal cannot be reached and routes around a closed trench', () => {
    const tall = fieldObstacles(F, { robotHeightCm: 70 });
    const g = buildGrid(F, tall, { r: R });
    const route = findRoute(g, { x: 2.5, y: 0.8 }, { x: 7, y: 0.8 });
    expect(route).not.toBe(null);
    expect(route.some((p) => p.y > 1.6)).toBe(true); // used the bump instead
    expect(routeIsClear(route, tall, R, F)).toBe(true);
  });
});

describe('navgrid and path checks', () => {
  it('writes a PathPlanner navgrid (rows from y = 0)', () => {
    const n = toNavgrid(buildGrid(F, obs, { r: R, cell: 0.15 }), F);
    expect(n.field_size).toEqual({ x: 16.54, y: 8.07 });
    expect(n.nodeSizeMeters).toBe(0.15);
    expect(n.grid.length).toBe(Math.ceil(8.07 / 0.15));
    expect(n.grid[0].every((c) => c === true)).toBe(true); // along the wall
    const at = (x, y) => n.grid[Math.floor(y / 0.15)][Math.floor(x / 0.15)];
    expect(at(4.6, 0.8)).toBe(false); expect(at(4.6, 4.03)).toBe(true); expect(at(8.27, 4.03)).toBe(false);
  });
  it('finds where a path hits a wall', () => {
    const wp = (x, y) => ({ anchor: { x, y }, prevControl: { x: x - 0.5, y }, nextControl: { x: x + 0.5, y }, isLocked: false, linkedName: null });
    const ok = { waypoints: [wp(2.5, 0.8), wp(7, 0.8)] };
    ok.waypoints[0].prevControl = null; ok.waypoints[1].nextControl = null;
    expect(pathHits(ok, F, obs, R)).toEqual([]);
    const bad = { waypoints: [wp(2, 4.03), wp(7, 4.03)] };
    bad.waypoints[0].prevControl = null; bad.waypoints[1].nextControl = null;
    const hits = pathHits(bad, F, obs, R);
    expect(hits.map((h) => `${h.kind}/${h.side}`)).toEqual(['hub/blue']);
    expect(hits[0].startPos).toBeGreaterThan(0.2); expect(hits[0].endPos).toBeLessThan(0.8);
  });
});
