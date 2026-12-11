<p align="center"><img src="src/ui/assets/wordmark.svg" alt="Balta Trace" width="420"></p>

# Balta Trace

**Drive it once, run it in auto.** Balta Trace is a desktop path planner for **FRC 10213 BALTA**.
You drive the robot with the controller, it records where the robot goes and which mechanism buttons you press,
and turns that into a real [PathPlanner](https://pathplanner.dev) path, with event markers, that PathPlannerLib runs in auto.

The files it saves are normal PathPlanner `.path` / `.auto` files. You can open and tweak them in the PathPlanner app too.

## Install

Download **`Balta Trace Setup x.y.z.exe`** from Releases and run it. Windows may show a SmartScreen warning because the app isn't code-signed. Click **More info → Run anyway**.

## First start

The app opens with a short **tutorial**, then the **Projects** screen.

- **Projects:** make one project per robot (top bar → project name to switch). Each one keeps its own robot code folder,
  drive sticks, buttons and events in `Documents\Balta Trace\Projects\<name>\project.json`.
- **Setup (required for a new project):**
  1. Name, controller type (Xbox or PS4/PS5) and the robot code folder, or *I don't have robot code yet*.
  2. **Drive sticks (required):** click *Drive*, move the stick you drive with; click *Rotate*, move the stick you turn with.
     Or use the standard layout (left stick drives, right stick X rotates), or the sticks found in your code.
  3. **Buttons:** check the bindings found in your code and add your own (name, then press the controller button). At least one.
  4. **Checkup.**
- **Checkup** (also in the Project tab): red = must fix, yellow = should fix. Fix buttons:
  - *RobotContainer.java missing* → **Write it**: a Tuner X style RobotContainer with your drive sticks, buttons
    (as `Commands.print` placeholders to replace with your commands), NamedCommands and an auto chooser. It never overwrites an existing file.
  - *PathPlanner folders missing* → **Create** `deploy/pathplanner/paths` and `autos`.
  - *Events not registered* → **Copy lines** with the `NamedCommands.registerCommand` lines to paste.
  - *No pose data* → **Find topic** searches the robot for a Pose2d topic.
  - Vendordeps, Tuner X files and AutoBuilder get step-by-step instructions.
- **Robot set up in Robot.java?** Teams that build the robot in `Robot.java` (no RobotContainer) and use a controller
  wrapper class (one that switches between Xbox/PS4/PS5, e.g. `controller.get(state.intaking).onTrue(...)`) are read too:
  the buttons and sticks are taken from the wrapper's `case XBOX -> ...` lines, and each binding is named after the
  NamedCommand that runs the same command.
- **Practice robot:** Project tab → **Start practice robot**. A fake swerve robot runs inside the app and you
  **drive it with your controller using the project's drive sticks**. Stop it to go back to the real robot.

## How to use

1. **Project tab → Open project folder…** and pick your robot code folder (the one with `build.gradle`).
   Every controller binding in `RobotContainer.java` becomes an **event**, for example
   `operator.rightBumper().whileTrue(intake.run())` becomes event **intake** on **RB (pad 1)**.
   - Each event works from its **controller button** from the code **and** from one extra input you assign: click the input box,
     then press a **keyboard key** or **any PS4/Xbox button**. Backspace clears it. With a PS4/PS5 controller, buttons show as ✕ ○ □ △ L1 R1 ….
   - The **mode comes from your code's trigger**:

     | Trigger in code | Mode | What gets recorded |
     |---|---|---|
     | `onTrue` | ● press | one marker where you press |
     | `onFalse` | ● release | one marker where you let go |
     | `whileTrue` | ━ hold | **one zone** from press to release (not many markers) |
     | `toggleOnTrue` | ━ toggle | one zone from a press to the next press |
     | `whileFalse` | ━ released | one zone from release to the next press |

     State machine tip: a button with `onTrue(setState(INTAKE))` and `onFalse(setState(IDLE))` gives two markers, one at the press and one at the release.
     A zone becomes a PathPlanner **zoned event marker**: the command starts when the robot enters the zone and is cancelled when it leaves.
   - Drive-only bindings (brake, heading reset, SysId) start unchecked.
   - **Custom events** (keyboard only) work with no project open, for example with the fake robot.
2. **Connect.** Put your team number in the top bar (default 10213) and connect the laptop to the robot.
   The dot turns green when connected, and the status bar shows the robot pose. Press any controller button once so the app sees the controller.
3. **Record tab → ● REC** (or press **R**). Drive the auto routine. Press or hold event buttons or keys where they should happen.
   Points show as dots and zones as thick yellow lines. Press **■ STOP** (or **R**) when done.
4. **Make path →** smooths the drive into a PathPlanner path. In the **Edit tab** you can drag waypoints and handles,
   insert or delete waypoints, move or rename event markers, and edit rotations and speed limits. `Ctrl+Z` undoes.
5. **Save.** This writes `src/main/deploy/pathplanner/paths/<name>.path` (and `autos/<name>.auto`). It always asks before overwriting.
6. **Copy the NamedCommands snippet** it shows and paste it into `RobotContainer` **before** `AutoBuilder` builds your autos:

   ```java
   NamedCommands.registerCommand("intake", intake.run());
   NamedCommands.registerCommand("Shoot", new ShootCommand(shooter));
   ```

   Then deploy. The auto shows up in your PathPlanner auto chooser.

> The Driver Station and Balta Trace both read the controller at the same time. Keep the DS open and the robot enabled while recording.

## Changing a button in your robot code

In **Project → Buttons from your code**, each button is a dropdown. Pick a new button and Balta Trace:

1. checks no other event on that controller already uses it,
2. shows the exact lines it will change (file and line number),
3. changes only those lines after you click **Change code**, then rescans.

It works for both styles of code:
- `driver.a().onTrue(...)` in RobotContainer/Robot.java: the method is renamed (`driver.a()` → `driver.x()`; PS4/PS5 controllers get `cross()`, `R2()`, …).
- Controller wrapper classes (`case intaking -> switch (currentType) { case XBOX -> xbox.getHID().getAButton(); ... }`): only the lines for the project's controller type change (Xbox, or PS4 + PS5). Trigger thresholds like `> 0.5` are kept.

Button combinations (`back().and(y())`) are left alone; change those by hand. **Deploy** the robot code afterwards so the robot uses the new button.

## Start position (Record tab)

Before recording, put the robot where the path should start. **Record → Start position**:

- **Alliance**: *Auto* reads the robot's alliance (`/FMSInfo/IsRedAlliance`), or pick **Blue** / **Red**.
  PathPlanner stores every path from the blue side and flips it on red (2026: rotated 180° around the field center).
  If you record on **red**, Balta Trace flips the recording to the blue side when you click **Make path**, so it ends up right on both alliances.
- **Start point**: the same choices as the practice robot's spawn: simulation start (0, 0), start of the open path (flipped on red), or a point you place on the field.
- **⟲ Reset pose**: the robot's pose estimate jumps to the start point. Works in simulation, or on a real robot while it is **disabled** (it isn't moving).
- **➜ Drive there**: the robot drives itself to the start with PathPlanner pathfinding (it goes around the HUBs using `deploy/pathplanner/navgrid.json`). The robot must be **enabled in teleop**. Touching the sticks stops it, and so does **■**.

The practice robot does both by itself. A real robot or the WPILib simulator needs **`BaltaTraceBridge`** in the robot code:

1. Copy [`robot/BaltaTraceBridge.java`](robot/BaltaTraceBridge.java) into your robot code (for example `frc/robot/lib/`) and fix the `package` line.
2. Create it after the drivetrain and AutoBuilder are set up, and give it "the driver is using the sticks":
   ```java
   baltaTrace = new BaltaTraceBridge(drivetrain, () ->
       Math.abs(driver.getLeftX()) > 0.15 || Math.abs(driver.getLeftY()) > 0.15 || Math.abs(driver.getRightX()) > 0.15);
   ```
3. Call `baltaTrace.periodic();` in `robotPeriodic()`, after `CommandScheduler.getInstance().run();`.

It talks over NetworkTables: `/BaltaTrace/Target` (x, y, heading°), `/BaltaTrace/Request` and `/BaltaTrace/Status`.

## Testing autos (Test tab)

Test every auto in the project on the robot without rebuilding or deploying between tries.

1. **Once:** copy `robot/BaltaTraceBridge.java` into your robot code (`frc/robot/lib/`), call `periodic()` from `robotPeriodic()` (see *Start position*), and deploy. The Test tab says when the robot's bridge is missing or old.
2. Enable the robot in **teleop**. Someone stays at the disable button.
3. In **Test**, pick an auto. Click **⟲ Back to start** if the robot isn't on the auto's start: it has to be within **0.5 m and 15°**, because a PathPlanner auto resets the robot's position to its start.
4. Click **▶ Send & Run**. The app sends the auto and its paths (as saved on disk) to the roboRIO's deploy folder and runs them. No deploy needed. Your next normal deploy replaces what was sent.
5. Stop any time: **■ Stop**, **Esc**, any stick input, or disabling. The run also stops when the app goes quiet for 0.5 s.
6. **Time limit:** the run stops when the auto period is over, like in a match: 20 s for 2026 REBUILT, 15 s for 2025 and 2024. Set your own under **Auto length** in the Record or Test tab (empty = the field's); **recording stops by itself** at the same limit. The Test tab also shows an **estimated time** for each auto and warns when it won't fit.
7. **Walls:** if a path of the auto drives into a wall, or turns so the robot's corners hit one, the Test tab says so before running. **Open in Edit to fix** → **Move the path off the walls** re-fits it a little away from the walls and keeps the robot straight where it has no room to turn (events and slow zones stay; Ctrl+Z undoes).

After each run the field shows the **planned path** (grey, dashed) and **what the robot drove** (gold), with dots where event markers fired. The result shows how far off it ended (cm, °), the run time, the farthest it got from the path, and which events fired or didn't. The last 20 runs of each auto are kept in the project. Click a row to draw that run again. If the auto changed between runs, the history says so.

Notes:
- Only **event markers** in paths are reported. Named commands placed in the auto itself still run, but PathPlannerLib gives no way to see them.
- If the open path in **Edit** has unsaved changes, you're asked first: the robot always runs the saved file.
- Works with the **practice robot** too (it follows the paths and respects the walls), so you can try the tab with no hardware.

## Turning the field

The **⇅** button next to the field picker shows the field vertical (blue alliance at the bottom, red at the top). **⇄** turns it back. Everything works the same way in both views.

## Paths from recordings stay off walls

**Make path** keeps the path at least 4 cm off every wall (with your robot size): recorded points that touched a wall are moved out, corners get an extra point, and where the robot has no room to turn (for example inside the TRENCH) it stays straight and turns before or after. Headings are saved between −180° and 180°.

## Robot size

The robot on the field is drawn at this size (length along its front), so you can see how much room it really takes.

**Project → Robot**: the robot's **width** and **length** with bumpers, and its **height** at the tallest point (cm). Empty boxes use the size in PathPlanner's `deploy/pathplanner/settings.json`, else 90 × 90 cm. The walls, **Drive there** routes, path checks and `navgrid.json` use the longer side, and the height decides whether the robot fits under the TRENCH (56.5 cm) and the TOWER supports (72 cm). **Save size to PathPlanner settings.json** writes the width and length there too (only those two values; it asks first).

## Trench & bump (2026 REBUILT)

On the 2026 fields the Record and Edit tabs draw the **TRENCH** (purple) and **BUMP** (amber) areas, and **Edit → Trench & bump** checks the path:

| | Size (Game Manual 5.5 / 5.6) | What Balta Trace checks |
|---|---|---|
| TRENCH | opening **56.5 cm (22.25 in) tall**, 1.28 m wide | Robot height (Project → Robot): too tall is an error. Enter it straight. |
| BUMP | **16.5 cm tall**, 15° ramps, 1.85 m wide | Cross straight along the field, don't turn on it, don't run shooting events on it, and slow down: **Slow down here** adds a PathPlanner constraint zone at 1.5 m/s. |

The positions across the field are approximate (the HUB width is assumed); the sizes are from the manual.

### Walls

On 2026 fields Balta Trace also knows what a robot **can't** drive through, drawn as red hatched boxes: the guardrail and ALLIANCE WALLS, the **HUBs**, the two **uprights of each TOWER** (its base is a floor plate you drive onto; robots over 72 cm don't fit under its supports) and the **sides of each TRENCH**. The TRENCH and the BUMP are open lanes, but only straight through: a robot can't slide sideways from the TRENCH onto the BUMP. If the robot height is over 56.5 cm, the whole TRENCH is closed.

- **Practice robot:** it stops at the walls and slides along them, like a real robot would. Collisions use its turned outline, so its corners stay inside the field and it can't turn into a wall.
- **Drive there:** the practice robot plans a route through the lanes and around the walls (the dashed green line in Record). It lines up before a lane, so it doesn't clip the TRENCH side.
- **Edit:** a path that leaves the field or drives into a HUB, TOWER upright or TRENCH side gets a ⛔ in **Trench & bump**.
- **Real robot:** PathPlanner pathfinding plans from `deploy/pathplanner/navgrid.json`. **Record → Update robot navgrid.json** writes these walls into it, sized for the robot in `deploy/pathplanner/settings.json` (it asks first). Deploy the robot code afterwards. Saving the navgrid in the PathPlanner app writes over it.

Robots are treated as squares driving lined up with the field, and the wall positions are approximate (the manual gives sizes, not exact places): leave a little room.

## Deleting a path

**Edit** (with no path open) lists the project's paths. **🗑** moves the path, and its own `.auto` if that auto only runs this path, to the Recycle Bin. If other autos use the path, Balta Trace names them first.

## Logo

The logo is the BALTA Robotics double axe from the team logo file, with a robot path across the blades. The name is set in FiraGO Bold Italic (SIL Open Font License) and saved as outlines, so it looks the same on every computer.

## Fields

Pick the field in the top bar: **2026 REBUILT** (with or without fuel), **2025 REEFSCAPE**, **2024 CRESCENDO**, or a plain grid. Each project remembers its field, and paths are drawn at that field's real size (REEFSCAPE is 17.55 m long). Field images and their calibration come from [Elastic](https://github.com/Gold872/elastic-dashboard) (MIT), which takes them from the Chief Delphi top-down field renders.

## Robot requirements

- CTRE Phoenix 6 swerve from Tuner X (`CommandSwerveDrivetrain`), with the generated `Telemetry` registered
  (`drivetrain.registerTelemetry(logger::telemeterize)`). This publishes the pose Balta Trace reads.
- PathPlannerLib with `AutoBuilder.configure(...)` set up for your drivetrain.

### Pose topic

The default is `/DriveState/Pose` (struct Pose2d, published by the CTRE `Telemetry`). `/Pose/robotPose`
(double[] x, y, degrees) also works. If the status bar says **"No pose data"**, open AdvantageScope or OutlineViewer,
find your pose topic, and paste it into **Settings → Pose topic**.

## Testing without a robot

- **WPILib simulator:** run your robot code in sim and set **Settings → Robot address** to `localhost`.
- **Practice robot:** **Project → ▶ Start practice robot** starts a fake swerve robot that you drive with your project's sticks.
- **Spawn point:** in the same section, pick where the practice robot starts:
  - **Simulation start (0, 0, 0°)**: where a fresh WPILib / CTRE swerve simulation starts, so practice runs match the sim.
  - **Start of the path**: the first waypoint and start rotation of the path in the Edit tab.
  - **Custom point**: type X, Y and heading, or click **Place on field**, click where the robot should stand and drag to aim it.

  **Reset to spawn** puts the practice robot back there at any time. (This moves the practice robot only; a real WPILib sim starts wherever your robot code starts it.)
- **Fake robot from a terminal:** `npm run fake-robot` starts the same fake robot; it drives a figure-eight until Balta Trace connects. Set the address to `localhost`.

## Releases

Every push to `main` runs **CI** (`.github/workflows/ci.yml`):

1. the tests, on Windows and Linux;
2. a build check that packs the app on Windows and Linux.

When CI passes, **Release** (`.github/workflows/release.yml`) reads `version` from `package.json`.
If there is no `v<version>` tag yet, it builds both installers and publishes one GitHub release with:

- `Balta-Trace-Setup-<version>.exe` — Windows installer
- `Balta-Trace-<version>.AppImage` — Linux app

To ship a new version: change `"version"` in `package.json` (for example `0.6.1` → `0.6.2`) and push to `main`.
Pushes that keep the same version only run CI.

### Running on Linux

```bash
chmod +x Balta-Trace-*.AppImage
./Balta-Trace-*.AppImage
```

If it closes straight away with a "SUID sandbox" error (Ubuntu 24.04 and newer), start it with `--no-sandbox`.
AppImages need FUSE; on Ubuntu install it with `sudo apt install libfuse2t64` (`libfuse2` on 22.04).

## Development

```powershell
npm install
npm start          # run the app
npm test           # unit tests (Vitest)
npm run dist        # Windows installer into dist/
npm run dist:linux  # Linux AppImage into dist/ (run on Linux or WSL)
```

> If `npm run dist` fails with an NSIS "could not open file" error, the folder path is too long for Windows.
> Clone the repo to a short path (like `C:\bt`) and build there.

Code layout: `src/core/` is pure logic and unit-tested (binding parser, NT4 client, recorder, path fitting, PathPlanner files).
`src/ui/` is the app (field canvas and tabs). `main.cjs` / `preload.cjs` are the Electron shell.

---

Made for BALTA 10213 🪓
