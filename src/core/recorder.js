// Records robot pose samples and input events while the driver drives.
// bindings: [{ inputs: [id...], name, mode }] where an input id is a controller button ('pad1:rightBumper')
// or a keyboard key ('KeyQ'). A binding is "down" while any of its inputs is down.
// Modes come from the robot code trigger:
//   press (onTrue)          -> point at press
//   release (onFalse)       -> point at release
//   hold (whileTrue)        -> one zone from press to release
//   toggle (toggleOnTrue)   -> one zone from a press to the next press
//   holdReleased (whileFalse) -> one zone from release to the next press
export class Recorder {
  constructor({ bindings = [] } = {}) { this.bindings = bindings; this.reset(); }
  reset() { this.samples = []; this.events = []; this.inputDown = new Set(); this.open = new Map(); this.running = false; this.t0 = 0; }

  start(t) { this.reset(); this.running = true; this.t0 = t; }

  idx() { return Math.max(0, this.samples.length - 1); }
  isDown(b) { return b.inputs.some((i) => this.inputDown.has(i)); }

  sample(t, pose) {
    if (this.running && pose) this.samples.push({ t: t - this.t0, x: pose.x, y: pose.y, rotDeg: pose.rotDeg });
  }

  point(t, b) { this.events.push({ t: t - this.t0, name: b.name, sampleIndex: this.idx() }); }
  openZone(t, b) { const e = { t: t - this.t0, name: b.name, sampleIndex: this.idx() }; this.events.push(e); this.open.set(b, e); }
  closeZone(t, b) { const e = this.open.get(b); if (!e) return; e.endT = t - this.t0; e.endSampleIndex = this.idx(); this.open.delete(b); }

  down(t, id) {
    if (!this.running || this.inputDown.has(id)) return; // ignore auto-repeat
    const before = this.bindings.filter((b) => b.inputs.includes(id)).map((b) => [b, this.isDown(b)]);
    this.inputDown.add(id);
    for (const [b, was] of before) {
      if (was) continue; // already held via another input
      if (b.mode === 'press') this.point(t, b);
      else if (b.mode === 'hold') this.openZone(t, b);
      else if (b.mode === 'toggle') { if (this.open.has(b)) this.closeZone(t, b); else this.openZone(t, b); }
      else if (b.mode === 'holdReleased') this.closeZone(t, b);
    }
  }

  up(t, id) {
    if (!this.running || !this.inputDown.has(id)) return;
    this.inputDown.delete(id);
    for (const b of this.bindings.filter((x) => x.inputs.includes(id))) {
      if (this.isDown(b)) continue; // still held via another input
      if (b.mode === 'release') this.point(t, b);
      else if (b.mode === 'hold') this.closeZone(t, b);
      else if (b.mode === 'holdReleased') this.openZone(t, b);
    }
  }

  // Manual marker (on-screen button): point at the newest sample.
  mark(t, name) { if (this.running) this.events.push({ t: t - this.t0, name, sampleIndex: this.idx() }); }

  liveZones() { return [...this.open.values()].map((e) => ({ name: e.name, sampleIndex: e.sampleIndex })); }

  stop() {
    const last = this.samples.length ? this.samples[this.samples.length - 1].t + this.t0 : this.t0;
    for (const b of [...this.open.keys()]) this.closeZone(last, b);
    this.running = false;
    return { samples: this.samples, events: this.events };
  }
}
