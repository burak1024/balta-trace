import { describe, it, expect } from 'vitest';
import { Recorder } from '../src/core/recorder.js';

const P = (x) => ({ x, y: 0, rotDeg: 0 });
function run(bindings, script) {
  // script: array of ['s', t, x] sample | ['d', t, key] keyDown | ['u', t, key] keyUp
  const r = new Recorder({ bindings });
  r.start(0);
  for (const [k, t, v] of script) {
    if (k === 's') r.sample(t, P(v));
    else if (k === 'd') r.down(t, v);
    else r.up(t, v);
  }
  return r.stop();
}

describe('Recorder (inputs: controller buttons or keys, trigger modes)', () => {
  it('records samples in order', () => {
    const out = run([], [['s', 0, 0], ['s', 20, 1], ['s', 40, 2]]);
    expect(out.samples.map((s) => s.x)).toEqual([0, 1, 2]);
    expect(out.samples[0]).toEqual({ t: 0, x: 0, y: 0, rotDeg: 0 });
  });
  it('press (onTrue): one point at key down', () => {
    const out = run([{ inputs: ['KeyQ'], name: 'intake', mode: 'press' }], [['s', 0, 0], ['s', 20, 1], ['d', 25, 'KeyQ'], ['s', 40, 2], ['u', 60, 'KeyQ']]);
    expect(out.events).toEqual([{ t: 25, name: 'intake', sampleIndex: 1 }]);
  });
  it('release (onFalse): one point at key up', () => {
    const out = run([{ inputs: ['KeyQ'], name: 'idle', mode: 'release' }], [['s', 0, 0], ['d', 5, 'KeyQ'], ['s', 20, 1], ['s', 40, 2], ['u', 45, 'KeyQ']]);
    expect(out.events).toEqual([{ t: 45, name: 'idle', sampleIndex: 2 }]);
  });
  it('hold (whileTrue): a single zone from press to release, not many markers', () => {
    const out = run([{ inputs: ['KeyW'], name: 'shoot', mode: 'hold' }], [['s', 0, 0], ['d', 5, 'KeyW'], ['s', 20, 1], ['s', 40, 2], ['s', 60, 3], ['u', 65, 'KeyW'], ['s', 80, 4]]);
    expect(out.events).toEqual([{ t: 5, name: 'shoot', sampleIndex: 0, endT: 65, endSampleIndex: 3 }]);
  });
  it('hold still open at stop closes at the last sample', () => {
    const out = run([{ inputs: ['KeyW'], name: 'shoot', mode: 'hold' }], [['s', 0, 0], ['d', 5, 'KeyW'], ['s', 20, 1]]);
    expect(out.events).toEqual([{ t: 5, name: 'shoot', sampleIndex: 0, endT: 20, endSampleIndex: 1 }]);
  });
  it('toggle (toggleOnTrue): zone from first press to second press', () => {
    const out = run([{ inputs: ['KeyE'], name: 'spin', mode: 'toggle' }], [['s', 0, 0], ['d', 5, 'KeyE'], ['u', 6, 'KeyE'], ['s', 20, 1], ['s', 40, 2], ['d', 45, 'KeyE'], ['u', 46, 'KeyE']]);
    expect(out.events).toEqual([{ t: 5, name: 'spin', sampleIndex: 0, endT: 45, endSampleIndex: 2 }]);
  });
  it('same key with onTrue + onFalse (state machine) gives press and release points', () => {
    const b = [{ inputs: ['KeyA'], name: 'intakeState', mode: 'press' }, { inputs: ['KeyA'], name: 'idleState', mode: 'release' }];
    const out = run(b, [['s', 0, 0], ['d', 5, 'KeyA'], ['s', 20, 1], ['u', 25, 'KeyA']]);
    expect(out.events.map((e) => [e.name, e.sampleIndex])).toEqual([['intakeState', 0], ['idleState', 1]]);
  });
  it('key auto-repeat (down while already down) is ignored', () => {
    const out = run([{ inputs: ['KeyQ'], name: 'intake', mode: 'press' }], [['s', 0, 0], ['d', 5, 'KeyQ'], ['d', 10, 'KeyQ'], ['d', 15, 'KeyQ']]);
    expect(out.events).toHaveLength(1);
  });
  it('unassigned keys and keys before start do nothing', () => {
    const r = new Recorder({ bindings: [{ inputs: ['KeyQ'], name: 'x', mode: 'press' }] });
    r.down(0, 'KeyQ');
    r.start(0); r.sample(0, P(0)); r.down(5, 'KeyZ');
    expect(r.stop().events).toEqual([]);
  });
  it('null pose is skipped; event attaches to last real sample', () => {
    const r = new Recorder({ bindings: [{ inputs: ['KeyQ'], name: 'x', mode: 'press' }] });
    r.start(0); r.sample(0, P(0)); r.sample(20, null); r.down(25, 'KeyQ'); r.sample(40, P(1));
    const out = r.stop();
    expect(out.samples).toHaveLength(2);
    expect(out.events).toEqual([{ t: 25, name: 'x', sampleIndex: 0 }]);
  });
  it('mark(): manual point marker', () => {
    const r = new Recorder();
    r.start(100); r.sample(100, P(0)); r.sample(120, P(1)); r.mark(130, 'Shoot');
    expect(r.stop().events).toEqual([{ t: 30, name: 'Shoot', sampleIndex: 1 }]);
  });
  it('liveZones() reports open zones for drawing', () => {
    const r = new Recorder({ bindings: [{ inputs: ['KeyW'], name: 'shoot', mode: 'hold' }] });
    r.start(0); r.sample(0, P(0)); r.down(5, 'KeyW'); r.sample(20, P(1));
    expect(r.liveZones()).toEqual([{ name: 'shoot', sampleIndex: 0 }]);
  });
});

describe('Recorder with several inputs per event', () => {
  it('controller button OR key both drive the same hold zone, as one zone while either is held', () => {
    const b = [{ inputs: ['pad1:rightBumper', 'KeyQ'], name: 'intake', mode: 'hold' }];
    const r = new Recorder({ bindings: b });
    r.start(0); r.sample(0, P(0));
    r.down(5, 'pad1:rightBumper'); r.sample(20, P(1));
    r.down(25, 'KeyQ'); r.up(30, 'pad1:rightBumper'); r.sample(40, P(2));
    r.up(45, 'KeyQ'); r.sample(60, P(3));
    expect(r.stop().events).toEqual([{ t: 5, name: 'intake', sampleIndex: 0, endT: 45, endSampleIndex: 2 }]);
  });
});
