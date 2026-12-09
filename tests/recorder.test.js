import { describe, it, expect } from 'vitest';
import { Recorder } from '../src/core/recorder.js';

const B = (pressed) => { const a = Array(16).fill(false); for (const i of pressed) a[i] = true; return a; };
const binds = [{ pad: 0, buttons: [5], name: 'intake' }, { pad: 0, buttons: [8, 3], name: 'combo' }, { pad: 1, buttons: [0], name: 'opA' }];

describe('Recorder', () => {
  it('records samples in order', () => {
    const r = new Recorder({ bindings: binds });
    r.start(0);
    for (let i = 0; i < 5; i++) r.sample(i * 20, { x: i, y: 0, rotDeg: 0 }, [B([])]);
    const out = r.stop();
    expect(out.samples.map((s) => s.x)).toEqual([0, 1, 2, 3, 4]);
    expect(out.samples[0]).toEqual({ t: 0, x: 0, y: 0, rotDeg: 0 });
  });
  it('holding a button for 10 frames logs one event (press edge)', () => {
    const r = new Recorder({ bindings: binds });
    r.start(0);
    for (let i = 0; i < 20; i++) r.sample(i, { x: i, y: 0, rotDeg: 0 }, [B(i >= 5 && i < 15 ? [5] : [])]);
    const out = r.stop();
    expect(out.events).toEqual([{ t: 5, name: 'intake', sampleIndex: 5 }]);
  });
  it('combo needs all buttons; second pad maps to pad index 1', () => {
    const r = new Recorder({ bindings: binds });
    r.start(0);
    r.sample(0, { x: 0, y: 0, rotDeg: 0 }, [B([8]), B([])]);
    r.sample(1, { x: 1, y: 0, rotDeg: 0 }, [B([8, 3]), B([0])]);
    const names = r.stop().events.map((e) => e.name).sort();
    expect(names).toEqual(['combo', 'opA']);
  });
  it('recordsWithoutGamepad: null buttons keep samples, no events', () => {
    const r = new Recorder({ bindings: binds });
    r.start(0);
    for (let i = 0; i < 3; i++) r.sample(i, { x: i, y: 0, rotDeg: 0 }, null);
    const out = r.stop();
    expect(out.samples).toHaveLength(3);
    expect(out.events).toEqual([]);
  });
  it('null pose is skipped; event during null pose attaches to last sample', () => {
    const r = new Recorder({ bindings: binds });
    r.start(0);
    r.sample(0, { x: 0, y: 0, rotDeg: 0 }, [B([])]);
    r.sample(1, null, [B([5])]);
    r.sample(2, { x: 1, y: 0, rotDeg: 0 }, [B([5])]);
    const out = r.stop();
    expect(out.samples).toHaveLength(2);
    expect(out.events).toEqual([{ t: 1, name: 'intake', sampleIndex: 0 }]);
  });
  it('button already held at start does not fire', () => {
    const r = new Recorder({ bindings: binds });
    r.start(0, [B([5])]);
    r.sample(0, { x: 0, y: 0, rotDeg: 0 }, [B([5])]);
    expect(r.stop().events).toEqual([]);
  });
});

describe('Recorder.mark (manual markers)', () => {
  it('adds an event at the latest sample', () => {
    const r = new Recorder({ bindings: [] });
    r.start(100);
    r.sample(100, { x: 0, y: 0, rotDeg: 0 }, null);
    r.sample(120, { x: 1, y: 0, rotDeg: 0 }, null);
    r.mark(130, 'Shoot');
    expect(r.stop().events).toEqual([{ t: 30, name: 'Shoot', sampleIndex: 1 }]);
  });
  it('ignored when not recording', () => {
    const r = new Recorder();
    r.mark(0, 'x');
    expect(r.events).toEqual([]);
  });
});
