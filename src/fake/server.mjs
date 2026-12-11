// Fake robot NT4 server (used by the "Practice robot" button in the app and by tools/fake-robot.mjs).
// Publishes /DriveState/Pose (struct:Pose2d) and /Pose/robotPose (double[]). It drives a figure-eight by itself
// until Balta Trace sends a spawn point ('bt-spawn') or controller input ('bt-drive'); then it parks or
// drives like a swerve robot. It also answers the /BaltaTrace bridge topics like the robot code's
// BaltaTraceBridge: "reset" puts it on /BaltaTrace/Target, "goto" drives it there.
import { WebSocketServer } from 'ws';
import { encode, decodeMulti } from '@msgpack/msgpack';
import { stepPose } from '../core/sticks.js';
import { fieldObstacles, moveWithCollisions, buildGrid, findRoute } from '../core/obstacles.js';
import { AUTO, autoPaths, autoStartPose, runSteps } from '../core/autotest.js';

export function startFakeRobot({ port = 5810, log = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const wss = new WebSocketServer({ port, handleProtocols: (p) => [...p][0] });
    const TOPICS = [
      { name: '/DriveState/Pose', id: 1, type: 'struct:Pose2d' },
      { name: '/Pose/robotPose', id: 2, type: 'double[]' },
      { name: '/DriveState/Speeds', id: 3, type: 'struct:ChassisSpeeds' },
      { name: '/BaltaTrace/Status', id: 4, type: 'string' },
      { name: AUTO.status, id: 5, type: 'string' },
      { name: AUTO.event, id: 6, type: 'string' },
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
      world.red = !!p.red; // autos run flipped, like PathPlannerLib on the red alliance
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
    // ---- auto test bench (/BaltaTrace/Upload, AutoRequest -> AutoStatus, Event) ----
    let upload = null, run = null, lastAutoReq = '', autoStatus = 'ready', autoSeq = 0;
    const events = []; let eventSeq = 0;
    const setAuto = (s) => { autoStatus = s; autoSeq++; };
    const fireEvent = (name) => { eventSeq++; events.push({ seq: eventSeq, name }); if (events.length > 50) events.shift(); };
    function onUpload(text) {
      let u; try { u = JSON.parse(text); } catch { setAuto('error:upload is not JSON'); return; }
      if (!u || typeof u.id !== 'string' || !Array.isArray(u.files) || !u.files.length) { setAuto('error:bad upload'); return; }
      upload = u; setAuto(`uploaded:${u.id}`);
    }
    function onAutoRequest(req) {
      if (req === lastAutoReq) return; lastAutoReq = req;
      const body = String(req).trim().split(/\s+/).slice(1).join(' ');
      if (body === 'stop') { if (run) { run = null; setAuto('stopped:stop button'); } else setAuto('stopped:nothing running'); return; }
      const m = /^run:(.+?):([0-9a-f]{8})(?::(\d+(?:\.\d+)?))?$/.exec(body);
      if (!m) { setAuto('error:unknown request'); return; }
      const [, name, id] = m, limitS = m[3] ? +m[3] : 0;
      if (!upload || upload.id !== id) { setAuto('refused:this version was not sent to the robot'); return; }
      const autoFile = upload.files.find((f) => f.kind === 'auto' && f.name === name);
      if (!autoFile) { setAuto(`refused:no auto named ${name}`); return; }
      let auto; const paths = {};
      try { auto = JSON.parse(autoFile.text); for (const f of upload.files) if (f.kind === 'path') paths[f.name] = JSON.parse(f.text); } catch { setAuto('error:could not read the auto'); return; }
      const missing = autoPaths(auto).filter((n) => !paths[n]);
      if (missing.length) { setAuto(`error:missing path ${missing[0]}`); return; }
      const f = field || { w: 16.54, h: 8.07 };
      let start = autoStartPose(auto, paths), steps = runSteps(auto, paths);
      if (world.red && start) {
        start = { x: f.w - start.x, y: f.h - start.y, rotDeg: start.rotDeg + 180 };
        steps = steps.map((s) => (s.points ? { ...s, points: s.points.map((q) => ({ x: f.w - q.x, y: f.h - q.y })), headings: s.headings && s.headings.map((d) => d + 180), startDeg: s.startDeg + 180, endDeg: s.endDeg + 180 } : s));
      }
      if (!start || !steps.some((s) => s.points)) { setAuto('refused:the auto has no paths'); return; }
      const away = Math.hypot(start.x - pose.x, start.y - pose.y), turn = Math.abs(wrap(start.rotDeg * Math.PI / 180 - pose.heading)) * 180 / Math.PI;
      if (away > AUTO.startTolM || turn > AUTO.startTolDeg) { setAuto(`refused:not at start (${away.toFixed(1)} m, ${Math.round(turn)} deg away)`); return; }
      goto = null; manual = true; cmd = { vx: 0, vy: 0, omega: 0 };
      pose = { x: start.x, y: start.y, heading: start.rotDeg * Math.PI / 180 }; // PathPlanner resets odometry to the start
      run = { name, steps, si: 0, pi: 0, t0: Date.now(), stuck: 0, limitS };
      setAuto(`running:${name}`);
    }
    function stepRun(c, f) {
      if (c.vx || c.vy || c.omega) { run = null; setAuto('stopped:driver took over'); return; }
      if (run.limitS && (Date.now() - run.t0) / 1000 >= run.limitS) { setAuto(`stopped:time limit (${run.limitS} s)`); run = null; return; }
      while (run && run.si < run.steps.length && run.steps[run.si].event) { run.si++; run.pi = 0; } // named commands: not reported (like the real robot)
      if (run.si >= run.steps.length) { const s = (Date.now() - run.t0) / 1000; setAuto(`done:${run.name}:${s.toFixed(2)}`); run = null; return; }
      const st = run.steps[run.si];
      if (run.pi === 0) for (const e of st.events) if (e.at === 0) fireEvent(e.name);
      let budget = st.maxV * 0.02, p = { ...pose };
      while (budget > 0 && run.pi < st.points.length - 1) {
        const tgt = st.points[run.pi + 1], d = Math.hypot(tgt.x - p.x, tgt.y - p.y);
        if (d <= budget) { p.x = tgt.x; p.y = tgt.y; budget -= d; run.pi++; for (const e of st.events) if (e.at === run.pi) fireEvent(e.name); }
        else { p.x += (tgt.x - p.x) / d * budget; p.y += (tgt.y - p.y) / d * budget; budget = 0; }
      }
      if (st.headings) { // follow the rotation targets like PathPlannerLib, between the two nearest points
        const a = st.headings[run.pi] * Math.PI / 180, b = st.headings[Math.min(run.pi + 1, st.points.length - 1)] * Math.PI / 180;
        const seg = run.pi < st.points.length - 1 ? Math.hypot(st.points[run.pi + 1].x - st.points[run.pi].x, st.points[run.pi + 1].y - st.points[run.pi].y) : 0;
        const t = seg ? Math.min(1, Math.hypot(p.x - st.points[run.pi].x, p.y - st.points[run.pi].y) / seg) : 0;
        p.heading = a + wrap(b - a) * t;
      } else {
        const frac = run.pi / Math.max(1, st.points.length - 1), sd = st.startDeg * Math.PI / 180;
        p.heading = sd + wrap(st.endDeg * Math.PI / 180 - sd) * frac;
      }
      const moved = moveWithCollisions(pose, p, world.obs, world.r, f);
      run.stuck = Math.hypot(moved.x - p.x, moved.y - p.y) > 1e-3 ? run.stuck + 1 : 0;
      pose = moved;
      if (run.stuck > 25) { run = null; setAuto('stopped:hit a wall'); return; }
      if (run.pi >= st.points.length - 1) { run.si++; run.pi = 0; }
    }

    const sim = setInterval(() => {
      if (!manual) { pose = auto((Date.now() - t0) / 1000); return; }
      const c = Date.now() - lastCmd > 300 ? { vx: 0, vy: 0, omega: 0 } : cmd; // stop if the app stops sending
      if (goto && (c.vx || c.vy || c.omega)) { goto = null; setStatus('stopped'); } // the driver took over
      const f = field || { w: 16.54, h: 8.07 };
      if (run) { stepRun(c, f); return; }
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
      let sentStatus = -1, sentAuto = -1, sentEvent = eventSeq;
      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          for (const msg of decodeMulti(new Uint8Array(data))) {
            if (!Array.isArray(msg) || msg.length < 4) continue;
            const name = pubNames.get(msg[0]), v = msg[3];
            if (name === '/BaltaTrace/Target' && Array.isArray(v) && v.length >= 3 && v.every(Number.isFinite)) target = { x: v[0], y: v[1], heading: v[2] * Math.PI / 180 };
            else if (name === '/BaltaTrace/Request' && typeof v === 'string') bridge(v);
            else if (name === AUTO.upload && typeof v === 'string') onUpload(v);
            else if (name === AUTO.request && typeof v === 'string') onAutoRequest(v);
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
        if (subscribed.has(5) && sentAuto !== autoSeq) { ws.send(encode([5, ts, 4, `${autoSeq} ${autoStatus}`])); sentAuto = autoSeq; }
        if (subscribed.has(6)) for (const e of events) if (e.seq > sentEvent) { ws.send(encode([6, ts, 4, `${e.seq}:${e.name}`])); sentEvent = e.seq; }
      }, 20);
      ws.on('close', () => { clearInterval(timer); log('clients', wss.clients.size); if (run && wss.clients.size === 0) { run = null; setAuto('stopped:app disconnected'); } });
    });
    
    wss.on('listening', () => resolve({ port, close: () => { clearInterval(sim); for (const c of wss.clients) c.terminate(); wss.close(); } }));
    wss.on('error', reject);
  });
}
