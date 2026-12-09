import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseBindings } from '../src/core/bindings.js';

const src = readFileSync(new URL('./fixtures/RobotContainer.java', import.meta.url), 'utf8');
const find = (list, controller, button) => list.find((b) => b.controller === controller && b.button === button);

describe('parseBindings', () => {
  it('emptySource returns []', () => {
    expect(parseBindings('')).toEqual([]);
  });
  const list = parseBindings(src);
  it('finds mechanism binding exactly', () => {
    expect(find(list, 'operator', 'rightBumper')).toEqual({
      controller: 'operator', button: 'rightBumper', trigger: 'whileTrue', command: 'intake.run()', isDrive: false, use: true,
    });
  });
  it('marks drive bindings', () => {
    for (const btn of ['a', 'b', 'leftBumper']) {
      const b = find(list, 'joystick', btn);
      expect(b.isDrive).toBe(true);
      expect(b.use).toBe(false);
    }
  });
  it('captures multi-line command args', () => {
    expect(find(list, 'joystick', 'b').command).toMatch(/^drivetrain\.applyRequest\(.*point\.withModuleDirection/s);
  });
  it('handles combos', () => {
    const c = find(list, 'joystick', 'back+y');
    expect(c.trigger).toBe('whileTrue');
    expect(c.isDrive).toBe(true);
  });
  it('ignores comments and getters', () => {
    expect(find(list, 'joystick', 'y')).toBeUndefined();
    expect(list).toHaveLength(8);
  });
  it('parses new-command and lambda bindings', () => {
    expect(find(list, 'joystick', 'x').command).toBe('new ShootCommand(shooter)');
    expect(find(list, 'operator', 'povUp').command).toBe('Commands.runOnce(() -> arm.up())');
  });
});

import { parseControllerPorts, buttonIndices } from '../src/core/bindings.js';
describe('parseControllerPorts', () => {
  it('reads declared ports', () => {
    expect(parseControllerPorts(src)).toEqual({ joystick: 0, operator: 1 });
  });
  it('empty source', () => expect(parseControllerPorts('')).toEqual({}));
});
describe('buttonIndices', () => {
  it('maps standard gamepad indices incl. combos', () => {
    expect(buttonIndices('a')).toEqual([0]);
    expect(buttonIndices('rightBumper')).toEqual([5]);
    expect(buttonIndices('back+y')).toEqual([8, 3]);
    expect(buttonIndices('povRight')).toEqual([15]);
  });
});

import { triggerMode } from '../src/core/bindings.js';
describe('triggerMode', () => {
  it('maps WPILib triggers to recording modes', () => {
    expect(triggerMode('whileTrue')).toBe('hold');
    expect(triggerMode('onTrue')).toBe('press');
    expect(triggerMode('onFalse')).toBe('release');
    expect(triggerMode('toggleOnTrue')).toBe('toggle');
    expect(triggerMode('whileFalse')).toBe('holdReleased');
    expect(triggerMode('weird')).toBe('press');
  });
});
