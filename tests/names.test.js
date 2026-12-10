import { describe, it, expect } from 'vitest';
import { commandToEventName } from '../src/core/names.js';

describe('commandToEventName', () => {
  it('object with generic method', () => expect(commandToEventName('intake.run()')).toBe('intake'));
  it('new XCommand', () => expect(commandToEventName('new ShootCommand(shooter)')).toBe('Shoot'));
  it('lambda body', () => expect(commandToEventName('Commands.runOnce(() -> arm.up())')).toBe('armUp'));
  it('method that already names the mechanism', () => expect(commandToEventName('elevator.toL4Command()')).toBe('elevatorToL4'));
  it('fallback never empty', () => expect(commandToEventName('')).toBe('event'));
});

describe('Balta Trace generated commands', () => {
  it('uses the name inside Commands.print / NamedCommands.getCommand', () => {
    expect(commandToEventName('Commands.print("Intake")')).toBe('Intake');
    expect(commandToEventName('NamedCommands.getCommand("Shoot Far")')).toBe('Shoot Far');
  });
});
