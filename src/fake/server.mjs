// Fake robot NT4 server (used by the "Practice robot" button in the app and by tools/fake-robot.mjs).
// Publishes /DriveState/Pose (struct:Pose2d) and /Pose/robotPose (double[]). It drives a figure-eight by itself
// until Balta Trace sends a spawn point ('bt-spawn') or controller input ('bt-drive'); then it parks or
// drives like a swerve robot.
import { WebSocketServer } from 'ws';
import { encode } from '@msgpack/msgpack';
import { stepPose } from '../core/sticks.js';

export function startFakeRobot({ port = 5810, log = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const wss = new WebSocketServer({ port, handleProtocols: (p) => [...p][0] });
    const TOPICS = [
      { name: '/DriveState/Pose', id: 1, type: 'struct:Pose2d' },
      { name: '/Pose/robotPose', id: 2, type: 'double[]' },
      { name: '/DriveState/Speeds', id: 3, type: 'struct:ChassisSpeeds' },
    ];
    const t0 = Date.now();
    let manual = false, cmd = { vx: 0, vy: 0, omega: 0 }, lastCmd = 0;
    let pose = { x: 3, y: 4.03, heading: 0 }, field;
    
    function auto(t) {
      const x = 8.27 + 5 * Math.sin(t * 0.4), y = 4.03 + 2.5 * Math.sin(t * 0.8);
      return { x, y, heading: Math.atan2(2.5 * 0.8 * Math.cos(t * 0.8), 5 * 0.4 * Math.cos(t * 0.4)) };
    }
    const sim = setInterval(() => {
      if (!manual) { pose = auto((Date.now() - t0) / 1000); return; }
      const c = Date.now() - lastCmd > 300 ? { vx: 0, vy: 0, omega: 0 } : cmd; // stop if the app stops sending
      pose = stepPose(pose, c, 0.02, field);
    }, 20);
    
    wss.on('connection', (ws) => {
      log('clients', wss.clients.size);
      ws.send(JSON.stringify([{ method: 'bt-hello', params: { fakeRobot: true } }]));
      const subscribed = new Set();
      ws.on('message', (data, isBinary) => {
        if (isBinary) return;
        let msgs; try { msgs = JSON.parse(data.toString()); } catch { return; }
        for (const m of msgs) {
          if (m.method === 'bt-spawn') {
            const p = m.params || {}, num = (v) => typeof v === 'number' && Number.isFinite(v);
            if (num(p.x) && num(p.y)) {
              pose = { x: p.x, y: p.y, heading: num(p.heading) ? p.heading : 0 };
              if (p.field && num(p.field.w) && num(p.field.h)) field = { w: p.field.w, h: p.field.h, margin: 0.45 };
              manual = true; cmd = { vx: 0, vy: 0, omega: 0 };
              log(`spawned at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`);
            }
            continue;
          }
          if (m.method === 'bt-drive') {
            const p = m.params || {};
            cmd = { vx: +p.vx || 0, vy: +p.vy || 0, omega: +p.omega || 0 }; lastCmd = Date.now();
            if (!manual) { manual = true; log('controller driving — figure-eight off'); }
            continue;
          }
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
      }, 20);
      ws.on('close', () => { clearInterval(timer); log('clients', wss.clients.size); });
    });
    
    wss.on('listening', () => resolve({ port, close: () => { clearInterval(sim); for (const c of wss.clients) c.terminate(); wss.close(); } }));
    wss.on('error', reject);
  });
}
