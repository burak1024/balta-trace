// Reads WPILib command-based button bindings out of Java source (e.g. RobotContainer.java).
export const BUTTONS = ['a', 'b', 'x', 'y', 'leftBumper', 'rightBumper', 'leftTrigger', 'rightTrigger', 'back', 'start',
  'povUp', 'povDown', 'povLeft', 'povRight', 'leftStick', 'rightStick'];
// PS4/PS5 controller method names -> standard (Xbox-layout) names
export const PS_ALIASES = { cross: 'a', circle: 'b', square: 'x', triangle: 'y', L1: 'leftBumper', R1: 'rightBumper',
  L2: 'leftTrigger', R2: 'rightTrigger', share: 'back', create: 'back', options: 'start', L3: 'leftStick', R3: 'rightStick' };
const norm = (b) => PS_ALIASES[b] || b;
export const TRIGGERS = ['onTrue', 'whileTrue', 'onFalse', 'whileFalse', 'toggleOnTrue'];
const DRIVE_RE = /drivetrain|brake|seedFieldCentric|point|sysId|applyRequest/i;

// Remove // and /* */ comments while leaving string literals intact.
export function stripComments(src) {
  let out = '', i = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1); i = j + 1;
    } else if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
    } else { out += c; i++; }
  }
  return out;
}

// Given index of an opening '(', return index of its matching ')', or -1.
function matchParen(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { let j = i + 1; while (j < s.length && s[j] !== c) j += s[j] === '\\' ? 2 : 1; i = j; continue; }
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

export function parseBindings(javaSource) {
  if (!javaSource) return [];
  const src = stripComments(javaSource);
  const re = new RegExp(String.raw`(\w+)\.(\w+)\(\)((?:\s*\.and\(\s*\w+\.\w+\(\)\s*\))*)\s*\.(${TRIGGERS.join('|')})\(`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(src))) {
    const [, controller, rawButton, combo, trigger] = m;
    const button = norm(rawButton);
    if (!BUTTONS.includes(button)) continue;
    const extra = [...combo.matchAll(/\.and\(\s*\w+\.(\w+)\(\)\s*\)/g)].map((x) => norm(x[1]));
    const open = m.index + m[0].length - 1;
    const close = matchParen(src, open);
    if (close < 0) continue;
    const command = src.slice(open + 1, close).replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
    const isDrive = DRIVE_RE.test(command);
    out.push({ controller, button: [button, ...extra].join('+'), trigger, command, isDrive, use: !isDrive });
  }
  return out;
}

// Map controller field names to Driver Station ports: `new CommandXboxController(1)` etc.
export function parseControllerPorts(javaSource) {
  const out = {};
  if (!javaSource) return out;
  const re = /(\w+)\s*=\s*new\s+Command(?:Xbox|PS4|PS5|Generic)Controller\s*\(\s*(\d+)\s*\)/g;
  let m;
  while ((m = re.exec(stripComments(javaSource)))) out[m[1]] = parseInt(m[2], 10);
  return out;
}

// Standard Gamepad API button indices (Xbox layout).
export const GAMEPAD_INDEX = { a: 0, b: 1, x: 2, y: 3, leftBumper: 4, rightBumper: 5, leftTrigger: 6, rightTrigger: 7,
  back: 8, start: 9, leftStick: 10, rightStick: 11, povUp: 12, povDown: 13, povLeft: 14, povRight: 15 };

export function buttonIndices(button) {
  return button.split('+').map((b) => GAMEPAD_INDEX[b]).filter((i) => i !== undefined);
}

// Recording mode for a WPILib trigger method.
const MODES = { onTrue: 'press', onFalse: 'release', whileTrue: 'hold', toggleOnTrue: 'toggle', whileFalse: 'holdReleased' };
export const triggerMode = (trigger) => MODES[trigger] || 'press';

// Swerve drive sticks from a CTRE-style drive request:
//   .withVelocityX(-joystick.getLeftY() ...).withVelocityY(...).withRotationalRate(-joystick.getRightX() ...)
export function parseSticks(javaSource) {
  const src = stripComments(javaSource || '');
  const vx = src.match(/withVelocityX\(\s*-?\s*(\w+)\.get(Left|Right)[XY]\(\)/);
  const rot = src.match(/withRotationalRate\(\s*-?\s*(\w+)\.get(Left|Right)([XY])\(\)/);
  return {
    drive: vx ? { controller: vx[1], stick: vx[2] } : null,
    rotate: rot ? { controller: rot[1], axis: rot[2] + rot[3] } : null,
  };
}
