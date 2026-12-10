// Full-window overlay used by the tutorial, the projects screen and the setup wizard.
let el = null;
export function showOverlay(html, { wide = false } = {}) {
  if (!el) { el = document.createElement('div'); el.className = 'overlay'; document.body.appendChild(el); }
  el.innerHTML = `<div class="ovbox ${wide ? 'wide' : ''}">${html}</div>`;
  el.style.display = 'flex';
  return el.firstElementChild;
}
export function hideOverlay() { if (el) { el.style.display = 'none'; el.innerHTML = ''; } }
export const overlayOpen = () => !!el && el.style.display === 'flex';
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
