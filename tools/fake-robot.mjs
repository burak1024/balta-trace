// Fake robot for testing Balta Trace without hardware: an NT4 server on localhost:5810
// that publishes /DriveState/Pose (struct:Pose2d) and /Pose/robotPose (double[]) driving a figure-eight.
// Run: node tools/fake-robot.mjs   then set Settings → Robot address = localhost
import { WebSocketServer } from 'ws';
import { encode } from '@msgpack/msgpack';

const wss = new WebSocketServer({ port: 5810, handleProtocols: (p) => [...p][0] });
const TOPICS = [
  { name: '/DriveState/Pose', id: 1, type: 'struct:Pose2d' },
  { name: '/Pose/robotPose', id: 2, type: 'double[]' },
];
const t0 = Date.now();
function pose() {
  const t = (Date.now() - t0) / 1000;
  const x = 8.27 + 5 * Math.sin(t * 0.4), y = 4.03 + 2.5 * Math.sin(t * 0.8);
  const heading = Math.atan2(2.5 * 0.8 * Math.cos(t * 0.8), 5 * 0.4 * Math.cos(t * 0.4));
  return { x, y, heading };
}
wss.on('connection', (ws) => {
  console.log('clients', wss.clients.size);
  const subscribed = new Set();
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    for (const m of JSON.parse(data.toString())) {
      if (m.method !== 'subscribe') continue;
      const ann = [];
      for (const t of TOPICS) if (m.params.topics.includes(t.name)) { subscribed.add(t.id); ann.push({ method: 'announce', params: { name: t.name, id: t.id, type: t.type, properties: {} } }); }
      if (ann.length) ws.send(JSON.stringify(ann));
    }
  });
  const timer = setInterval(() => {
    const p = pose(), ts = (Date.now() - t0) * 1000;
    if (subscribed.has(1)) {
      const b = Buffer.alloc(24); b.writeDoubleLE(p.x, 0); b.writeDoubleLE(p.y, 8); b.writeDoubleLE(p.heading, 16);
      ws.send(encode([1, ts, 5, new Uint8Array(b)]));
    }
    if (subscribed.has(2)) ws.send(encode([2, ts, 17, [p.x, p.y, p.heading * 180 / Math.PI]]));
  }, 20);
  ws.on('close', () => { clearInterval(timer); console.log('clients', wss.clients.size); });
});
console.log('Fake robot NT4 server on ws://localhost:5810 — set Balta Trace Settings → Robot address = localhost');
