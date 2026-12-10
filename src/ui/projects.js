// Projects: one per robot, saved in Documents/Balta Trace/Projects/<name>/project.json.
// store.proj holds the open project; everything project-specific (robot folder, drive sticks,
// button mapping, custom events) is saved there.
import { store, status, renderSide, showTab } from './app.js';
import { showOverlay, hideOverlay, esc } from './overlay.js';
import { sticksComplete, describeSticks } from '../core/sticks.js';

let saveTimer = null;
export function saveProj() {
  if (!store.proj) return;
  clearTimeout(saveTimer);
  const p = store.proj;
  saveTimer = setTimeout(() => window.balta.saveProject(p.name, p).catch((e) => status(`Could not save project: ${e.message}`, true)), 250);
}

export const newProjectData = (name) => ({
  name, robotDir: null, controllerType: 'xbox', sticks: null, mapping: {}, custom: [], setupDone: false, created: new Date().toISOString(),
});

export async function openProj(name) {
  const all = await window.balta.listProjects();
  const hit = all.find((p) => p.name === name);
  if (!hit) return false;
  store.proj = { ...newProjectData(name), ...hit.data, name };
  try { localStorage.setItem('bt.currentProject', name); } catch { /* ignore */ }
  const { loadRobot } = await import('./project.js');
  await loadRobot();
  hideOverlay();
  if (!store.proj.setupDone) { const { openWizard } = await import('./wizard.js'); openWizard(1); }
  else { showTab('project'); }
  return true;
}

// Old versions kept one robot folder in localStorage: turn it into a project once.
async function migrate(all) {
  let last = null;
  try { last = localStorage.getItem('bt.lastProject'); } catch { /* ignore */ }
  if (!last || all.length) return all;
  const name = (last.split(/[\\/]/).filter(Boolean).pop() || 'My Robot').replace(/[^\w -]/g, '').trim() || 'My Robot';
  const data = { ...newProjectData(name), robotDir: last };
  try { data.custom = JSON.parse(localStorage.getItem('bt.customEvents')) || []; } catch { /* ignore */ }
  await window.balta.saveProject(name, data);
  localStorage.removeItem('bt.lastProject');
  return window.balta.listProjects();
}

export async function bootProjects() {
  const all = await migrate(await window.balta.listProjects());
  let cur = null;
  try { cur = localStorage.getItem('bt.currentProject'); } catch { /* ignore */ }
  if (cur && all.some((p) => p.name === cur)) return openProj(cur);
  return showProjectsHome();
}

export async function showProjectsHome() {
  const all = (await window.balta.listProjects()).sort((a, b) => (b.data.created || '').localeCompare(a.data.created || ''));
  const root = await window.balta.projectsRoot();
  const box = showOverlay(`
    <div class="ovhead"><img src="assets/logo.svg" alt=""><div><h1>Projects</h1><p>One project per robot. Switch any time.</p></div></div>
    <div class="projgrid">
      <button class="projcard new" id="newProj"><span class="plus">+</span>New project</button>
      ${all.map((p) => `
        <button class="projcard ${store.proj && store.proj.name === p.name ? 'cur' : ''}" data-open="${esc(p.name)}">
          <b>${esc(p.name)}</b>
          <span>${p.data.robotDir ? esc(p.data.robotDir) : 'No robot folder yet'}</span>
          <span>${sticksComplete(p.data.sticks) ? '🕹 ' + esc(describeSticks(p.data.sticks)) : '⚠️ Setup not finished'}</span>
          <span>${p.data.controllerType === 'ps4' ? 'PS4 controller' : 'Xbox controller'}</span>
        </button>`).join('')}
    </div>
    <div class="ovfoot"><span class="sub">Saved in <a href="#" id="root">${esc(root)}</a></span><span class="spacer"></span>
      ${store.proj ? '<button class="btn" id="close">Back</button>' : ''}<button class="btn" id="tut">Tutorial</button></div>`, { wide: true });
  box.querySelector('#newProj').addEventListener('click', async () => { const { openWizard } = await import('./wizard.js'); openWizard(1, { isNew: true }); });
  box.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openProj(b.dataset.open)));
  box.querySelector('#root').addEventListener('click', (e) => { e.preventDefault(); window.balta.openFolder(root); });
  box.querySelector('#tut').addEventListener('click', async () => { const { showTutorial } = await import('./tutorial.js'); showTutorial(); });
  const close = box.querySelector('#close');
  if (close) close.addEventListener('click', () => { hideOverlay(); renderSide(); });
}
