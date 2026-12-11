// Auto length: how long an auto may run, used by Record (recording stops) and Test (the run stops).
// The project's own value, else the field's game (2026: 20 s, 2025/2024: 15 s).
import { store, status, renderSide, currentField } from './app.js';
import { saveProj } from './projects.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const gameSeconds = () => currentField().autoSeconds || 15;

export function autoLimit() {
  return store.proj && +store.proj.autoLimitS > 0 ? +store.proj.autoLimitS : gameSeconds();
}

export function limitInput(id) {
  const own = store.proj && store.proj.autoLimitS ? store.proj.autoLimitS : '';
  return `<div class="row" style="margin-top:6px"><label for="${id}">Auto length</label><input class="input" id="${id}" type="number" min="1" max="60" step="1" style="width:70px" value="${esc(own)}" placeholder="${gameSeconds()}"><span class="sub">s (empty = ${esc(currentField().name)}: ${gameSeconds()} s)</span></div>`;
}

export function wireLimit(el, id) {
  const li = el.querySelector(`#${id}`);
  if (!li) return;
  li.addEventListener('change', () => {
    const v = li.value.trim();
    if (v !== '' && !(+v >= 1 && +v <= 60)) { status('Auto length must be 1 to 60 s', true); li.value = (store.proj && store.proj.autoLimitS) || ''; return; }
    if (store.proj) { store.proj.autoLimitS = v === '' ? null : +v; saveProj(); }
    status(`Auto length: ${autoLimit()} s`);
    renderSide();
  });
}
