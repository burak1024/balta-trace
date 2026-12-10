// Project checkup: turns facts about the robot project / connection into a list of problems,
// each with help text and (when Balta Trace can do it) an automatic fix.
// level: 'ok' | 'warn' | 'error'. fix: id the UI knows how to run, or null.
import { sticksProblem } from './sticks.js';

export function checkProject(f) {
  const out = [];
  const add = (id, level, title, help = '', fix = null) => out.push({ id, level, title, help, fix });

  if (!f.robotDir || !f.robotDirExists) {
    add('folder', 'error', 'No robot code folder', 'Pick your robot code folder (the one with build.gradle), or let Balta Trace make one for this project.', 'pickFolder');
  } else {
    add('folder', 'ok', 'Robot code folder found');
    if (!f.hasBuildGradle) add('gradle', 'warn', 'Not a WPILib project (no build.gradle)', 'Make the project with WPILib VS Code (Create New Project → Java → Command Robot) or Tuner X (Swerve Project Generator), then pick that folder. Balta Trace can still write RobotContainer.java and the PathPlanner folders here.');
    else add('gradle', 'ok', 'WPILib project');

    if (!f.containerPath) add('container', 'error', 'RobotContainer.java is missing', 'Balta Trace can write one with your drive sticks, mechanism buttons, NamedCommands and an auto chooser.', 'createContainer');
    else add('container', 'ok', 'RobotContainer.java found');

    if (f.hasBuildGradle) {
      if (!f.hasPhoenix6) add('phoenix', 'warn', 'Phoenix 6 vendordep not installed', 'WPILib VS Code → Ctrl+Shift+P → "Manage Vendor Libraries" → Install new libraries (online) → CTRE Phoenix 6.');
      else add('phoenix', 'ok', 'Phoenix 6 installed');
      if (!f.hasPathplannerLib) add('pplib', 'warn', 'PathPlannerLib vendordep not installed', 'Manage Vendor Libraries → Install new libraries (online) → https://3015rangerrobotics.github.io/pathplannerlib/PathplannerLib.json');
      else add('pplib', 'ok', 'PathPlannerLib installed');
      if (!f.hasTuner || !f.hasDrivetrain) add('tuner', 'warn', 'Tuner X swerve files missing', 'Generate TunerConstants.java and CommandSwerveDrivetrain.java with Phoenix Tuner X → Mechanisms → Swerve Project Generator → Generate only TunerConstants (into this project).');
      else add('tuner', 'ok', 'Tuner X swerve files found');
      if (f.containerPath && !f.autoBuilderConfigured) add('autobuilder', 'warn', 'AutoBuilder is not configured', 'PathPlanner autos need AutoBuilder.configure(...) in CommandSwerveDrivetrain. See the PathPlanner docs: "Build an Auto" → Swerve (CTRE). Without it the auto chooser throws on boot.');
      else if (f.containerPath) add('autobuilder', 'ok', 'AutoBuilder configured');
    }

    if (!f.deployDirs) add('deploy', 'warn', 'PathPlanner folders missing', 'src/main/deploy/pathplanner/paths and autos are created when you fix this.', 'createDeploy');
    else add('deploy', 'ok', 'PathPlanner folders ready');
  }

  const sp = sticksProblem(f.sticks);
  if (sp) add('sticks', 'error', 'Drive sticks not set', sp, 'setup');
  else add('sticks', 'ok', 'Drive sticks set');

  if (!f.events || !f.events.length) add('events', 'warn', 'No mechanism events', 'Add the buttons your robot uses (intake, shoot …) so the recording marks where they happen.', 'setup');
  else {
    add('events', 'ok', `${f.events.length} event${f.events.length === 1 ? '' : 's'}`);
    const missing = f.containerPath ? f.events.filter((e) => !(f.registered || []).includes(e)) : [];
    if (missing.length) add('named', 'warn', 'Events not registered as NamedCommands', `Not in RobotContainer yet: ${missing.join(', ')}. Copy the lines and paste them before AutoBuilder.buildAutoChooser().`, 'copyNamed');
    else if (f.containerPath) add('named', 'ok', 'NamedCommands registered');
  }

  if (f.conn !== 'connected') add('conn', 'warn', 'Robot not connected', 'Connect to the robot network (or run the simulator and set Settings → Robot address to localhost).');
  else {
    add('conn', 'ok', 'Robot connected');
    if (f.poseStatus !== 'ok') add('pose', 'warn', 'No pose data', 'Balta Trace can search the robot for a Pose2d topic.', 'findPose');
    else add('pose', 'ok', 'Pose data coming in');
  }
  if (!f.padConnected) add('pad', 'warn', 'No controller seen', 'Plug in the controller and press any button once (Windows only shows it to apps after a press).');
  else add('pad', 'ok', 'Controller connected');
  return out;
}

// NamedCommands already registered in Java source.
export const registeredNames = (src) => [...(src || '').matchAll(/NamedCommands\s*\.\s*registerCommand\s*\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
