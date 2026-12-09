// Settings tab: robot topic, path simplify tolerance, default constraints.
import { store, saveSettings } from './app.js';

const FIELDS = [
  ['address', 'Robot address (blank = from team number, "localhost" = simulator)', 'text'],
  ['poseTopic', 'Pose topic (NT4)', 'text'],
  ['eps', 'Simplify tolerance (m)', 'number', 0.01],
  ['maxVelocity', 'Max velocity (m/s)', 'number', 0.1],
  ['maxAcceleration', 'Max accel (m/s²)', 'number', 0.1],
  ['maxAngularVelocity', 'Max angular vel (°/s)', 'number', 10],
  ['maxAngularAcceleration', 'Max angular accel (°/s²)', 'number', 10],
];

export function render(el) {
  el.innerHTML = `<h2>Settings</h2><p class="sub">Saved on this computer.</p>`;
  for (const [key, label, type, step] of FIELDS) {
    const row = document.createElement('div');
    row.className = 'field';
    row.innerHTML = `<label>${label}</label><input type="${type}" ${step ? `step="${step}"` : ''}>`;
    const input = row.querySelector('input');
    input.value = store.settings[key];
    if (type === 'text') { row.style.gridTemplateColumns = '1fr'; input.style.fontFamily = 'var(--mono)'; }
    if (key === 'address') input.placeholder = 'e.g. localhost';
    input.addEventListener('change', () => {
      const val = type === 'number' ? parseFloat(input.value) : input.value.trim();
      if ((type === 'number' && !(val > 0)) || (key === 'poseTopic' && !val)) { input.value = store.settings[key]; return; }
      store.settings[key] = val; saveSettings();
      if (key === 'poseTopic' || key === 'address') for (const fn of onTopicChange) fn();
    });
    el.appendChild(row);
  }
  const help = document.createElement('div');
  help.className = 'section';
  help.innerHTML = `<h3>Pose topic help</h3><p class="sub">CTRE Tuner X swerve code publishes the robot pose from <b>Telemetry.java</b>. The default is <code>/DriveState/Pose</code> (struct Pose2d). <code>/Pose/robotPose</code> (double[] x, y, degrees) also works. If the status bar says "No pose data", open AdvantageScope or OutlineViewer, find your pose topic, and paste it here.</p>`;
  el.appendChild(help);
}

export const onTopicChange = [];
