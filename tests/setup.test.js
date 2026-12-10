import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseBindings, parseSticks } from '../src/core/bindings.js';
import { detectMove, stickOfAxis, sticksComplete, sticksProblem, STANDARD_STICKS, AXIS_NAMES } from '../src/core/sticks.js';
import { generateRobotContainer, controllerVars } from '../src/core/codegen.js';
import { checkProject } from '../src/core/health.js';

const fixture = readFileSync(new URL('./fixtures/RobotContainer.java', import.meta.url), 'utf8');

describe('PS4 bindings', () => {
  it('normalizes PS4 button names to standard ones', () => {
    const src = `ps.cross().onTrue(a.run()); ps.R1().whileTrue(intake.run()); ps.options().and(ps.triangle()).onTrue(x.y());`;
    expect(parseBindings(src).map((b) => b.button)).toEqual(['a', 'rightBumper', 'start+y']);
  });
});

describe('parseSticks', () => {
  it('reads the drive stick from the fixture (no rotation there)', () => {
    expect(parseSticks(fixture)).toEqual({ drive: { controller: 'joystick', stick: 'Left' }, rotate: null });
  });
  it('reads CTRE drive + rotate sticks', () => {
    const src = 'drive.withVelocityX(-joystick.getLeftY() * MaxSpeed)\n .withVelocityY(-joystick.getLeftX() * MaxSpeed)\n .withRotationalRate(-op.getRightX() * MaxAngularRate)';
    expect(parseSticks(src)).toEqual({ drive: { controller: 'joystick', stick: 'Left' }, rotate: { controller: 'op', axis: 'RightX' } });
  });
  it('returns nulls when no swerve drive request', () => {
    expect(parseSticks('class A {}')).toEqual({ drive: null, rotate: null });
  });
});

describe('sticks', () => {
  it('detects the axis that moved most past the threshold', () => {
    expect(detectMove([0, 0, 0, 0], [0.1, 0.2, 0.9, 0])).toBe(2);
    expect(detectMove([0, 0, 0, 0], [0.1, 0.2, 0.3, 0])).toBe(-1);
    expect(detectMove([0, -0.05, 0, 0], [0, -0.8, 0, 0])).toBe(1);
  });
  it('maps axes to sticks', () => {
    expect(stickOfAxis(0)).toBe('Left'); expect(stickOfAxis(3)).toBe('Right');
    expect(AXIS_NAMES[2]).toBe('RightX');
  });
  it('requires both sticks and rejects rotate on the drive stick', () => {
    expect(sticksComplete(STANDARD_STICKS)).toBe(true);
    expect(sticksComplete({ drive: { pad: 0, stick: 'Left' } })).toBe(false);
    expect(sticksProblem(STANDARD_STICKS)).toBe(null);
    expect(sticksProblem({ drive: { pad: 0, stick: 'Left' }, rotate: { pad: 0, axis: 'LeftX' } })).toMatch(/same stick/);
    expect(sticksProblem({ drive: { pad: 0, stick: 'Left' }, rotate: { pad: 1, axis: 'LeftX' } })).toBe(null);
  });
});

describe('generateRobotContainer', () => {
  const events = [
    { event: 'Intake', pad: 1, button: 'rightBumper', mode: 'hold' },
    { event: 'Shoot', pad: 0, button: 'x', mode: 'press' },
    { event: 'Climb', pad: 0, button: 'back+y', mode: 'toggle' },
  ];
  it('writes Xbox drive sticks, bindings and NamedCommands', () => {
    const j = generateRobotContainer({ controllerType: 'xbox', sticks: STANDARD_STICKS, events });
    expect(j).toContain('package frc.robot;');
    expect(j).toContain('new CommandXboxController(0)');
    expect(j).toContain('operator = new CommandXboxController(1)');
    expect(j).toContain('.withVelocityX(-driver.getLeftY() * MaxSpeed)');
    expect(j).toContain('.withVelocityY(-driver.getLeftX() * MaxSpeed)');
    expect(j).toContain('.withRotationalRate(-driver.getRightX() * MaxAngularRate)');
    expect(j).toContain('operator.rightBumper().whileTrue(Commands.print("Intake"))');
    expect(j).toContain('driver.x().onTrue(Commands.print("Shoot"))');
    expect(j).toContain('driver.back().and(driver.y()).toggleOnTrue(Commands.print("Climb"))');
    expect(j).toContain('NamedCommands.registerCommand("Intake", Commands.print("Intake"))');
    expect(j).toContain('AutoBuilder.buildAutoChooser()');
    expect((j.match(/\{/g) || []).length).toBe((j.match(/\}/g) || []).length);
  });
  it('uses PS4 method names and a rotate stick on another pad', () => {
    const j = generateRobotContainer({ controllerType: 'ps4', sticks: { drive: { pad: 0, stick: 'Left' }, rotate: { pad: 1, axis: 'LeftX' } }, events });
    expect(j).toContain('new CommandPS4Controller(0)');
    expect(j).toContain('operator.R1().whileTrue');
    expect(j).toContain('driver.square().onTrue');
    expect(j).toContain('driver.share().and(driver.triangle())');
    expect(j).toContain('.withRotationalRate(-operator.getLeftX() * MaxAngularRate)');
  });
  it('escapes event names in Java strings', () => {
    const j = generateRobotContainer({ controllerType: 'xbox', sticks: STANDARD_STICKS, events: [{ event: 'a"b', pad: 0, button: 'a', mode: 'press' }] });
    expect(j).toContain('"a\\"b"');
  });
  it('names controllers by pad', () => {
    expect(controllerVars([0, 1, 2])).toEqual({ 0: 'driver', 1: 'operator', 2: 'pad2' });
  });
});

describe('checkProject', () => {
  const good = {
    robotDir: 'C:/r', robotDirExists: true, hasBuildGradle: true, containerPath: 'C:/r/RobotContainer.java',
    hasPhoenix6: true, hasPathplannerLib: true, hasTuner: true, hasDrivetrain: true, autoBuilderConfigured: true,
    deployDirs: true, sticks: STANDARD_STICKS, events: ['Intake'], registered: ['Intake'],
    conn: 'connected', poseStatus: 'ok', padConnected: true,
  };
  const byId = (items) => Object.fromEntries(items.map((i) => [i.id, i]));
  it('all good -> only ok items', () => {
    expect(checkProject(good).every((i) => i.level === 'ok')).toBe(true);
  });
  it('missing RobotContainer is an error with a create fix', () => {
    const r = byId(checkProject({ ...good, containerPath: null }));
    expect(r.container.level).toBe('error');
    expect(r.container.fix).toBe('createContainer');
  });
  it('missing deploy folders can be fixed', () => {
    expect(byId(checkProject({ ...good, deployDirs: false })).deploy.fix).toBe('createDeploy');
  });
  it('missing sticks sends you to setup', () => {
    const r = byId(checkProject({ ...good, sticks: null }));
    expect(r.sticks.level).toBe('error'); expect(r.sticks.fix).toBe('setup');
  });
  it('unregistered events offer the NamedCommands snippet', () => {
    const r = byId(checkProject({ ...good, events: ['Intake', 'Shoot'], registered: ['Intake'] }));
    expect(r.named.level).toBe('warn'); expect(r.named.fix).toBe('copyNamed'); expect(r.named.help).toContain('Shoot');
  });
  it('no pose while connected offers topic search', () => {
    expect(byId(checkProject({ ...good, poseStatus: 'stale' })).pose.fix).toBe('findPose');
  });
  it('not connected is a warning, not an error', () => {
    expect(byId(checkProject({ ...good, conn: 'disconnected', poseStatus: 'stale' })).conn.level).toBe('warn');
  });
  it('no robot folder at all', () => {
    const r = byId(checkProject({ ...good, robotDir: null, robotDirExists: false, containerPath: null }));
    expect(r.folder.level).toBe('error'); expect(r.folder.fix).toBe('pickFolder');
  });
});

import { driveCommand, stepPose } from '../src/core/sticks.js';
describe('fake robot driving', () => {
  const axes = (lx, ly, rx, ry) => [lx, ly, rx, ry];
  it('maps sticks to field-centric speeds with deadband', () => {
    const c = driveCommand([axes(0, -1, 0.5, 0)], STANDARD_STICKS, { maxSpeed: 4, maxRot: 3 });
    expect(c.vx).toBeCloseTo(4); expect(c.vy).toBeCloseTo(0); expect(c.omega).toBeCloseTo(-1.5);
    expect(driveCommand([axes(0.05, 0.05, 0.05, 0)], STANDARD_STICKS)).toEqual({ vx: 0, vy: 0, omega: 0 });
  });
  it('uses the right pad for rotation', () => {
    const c = driveCommand([axes(0, 0, 0, 0), axes(-1, 0, 0, 0)], { drive: { pad: 0, stick: 'Left' }, rotate: { pad: 1, axis: 'LeftX' } }, { maxSpeed: 4, maxRot: 3 });
    expect(c.omega).toBeCloseTo(3);
  });
  it('missing pad -> stopped', () => {
    expect(driveCommand([], STANDARD_STICKS)).toEqual({ vx: 0, vy: 0, omega: 0 });
  });
  it('integrates pose and stays on the field', () => {
    const p = stepPose({ x: 1, y: 1, heading: 0 }, { vx: 2, vy: 0, omega: 1 }, 0.5);
    expect(p.x).toBeCloseTo(2); expect(p.heading).toBeCloseTo(0.5);
    const q = stepPose({ x: 0.3, y: 0.3, heading: 0 }, { vx: -4, vy: -4, omega: 0 }, 1);
    expect(q.x).toBeGreaterThan(0.2); expect(q.y).toBeGreaterThan(0.2);
  });
});

describe('codegen import paths', () => {
  it('uses the packages found in the project', () => {
    const j = generateRobotContainer({ controllerType: 'xbox', sticks: STANDARD_STICKS, events: [], tunerPkg: 'frc.robot.subsystems.swerve.generated', drivetrainPkg: 'frc.robot.subsystems.swerve' });
    expect(j).toContain('import frc.robot.subsystems.swerve.generated.TunerConstants;');
    expect(j).toContain('import frc.robot.subsystems.swerve.CommandSwerveDrivetrain;');
  });
});
