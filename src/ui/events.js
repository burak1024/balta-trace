// One list of recordable events: rows read from the robot code (controller button + optional key)
// plus custom events (key only). Each has a mode taken from the trigger (onTrue/whileTrue/...).
import { store } from './app.js';
import { nextFreeKey, isPadInput } from '../core/keys.js';

export const MODE_LABEL = {
  press: '● press',
  release: '● release',
  hold: '━ hold',
  toggle: '━ toggle',
  holdReleased: '━ released',
};
export const isZoneMode = (m) => m === 'hold' || m === 'toggle' || m === 'holdReleased';

export function loadCustom() {
  try {
    const v = JSON.parse(localStorage.getItem('bt.customEvents'));
    if (Array.isArray(v)) return v.map((e) => (typeof e === 'string' ? { event: e, mode: 'press', key: '' } : e));
  } catch { /* ignore */ }
  return [{ event: 'Intake', mode: 'hold', key: '' }, { event: 'Shoot', mode: 'press', key: '' }];
}
export function saveCustom(list) { try { localStorage.setItem('bt.customEvents', JSON.stringify(list)); } catch { /* ignore */ } }

// Give every used row / custom event without a key the next free key. Rows of the same controller button share a key.
export function assignDefaultKeys() {
  const rows = store.project.bindings;
  const custom = loadCustom();
  const used = [...rows.map((r) => r.key), ...custom.map((c) => c.key)].filter(Boolean);
  const groupKey = new Map();
  for (const r of rows) if (r.key) groupKey.set(`${r.controller}:${r.button}`, r.key);
  for (const r of rows) {
    if (r.key || !r.use || r.manual) continue;
    const g = `${r.controller}:${r.button}`;
    if (!groupKey.has(g)) { const k = nextFreeKey(used); if (!k) continue; used.push(k); groupKey.set(g, k); }
    r.key = groupKey.get(g);
  }
  let changed = false;
  for (const c of custom) if (!c.key) { const k = nextFreeKey(used); if (k) { used.push(k); c.key = k; changed = true; } }
  if (changed) saveCustom(custom);
}

// Recorder bindings: [{ inputs, name, mode }]
export function recorderBindings() {
  const out = [];
  for (const r of store.project.bindings) {
    if (!r.use || !r.event) continue;
    const inputs = [];
    if (!r.manual) inputs.push(`pad${r.pad}:${r.button}`);
    if (r.key) inputs.push(r.key);
    if (inputs.length) out.push({ inputs, name: r.event, mode: r.mode || 'press' });
  }
  for (const c of loadCustom()) if (c.event && c.key) out.push({ inputs: [c.key], name: c.event, mode: c.mode || 'press' });
  return out;
}

// Controller button combos to poll: [{ id, pad, button }]
export function padInputs() {
  const seen = new Map();
  const add = (id) => {
    const m = id.match(/^pad(\d+):(.+)$/);
    if (m && !seen.has(id)) seen.set(id, { id, pad: +m[1], button: m[2] });
  };
  for (const r of store.project.bindings) {
    if (!r.use) continue;
    if (!r.manual) add(`pad${r.pad}:${r.button}`);
    if (isPadInput(r.key)) add(r.key);
  }
  for (const c of loadCustom()) if (isPadInput(c.key)) add(c.key);
  return [...seen.values()];
}

export function eventNames() {
  return [...new Set([...store.project.bindings.filter((b) => b.use && b.event).map((b) => b.event), ...loadCustom().map((c) => c.event)])];
}
