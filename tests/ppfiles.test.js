import { describe, it, expect } from 'vitest';
import { sanitizeName, makeAuto, namedCommandsSnippet, planSave } from '../src/core/ppfiles.js';

describe('sanitizeName', () => {
  it('strips illegal chars', () => expect(sanitizeName('my/auto*1 ')).toBe('myauto1'));
  it('never empty', () => expect(sanitizeName('')).toBe('Recorded Path'));
  it('keeps spaces, dashes, underscores', () => expect(sanitizeName(' Left - 2_Note ')).toBe('Left - 2_Note'));
});

describe('makeAuto', () => {
  it('sequential single path', () => {
    expect(makeAuto('Left 2')).toEqual({ version: '2025.0', command: { type: 'sequential', data: { commands: [{ type: 'path', data: { pathName: 'Left 2' } }] } }, resetOdom: true, folder: null, choreoAuto: false });
  });
});

describe('namedCommandsSnippet', () => {
  const binds = [
    { event: 'intake', command: 'intake.run()', use: true },
    { event: 'Shoot', command: 'new ShootCommand(shooter)', use: true },
    { event: 'manualThing', command: '', use: true },
  ];
  it('one line per unique used name with original command', () => {
    const s = namedCommandsSnippet(['intake', 'Shoot', 'intake'], binds);
    expect(s).toBe('NamedCommands.registerCommand("intake", intake.run());\nNamedCommands.registerCommand("Shoot", new ShootCommand(shooter));');
  });
  it('unknown command gets a TODO placeholder', () => {
    expect(namedCommandsSnippet(['manualThing'], binds)).toBe('NamedCommands.registerCommand("manualThing", Commands.none()); // TODO: put your command here');
  });
  it('empty → empty string', () => expect(namedCommandsSnippet([], binds)).toBe(''));
});

describe('planSave', () => {
  const join = (...p) => p.join('/');
  it('detectsExisting: lists conflicts for existing files', async () => {
    const fs = { exists: async (p) => p.endsWith('paths/Left.path'), join };
    const plan = await planSave('/proj', 'Left', { auto: true }, fs);
    expect(plan.pathFile).toBe('/proj/src/main/deploy/pathplanner/paths/Left.path');
    expect(plan.autoFile).toBe('/proj/src/main/deploy/pathplanner/autos/Left.auto');
    expect(plan.conflicts).toEqual(['/proj/src/main/deploy/pathplanner/paths/Left.path']);
  });
  it('no auto requested → autoFile null', async () => {
    const fs = { exists: async () => false, join };
    const plan = await planSave('/proj', 'X', { auto: false }, fs);
    expect(plan.autoFile).toBeNull();
    expect(plan.conflicts).toEqual([]);
  });
});

describe('sanitizeName reserved Windows names', () => {
  it('CON / nul / com1 are made safe', () => {
    expect(sanitizeName('CON')).toBe('CON path');
    expect(sanitizeName('nul')).toBe('nul path');
    expect(sanitizeName('com1')).toBe('com1 path');
    expect(sanitizeName('Console')).toBe('Console');
  });
});
