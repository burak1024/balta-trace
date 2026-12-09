// Keyboard key helpers (KeyboardEvent.code values).
const RESERVED = new Set(['KeyR', 'Escape', 'Tab', 'Enter', 'Backspace', 'Delete', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight', 'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'CapsLock']);
const ORDER = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9',
  'KeyQ', 'KeyW', 'KeyE', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM'];

export function keyLabel(code) {
  if (!code) return '—';
  let m;
  if ((m = code.match(/^Key([A-Z])$/))) return m[1];
  if ((m = code.match(/^Digit(\d)$/))) return m[1];
  if ((m = code.match(/^Numpad(\w+)$/))) return `Num${m[1]}`;
  return code;
}
export const isAssignableKey = (code) => !!code && !RESERVED.has(code);
export const nextFreeKey = (used) => ORDER.find((k) => !used.includes(k)) || '';

// ---- controller inputs: ids look like 'pad1:rightBumper' or 'pad0:back+y' ----
const PAD_NAMES = ['a', 'b', 'x', 'y', 'leftBumper', 'rightBumper', 'leftTrigger', 'rightTrigger', 'back', 'start',
  'leftStick', 'rightStick', 'povUp', 'povDown', 'povLeft', 'povRight'];
const PS = { a: '✕', b: '○', x: '□', y: '△', leftBumper: 'L1', rightBumper: 'R1', leftTrigger: 'L2', rightTrigger: 'R2',
  back: 'Share', start: 'Options', leftStick: 'L3', rightStick: 'R3', povUp: '↑', povDown: '↓', povLeft: '←', povRight: '→' };
const XBOX = { a: 'A', b: 'B', x: 'X', y: 'Y', leftBumper: 'LB', rightBumper: 'RB', leftTrigger: 'LT', rightTrigger: 'RT',
  back: 'View', start: 'Menu', leftStick: 'LS', rightStick: 'RS', povUp: '↑', povDown: '↓', povLeft: '←', povRight: '→' };

export const padInputId = (padIndex, buttonIndex) => (PAD_NAMES[buttonIndex] ? `pad${padIndex}:${PAD_NAMES[buttonIndex]}` : '');
export const isPadInput = (id) => /^pad\d+:/.test(id || '');

export function buttonLabel(button, style = 'xbox') {
  const names = style === 'ps' ? PS : XBOX;
  return button.split('+').map((b) => names[b] || b).join('+');
}

export function inputLabel(id, style = 'xbox') {
  const m = (id || '').match(/^pad(\d+):(.+)$/);
  if (!m) return keyLabel(id);
  const pad = +m[1];
  return buttonLabel(m[2], style) + (pad > 0 ? `·${pad + 1}` : '');
}

export const padStyleFromId = (id) => (/054c|playstation|dualshock|dualsense|wireless controller/i.test(id || '') && !/xbox|xinput/i.test(id || '') ? 'ps' : 'xbox');
