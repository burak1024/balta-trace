// Checkup panel: lists what is wrong with the open project and fixes what it can.
import { store, status, renderSide } from './app.js';
import { checkProject, registeredNames } from '../core/health.js';
import { generateRobotContainer, namedCommandLines } from '../core/codegen.js';
import { STANDARD_STICKS } from '../core/sticks.js';
import { eventNames, loadCustom } from './events.js';
import { esc } from './overlay.js';

export function facts() {
  const r = store.robot || {};
  return {
    ...r,
    sticks: store.proj && store.proj.sticks,
    events: eventNames(),
    registered: registeredNames(r.containerSrc),
    conn: store.conn, poseStatus: store.poseStatus, padConnected: store.padConnected,
  };
}

// Events for a generated RobotContainer: rows from code + custom events with a controller button.
function codegenEvents() {
  const out = [];
  for (const b of store.project.bindings) if (b.use && b.event) out.push({ event: b.event, pad: b.pad, button: b.button, mode: b.mode });
  for (const c of loadCustom()) {
    const m = (c.key || '').match(/^pad(\d+):(.+)$/);
    if (m && c.event) out.push({ event: c.event, pad: +m[1], button: m[2], mode: c.mode });
  }
  return out;
}

export function generatedContainer() {
  const r = store.robot || {};
  return generateRobotContainer({ controllerType: store.proj.controllerType, sticks: store.proj.sticks || STANDARD_STICKS, events: codegenEvents(), tunerPkg: r.tunerPkg, drivetrainPkg: r.drivetrainPkg });
}

const FIXES = {
  async pickFolder() {
    const r = await window.balta.pickProject();
    if (!r) return;
    store.proj.robotDir = r.dir;
    (await import('./projects.js')).saveProj();
    await (await import('./project.js')).loadRobot();
  },
  async createContainer() {
    const p = await window.balta.writeRobotContainer(store.proj.robotDir, generatedContainer());
    if (p) {
      status(`Wrote ${p}`);
      // events with a controller button are now bindings in the code: drop the duplicate custom ones
      store.proj.custom = loadCustom().filter((e) => !/^pad\d+:/.test(e.key || ''));
      (await import('./projects.js')).saveProj();
    }
    await (await import('./project.js')).loadRobot();
  },
  async createDeploy() {
    await window.balta.createDeployDirs(store.proj.robotDir);
    status('Created src/main/deploy/pathplanner/paths and autos');
    await (await import('./project.js')).loadRobot();
  },
  async setup() { (await import('./wizard.js')).openWizard(2); },
  async copyNamed() {
    const f = facts();
    const missing = f.events.filter((e) => !f.registered.includes(e));
    await window.balta.copyText(namedCommandLines(missing).join('\n'));
    status(`Copied ${missing.length} NamedCommands line(s) — paste them in RobotContainer before AutoBuilder.buildAutoChooser()`);
  },
  async findPose() {
    status('Searching the robot for a pose topic…');
    const t = await (await import('./robot.js')).findPoseTopic();
    status(t ? `Pose topic set to ${t}` : 'No Pose2d topic found — is Telemetry registered (drivetrain.registerTelemetry)?', !t);
  },
};
const FIX_LABEL = { pickFolder: 'Pick folder', createContainer: 'Write it', createDeploy: 'Create', setup: 'Set up', copyNamed: 'Copy lines', findPose: 'Find topic' };

let lastSig = '';
export function renderCheckup(host, { compact = false } = {}) {
  if (!host) return;
  const items = checkProject(facts());
  lastSig = sig();
  const bad = items.filter((i) => i.level !== 'ok');
  const ok = items.filter((i) => i.level === 'ok');
  host.innerHTML = `
    ${bad.length ? '' : '<div class="chk ok"><span class="ico">✓</span><div><b>Everything looks good</b></div></div>'}
    ${bad.map((i) => `
      <div class="chk ${i.level}">
        <span class="ico">${i.level === 'error' ? '✕' : '!'}</span>
        <div class="chkbody"><b>${esc(i.title)}</b><div class="sub">${esc(i.help)}</div></div>
        ${i.fix ? `<button class="btn ${i.level === 'error' ? 'primary' : ''}" data-fix="${i.fix}">${FIX_LABEL[i.fix]}</button>` : ''}
      </div>`).join('')}
    ${compact ? '' : `<details class="chkok"><summary>${ok.length} OK</summary>${ok.map((i) => `<div class="sub">✓ ${esc(i.title)}</div>`).join('')}</details>`}`;
  host.querySelectorAll('[data-fix]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await FIXES[b.dataset.fix](); } catch (e) { status(`Fix failed: ${e.message}`, true); }
    renderSide();
    const ov = document.querySelector('.overlay #wizCheck');
    if (ov) renderCheckup(ov, { compact: true });
  }));
}

// Live part of the checkup (connection, pose, controller) changes on its own: re-render when it does.
const sig = () => `${store.conn}|${store.poseStatus}|${store.padConnected}`;
export function tick() {
  if (sig() === lastSig) return;
  lastSig = sig();
  if (store.tab === 'project' && !document.activeElement?.matches('input,select')) renderSide();
  const ov = document.querySelector('.overlay #wizCheck');
  if (ov) renderCheckup(ov, { compact: true });
}
