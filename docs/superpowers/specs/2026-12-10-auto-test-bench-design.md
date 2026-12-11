# Auto test bench — design

Balta Trace, next minor version: **0.11.0** (v0.10.0 is taken by a stray release).

## Why

Testing an auto on the real robot today means: edit the path, rebuild, deploy, pick the auto in the
dashboard's "Auto Mode" chooser, enable, watch, guess what went wrong, repeat. The team wants to test
**every auto they made in Balta Trace** straight from the app, without redeploying or touching code
between tries, and to **see what the robot actually did** so they know what to fix.

## Goals

- A **Test** tab in Balta Trace that lists every auto in the project (`deploy/pathplanner/autos/*.auto`).
- **Live send:** the app sends the auto and every path it uses to the robot; no rebuild, no deploy.
- **Run / Back to start / Stop** from the app.
- After each run: the **real driven path drawn over the planned one**, end error (cm and degrees),
  run time, biggest distance from the plan, and **which events fired and where**.
- **Run history** per auto, so the team sees whether a change made it better or worse.

## Non-goals

- Enabling or disabling the robot. Only the Driver Station does that.
- Running autos in Autonomous mode from the app (the dashboard chooser still does that, unchanged).
- Editing robot code, tuning PID, or simulating physics.
- Choreo trajectories.

## Anti-goals (a failure even if it works)

- The robot moving when nobody expects it: it must never start without a click in the app while the
  robot is teleop-enabled, and the driver must always be able to stop it.
- Silently testing a different version of a path than the one on screen.
- Breaking the normal deploy: a normal deploy must still win over anything sent live.

## Approaches considered

1. **Run button only** — runs autos already on the roboRIO. Simple, but every path edit still needs a
   deploy. Rejected: it fixes the clicking, not the deploy loop.
2. **Live send + Run** — fixes the deploy loop, but a run only says "it ran"; the team still has to
   guess what went wrong.
3. **Auto test bench (chosen by the user)** — option 2 plus the real-vs-planned overlay, measurements
   and history.

## How it works

### Robot side (BaltaTraceBridge, in the robot code; also the template in `robot/BaltaTraceBridge.java`)

New NetworkTables topics under `/BaltaTrace`:

| Topic | Type | Direction | Meaning |
|---|---|---|---|
| `Upload` | string (JSON) | app → robot | `{id, files:[{kind:"auto"|"path", name, text}]}` |
| `AutoRequest` | string | app → robot | `run:<autoName>:<id>`, `stop` (Back to start reuses the existing Target/Request `goto`) |
| `AutoStatus` | string | robot → app | `uploaded:<id>`, `running:<auto>`, `done:<auto>:<seconds>`, `stopped:<reason>`, `refused:<reason>`, `error:<text>` |
| `Event` | string | robot → app | `<seq>:<eventName>` each time an event marker fires |
| `Heartbeat` | double | app → robot | changes every 100 ms during a run |
| `Target` (exists) | — | — | unchanged |

- **Upload:** writes each file into the roboRIO deploy folder (`Filesystem.getDeployDirectory()/pathplanner/autos|paths/`),
  then calls `PathPlannerPath.clearCache()` (exists in PathPlannerLib 2026.1.2) so the next build reads the
  new files. The files stay until the next normal deploy, which overwrites the folder (deploy wins).
  Names are checked: no `/`, `\` or `..`; only `.auto`/`.path`; max 256 KB per upload.
- **Run:** only while **teleop-enabled** (same rule as Drive there). Builds `new PathPlannerAuto(name)`
  and schedules it. Refuses if the uploaded version id doesn't match the last upload (anti-goal 2).
- **Start check:** before running, compares the robot's pose to the auto's start pose. More than
  **0.5 m or 15°** away → `refused:not at start (1.8 m away)`. The app offers **Back to start**.
  Reason: PathPlanner autos reset the robot's position to their start, so starting elsewhere makes the
  robot believe it is somewhere it isn't.
- **Back to start:** reuses the existing Drive there (pathfinding with the navgrid, ≤ 2 m/s).
- **Stop:** the Stop button, any stick input, disabling, or the app disconnecting (no heartbeat for
  0.5 s) cancels the auto.
- **Events:** for every event marker name in the uploaded paths, `auto.event(name)` publishes to `Event` when it fires. Named commands placed in the auto itself are not reported (PathPlannerLib has no hook for them).

### App side (Balta Trace)

- **Test tab** (new, next to Record/Edit): list of autos with their paths; per auto **Send & Run**,
  **⟲ Back to start**, **■ Stop**; robot status line (same style as Record's).
- **Send & Run** always uploads the auto and all its paths as they are on disk now, waits for
  `uploaded:<id>`, then sends `run`. Unsaved edits in the Edit tab trigger a "Save first?" prompt.
- **During a run:** records the robot pose (the same pose topic Record uses) and `Event` messages with
  timestamps; draws the live trail.
- **After a run:** the field shows the planned path (thin) and the driven path (thick); event markers
  where they were planned vs where they fired. A result card shows:
  end error (cm, °) against the last path's end, run time, max deviation from the plan (largest distance
  from a driven sample to the planned curve), events fired (and any that didn't).
- **History:** last 20 runs per auto, saved with the project; each row shows the numbers and which path
  file version (a short hash) was run, so changes can be compared. Click a row to redraw that run.

## Constraints

- PathPlannerLib 2026.1.2 (`PathPlannerPath.clearCache`, `PathPlannerAuto(String)`, `EventTrigger`).
- Works with the practice robot too (it gets a simple auto runner that follows the paths), so the panel
  can be tried without hardware.
- Robot code changes stay uncommitted in the user's repo, like the earlier bridge changes.
- Version 0.11.0.

## Left to the builder

- Exact layout of the Test tab and result card (follow the existing theme).
- How the practice robot follows a path (simple, not physics-accurate).
- Heartbeat mechanism details.
