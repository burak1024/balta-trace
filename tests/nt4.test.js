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
