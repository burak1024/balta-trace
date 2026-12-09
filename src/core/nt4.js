// Minimal NetworkTables 4 client (subscribe-only) + robot pose decoding.
// WebSocket implementation and msgpack decodeMulti are injected so this runs in tests and in Electron.

export class NT4Client {
  constructor(url, { WebSocketImpl, decodeMulti }) {
    this.url = url; this.WS = WebSocketImpl; this.decodeMulti = decodeMulti;
    this.ws = null; this.subs = new Map(); this.idToName = new Map(); this.types = new Map();
    this.statusCbs = []; this.status = 'disconnected'; this.nextUid = 1; this.closed = false;
  }
  onStatus(cb) { this.statusCbs.push(cb); }
  setStatus(s) { if (s === this.status) return; this.status = s; for (const cb of this.statusCbs) cb(s); }
  topicType(name) { return this.types.get(name); }

  subscribe(topic, cb) {
    const entry = { uid: this.nextUid++, cb };
    this.subs.set(topic, entry);
    if (this.status === 'connected') this.sendSubscribe(topic, entry.uid);
  }
  sendSubscribe(topic, uid) {
    this.ws.send(JSON.stringify([{ method: 'subscribe', params: { topics: [topic], subuid: uid, options: { periodic: 0.02, all: false } } }]));
  }

  connect() {
    this.closed = false;
    this.setStatus('connecting');
    let ws;
    try { ws = new this.WS(this.url, ['v4.1.networktables.first.wpi.edu', 'networktables.first.wpi.edu']); }
    catch { this.setStatus('disconnected'); return; }
    if (this.ws) { const old = this.ws; this.ws = null; old.close(); }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    const live = () => this.ws === ws; // ignore events from a socket we already replaced
    ws.onopen = () => {
      if (!live()) return;
      this.setStatus('connected');
      for (const [topic, e] of this.subs) this.sendSubscribe(topic, e.uid);
    };
    ws.onclose = () => { if (!live()) return; this.idToName.clear(); this.setStatus('disconnected'); };
    ws.onerror = () => { /* onclose follows */ };
    ws.onmessage = (ev) => {
      if (!live()) return;
      if (typeof ev.data === 'string') {
        for (const m of JSON.parse(ev.data)) {
          if (m.method === 'announce') { this.idToName.set(m.params.id, m.params.name); this.types.set(m.params.name, m.params.type); }
          else if (m.method === 'unannounce') this.idToName.delete(m.params.id);
        }
        return;
      }
      for (const msg of this.decodeMulti(new Uint8Array(ev.data))) {
        if (!Array.isArray(msg) || msg.length < 4) continue;
        const [id, ts, , value] = msg;
        const name = this.idToName.get(id);
        const sub = name && this.subs.get(name);
        if (sub) sub.cb(value, ts);
      }
    };
  }
  close() {
    this.closed = true;
    const ws = this.ws; this.ws = null;
    if (ws) ws.close();
    this.setStatus('disconnected');
  }
}

// Decode a pose value: double[] [x, y, deg] (CTRE /Pose/robotPose) or struct:Pose2d (x, y, radians, little-endian).
export function decodePose(type, value) {
  if (Array.isArray(value)) {
    if (value.length < 3 || !value.slice(0, 3).every(Number.isFinite)) return null;
    return { x: value[0], y: value[1], rotDeg: value[2] };
  }
  if (value instanceof Uint8Array && value.byteLength >= 24 && (!type || type.startsWith('struct:Pose2d') || type === 'raw')) {
    const v = new DataView(value.buffer, value.byteOffset, value.byteLength);
    return { x: v.getFloat64(0, true), y: v.getFloat64(8, true), rotDeg: v.getFloat64(16, true) * 180 / Math.PI };
  }
  return null;
}

export class PoseWatcher {
  constructor(client, topic, { timeoutMs = 2000, now = () => Date.now() } = {}) {
    this.timeoutMs = timeoutMs; this.now = now; this.latest = null; this.lastAt = -Infinity;
    client.subscribe(topic, (value) => {
      const p = decodePose(client.topicType(topic), value);
      if (p) { this.latest = p; this.lastAt = this.now(); }
    });
  }
  get status() { return this.now() - this.lastAt <= this.timeoutMs ? 'ok' : 'stale'; }
}
