import { describe, it, expect } from 'vitest';
import { encode, decodeMulti } from '@msgpack/msgpack';
import { teamToAddress } from '../src/core/address.js';
import { NT4Client, PoseWatcher, decodePose } from '../src/core/nt4.js';

describe('teamToAddress', () => {
  it('5 digit', () => expect(teamToAddress(10213)).toBe('10.102.13.2'));
  it('3 digit', () => expect(teamToAddress(254)).toBe('10.2.54.2'));
  it('4 digit', () => expect(teamToAddress(1234)).toBe('10.12.34.2'));
});

class FakeWS {
  constructor(url, protocols) { this.url = url; this.protocols = protocols; this.sent = []; FakeWS.last = this; }
  send(d) { this.sent.push(d); }
  close() { this.closedByClient = true; this.onclose && this.onclose(); }
  open() { this.onopen && this.onopen(); }
  text(obj) { this.onmessage({ data: JSON.stringify(obj) }); }
  bin(arr) { this.onmessage({ data: encode(arr).buffer }); }
}

function pose2dBytes(x, y, rad) {
  const b = new ArrayBuffer(24); const v = new DataView(b);
  v.setFloat64(0, x, true); v.setFloat64(8, y, true); v.setFloat64(16, rad, true);
  return new Uint8Array(b);
}

describe('NT4Client', () => {
  it('subscribes on open and delivers values by topic', () => {
    const c = new NT4Client('ws://x:5810/nt/balta-trace', { WebSocketImpl: FakeWS, decodeMulti });
    const got = [];
    c.subscribe('/Pose/robotPose', (v, ts) => got.push([v, ts]));
    c.connect();
    const ws = FakeWS.last;
    ws.open();
    const msgs = JSON.parse(ws.sent[0]);
    expect(msgs[0].method).toBe('subscribe');
    expect(msgs[0].params.topics).toEqual(['/Pose/robotPose']);
    ws.text([{ method: 'announce', params: { name: '/Pose/robotPose', id: 7, type: 'double[]', properties: {} } }]);
    ws.bin([7, 1000, 17, [1, 2, 90]]);
    expect(got).toEqual([[[1, 2, 90], 1000]]);
  });
  it('reports status changes', () => {
    const c = new NT4Client('ws://x', { WebSocketImpl: FakeWS, decodeMulti });
    const s = [];
    c.onStatus((st) => s.push(st));
    c.connect(); FakeWS.last.open(); FakeWS.last.close();
    expect(s).toEqual(['connecting', 'connected', 'disconnected']);
  });
});

describe('decodePose', () => {
  it('double[] x,y,deg', () => expect(decodePose('double[]', [1, 2, 90])).toEqual({ x: 1, y: 2, rotDeg: 90 }));
  it('struct:Pose2d bytes (radians)', () => {
    const p = decodePose('struct:Pose2d', pose2dBytes(3, 4, Math.PI / 2));
    expect(p.x).toBe(3); expect(p.y).toBe(4); expect(p.rotDeg).toBeCloseTo(90, 9);
  });
  it('bad value -> null', () => expect(decodePose('double[]', [1])).toBeNull());
});

describe('PoseWatcher', () => {
  it('poseTimeout: goes stale after 2000ms without data', () => {
    let now = 0;
    const subs = {};
    const client = { subscribe: (t, cb) => { subs[t] = cb; }, topicType: () => 'double[]' };
    const w = new PoseWatcher(client, '/Pose/robotPose', { now: () => now });
    expect(w.status).toBe('stale');
    subs['/Pose/robotPose']([1, 2, 3], 0);
    expect(w.status).toBe('ok');
    expect(w.latest).toEqual({ x: 1, y: 2, rotDeg: 3 });
    now = 1999; expect(w.status).toBe('ok');
    now = 2001; expect(w.status).toBe('stale');
  });
});

describe('NT4Client socket lifecycle', () => {
  it('close() does not trigger a reconnect-worthy status from a stale socket, and stale messages are ignored', () => {
    const c = new NT4Client('ws://x', { WebSocketImpl: FakeWS, decodeMulti });
    const got = [];
    c.subscribe('/t', (v) => got.push(v));
    c.connect(); const first = FakeWS.last; first.open();
    first.text([{ method: 'announce', params: { name: '/t', id: 1, type: 'double[]', properties: {} } }]);
    c.connect(); const second = FakeWS.last;
    expect(first.closedByClient).toBe(true);
    second.open();
    const statuses = [];
    c.onStatus((s) => statuses.push(s));
    first.onclose && first.onclose();          // late close event from the old socket
    first.onmessage && first.onmessage({ data: encode([1, 0, 17, [9, 9, 9]]).buffer });
    expect(statuses).toEqual([]);              // still connected via second socket
    expect(c.status).toBe('connected');
    expect(got).toEqual([]);
  });
});

import { pickPoseTopic } from '../src/core/nt4.js';
describe('pickPoseTopic', () => {
  it('prefers a struct Pose2d named like a robot pose', () => {
    expect(pickPoseTopic([{ name: '/Vision/targetPose', type: 'struct:Pose2d' }, { name: '/DriveState/Pose', type: 'struct:Pose2d' }, { name: '/x', type: 'double' }])).toBe('/DriveState/Pose');
    expect(pickPoseTopic([{ name: '/Pose/robotPose', type: 'double[]' }])).toBe('/Pose/robotPose');
    expect(pickPoseTopic([{ name: '/a', type: 'double' }])).toBe(null);
  });
});

import { startFakeRobot } from '../src/fake/server.mjs';
import WebSocket from 'ws';
describe('fake robot server', () => {
  it('says hello, announces pose topics and drives from bt-drive', async () => {
    const srv = await startFakeRobot({ port: 5899 });
    try {
      const c = new NT4Client('ws://localhost:5899/nt/test', { WebSocketImpl: WebSocket, decodeMulti });
      const poses = [];
      c.subscribe('/Pose/robotPose', (v) => poses.push(v));
      c.connect();
      await new Promise((r) => setTimeout(r, 300));
      expect(c.fakeRobot).toBe(true);
      const topics = await c.listTopics('/', 200);
      expect(topics.map((t) => t.name)).toContain('/DriveState/Pose');
      const x0 = poses.at(-1)[0];
      for (let i = 0; i < 15; i++) { c.sendText('bt-drive', { vx: 2, vy: 0, omega: 0 }); await new Promise((r) => setTimeout(r, 40)); }
      const x1 = poses.at(-1)[0];
      expect(x1).toBeGreaterThan(3.6); // manual mode starts at x=3, 2 m/s for ~0.6 s
      c.close();
      expect(typeof x0).toBe('number');
    } finally { srv.close(); }
  });
});

describe('fake robot spawn', () => {
  it('jumps to the spawn point, parks there, and drives from it', async () => {
    const srv = await startFakeRobot({ port: 5898 });
    try {
      const c = new NT4Client('ws://localhost:5898/nt/test', { WebSocketImpl: WebSocket, decodeMulti });
      const poses = [];
      c.subscribe('/Pose/robotPose', (v) => poses.push(v));
      c.connect();
      await new Promise((r) => setTimeout(r, 300));
      c.sendText('bt-spawn', { x: 0, y: 0, heading: Math.PI / 2, field: { w: 17.548, h: 8.052 } });
      await new Promise((r) => setTimeout(r, 300));
      const parked = poses.at(-1);
      expect(parked[0]).toBeCloseTo(0, 6); expect(parked[1]).toBeCloseTo(0, 6); expect(parked[2]).toBeCloseTo(90, 6);
      await new Promise((r) => setTimeout(r, 300)); // no figure-eight after a spawn
      expect(poses.at(-1)[0]).toBeCloseTo(0, 6);
      for (let i = 0; i < 15; i++) { c.sendText('bt-drive', { vx: 2, vy: 1, omega: 0 }); await new Promise((r) => setTimeout(r, 40)); }
      const moved = poses.at(-1);
      expect(moved[0]).toBeGreaterThan(0.6); expect(moved[1]).toBeGreaterThan(0.3);
      c.close();
    } finally { srv.close(); }
  });
});
