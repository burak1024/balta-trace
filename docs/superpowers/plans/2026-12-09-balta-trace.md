# Balta Trace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Balta-themed Electron desktop app. You drive the robot to record a path, it reads the robot's button bindings, and it saves PathPlanner `.path` / `.auto` files.

**Architecture:** Pure logic lives in `src/core/*.js` (ES modules, unit-tested with Vitest, no Electron imports). The UI lives in `src/ui/` (plain HTML/CSS/JS + Canvas) and calls core modules. File system access goes through the Electron main process, exposed by `preload.cjs` as `window.balta.*`.

**Tech Stack:** Node 26, Electron 33, Vitest 2, @msgpack/msgpack 3, electron-builder 25.

**Spec:** `docs/2026-12-09-balta-trace-design.md`

## Global Constraints
- App name: **Balta Trace**. Team: BALTA, FRC 10213.
- Theme tokens: bg `#121417`, panel `#1E2228`, panel-2 `#2B313A`, accent `#E30A17`, text `#FFFFFF`, muted `#9AA3AD`.
- Robot address from team number: `10.TE.AM.2`, so 10213 becomes `10.102.13.2`. NT4 websocket `ws://<addr>:5810/nt/balta-trace`.
- Default pose topic: `/DriveState/Pose` (`double[]` `[x, y, rotDeg]`). It can be changed in Settings.
- Field: 2026, 16.541 m × 8.069 m, origin bottom-left (blue alliance wall).
- PathPlanner output: `version: "2025.0"`, written to `<project>/src/main/deploy/pathplanner/paths/<name>.path` and `.../autos/<name>.auto`.
- Sample rate 50 Hz. Default simplify tolerance 0.15 m.
- Never overwrite an existing file without a confirm dialog. Never write any file without the user pressing Save.

## Review Focus
- Pose topic never arrives (wrong topic or robot off). The status bar shows "No pose data on <topic>", and Record stays disabled. → Task 4 test `poseTimeout`.
- No gamepad plugged in. Recording still works, there are just no markers, and the status shows "No controller". → Task 5 test `recordsWithoutGamepad`.
- Recording shorter than 2 samples or robot never moved. Save is refused with a message, not a crash. → Task 6 test `tooShortRecording`.
- Project folder has no `RobotContainer.java`. The table stays empty with the message "RobotContainer.java not found — add buttons manually". → Task 2 test `emptySource`.
- Path name with spaces or illegal characters, or a name that already exists. The name gets sanitized, and the app confirms before overwriting. → Task 7 tests `sanitizeName`, `detectsExisting`.

---

### Task 1: App shell, theme, field view

**Files:**
- Create: `package.json`, `.gitignore`, `main.cjs`, `preload.cjs`, `src/ui/index.html`, `src/ui/theme.css`, `src/ui/app.js`, `src/ui/field.js`, `src/ui/assets/logo.svg`, `src/core/geometry.js`
- Test: `tests/geometry.test.js`

**Interfaces:**
- Produces: `fieldToCanvas({x,y}, view) -> {px,py}`, `canvasToField({px,py}, view) -> {x,y}` where `view = {width, height, fieldW:16.541, fieldH:8.069, pad}`. The y axis is flipped (field y up, canvas y down).
- Produces: `drawField(ctx, view)`, `drawTrail(ctx, view, points, color)`, and `drawMarkers(ctx, view, markers)` in `src/ui/field.js`.

- [ ] Step 1: `git init`, then create `package.json` (`"type":"module"`, scripts `start: electron .`, `test: vitest run`, `dist: electron-builder`) and install the dev deps.
- [ ] Step 2: Write tests. `fieldToCanvas({x:0,y:0})` → bottom-left inside the padding. `fieldToCanvas({x:16.541,y:8.069})` → top-right. A round trip through `canvasToField` returns the input within 1e-9.
- [ ] Step 3: Run `npm test`. Expect FAIL.
- [ ] Step 4: Implement `geometry.js` with uniform scale (keep the aspect ratio, center the field).
- [ ] Step 5: Run `npm test`. Expect PASS.
- [ ] Step 6: Build the shell, laid out like PathPlanner. Top bar: logo, "Balta Trace", team field (default 10213), connection dot. Left sidebar: tabs Project / Record / Edit / Settings. Center: field canvas. Right: properties panel. The field is drawn as a dark carpet with grid lines every 1 m, red and blue alliance zones, and the axe-"B" logo watermark.
- [ ] Step 7: Run `npm start`. Check that the window opens, is themed, and the field resizes with the window.
- [ ] Step 8: Commit `feat: app shell, Balta theme, field view`.

### Task 2: Binding parser

**Files:** Create `src/core/bindings.js`. Test: `tests/bindings.test.js`.

**Interfaces:**
- Produces: `parseBindings(javaSource: string) -> Binding[]` where `Binding = {controller, button, trigger, command, isDrive, use}`. `use` = `!isDrive`.
- Recognized buttons: `a b x y leftBumper rightBumper leftTrigger rightTrigger back start povUp povDown povLeft povRight leftStick rightStick`. Recognized triggers: `onTrue whileTrue onFalse whileFalse toggleOnTrue`. Chained `.and(...)` combos keep the first button and set `button` to e.g. `"back+y"`.
- `isDrive` is true when the command text matches `/drivetrain|brake|seedFieldCentric|point|sysId|applyRequest/i`.

- [ ] Step 1: Tests, using a fixture copied from the Tuner X generated `RobotContainer` (`joystick.a().whileTrue(drivetrain.applyRequest(() -> brake));`, `joystick.leftBumper().onTrue(drivetrain.runOnce(() -> drivetrain.seedFieldCentric()));`, `joystick.back().and(joystick.y()).whileTrue(drivetrain.sysIdDynamic(Direction.kForward));`) plus mechanism lines (`operator.rightBumper().whileTrue(intake.run());`, `joystick.x().onTrue(new ShootCommand(shooter));`).
  - `emptySource`: `parseBindings("")` → `[]`.
  - Drive bindings come back with `isDrive:true, use:false`. The intake binding comes back as `{controller:"operator", button:"rightBumper", trigger:"whileTrue", command:"intake.run()", isDrive:false, use:true}`.
  - The combo comes back with `button:"back+y"`.
- [ ] Step 2: Run the tests. Expect FAIL.
- [ ] Step 3: Implement it. Strip comments first, then match `(\w+)\.(\w+)\(\)((?:\.and\(\w+\.\w+\(\)\))*)\.(\w+)\(` and extract the balanced-paren command argument.
- [ ] Step 4: Run the tests. Expect PASS.
- [ ] Step 5: Commit `feat: parse button bindings from RobotContainer`.

### Task 3: Open Project + button table

**Files:** Modify `main.cjs`, `preload.cjs`, `src/ui/app.js`. Create `src/ui/project.js`, `src/core/names.js`. Test: `tests/names.test.js`.

**Interfaces:**
- Produces IPC: `window.balta.pickProject() -> {dir} | null`, `window.balta.readText(path) -> string | null`, `window.balta.findFile(dir, name) -> path | null` (recursive, skips `build`, `.gradle`, `bin`).
- Produces: `commandToEventName(command) -> string`. Examples: `"intake.run()"` → `"intake"`, `"new ShootCommand(shooter)"` → `"Shoot"`, `"Commands.runOnce(() -> arm.up())"` → `"armUp"`.
- Table rows are editable: Use checkbox, controller/button (read-only), Event name (editable), command (read-only, monospace). There's also an "Add button" row for manual entries.

- [ ] Step 1: Write `commandToEventName` tests with the three examples above.
- [ ] Step 2: Run the tests. Expect FAIL. Then implement, then run again. Expect PASS.
- [ ] Step 3: Wire up the Project tab. Show the project path. When `RobotContainer.java` is missing, show "RobotContainer.java not found — add buttons manually". Keep the mapping in `localStorage` keyed by project dir.
- [ ] Step 4: Manual check: open a folder with the fixture `RobotContainer.java` and confirm the table fills in.
- [ ] Step 5: Commit `feat: open robot project and button table`.

### Task 4: NT4 connection

**Files:** Create `src/core/nt4.js`, `src/core/address.js`. Test: `tests/nt4.test.js`.

**Interfaces:**
- Produces: `teamToAddress(team:number) -> string`. 10213 → `"10.102.13.2"`, 254 → `"10.2.54.2"`.
- Produces: `class NT4Client(url, {WebSocketImpl})` with `connect()`, `subscribe(topic, cb(value, timestampUs))`, `close()`, and events `onStatus(cb("connecting"|"connected"|"disconnected"))`. Text frames: send `[{method:"subscribe", params:{topics:[topic], subuid, options:{periodic:0.02}}}]`. Binary frames: msgpack arrays `[id, tsUs, type, value]`, mapped from `announce` messages (`params.id` → `params.name`).
- Produces: `PoseWatcher(client, topic, {timeoutMs=2000, now})`, with `.latest` and `.status` (`"ok"|"stale"`).

- [ ] Step 1: Tests. `teamToAddress` cases. With a fake WebSocket: the client sends a subscribe on open, an announce + binary frame calls `cb([1,2,90], ts)`, and `poseTimeout` makes the status `"stale"` when there's no frame for more than 2000 ms (inject `now`).
- [ ] Step 2: Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Step 3: UI: the top-bar connection dot turns red/yellow/green. The status bar says "No pose data on <topic>" when stale. Record is disabled unless the status is `ok`. Auto-reconnect every 1 s.
- [ ] Step 4: Commit `feat: NT4 client and pose watcher`.

### Task 5: Recorder

**Files:** Create `src/core/recorder.js`, `src/ui/record.js`. Test: `tests/recorder.test.js`.

**Interfaces:**
- Produces: `class Recorder({buttonMap})` where `buttonMap = {[buttonIndex]: eventName}` (standard Gamepad layout: 0 a, 1 b, 2 x, 3 y, 4 LB, 5 RB, 6 LT, 7 RT, 8 back, 9 start, 10 LS, 11 RS, 12–15 POV up/down/left/right). Methods: `start(t)`, `sample(t, pose|null, buttons:boolean[]|null)`, `stop() -> {samples:[{t,x,y,rotDeg}], events:[{t, name, sampleIndex}]}`. An event is logged on a button **press edge** only.
- Only the first `"controller"` (driver) bindings map to gamepad 0. Bindings from other controllers map to gamepad 1, if one is connected.

- [ ] Step 1: Tests. Samples are recorded in order. Holding a button for 10 frames logs one event. `recordsWithoutGamepad` (buttons `null`) gives 0 events and keeps all samples. A `null` pose is skipped.
- [ ] Step 2: Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Step 3: Record tab: a big red **● REC** / **■ STOP** button, plus a timer. Sample with a 20 ms `setInterval`. Draw the live trail in accent red, and markers as labeled dots. Show "No controller" when `navigator.getGamepads()` has none.
- [ ] Step 4: Commit `feat: record drive and button events`.

### Task 6: Recording → PathPlanner path

**Files:** Create `src/core/pathfit.js`. Test: `tests/pathfit.test.js`.

**Interfaces:**
- Produces: `simplify(points, eps) -> indices[]`, an RDP that always keeps the first and last points.
- Produces: `recordingToPath(rec, {eps=0.15, constraints}) -> PathJson`. It throws `Error("Recording too short")` when there are fewer than 2 samples or the total distance is under 0.1 m.
- Waypoints: each kept point becomes an `anchor`. Control points sit along the Catmull-Rom tangent at 1/3 of the neighbor distance. The first waypoint has `prevControl:null` and the last has `nextControl:null`.
- `waypointRelativePos` for a sample index `i` between kept indices `k_j ≤ i < k_{j+1}` is `j + (i-k_j)/(k_{j+1}-k_j)`.
- `idealStartingState.rotation` comes from the first sample, `goalEndState.rotation` from the last. Interior `rotationTargets` go at each kept waypoint whose heading differs from the previous one by more than 15°.
- Events become `eventMarkers: {name, waypointRelativePos, endWaypointRelativePos:null, command:{type:"named", data:{name}}}`.
- Default `globalConstraints`: `{maxVelocity:3.0, maxAcceleration:3.0, maxAngularVelocity:540, maxAngularAcceleration:720, nominalVoltage:12.0, unlimited:false}`.

- [ ] Step 1: Tests. A straight line of 50 samples gives 2 waypoints. An L-shape gives 3 waypoints with the corner at index 1. An event at the middle sample of a straight line has `waypointRelativePos` ≈ 0.5. `tooShortRecording` throws. The output has `version:"2025.0"` and every top-level key from the list above.
- [ ] Step 2: Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Step 3: Commit `feat: fit PathPlanner path from recording`.

### Task 7: Editor + Save

**Files:** Create `src/core/ppfiles.js`, `src/ui/edit.js`. Modify `main.cjs`, `preload.cjs`. Test: `tests/ppfiles.test.js`.

**Interfaces:**
- Produces: `sanitizeName(s) -> string` (keeps `[A-Za-z0-9 _-]`, trims, never empty, falls back to `"Recorded Path"`).
- Produces: `makeAuto(pathName) -> AutoJson` = `{version:"2025.0", command:{type:"sequential", data:{commands:[{type:"path", data:{pathName}}]}}, resetOdom:true, folder:null, choreoAuto:false}`.
- Produces: `namedCommandsSnippet(eventNames, bindings) -> string`, one `NamedCommands.registerCommand("<name>", <command>);` per unique used name, with the original command text.
- Produces IPC: `window.balta.exists(path)`, `window.balta.writeText(path, text)`, `window.balta.confirm(message) -> boolean`.
- Editor: drag anchors and control points on the canvas (hit radius 10 px). Clicking a marker lets you edit its name and position in the right panel. Clicking a waypoint lets you edit its rotation target. Constraint fields sit in the right panel. Ctrl+Z undo (keeps 50 snapshots).

- [ ] Step 1: Tests: `sanitizeName("my/auto*1 ")` → `"myauto1"`, `sanitizeName("")` → `"Recorded Path"`. Then `makeAuto` shape, snippet dedupe, and `detectsExisting` (the save flow calls `confirm` when `exists` returns true, via an injected fs).
- [ ] Step 2: Run. Expect FAIL. Implement `ppfiles.js` with a `planSave(projectDir, name, fs) -> {pathFile, autoFile, conflicts[]}` helper. Run. Expect PASS.
- [ ] Step 3: Build the Edit tab UI and Save dialog (name field, "Also create .auto" checkbox). After saving, show the snippet with a Copy button.
- [ ] Step 4: Manual check: save into a test project, then open it in the real PathPlanner app. The path should load with its markers.
- [ ] Step 5: Commit `feat: path editor and PathPlanner save`.

### Task 8: Windows installer

**Files:** Modify `package.json` (`build` config: appId `org.balta10213.trace`, productName `Balta Trace`, `nsis`, icon from `src/ui/assets/icon.png` 512×512 generated from logo.svg).

- [ ] Step 1: `npm run dist`. Expect `dist/Balta Trace Setup <ver>.exe`.
- [ ] Step 2: Install it, launch it, and confirm the app opens.
- [ ] Step 3: Write `README.md` covering install, robot topic setup, and the NamedCommands paste step. Commit `chore: Windows installer and README`.
