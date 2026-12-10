import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { rewriteCommandBinding, rewriteWrapperCase, controllerKind, CHANGEABLE_BUTTONS } from '../src/core/rewrite.js';
import { parseBindings, parseWrapperBindings } from '../src/core/bindings.js';

const rc = fs.readFileSync('tests/fixtures/RobotContainer.java', 'utf8');
const robot = fs.readFileSync('tests/fixtures/wrapper/Robot.java', 'utf8');
const wrapper = fs.readFileSync('tests/fixtures/wrapper/GameController.java', 'utf8');

describe('changing a RobotContainer button', () => {
  it('rewrites only that binding, keeps comments, and the new code parses to the new button', () => {
    const b = parseBindings(rc).find((x) => x.command === 'new ShootCommand(shooter)');
    const r = rewriteCommandBinding(rc, b, 'y');
    expect(r.error).toBeUndefined();
    expect(r.src).toContain('joystick.y().onTrue(new ShootCommand(shooter));');
    expect(r.src).toContain('// joystick.y().onTrue(old.thing());');
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0].before.trim()).toBe('joystick.x().onTrue(new ShootCommand(shooter));');
    expect(r.changes[0].after.trim()).toBe('joystick.y().onTrue(new ShootCommand(shooter));');
    expect(r.changes[0].line).toBe(33);
    const again = parseBindings(r.src).find((x) => x.command === 'new ShootCommand(shooter)');
    expect(again.button).toBe('y');
  });
  it('uses PS4/PS5 method names on PlayStation controllers', () => {
    const src = 'CommandPS4Controller driver = new CommandPS4Controller(0);\nCommandPS5Controller op = new CommandPS5Controller(1);\ndriver.cross().onTrue(intake());\nop.circle().whileTrue(shoot());\n';
    expect(controllerKind(src, 'driver')).toBe('ps4');
    expect(rewriteCommandBinding(src, parseBindings(src)[0], 'rightTrigger').src).toContain('driver.R2().onTrue(intake());');
    expect(rewriteCommandBinding(src, parseBindings(src)[1], 'back').src).toContain('op.create().whileTrue(shoot());');
  });
  it('refuses button combos and unknown controllers', () => {
    const combo = parseBindings(rc).find((x) => x.button.includes('+'));
    expect(rewriteCommandBinding(rc, combo, 'a').error).toMatch(/combination/i);
    const src = 'GenericHID pad = new GenericHID(0);\npad.a().onTrue(x());\n';
    expect(rewriteCommandBinding(src, { controller: 'pad', button: 'a', trigger: 'onTrue', command: 'x()' }, 'b').error).toBeTruthy();
  });
  it('keeps Windows line endings', () => {
    const crlf = rc.replace(/\r?\n/g, '\r\n');
    const b = parseBindings(crlf).find((x) => x.command === 'new ShootCommand(shooter)');
    const out = rewriteCommandBinding(crlf, b, 'y').src;
    expect(out.split('\r\n').length).toBe(crlf.split('\r\n').length);
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
  });
});

describe('changing a button in a controller wrapper class', () => {
  it('rewrites only the lines for the project controller type', () => {
    const r = rewriteWrapperCase(wrapper, 'intaking', 'leftBumper', 'ps4');
    expect(r.error).toBeUndefined();
    expect(r.src).toContain('case PS4 -> ps4.getHID().getL1Button();');
    expect(r.src).toContain('case XBOX -> xbox.getHID().getAButton();'); // Xbox line untouched
    expect(r.changes).toHaveLength(1);
    const x = rewriteWrapperCase(wrapper, 'intaking', 'y', 'xbox');
    expect(x.src).toContain('case XBOX -> xbox.getHID().getYButton();');
    expect(x.src).toContain('case PS4 -> ps4.getHID().getSquareButton();');
  });
  it('turns triggers into buttons and back, keeping the threshold', () => {
    const t = rewriteWrapperCase(wrapper, 'shooting', 'x', 'xbox');
    expect(t.src).toContain('case XBOX -> xbox.getHID().getXButton();');
    const b = rewriteWrapperCase(wrapper, 'intaking', 'leftTrigger', 'ps4');
    expect(b.src).toContain('case PS4 -> ps4.getHID().getL2Axis() > 0.5;');
    const k = rewriteWrapperCase(wrapper.replace('getR2Axis() > 0.5', 'getR2Axis() > 0.3'), 'shooting', 'leftTrigger', 'ps4');
    expect(k.src).toContain('case PS4 -> ps4.getHID().getL2Axis() > 0.3;');
  });
  it('the rewritten wrapper reads back as the new button for that controller type', () => {
    const r = rewriteWrapperCase(wrapper, 'idle', 'rightBumper', 'ps4');
    const idle = parseWrapperBindings(robot, r.src, 'ps4').find((b) => b.wrapperCase === 'idle');
    expect(idle.button).toBe('rightBumper');
  });
  it('reports a missing state or controller type instead of guessing', () => {
    expect(rewriteWrapperCase(wrapper, 'climbing', 'a', 'xbox').error).toBeTruthy();
    expect(rewriteWrapperCase(wrapper.replace(/case PS4[^;]*;/g, ''), 'intaking', 'a', 'ps4').error).toMatch(/PS4/);
  });
  it('offers the 12 standard buttons', () => {
    expect(CHANGEABLE_BUTTONS).toEqual(['a', 'b', 'x', 'y', 'leftBumper', 'rightBumper', 'leftTrigger', 'rightTrigger', 'back', 'start', 'leftStick', 'rightStick']);
  });
});

describe('reading a wrapper for a PlayStation team', () => {
  it('reads the PS4 line when the project uses a PS4 controller', () => {
    const ps = parseWrapperBindings(robot, wrapper, 'ps4');
    const xb = parseWrapperBindings(robot, wrapper, 'xbox');
    expect(ps.find((b) => b.wrapperCase === 'intaking').button).toBe('x'); // □ is in the X position
    expect(xb.find((b) => b.wrapperCase === 'intaking').button).toBe('a');
  });
});
