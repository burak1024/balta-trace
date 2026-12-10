import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseWrapperBindings, parseWrapperSticks, resolveConstant, registeredCommands } from '../src/core/bindings.js';

const robot = readFileSync(new URL('./fixtures/wrapper/Robot.java', import.meta.url), 'utf8');
const wrapper = readFileSync(new URL('./fixtures/wrapper/GameController.java', import.meta.url), 'utf8');

describe('controller wrapper classes (state-machine teams)', () => {
  it('resolves controller.get(state.X).onTrue(...) to the Xbox-layout button', () => {
    const b = parseWrapperBindings(robot, wrapper);
    expect(b.map((x) => [x.controller, x.button, x.trigger, x.command])).toEqual([
      ['controller', 'a', 'onTrue', 'setState(state.intaking)'],
      ['controller', 'rightTrigger', 'onTrue', 'setState(state.shooting)'],
      ['controller', 'b', 'onTrue', 'setState(state.idle)'],
    ]);
  });
  it('resolves wrapper axes to sticks', () => {
    expect(parseWrapperSticks(robot, wrapper)).toEqual({ drive: { controller: 'controller', stick: 'Left' }, rotate: { controller: 'controller', axis: 'RightX' } });
  });
  it('returns nothing without a wrapper', () => {
    expect(parseWrapperBindings(robot, '')).toEqual([]);
    expect(parseWrapperSticks('class A{}', wrapper)).toEqual({ drive: null, rotate: null });
  });
  it('finds controller ports from constants', () => {
    expect(resolveConstant('public static final int kDriverControllerPort = 0;', 'Constants.OperatorConstants.kDriverControllerPort')).toBe(0);
    expect(resolveConstant('', '2')).toBe(2);
    expect(resolveConstant('', 'unknownThing')).toBe(null);
  });
  it('maps registered NamedCommands to their command expression', () => {
    expect(registeredCommands(robot)).toEqual([{ name: 'Intake', expr: 'setState(state.intaking)' }, { name: 'Shoot', expr: 'setState(state.shooting)' }]);
  });
});
