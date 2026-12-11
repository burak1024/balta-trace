// Minimal NetworkTables 4 client (subscribe + simple publish) + robot pose decoding.
// WebSocket implementation and msgpack decodeMulti are injected so this runs in tests and in Electron.

export class NT4Client {
  constructor(url, { WebSocketImpl, decodeMulti, encode }) {
    this.url = url; this.WS = WebSocketImpl; this.decodeMulti = decodeMulti; this.encode = encode;
    this.pubs = new Map(); this.nextPubUid = 1;
    this.ws = null; this.subs = new Map(); this.idToName = new Map(); this.types = new Map();
    this.statusCbs = []; this.status = 'disconnected'; this.nextUid = 1; this.closed = false;
    this.fakeRobot = false; // set when the Balta Trace fake robot says hello
  }
  onStatus(cb) { this.statusCbs.push(cb); }
  setStatus(s) { if (s === this.status) return; this.status = s; for (const cb of this.statusCbs) cb(s); }
  topicType(name) { return this.types.get(name); }

  // all: true = every value (events); otherwise the latest value every 20 ms
  subscribe(topic, cb, { all = false } = {}) {
    const entry = { uid: this.nextUid++, cb, all };
    this.subs.set(topic, entry);
    if (this.status === 'connected') this.sendSubscribe(topic, entry.uid, all);
  }
  sendSubscribe(topic, uid, all = false) {
    this.ws.send(JSON.stringify([{ method: 'subscribe', params: { topics: [topic], subuid: uid, options: all ? { all: true } : { periodic: 0.02, all: false } } }]));
  }

  // Publish a topic (re-announced after every reconnect). Values are sent with setValue().
  publish(name, type) {
    if (this.pubs.has(name)) return;
    const pub = { uid: this.nextPubUid++, type };
    this.pubs.set(name, pub);
    if (this.status === 'connected') this.sendPublish(name, pub);
  }
  sendPublish(name, pub) {
    this.ws.send(JSON.stringify([{ method: 'publish', params: { name, pubuid: pub.uid, type: pub.type, properties: {} } }]));
  }
  // Send a value for a published topic. Returns false when it could not be sent.
  setValue(name, value) {
    const pub = this.pubs.get(name);
    if (!pub || this.status !== 'connected' || !this.ws || !this.encode) return false;
    this.ws.send(this.encode([pub.uid, 0, NT_TYPE_IDS[pub.type], value]));
    return true;
  }

  // Send a raw text message (used only for the fake robot's 'bt-drive').
  sendText(method, params) {
    if (this.status === 'connected' && this.ws) this.ws.send(JSON.stringify([{ method, params }]));
  }

  // Ask the server which topics exist under a prefix: resolves to [{ name, type }] after waitMs.
  listTopics(prefix = '', waitMs = 700) {
    if (this.status !== 'connected') return Promise.resolve([]);
    this.ws.send(JSON.stringify([{ method: 'subscribe', params: { topics: [prefix], subuid: this.nextUid++, options: { topicsonly: true, prefix: true } } }]));
    return new Promise((res) => setTimeout(() => res([...this.types].filter(([n]) => n.startsWith(prefix)).map(([name, type]) => ({ name, type }))), waitMs));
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
      for (const [name, p] of this.pubs) this.sendPublish(name, p);
      for (const [topic, e] of this.subs) this.sendSubscribe(topic, e.uid, e.all);
    };
    ws.onclose = () => { if (!live()) return; this.idToName.clear(); this.fakeRobot = false; this.setStatus('disconnected'); };
    ws.onerror = () => { /* onclose follows */ };
    ws.onmessage = (ev) => {
      if (!live()) return;
      if (typeof ev.data === 'string') {
        for (const m of JSON.parse(ev.data)) {
          if (m.method === 'bt-hello') this.fakeRobot = true;
          else if (m.method === 'announce') { this.idToName.set(m.params.id, m.params.name); this.types.set(m.params.name, m.params.type); }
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

const NT_TYPE_IDS = { boolean: 0, double: 1, int: 2, float: 3, string: 4, 'double[]': 17, 'int[]': 18, 'string[]': 20 };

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

// Pick the most likely robot pose topic from a topic list.
export function pickPoseTopic(topics) {
  const score = (t) => (t.type === 'struct:Pose2d' ? 3 : t.type === 'double[]' ? 1 : 0) + (/pose/i.test(t.name) ? 2 : 0) + (/drive|robot/i.test(t.name) ? 1 : 0) - (/target|vision|tag|camera|setpoint/i.test(t.name) ? 3 : 0);
  const ok = topics.filter((t) => (t.type === 'struct:Pose2d' || (t.type === 'double[]' && /pose/i.test(t.name))));
  return ok.sort((a, b) => score(b) - score(a))[0]?.name || null;
}
