// Records robot pose samples and button-press events while the driver drives.
// bindings: [{ pad, buttons: [gamepadIndex...], name }] — an event fires on the press edge (all buttons down).
export class Recorder {
  constructor({ bindings = [] } = {}) { this.bindings = bindings; this.reset(); }
  reset() { this.samples = []; this.events = []; this.prev = new Map(); this.running = false; this.t0 = 0; }

  start(t, buttons = null) {
    this.reset(); this.running = true; this.t0 = t;
    if (buttons) for (const b of this.bindings) this.prev.set(b, this.isDown(b, buttons));
  }

  isDown(b, pads) {
    const pad = pads && pads[b.pad];
    return !!pad && b.buttons.length > 0 && b.buttons.every((i) => pad[i]);
  }

  sample(t, pose, buttons) {
    if (!this.running) return;
    if (pose) this.samples.push({ t: t - this.t0, x: pose.x, y: pose.y, rotDeg: pose.rotDeg });
    if (!buttons) return;
    for (const b of this.bindings) {
      const down = this.isDown(b, buttons);
      if (down && !this.prev.get(b)) this.events.push({ t: t - this.t0, name: b.name, sampleIndex: Math.max(0, this.samples.length - 1) });
      this.prev.set(b, down);
    }
  }

  // Manual marker (on-screen button or keyboard): event at the newest sample.
  mark(t, name) {
    if (!this.running) return;
    this.events.push({ t: t - this.t0, name, sampleIndex: Math.max(0, this.samples.length - 1) });
  }

  stop() { this.running = false; return { samples: this.samples, events: this.events }; }
}
