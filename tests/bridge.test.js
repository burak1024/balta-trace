import { describe, it, expect } from 'vitest';
import { encode, decodeMulti } from '@msgpack/msgpack';
import { flipPose, flipRecording, requestText, BRIDGE, effectiveAlliance } from '../src/core/bridge.js';
import { NT4Client } from '../src/core/nt4.js';
import { startFakeRobot } from '../src/fake/server.mjs';

const F = { w: 16.54, h: 8.07 };

describe('red/blue flipping (PathPlanner 2026: rotational)', () => {
  it('turns a red-side pose into the blue-origin pose PathPlanner expects', () => {
    const p = flipPose({ x: 14, y: 2, rotDeg: 30 }, F);
    expect(p.x).toBeCloseTo(2.54, 9); expect(p.y).toBeCloseTo(6.07, 9); expect(p.rotDeg).toBeCloseTo(-150, 9);
    const back = flipPose(p, F);
    expect(back.x).toBeCloseTo(14, 9); expect(back.y).toBeCloseTo(2, 9); expect(back.rotDeg).toBeCloseTo(30, 9);
  });
  it('flips every sample of a recording and keeps the events', () => {
    const rec = { samples: [{ t: 0, x: 15, y: 1, rotDeg: 180 }, { t: 20, x: 14, y: 1.5, rotDeg: 170 }], events: [{ t: 5, name: 'Intake', sampleIndex: 0 }] };
    const out = flipRecording(rec, F);
    expect(out.samples[0]).toMatchObject({ t: 0 }); expect(out.samples[0].x).toBeCloseTo(1.54, 9); expect(out.samples[0].rotDeg).toBeCloseTo(0, 9);
    expect(out.events).toEqual(rec.events);
    expect(rec.samples[0].x).toBe(15); // input untouched
  });
  it('picks the alliance: a fixed choice wins, auto follows the robot, unknown is blue', () => {
    expect(effectiveAlliance('red', false)).toBe('red');
    expect(effectiveAlliance('blue', true)).toBe('blue');
    expect(effectiveAlliance('auto', true)).toBe('red');
    expect(effectiveAlliance('auto', undefined)).toBe('blue');
  });
  it('builds request strings the robot bridge understands', () => {
    expect(requestText(7, 'goto')).toBe('7 goto');
    expect(BRIDGE).toEqual({ target: '/BaltaTrace/Target', request: '/BaltaTrace/Request', status: '/BaltaTrace/Status' });
  });
});

class FakeWS {
  constructor() { this.sent = []; FakeWS.last = this; }
  send(d) { this.sent.push(d); }
  close() { this.onclose && this.onclose(); }
}

describe('NT4Client publishing', () => {
  it('announces a publisher on connect and sends values as msgpack', () => {
    const c = new NT4Client('ws://x', { WebSocketImpl: FakeWS, decodeMulti, encode });
    c.publish('/BaltaTrace/Target', 'double[]');
    c.connect(); FakeWS.last.onopen();
    const pub = JSON.parse(FakeWS.last.sent.find((s) => typeof s === 'string' && s.includes('"publish"')))[0];
    expect(pub.params).toMatchObject({ name: '/BaltaTrace/Target', type: 'double[]' });
    expect(c.setValue('/BaltaTrace/Target', [1, 2, 90])).toBe(true);
    const [msg] = decodeMulti(FakeWS.last.sent.at(-1));
    expect(msg).toEqual([pub.params.pubuid, 0, 17, [1, 2, 90]]);
  });
  it('does nothing while disconnected or for an unknown topic', () => {
    const c = new NT4Client('ws://x', { WebSocketImpl: FakeWS, decodeMulti, encode });
    c.publish('/a', 'string');
    expect(c.setValue('/a', 'x')).toBe(false);
    expect(c.setValue('/nope', 'x')).toBe(false);
  });
});

describe('fake robot answers the Balta Trace bridge topics like the robot code', () => {
  it('reset teleports, goto drives there, status is published', async () => {
    const srv = await startFakeRobot({ port: 5897 });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const c = new NT4Client('ws://localhost:5897/nt/test', { WebSocketImpl: WebSocket, decodeMulti, encode });
      const poses = [], statuses = [];
      c.subscribe('/Pose/robotPose', (v) => poses.push(v));
      c.subscribe(BRIDGE.status, (v) => statuses.push(v));
      c.publish(BRIDGE.target, 'double[]'); c.publish(BRIDGE.request, 'string');
      c.connect(); await sleep(300);
      c.setValue(BRIDGE.target, [2, 3, 90]); c.setValue(BRIDGE.request, requestText(1, 'reset'));
      await sleep(200);
      expect(poses.at(-1)[0]).toBeCloseTo(2, 6); expect(poses.at(-1)[1]).toBeCloseTo(3, 6); expect(poses.at(-1)[2]).toBeCloseTo(90, 6);
      expect(statuses.at(-1)).toMatch(/reset/);
      c.setValue(BRIDGE.target, [3, 3, 0]); c.setValue(BRIDGE.request, requestText(2, 'goto'));
      await sleep(1200);
      expect(poses.at(-1)[0]).toBeCloseTo(3, 1); expect(poses.at(-1)[2]).toBeCloseTo(0, 0);
      expect(statuses.at(-1)).toBe('arrived');
      c.close();
    } finally { srv.close(); }
  });
});

describe('fake robot on the 2026 field', () => {
  it('drives around the HUB to the start and stops at the trench wall', async () => {
    const { fieldObstacles, blockedAt } = await import('../src/core/obstacles.js');
    const F26 = { id: '2026-rebuilt', w: 16.54, h: 8.07 }, obs = fieldObstacles(F26);
    const srv = await startFakeRobot({ port: 5896 });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const c = new NT4Client('ws://localhost:5896/nt/test', { WebSocketImpl: WebSocket, decodeMulti, encode });
      const poses = [], statuses = [];
      c.subscribe('/Pose/robotPose', (v) => poses.push(v));
      c.subscribe(BRIDGE.status, (v) => statuses.push(v));
      c.publish(BRIDGE.target, 'double[]'); c.publish(BRIDGE.request, 'string');
      c.connect(); await sleep(300);
      c.sendText('bt-spawn', { x: 2, y: 4.03, heading: 0, field: F26, robotHalf: 0.45 });
      await sleep(150);
      c.setValue(BRIDGE.target, [7, 4.03, 0]); c.setValue(BRIDGE.request, requestText(1, 'goto'));
      for (let i = 0; i < 60 && statuses.at(-1) !== 'arrived'; i++) await sleep(100);
      expect(statuses.at(-1)).toBe('arrived');
      expect(poses.at(-1)[0]).toBeCloseTo(7, 2);
      expect(poses.some((p) => blockedAt({ x: p[0], y: p[1] }, obs, 0.44, F26))).toBe(false); // never through the HUB
      // under the trench, pushing sideways toward the bump: the trench side stops it
      c.sendText('bt-spawn', { x: 4.6, y: 0.8, heading: 0, field: F26, robotHalf: 0.45 });
      await sleep(100);
      for (let i = 0; i < 15; i++) { c.sendText('bt-drive', { vx: 0, vy: 3, omega: 0 }); await sleep(40); }
      expect(poses.at(-1)[1]).toBeLessThan(1.0);
      c.close();
    } finally { srv.close(); }
  }, 15000);
});
