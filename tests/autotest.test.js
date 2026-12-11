import { describe, it, expect } from 'vitest';
import { autoPaths, autoNamedCommands, expectedEvents, plannedPoints, autoStartPose, autoEndPose, buildUpload, parseAutoStatus, parseEvent, runMetrics, distToPolyline, AUTO } from '../src/core/autotest.js';

const wp = (x, y, nx, ny, px, py) => ({ anchor: { x, y }, nextControl: nx == null ? null : { x: nx, y: ny }, prevControl: px == null ? null : { x: px, y: py } });
const P1 = { waypoints: [wp(1, 1, 2, 1), wp(4, 1, null, null, 3, 1)], eventMarkers: [{ name: 'Intake', waypointRelativePos: 0.5, endWaypointRelativePos: null }],
  idealStartingState: { velocity: 0, rotation: 90 }, goalEndState: { velocity: 0, rotation: 0 }, globalConstraints: { maxVelocity: 3 } };
const P2 = { waypoints: [wp(4, 1, 4, 2), wp(4, 4, null, null, 4, 3)], eventMarkers: [{ name: 'Shoot', waypointRelativePos: 1, endWaypointRelativePos: null }],
  idealStartingState: { velocity: 0, rotation: 0 }, goalEndState: { velocity: 0, rotation: 180 }, globalConstraints: { maxVelocity: 3 } };
const AUTOJ = { version: '2025.0', command: { type: 'sequential', data: { commands: [
  { type: 'path', data: { pathName: 'p1' } },
  { type: 'parallel', data: { commands: [{ type: 'named', data: { name: 'Spin' } }, { type: 'path', data: { pathName: 'p2' } }] } },
  { type: 'named', data: { name: 'Shoot' } }, { type: 'wait', data: { waitTime: 1 } } ] } }, resetOdom: true };

describe('reading autos', () => {
  it('lists the paths in run order, once each', () => {
    expect(autoPaths(AUTOJ)).toEqual(['p1', 'p2']);
    expect(autoPaths({ command: { type: 'sequential', data: { commands: [{ type: 'path', data: { pathName: 'a' } }, { type: 'path', data: { pathName: 'a' } }] } } })).toEqual(['a']);
    expect(autoPaths({})).toEqual([]);
  });
  it('lists named commands', () => { expect(autoNamedCommands(AUTOJ)).toEqual(['Spin', 'Shoot']); });
  it('collects the event markers the run should fire', () => {
    expect(expectedEvents(AUTOJ, { p1: P1, p2: P2 })).toEqual(['Intake', 'Shoot']);
  });
  it('samples the planned route through all paths', () => {
    const pts = plannedPoints(['p1', 'p2'], { p1: P1, p2: P2 }, 20);
    expect(pts[0]).toMatchObject({ x: 1, y: 1 });
    expect(pts.at(-1)).toMatchObject({ x: 4, y: 4 });
    expect(pts.length).toBe(42);
  });
  it('flips the planned route for red like PathPlannerLib (rotate 180 about the field center)', () => {
    const f = { w: 16.54, h: 8.07 };
    const pts = plannedPoints(['p1'], { p1: P1 }, 4, f, true);
    expect(pts[0].x).toBeCloseTo(15.54, 9); expect(pts[0].y).toBeCloseTo(7.07, 9);
  });
  it('knows the start and end pose', () => {
    expect(autoStartPose(AUTOJ, { p1: P1, p2: P2 })).toEqual({ x: 1, y: 1, rotDeg: 90 });
    expect(autoEndPose(AUTOJ, { p1: P1, p2: P2 })).toEqual({ x: 4, y: 4, rotDeg: 180 });
    expect(autoStartPose({}, {})).toBe(null);
  });
});

describe('upload', () => {
  it('packs the auto and its paths with a content id', () => {
    const u = buildUpload('Two', '{"a":1}', { p1: 'X', p2: 'Y' });
    expect(u.files).toEqual([{ kind: 'auto', name: 'Two', text: '{"a":1}' }, { kind: 'path', name: 'p1', text: 'X' }, { kind: 'path', name: 'p2', text: 'Y' }]);
    expect(u.id).toMatch(/^[0-9a-f]{8}$/);
    expect(buildUpload('Two', '{"a":1}', { p1: 'X', p2: 'Y' }).id).toBe(u.id);
    expect(buildUpload('Two', '{"a":1}', { p1: 'X', p2: 'Z' }).id).not.toBe(u.id);
  });
  it('refuses unsafe names and huge uploads', () => {
    expect(() => buildUpload('../x', '{}', {})).toThrow(/name/);
    expect(() => buildUpload('ok', '{}', { 'a/b': 'x' })).toThrow(/name/);
    expect(() => buildUpload('ok', 'x'.repeat(AUTO.maxUploadBytes + 1), {})).toThrow(/too big/);
  });
});

describe('robot messages', () => {
  it('reads the status', () => {
    expect(parseAutoStatus('7 running:Two')).toEqual({ seq: 7, kind: 'running', auto: 'Two', text: 'running:Two' });
    expect(parseAutoStatus('8 done:Two:12.5')).toMatchObject({ kind: 'done', auto: 'Two', seconds: 12.5 });
    expect(parseAutoStatus('9 uploaded:ab12cd34')).toMatchObject({ kind: 'uploaded', id: 'ab12cd34' });
    expect(parseAutoStatus('10 refused:not at start (1.8 m away)')).toMatchObject({ kind: 'refused', reason: 'not at start (1.8 m away)' });
    expect(parseAutoStatus('')).toBe(null);
  });
  it('reads events', () => {
    expect(parseEvent('3:Intake')).toEqual({ seq: 3, name: 'Intake' });
    expect(parseEvent('x')).toBe(null);
  });
});

describe('run results', () => {
  it('distance to the planned line', () => {
    expect(distToPolyline({ x: 2, y: 2 }, [{ x: 0, y: 0 }, { x: 4, y: 0 }])).toBeCloseTo(2, 9);
    expect(distToPolyline({ x: 6, y: 0 }, [{ x: 0, y: 0 }, { x: 4, y: 0 }])).toBeCloseTo(2, 9);
  });
  it('end error, time, biggest miss, events fired and missed', () => {
    const planned = [{ x: 0, y: 0 }, { x: 4, y: 0 }];
    const samples = [{ t: 0, x: 0, y: 0, rotDeg: 0 }, { t: 1, x: 2, y: 0.3, rotDeg: 10 }, { t: 2.5, x: 3.9, y: 0.05, rotDeg: 178 }];
    const m = runMetrics({ samples, planned, end: { x: 4, y: 0, rotDeg: -178 }, events: [{ t: 1, name: 'Intake', x: 2, y: 0.3 }], expected: ['Intake', 'Shoot'] });
    expect(m.endErrCm).toBeCloseTo(11.2, 1);
    expect(m.endErrDeg).toBeCloseTo(4, 9);
    expect(m.durationS).toBeCloseTo(2.5, 9);
    expect(m.maxDevCm).toBeCloseTo(30, 6);
    expect(m.fired).toEqual(['Intake']); expect(m.missed).toEqual(['Shoot']);
  });
  it('copes with an empty run', () => {
    expect(runMetrics({ samples: [], planned: [], end: null, events: [], expected: [] })).toMatchObject({ endErrCm: null, durationS: 0, maxDevCm: null });
  });
});

import { runSteps } from '../src/core/autotest.js';
describe('practice robot run steps', () => {
  it('orders paths and events the way the auto runs', () => {
    const s = runSteps(AUTOJ, { p1: P1, p2: P2 }, 10);
    expect(s.map((x) => x.event || `path${x.points.length}`)).toEqual(['path11', 'Spin', 'path11', 'Shoot']);
    expect(s[0].events).toEqual([{ at: 5, name: 'Intake' }]);
    expect(s[0]).toMatchObject({ maxV: 3, startDeg: 90, endDeg: 0 });
  });
});

import { encode, decodeMulti } from '@msgpack/msgpack';
import { NT4Client } from '../src/core/nt4.js';
import { startFakeRobot } from '../src/fake/server.mjs';
describe('practice robot runs an uploaded auto', () => {
  it('refuses away from the start, runs from it, fires events, stops on request', async () => {
    const srv = await startFakeRobot({ port: 5895 });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const c = new NT4Client('ws://localhost:5895/nt/test', { WebSocketImpl: WebSocket, decodeMulti, encode });
      const status = [], evs = [], poses = [];
      c.subscribe(AUTO.status, (v) => status.push(parseAutoStatus(v)));
      c.subscribe(AUTO.event, (v) => evs.push(parseEvent(v).name), { all: true });
      c.subscribe('/Pose/robotPose', (v) => poses.push(v));
      c.publish(AUTO.upload, 'string'); c.publish(AUTO.request, 'string');
      c.connect(); await sleep(300);
      const short = { ...P1, waypoints: [wp(1, 1, 1.3, 1), wp(2, 1, null, null, 1.7, 1)] };
      const up = buildUpload('A', JSON.stringify(AUTOJ), { p1: JSON.stringify(short), p2: JSON.stringify({ ...P2, waypoints: [wp(2, 1, 2, 1.3), wp(2, 2, null, null, 2, 1.7)] }) });
      c.setValue(AUTO.upload, JSON.stringify(up)); await sleep(100);
      expect(status.at(-1)).toMatchObject({ kind: 'uploaded', id: up.id });
      c.sendText('bt-spawn', { x: 8, y: 4, heading: 0, field: { id: 'plain', w: 16.54, h: 8.07 }, robotHalf: 0.45 });
      await sleep(60);
      c.setValue(AUTO.request, `1 run:A:${up.id}`); await sleep(100);
      expect(status.at(-1)).toMatchObject({ kind: 'refused' }); expect(status.at(-1).reason).toMatch(/not at start/);
      c.setValue(AUTO.request, `2 run:A:00000000`); await sleep(100);
      expect(status.at(-1).reason).toMatch(/not sent/);
      c.sendText('bt-spawn', { x: 1, y: 1, heading: Math.PI / 2, field: { id: 'plain', w: 16.54, h: 8.07 }, robotHalf: 0.45 });
      await sleep(60);
      c.setValue(AUTO.request, `3 run:A:${up.id}`); await sleep(100);
      expect(status.at(-1)).toMatchObject({ kind: 'running', auto: 'A' });
      await sleep(1500);
      expect(status.at(-1)).toMatchObject({ kind: 'done', auto: 'A' });
      expect(evs).toEqual(['Intake', 'Shoot']);
      expect(poses.at(-1)[0]).toBeCloseTo(2, 1); expect(poses.at(-1)[1]).toBeCloseTo(2, 1); expect(Math.abs(((poses.at(-1)[2] - 180) % 360 + 540) % 360 - 180)).toBeLessThan(0.5); // 180° and -180° are the same heading
      // run again and stop halfway
      c.sendText('bt-spawn', { x: 1, y: 1, heading: Math.PI / 2, field: { id: 'plain', w: 16.54, h: 8.07 }, robotHalf: 0.45 });
      await sleep(60);
      c.setValue(AUTO.request, `4 run:A:${up.id}`); await sleep(150);
      c.setValue(AUTO.request, '5 stop'); await sleep(100);
      expect(status.at(-1)).toMatchObject({ kind: 'stopped', reason: 'stop button' });
      c.close();
    } finally { srv.close(); }
  });
});

describe('practice robot on red', () => {
  it('runs the auto flipped when the app says red', async () => {
    const srv = await startFakeRobot({ port: 5894 });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const c = new NT4Client('ws://localhost:5894/nt/test', { WebSocketImpl: WebSocket, decodeMulti, encode });
      const status = [], poses = [];
      c.subscribe(AUTO.status, (v) => status.push(parseAutoStatus(v)));
      c.subscribe('/Pose/robotPose', (v) => poses.push(v));
      c.publish(AUTO.upload, 'string'); c.publish(AUTO.request, 'string');
      c.connect(); await sleep(300);
      const F = { id: 'plain', w: 16.54, h: 8.07 };
      const p = { ...P1, eventMarkers: [], waypoints: [wp(1, 1, 1.3, 1), wp(2, 1, null, null, 1.7, 1)], goalEndState: { velocity: 0, rotation: 0 } };
      const auto = { command: { type: 'sequential', data: { commands: [{ type: 'path', data: { pathName: 'p' } }] } } };
      const up = buildUpload('R', JSON.stringify(auto), { p: JSON.stringify(p) });
      c.setValue(AUTO.upload, JSON.stringify(up)); await sleep(100);
      c.sendText('bt-spawn', { x: 15.54, y: 7.07, heading: Math.PI * 3 / 2, field: F, robotHalf: 0.45, red: true });
      await sleep(60);
      c.setValue(AUTO.request, `1 run:R:${up.id}`); await sleep(1000);
      expect(status.at(-1)).toMatchObject({ kind: 'done' });
      expect(poses.at(-1)[0]).toBeCloseTo(14.54, 1); expect(poses.at(-1)[1]).toBeCloseTo(7.07, 1);
      c.close();
    } finally { srv.close(); }
  });
});

import { estimatePathSeconds, estimateAutoSeconds } from '../src/core/autotest.js';
import { getField } from '../src/core/fields.js';
describe('auto time', () => {
  it('knows each game\'s auto length', () => {
    expect(getField('2026-rebuilt').autoSeconds).toBe(20);
    expect(getField('2025-reefscape').autoSeconds).toBe(15);
    expect(getField('2024-crescendo').autoSeconds).toBe(15);
  });
  it('estimates a path with a trapezoid speed profile', () => {
    const straight = (L, v, a) => ({ waypoints: [wp(0, 0, L / 3, 0), wp(L, 0, null, null, 2 * L / 3, 0)], globalConstraints: { maxVelocity: v, maxAcceleration: a } });
    expect(estimatePathSeconds(straight(6, 3, 3))).toBeCloseTo(3, 2);   // 6/3 + 3/3
    expect(estimatePathSeconds(straight(1, 3, 3))).toBeCloseTo(2 * Math.sqrt(1 / 3), 2); // never reaches full speed
  });
  it('adds paths and waits of an auto', () => {
    const p = { waypoints: [wp(0, 0, 2, 0), wp(6, 0, null, null, 4, 0)], globalConstraints: { maxVelocity: 3, maxAcceleration: 3 } };
    const auto = { command: { type: 'sequential', data: { commands: [{ type: 'path', data: { pathName: 'a' } }, { type: 'wait', data: { waitTime: 1.5 } }, { type: 'path', data: { pathName: 'a' } }] } } };
    expect(estimateAutoSeconds(auto, { a: p })).toBeCloseTo(7.5, 2);
  });
});

describe('time limit on the practice robot', () => {
  it('stops the auto when the time is up', async () => {
    const srv = await startFakeRobot({ port: 5893 });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const c = new NT4Client('ws://localhost:5893/nt/test', { WebSocketImpl: WebSocket, decodeMulti, encode });
      const status = [];
      c.subscribe(AUTO.status, (v) => status.push(parseAutoStatus(v)));
      c.publish(AUTO.upload, 'string'); c.publish(AUTO.request, 'string');
      c.connect(); await sleep(300);
      const p = { ...P1, eventMarkers: [], waypoints: [wp(1, 1, 3, 1), wp(9, 1, null, null, 7, 1)], globalConstraints: { maxVelocity: 2 } };
      const auto = { command: { type: 'sequential', data: { commands: [{ type: 'path', data: { pathName: 'p' } }] } } };
      const up = buildUpload('L', JSON.stringify(auto), { p: JSON.stringify(p) });
      c.setValue(AUTO.upload, JSON.stringify(up)); await sleep(100);
      c.sendText('bt-spawn', { x: 1, y: 1, heading: Math.PI / 2, field: { id: 'plain', w: 16.54, h: 8.07 }, robotHalf: 0.45 });
      await sleep(60);
      c.setValue(AUTO.request, `1 run:L:${up.id}:0.5`); await sleep(900);
      expect(status.at(-1)).toMatchObject({ kind: 'stopped', reason: 'time limit (0.5 s)' });
      c.close();
    } finally { srv.close(); }
  });
});

describe('practice robot headings', () => {
  it('follows the rotation targets, not just start to end', () => {
    const p = { ...P1, eventMarkers: [], waypoints: [wp(0, 0, 1, 0), wp(3, 0, 2, 0, 4, 0), wp(6, 0, null, null, 5, 0)],
      idealStartingState: { velocity: 0, rotation: 0 }, goalEndState: { velocity: 0, rotation: 0 }, rotationTargets: [{ waypointRelativePos: 1, rotationDegrees: 90 }] };
    const auto = { command: { type: 'sequential', data: { commands: [{ type: 'path', data: { pathName: 'p' } }] } } };
    const st = runSteps(auto, { p }, 20)[0];
    expect(st.headings[0]).toBeCloseTo(0, 6);
    expect(st.headings[20]).toBeCloseTo(90, 6);   // at waypoint 1
    expect(st.headings[10]).toBeCloseTo(45, 6);
    expect(st.headings[40]).toBeCloseTo(0, 6);
  });
});
