// Changes which controller button a binding uses, directly in the robot's Java source.
// Two styles are supported:
//   RobotContainer style   driver.a().onTrue(...)            -> driver.x().onTrue(...)
//   wrapper class style    case intaking -> switch (type) { case XBOX -> xbox.getHID().getAButton(); ... }
// Buttons use the standard (Xbox-position) names from bindings.js: 'x' is X on Xbox and □ on PlayStation.
// Each function returns { src, changes: [{ line, before, after }] } or { error }.
import { PS_ALIASES, matchParen } from './bindings.js';

export const CHANGEABLE_BUTTONS = ['a', 'b', 'x', 'y', 'leftBumper', 'rightBumper', 'leftTrigger', 'rightTrigger', 'back', 'start', 'leftStick', 'rightStick'];

const XBOX_CMD = Object.fromEntries(CHANGEABLE_BUTTONS.map((b) => [b, b]));
const PS4_CMD = { a: 'cross', b: 'circle', x: 'square', y: 'triangle', leftBumper: 'L1', rightBumper: 'R1', leftTrigger: 'L2', rightTrigger: 'R2', back: 'share', start: 'options', leftStick: 'L3', rightStick: 'R3' };
const CMD = { xbox: XBOX_CMD, ps4: PS4_CMD, ps5: { ...PS4_CMD, back: 'create' } };

const XBOX_HID = { a: 'getAButton()', b: 'getBButton()', x: 'getXButton()', y: 'getYButton()', leftBumper: 'getLeftBumperButton()', rightBumper: 'getRightBumperButton()',
  leftTrigger: 'getLeftTriggerAxis()', rightTrigger: 'getRightTriggerAxis()', back: 'getBackButton()', start: 'getStartButton()', leftStick: 'getLeftStickButton()', rightStick: 'getRightStickButton()' };
const PS4_HID = { a: 'getCrossButton()', b: 'getCircleButton()', x: 'getSquareButton()', y: 'getTriangleButton()', leftBumper: 'getL1Button()', rightBumper: 'getR1Button()',
  leftTrigger: 'getL2Axis()', rightTrigger: 'getR2Axis()', back: 'getShareButton()', start: 'getOptionsButton()', leftStick: 'getL3Button()', rightStick: 'getR3Button()' };
const HID = { xbox: XBOX_HID, ps4: PS4_HID, ps5: { ...PS4_HID, back: 'getCreateButton()' } };
const isAxis = (b) => b === 'leftTrigger' || b === 'rightTrigger';

const kindOf = (s) => (/PS5/i.test(s) ? 'ps5' : /PS4/i.test(s) ? 'ps4' : /XBOX/i.test(s) ? 'xbox' : null);
const lineAt = (src, i) => src.slice(0, i).split('\n').length;
const lineText = (src, i) => { const a = src.lastIndexOf('\n', i - 1) + 1; const e = src.indexOf('\n', i); return src.slice(a, e < 0 ? src.length : e).replace(/\r$/, ''); };
const squash = (s) => s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();

// true at every index that is inside a // or /* */ comment
function commentMask(src) {
  const m = new Uint8Array(src.length);
  for (let i = 0; i < src.length;) {
    const c = src[i], n = src[i + 1];
    if (c === '"' || c === "'") { let j = i + 1; while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1; i = j + 1; }
    else if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') m[i++] = 1; }
    else if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; while (i < end) m[i++] = 1; }
    else i++;
  }
  return m;
}

// Apply [{ at, len, text }] edits and report the changed lines.
function apply(src, edits) {
  const changes = [];
  let out = src;
  for (const e of [...edits].sort((a, b) => b.at - a.at)) {
    const before = lineText(out, e.at);
    out = out.slice(0, e.at) + e.text + out.slice(e.at + e.len);
    changes.unshift({ line: lineAt(out, e.at), before, after: lineText(out, e.at) });
  }
  return { src: out, changes };
}

export function controllerKind(src, name) {
  const m = new RegExp(String.raw`\b(Command(?:Xbox|PS4|PS5)Controller)\s+${name}\b`).exec(src)
    || new RegExp(String.raw`\b${name}\s*=\s*new\s+(Command(?:Xbox|PS4|PS5)Controller)\b`).exec(src);
  return m ? kindOf(m[1]) : null;
}

export function rewriteCommandBinding(src, binding, newButton) {
  if (!CHANGEABLE_BUTTONS.includes(newButton)) return { error: `"${newButton}" is not a button Balta Trace can write` };
  if (binding.button.includes('+')) return { error: 'This binding is a button combination; change it in the code by hand.' };
  const kind = controllerKind(src, binding.controller);
  if (!kind) return { error: `Could not tell what kind of controller "${binding.controller}" is (Xbox, PS4 or PS5).` };
  const mask = commentMask(src);
  const re = new RegExp(String.raw`\b${binding.controller}\.(\w+)\(\)(\s*)\.${binding.trigger}\(`, 'g');
  const hits = [];
  let m;
  while ((m = re.exec(src))) {
    if (mask[m.index]) continue;
    const method = m[1];
    if ((PS_ALIASES[method] || method) !== binding.button) continue;
    const open = m.index + m[0].length - 1, close = matchParen(src, open);
    if (close < 0 || squash(src.slice(open + 1, close)) !== squash(binding.command)) continue;
    hits.push({ at: m.index + binding.controller.length + 1, len: method.length, text: CMD[kind][newButton] });
  }
  if (!hits.length) return { error: 'Could not find this binding in the code any more. Rescan and try again.' };
  if (hits.length > 1) return { error: 'This exact binding is in the code more than once; change it by hand.' };
  return apply(src, hits);
}

// family: the project's controller type ('xbox' | 'ps4' | 'ps5'); PlayStation projects change the PS4 and PS5 lines.
export function rewriteWrapperCase(src, caseName, newButton, family) {
  if (!CHANGEABLE_BUTTONS.includes(newButton)) return { error: `"${newButton}" is not a button Balta Trace can write` };
  const mask = commentMask(src);
  const head = new RegExp(String.raw`case\s+${caseName}\s*->\s*switch\s*\([^)]*\)\s*\{`, 'g');
  let h; let start = -1;
  while ((h = head.exec(src))) if (!mask[h.index]) { start = h.index + h[0].length; break; }
  if (start < 0) return { error: `Could not find "case ${caseName}" in the controller class.` };
  let depth = 1, end = start;
  for (; end < src.length && depth; end++) { if (mask[end]) continue; if (src[end] === '{') depth++; else if (src[end] === '}') depth--; }
  const block = src.slice(start, end - 1);
  const want = family === 'xbox' ? ['xbox'] : ['ps4', 'ps5'];
  const label = family === 'xbox' ? 'XBOX' : 'PS4/PS5';
  const edits = [];
  const caseRe = /case\s+(\w+)\s*->(\s*)([^;]*);/g;
  let c;
  while ((c = caseRe.exec(block))) {
    const kind = kindOf(c[1]);
    if (!kind || !want.includes(kind) || mask[start + c.index]) continue;
    const expr = c[3];
    const v = expr.match(/(\w+)\.getHID\(\)/);
    if (!v) return { error: `The ${c[1]} line for "${caseName}" is not written as ...getHID().getXxxButton(); change it by hand.` };
    const thr = (expr.match(/>\s*([\d.]+)/) || [])[1] || '0.5';
    const text = `${v[1]}.getHID().${HID[kind][newButton]}${isAxis(newButton) ? ` > ${thr}` : ''}`;
    edits.push({ at: start + c.index + c[0].length - 1 - expr.length, len: expr.length, text });
  }
  if (!edits.length) return { error: `"case ${caseName}" has no ${label} line to change.` };
  return apply(src, edits);
}
