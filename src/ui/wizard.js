// Setup wizard: a new project must go through it. 1 project + robot folder, 2 drive sticks (required),
// 3 mechanism buttons (at least one), 4 checkup.
import { store, status, afterRender } from './app.js';
import { showOverlay, hideOverlay, esc } from './overlay.js';
import { saveProj, newProjectData, showProjectsHome } from './projects.js';
import { loadRobot, renderEvents } from './project.js';
import { renderCheckup } from './checkup.js';
import { eventNames } from './events.js';
import { AXIS_NAMES, STANDARD_STICKS, detectMove, stickOfAxis, sticksProblem, describeSticks } from '../core/sticks.js';

const STEPS = ['Project', 'Drive sticks', 'Buttons', 'Checkup'];
let step = 1, isNew = false, capture = null, raf = 0;
const padName = (p) => (p === 0 ? 'driver (pad 0)' : p === 1 ? 'operator (pad 1)' : `pad ${p}`);

export function openWizard(s = 1, opts = {}) {
  isNew = !!opts.isNew;
  step = isNew ? 1 : s;
  render();
}

function close() {
  cancelAnimationFrame(raf); capture = null;
  hideOverlay();
  import('./app.js').then((m) => m.showTab('project'));
}

afterRender.push(() => { if (document.querySelector('.overlay .wizard') && step === 3) render(); });

function frame(stepper, body, foot) {
  return `<div class="wizard">
    <div class="ovhead"><img src="assets/logo.svg" alt=""><div><h1>${isNew ? 'New project' : `Setup — ${esc(store.proj?.name)}`}</h1>
      <p>${STEPS.map((n, i) => `<span class="wstep ${i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}">${i + 1}. ${n}</span>`).join('')}</p></div></div>
    <div class="wbody">${body}</div>
    <div class="ovfoot">${stepper}<span class="spacer"></span>${foot}</div></div>`;
}

function render() {
  cancelAnimationFrame(raf);
  const back = `<button class="btn" id="wProjects">Projects</button>${step > 1 ? '<button class="btn" id="wBack">Back</button>' : ''}`;
  let box;
  if (step === 1) box = stepProject(back);
  else if (step === 2) box = stepSticks(back);
  else if (step === 3) box = stepButtons(back);
  else box = stepCheck(back);
  box.querySelector('#wProjects')?.addEventListener('click', () => { cancelAnimationFrame(raf); showProjectsHome(); });
  box.querySelector('#wBack')?.addEventListener('click', () => { step--; render(); });
}

// ---- 1. project ----
let draftDir = null;
function stepProject(back) {
  const p = store.proj && !isNew ? store.proj : null;
  const type = p ? p.controllerType : 'xbox';
  const dir = p ? p.robotDir : draftDir;
  const box = showOverlay(frame(back, `
    <h2>Which robot?</h2>
    <div class="field wide"><label>Project name</label><input class="input" id="wName" value="${esc(p ? p.name : '')}" ${p ? 'disabled' : ''} placeholder="e.g. 2026 Robot"></div>
    <div class="field wide"><label>Controller</label><div class="seg">
      <button class="btn ${type === 'xbox' ? 'primary' : ''}" data-type="xbox">Xbox</button><button class="btn ${type === 'ps4' ? 'primary' : ''}" data-type="ps4">PS4 / PS5</button></div></div>
    <div class="field wide"><label>Robot code folder</label><div>
      <div class="path" id="wDir">${esc(dir || 'not chosen')}</div>
      <div class="row" style="margin-top:6px"><button class="btn" id="wPick">Pick folder…</button><button class="btn" id="wNone">I don't have robot code yet</button></div>
      <p class="sub" style="margin-top:6px">Pick the folder with <code>build.gradle</code>. No code yet? Balta Trace makes a folder in this project and writes <code>RobotContainer.java</code> for you in the Checkup step.</p></div></div>
    <div class="msg" id="wErr"></div>`, '<button class="btn primary" id="wNext">Next →</button>'), { wide: true });
  let ctype = type;
  box.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
    ctype = b.dataset.type;
    box.querySelectorAll('[data-type]').forEach((x) => x.classList.toggle('primary', x === b));
  }));
  let chosen = dir, noCode = false;
  box.querySelector('#wPick').addEventListener('click', async () => {
    const r = await window.balta.pickProject();
    if (r) { chosen = r.dir; noCode = false; box.querySelector('#wDir').textContent = chosen; draftDir = chosen; }
  });
  box.querySelector('#wNone').addEventListener('click', () => { noCode = true; chosen = null; box.querySelector('#wDir').textContent = 'A new "robot" folder inside this project'; });
  box.querySelector('#wNext').addEventListener('click', async () => {
    const err = box.querySelector('#wErr');
    let proj = p;
    if (!proj) {
      const name = box.querySelector('#wName').value.replace(/[^\w -]/g, '').trim();
      if (!name) { err.textContent = 'Give the project a name.'; return; }
      if (await window.balta.projectExists(name)) { err.textContent = `A project called "${name}" already exists.`; return; }
      proj = newProjectData(name);
    }
    if (noCode) chosen = await window.balta.makeProjectRobotDir(proj.name);
    if (!chosen) { err.textContent = 'Pick the robot code folder, or choose "I don\'t have robot code yet".'; return; }
    proj.robotDir = chosen; proj.controllerType = ctype; proj.controllerTypeSet = true;
    await window.balta.saveProject(proj.name, proj);
    store.proj = proj; draftDir = null; isNew = false;
    try { localStorage.setItem('bt.currentProject', proj.name); } catch { /* ignore */ }
    await loadRobot();
    if (!proj.sticks && store.codeSticks) { proj.sticks = store.codeSticks; saveProj(); }
    step = 2; render();
  });
  return box;
}

// ---- 2. drive sticks (required) ----
function readPads() {
  const out = [];
  for (const g of navigator.getGamepads ? navigator.getGamepads() : []) if (g) out[g.index] = [...g.axes];
  return out;
}
function stepSticks(back) {
  const s = store.proj.sticks;
  const problem = sticksProblem(s);
  const card = (kind, title, what, val) => `
    <div class="stickcard ${val ? 'set' : ''} ${capture && capture.kind === kind ? 'listen' : ''}">
      <div class="sc-t">${title} <span class="req">required</span></div>
      <div class="sc-v">${val || 'not set'}</div>
      <button class="btn ${val ? '' : 'primary'}" data-cap="${kind}">${capture && capture.kind === kind ? `Move the ${what} now…` : val ? 'Set again' : `Set: move the ${what}`}</button>
    </div>`;
  const box = showOverlay(frame(back, `
    <h2>Swerve drive sticks</h2>
    <p class="sub">Every swerve robot needs these two. Click a card, then move that stick on the controller.</p>
    <div class="stickrow">
      ${card('drive', '🕹 Drive (move + strafe)', 'drive stick', s && s.drive ? `${s.drive.stick} stick · ${padName(s.drive.pad)}` : '')}
      ${card('rotate', '⟳ Rotate', 'rotate stick left/right', s && s.rotate ? `${s.rotate.axis} · ${padName(s.rotate.pad)}` : '')}
    </div>
    <div class="row" style="margin:10px 0"><button class="btn" id="wStd">Use standard (left drives, right X rotates)</button>
      ${store.codeSticks ? '<button class="btn" id="wCode">Use the sticks in my robot code</button>' : ''}</div>
    <div id="wAxes" class="axes"></div>
    ${problem ? `<div class="msg">${esc(problem)}</div>` : `<div class="okmsg">✓ ${esc(describeSticks(s, padName))}</div>`}`,
  `<button class="btn primary" id="wNext" ${problem ? 'disabled' : ''}>Next →</button>`), { wide: true });
  box.querySelectorAll('[data-cap]').forEach((b) => b.addEventListener('click', () => {
    capture = { kind: b.dataset.cap, base: readPads() };
    status(readPads().length ? 'Move the stick all the way' : 'No controller seen — press a button on it first', !readPads().length);
    render();
  }));
  box.querySelector('#wStd').addEventListener('click', () => { store.proj.sticks = structuredClone(STANDARD_STICKS); capture = null; saveProj(); render(); });
  box.querySelector('#wCode')?.addEventListener('click', () => { store.proj.sticks = structuredClone(store.codeSticks); capture = null; saveProj(); render(); });
  box.querySelector('#wNext').addEventListener('click', () => { capture = null; step = 3; render(); });

  const axesEl = box.querySelector('#wAxes');
  const loop = () => {
    const pads = readPads();
    axesEl.innerHTML = pads.length ? pads.map((ax, p) => ax ? `<div class="axpad"><b>${padName(p)}</b>${AXIS_NAMES.map((n, i) => `<span class="ax"><i style="left:${50 + (ax[i] || 0) * 50}%"></i>${n}</span>`).join('')}</div>` : '').join('')
      : '<div class="sub">⚠️ No controller seen. Plug it in and press any button.</div>';
    if (capture) {
      if (!capture.base.length && pads.length) capture.base = pads;
      for (let p = 0; p < pads.length; p++) {
        if (!pads[p]) continue;
        const i = detectMove(capture.base[p] || [0, 0, 0, 0], pads[p]);
        if (i < 0) continue;
        const sticks = store.proj.sticks ? { ...store.proj.sticks } : {};
        if (capture.kind === 'drive') sticks.drive = { pad: p, stick: stickOfAxis(i) };
        else sticks.rotate = { pad: p, axis: AXIS_NAMES[i] };
        store.proj.sticks = sticks; capture = null; saveProj();
        status(`Set ${AXIS_NAMES[i]} on ${padName(p)}`);
        return render();
      }
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return box;
}

// ---- 3. mechanism buttons ----
function stepButtons(back) {
  const n = eventNames().length;
  const box = showOverlay(frame(back, `
    <h2>Mechanism buttons</h2>
    <p class="sub">Each event is a button your robot uses during auto (intake, shoot …). From your code they are found automatically — check the ones to use.
      Add more below: type a name, then click its input box and press the <b>controller button</b> (or a key). At least one is required.</p>
    <div class="wcols"><div><h3>From robot code</h3><div id="wTbl"></div></div><div><h3>Your events</h3><div id="wCustom"></div></div></div>
    ${n ? `<div class="okmsg">✓ ${n} event${n === 1 ? '' : 's'}: ${esc(eventNames().join(', '))}</div>` : '<div class="msg">Add at least one event.</div>'}`,
  `<button class="btn primary" id="wNext" ${n ? '' : 'disabled'}>Next →</button>`), { wide: true });
  renderEvents(box.querySelector('#wTbl'), box.querySelector('#wCustom'));
  box.querySelector('#wNext').addEventListener('click', () => { step = 4; render(); });
  return box;
}

// ---- 4. checkup ----
function stepCheck(back) {
  const box = showOverlay(frame(back, `
    <h2>Checkup</h2>
    <p class="sub">Red must be fixed, yellow should be. The buttons fix it for you. You can always find this in the Project tab.</p>
    <div id="wizCheck"></div>`,
  '<button class="btn primary" id="wDone">Finish ✓</button>'), { wide: true });
  renderCheckup(box.querySelector('#wizCheck'), { compact: true });
  box.querySelector('#wDone').addEventListener('click', () => { store.proj.setupDone = true; saveProj(); close(); status(`${store.proj.name} is ready — go to Record`); });
  return box;
}
