// First-run tutorial (also from the "?" button and the Projects screen).
import { showOverlay, hideOverlay } from './overlay.js';
import { store } from './app.js';

const STEPS = [
  ['👋', 'Welcome to Balta Trace', 'Drive the robot with your controller, press the mechanism buttons where they should happen, and Balta Trace turns it into a PathPlanner auto.'],
  ['📁', 'Projects', 'Make one project per robot. Each keeps its own robot code folder, drive sticks and buttons, so you can switch between robots any time. They live in Documents\\Balta Trace\\Projects.'],
  ['🕹', 'Setup (required)', 'A new project walks you through setup: pick the robot code folder, set the two swerve sticks (drive + rotate) by moving them, then the mechanism buttons. You cannot skip it.'],
  ['🩺', 'Checkup', 'The Project tab checks your robot code and connection. Red means it must be fixed, yellow means it should be. Fix buttons do it for you — for example, a missing RobotContainer.java gets written with your sticks and buttons.'],
  ['🤖', 'No robot? Practice robot', 'Project tab → Start practice robot. A fake swerve robot runs on this computer and you drive it with your sticks. Great for learning the app.'],
  ['⏺', 'Record', 'Record tab → ● REC (or R). Drive the route. Press or hold the event buttons where they happen: holding a whileTrue button makes one zone. Stop, then Make path.'],
  ['💾', 'Edit and Save', 'Fix the path in the Edit tab, then Save: the .path and .auto go straight into your robot code. Copy the NamedCommands lines, deploy, and pick the auto.'],
];

export function showTutorial(i = 0) {
  const [icon, title, text] = STEPS[i];
  const last = i === STEPS.length - 1;
  const box = showOverlay(`
    <div class="tut">
      <div class="tutico">${icon}</div><h1>${title}</h1><p>${text}</p>
      <div class="dots">${STEPS.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>
    </div>
    <div class="ovfoot"><button class="btn" id="tSkip">Skip</button><span class="spacer"></span>
      ${i ? '<button class="btn" id="tBack">Back</button>' : ''}<button class="btn primary" id="tNext">${last ? "Let's go" : 'Next →'}</button></div>`);
  const done = async () => {
    try { localStorage.setItem('bt.tutorialDone', '1'); } catch { /* ignore */ }
    hideOverlay();
    const { showProjectsHome, openProj } = await import('./projects.js');
    if (store.proj && store.proj.setupDone) return;
    if (store.proj) return openProj(store.proj.name);
    showProjectsHome();
  };
  box.querySelector('#tSkip').addEventListener('click', done);
  box.querySelector('#tBack')?.addEventListener('click', () => showTutorial(i - 1));
  box.querySelector('#tNext').addEventListener('click', () => (last ? done() : showTutorial(i + 1)));
}
