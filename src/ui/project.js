// Project tab: open the robot code folder, read bindings, edit the Button -> Event table.
import { store, status, renderSide } from './app.js';
import { parseBindings, parseControllerPorts, BUTTONS } from '../core/bindings.js';
import { commandToEventName } from '../core/names.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const key = (b) => `${b.controller}:${b.button}`;
let message = '';

function saveMapping() {
  if (!store.project.dir) return;
  const m = {};
  for (const b of store.project.bindings) m[key(b)] = { event: b.event, use: b.use, manual: !!b.manual, pad: b.pad, command: b.command, trigger: b.trigger };
  try { localStorage.setItem(`bt.map:${store.project.dir}`, JSON.stringify(m)); } catch { /* ignore */ }
}

function loadMapping(dir) {
  try { return JSON.parse(localStorage.getItem(`bt.map:${dir}`) || '{}'); } catch { return {}; }
}

export async function openProject(dir) {
  store.project = { dir, bindings: [], containerPath: null };
  message = '';
  const containerPath = await window.balta.findFile(dir, 'RobotContainer.java');
  const saved = loadMapping(dir);
  let bindings = [];
  if (containerPath) {
    const src = (await window.balta.readText(containerPath)) || '';
    const ports = parseControllerPorts(src);
    const names = [...new Set(parseBindings(src).map((b) => b.controller))];
    bindings = parseBindings(src).map((b) => ({
      ...b,
      pad: ports[b.controller] ?? Math.max(0, names.indexOf(b.controller)),
      event: commandToEventName(b.command),
    }));
    if (!bindings.length) message = 'No button bindings found in RobotContainer.java — add buttons manually.';
  } else {
    message = 'RobotContainer.java not found — add buttons manually.';
  }
  // re-apply the user's saved edits and manual rows
  for (const b of bindings) { const s = saved[key(b)]; if (s) { b.event = s.event; b.use = s.use; } }
  for (const [k, s] of Object.entries(saved)) {
    if (!s.manual || bindings.some((b) => key(b) === k)) continue;
    const [controller, button] = k.split(':');
    bindings.push({ controller, button, trigger: s.trigger || 'onTrue', command: s.command || '', isDrive: false, use: s.use, event: s.event, pad: s.pad || 0, manual: true });
  }
  store.project = { dir, bindings, containerPath };
  try { localStorage.setItem('bt.lastProject', dir); } catch { /* ignore */ }
  status(containerPath ? `Loaded ${bindings.length} bindings` : message, !containerPath);
  if (store.tab === 'project') renderSide();
}

export function init() {
  let last = null;
  try { last = localStorage.getItem('bt.lastProject'); } catch { /* ignore */ }
  if (last) openProject(last);
}

export function render(el) {
  const p = store.project;
  el.innerHTML = `
    <h2>Robot Project</h2>
    <p class="sub">Open your robot code folder. Balta Trace reads the controller bindings so the buttons you press while driving become PathPlanner events.</p>
    <button class="btn primary block" id="open">${p.dir ? 'Change project…' : 'Open project folder…'}</button>
    ${p.dir ? `<div class="section"><h3>Folder</h3><div class="path">${esc(p.dir)}</div>
      ${p.containerPath ? `<div class="path" style="margin-top:6px">✓ ${esc(p.containerPath.slice(p.dir.length + 1))}</div>` : ''}</div>` : ''}
    ${message ? `<div class="msg">${esc(message)}</div>` : ''}
    <div class="section"><h3>Buttons → Events</h3><div id="tbl"></div></div>`;
  el.querySelector('#open').addEventListener('click', async () => {
    const r = await window.balta.pickProject();
    if (r) openProject(r.dir);
  });
  renderTable(el.querySelector('#tbl'));
}

function renderTable(host) {
  const list = store.project.bindings;
  if (!store.project.dir) { host.innerHTML = '<div class="empty">No project open</div>'; return; }
  host.innerHTML = `
    <table class="binds"><thead><tr><th>Use</th><th>Button</th><th>Event name</th><th>Command</th></tr></thead><tbody>
    ${list.map((b, i) => `<tr title="${esc(b.trigger)} → ${esc(b.command)}">
      <td><input type="checkbox" data-i="${i}" data-f="use" ${b.use ? 'checked' : ''}></td>
      <td><span class="btnkey ${b.isDrive ? 'drive' : ''}">${esc(b.button)}</span><div style="color:var(--muted);font-size:10px">${esc(b.controller)} · pad ${b.pad}</div></td>
      <td><input type="text" data-i="${i}" data-f="event" value="${esc(b.event)}"></td>
      <td class="cmd">${b.manual ? '<i>manual</i>' : esc(b.command)}</td></tr>`).join('')}
    </tbody></table>
    <div class="row" style="margin-top:10px">
      <select class="input" id="addPad" style="width:84px"><option value="0">pad 0</option><option value="1">pad 1</option></select>
      <select class="input" id="addBtn">${BUTTONS.map((b) => `<option>${b}</option>`).join('')}</select>
      <button class="btn" id="add">Add</button>
    </div>
    <p class="sub" style="margin-top:10px">Drive-only bindings (brake, heading reset, SysId) start unchecked. Checked buttons drop an event marker when pressed during a recording.</p>`;
  host.querySelectorAll('input[data-f]').forEach((inp) => inp.addEventListener('change', () => {
    const b = list[+inp.dataset.i];
    if (inp.dataset.f === 'use') b.use = inp.checked;
    else b.event = inp.value.trim().replace(/[^\w -]/g, '') || b.event;
    saveMapping();
  }));
  host.querySelector('#add').addEventListener('click', () => {
    const pad = +host.querySelector('#addPad').value, button = host.querySelector('#addBtn').value;
    const controller = `pad${pad}`;
    if (list.some((b) => b.pad === pad && b.button === button)) { status('That button is already in the table', true); return; }
    list.push({ controller, button, trigger: 'onTrue', command: '', isDrive: false, use: true, event: button, pad, manual: true });
    saveMapping(); renderTable(host);
  });
}
