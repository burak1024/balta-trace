// Fake robot NT4 server (used by the "Practice robot" button in the app and by tools/fake-robot.mjs).
// Publishes /DriveState/Pose (struct:Pose2d) and /Pose/robotPose (double[]). It drives a figure-eight by itself
// until Balta Trace sends a spawn point ('bt-spawn') or controller input ('bt-drive'); then it parks or
// drives like a swerve robot. It also answers the /BaltaTrace bridge topics like the robot code's
// BaltaTraceBridge: "reset" puts it on /BaltaTrace/Target, "goto" drives it there.
import { WebSocketServer } from 'ws';
import { encode, decodeMulti } from '@msgpack/msgpack';
import { stepPose } from '../core/sticks.js';
import { fieldObstacles, moveWithCollisions, buildGrid, findRoute } from '../core/obstacles.js';

export function startFakeRobot({ port = 5810, log = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const wss = new WebSocketServer({ port, handleProtocols: (p) => [...p][0] });
    const TOPICS = [
      { name: '/DriveState/Pose', id: 1, type: 'struct:Pose2d' },
      { name: '/Pose/robotPose', id: 2, type: 'double[]' },
      { name: '/DriveState/Speeds', id: 3, type: 'struct:ChassisSpeeds' },
      { name: '/BaltaTrace/Status', id: 4, type: 'string' },
    ];
    const t0 = Date.now();
    let manual = false, cmd = { vx: 0, vy: 0, omega: 0 }, lastCmd = 0;
    let pose = { x: 3, y: 4.03, heading: 0 }, field;
    let target = null, lastReq = '', goto = null, status = 'ready', statusSeq = 0;
    const setStatus = (s) => { status = s; statusSeq++; };
    // field walls, HUB, TRENCH sides and TOWER (from Balta Trace's 'bt-world' / 'bt-spawn')
    const world = { obs: [], r: 0.45, grid: null };
    function setWorld(p) {
      const num = (v) => typeof v === 'number' && Number.isFinite(v);
      if (!p.field || !num(p.field.w) || !num(p.field.h)) return;
      field = { w: p.field.w, h: p.field.h };
      world.r = num(p.robotHalf) && p.robotHalf > 0.1 && p.robotHalf < 1 ? p.robotHalf : 0.45;
      world.obs = fieldObstacles({ id: String(p.field.id || ''), ...field }, { robotHeightCm: p.robotHeightCm });
      world.grid = null;
    }
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    function bridge(req) {
      if (req === lastReq) return; lastReq = req;
      const action = String(req).trim().split(/\s+/)[1] || '';
      if (action === 'cancel') { goto = null; setStatus('stopped'); return; }
      if (!target) { setStatus('refused: no target'); return; }
      if (action === 'reset') { goto = null; pose = { ...target }; manual = true; cmd = { vx: 0, vy: 0, omega: 0 }; setStatus(`pose reset to ${target.x.toFixed(2)}, ${target.y.toFixed(2)}`); }
      else if (action === 'goto') {
        const f = field || { w: 16.54, h: 8.07 };
        world.grid ||= buildGrid(f, world.obs, { r: world.r });
        const route = findRoute(world.grid, pose, target);
        if (!route) { goto = null; setStatus('refused: no way to get there'); return; }
        goto = { route, i: 1, heading: target.heading, stuck: 0 }; manual = true;
        setStatus(`driving to ${target.x.toFixed(2)}, ${target.y.toFixed(2)}`);
      }
    }
    
    function auto(t) {
      const x = 8.27 + 5 * Math.sin(t * 0.4), y = 4.03 + 2.5 * Math.sin(t * 0.8);
      return { x, y, heading: Math.atan2(2.5 * 0.8 * Math.cos(t * 0.8), 5 * 0.4 * Math.cos(t * 0.4)) };
    }
    const sim = setInterval(() => {
      if (!manual) { pose = auto((Date.now() - t0) / 1000); return; }
      const c = Date.now() - lastCmd > 300 ? { vx: 0, vy: 0, omega: 0 } : cmd; // stop if the app stops sending
      if (goto && (c.vx || c.vy || c.omega)) { goto = null; setStatus('stopped'); } // the driver took over
      const f = field || { w: 16.54, h: 8.07 };
      if (goto) {
        // follow the planned route point by point, turning toward the target heading on the way
        const wp = goto.route[goto.i], dx = wp.x - pose.x, dy = wp.y - pose.y, d = Math.hypot(dx, dy);
        const dh = wrap(goto.heading - pose.heading), v = Math.min(2, d / 0.02), w = Math.max(-4, Math.min(4, dh / 0.02));
        const next = { x: pose.x + (d ? dx / d * v * 0.02 : 0), y: pose.y + (d ? dy / d * v * 0.02 : 0), heading: pose.heading + w * 0.02 };
        const moved = moveWithCollisions(pose, next, world.obs, world.r, f);
        const still = Math.hypot(moved.x - pose.x, moved.y - pose.y) < 1e-4 && Math.abs(wrap(moved.heading - pose.heading)) < 1e-4;
        goto.stuck = (d > 0.01 || Math.abs(dh) > 0.01) && still ? goto.stuck + 1 : 0;
        pose = moved;
        if (goto.stuck > 50) { goto = null; setStatus('stopped: blocked'); return; }
        if (d < 0.01 && goto.i < goto.route.length - 1) goto.i++;
        else if (d < 0.01 && Math.abs(dh) < 0.01) { pose = { x: wp.x, y: wp.y, heading: goto.heading }; goto = null; setStatus('arrived'); }
        return;
      }
      pose = moveWithCollisions(pose, stepPose(pose, c, 0.02, { ...f, margin: world.r }), world.obs, world.r, f);
    }, 20);
    
    wss.on('connection', (ws) => {
      log('clients', wss.clients.size);
      ws.send(JSON.stringify([{ method: 'bt-hello', params: { fakeRobot: true } }]));
      const subscribed = new Set(), pubNames = new Map();
      let sentStatus = -1;
      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          for (const msg of decodeMulti(new Uint8Array(data))) {
            if (!Array.isArray(msg) || msg.length < 4) continue;
            const name = pubNames.get(msg[0]), v = msg[3];
            if (name === '/BaltaTrace/Target' && Array.isArray(v) && v.length >= 3 && v.every(Number.isFinite)) target = { x: v[0], y: v[1], heading: v[2] * Math.PI / 180 };
            else if (name === '/BaltaTrace/Request' && typeof v === 'string') bridge(v);
          }
          return;
        }
        let msgs; try { msgs = JSON.parse(data.toString()); } catch { return; }
        for (const m of msgs) {
          if (m.method === 'bt-spawn') {
            const p = m.params || {}, num = (v) => typeof v === 'number' && Number.isFinite(v);
            if (num(p.x) && num(p.y)) {
              pose = { x: p.x, y: p.y, heading: num(p.heading) ? p.heading : 0 };
              setWorld(p); goto = null;
              manual = true; cmd = { vx: 0, vy: 0, omega: 0 };
              log(`spawned at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`);
            }
            continue;
          }
          if (m.method === 'bt-world') { setWorld(m.params || {}); continue; }
          if (m.method === 'bt-drive') {
            const p = m.params || {};
            cmd = { vx: +p.vx || 0, vy: +p.vy || 0, omega: +p.omega || 0 }; lastCmd = Date.now();
            if (!manual) { manual = true; log('controller driving — figure-eight off'); }
            continue;
          }
          if (m.method === 'publish') { pubNames.set(m.params.pubuid, m.params.name); continue; }
          if (m.method !== 'subscribe') continue;
          const opts = m.params.options || {};
          const want = (t) => m.params.topics.some((q) => (opts.prefix ? t.name.startsWith(q) : t.name === q));
          const ann = [];
          for (const t of TOPICS) if (want(t)) {
            if (!opts.topicsonly) subscribed.add(t.id);
            ann.push({ method: 'announce', params: { name: t.name, id: t.id, type: t.type, properties: {} } });
          }
          if (ann.length) ws.send(JSON.stringify(ann));
        }
      });
      const timer = setInterval(() => {
        const p = pose, ts = (Date.now() - t0) * 1000;
        if (subscribed.has(1)) {
          const b = Buffer.alloc(24); b.writeDoubleLE(p.x, 0); b.writeDoubleLE(p.y, 8); b.writeDoubleLE(p.heading, 16);
          ws.send(encode([1, ts, 5, new Uint8Array(b)]));
        }
        if (subscribed.has(2)) ws.send(encode([2, ts, 17, [p.x, p.y, p.heading * 180 / Math.PI]]));
        if (subscribed.has(4) && sentStatus !== statusSeq) { ws.send(encode([4, ts, 4, status])); sentStatus = statusSeq; }
      }, 20);
      ws.on('close', () => { clearInterval(timer); log('clients', wss.clients.size); });
    });
    
    wss.on('listening', () => resolve({ port, close: () => { clearInterval(sim); for (const c of wss.clients) c.terminate(); wss.close(); } }));
    wss.on('error', reject);
  });
}
