package frc.robot.lib;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.function.BooleanSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.json.simple.JSONArray;
import org.json.simple.JSONObject;
import org.json.simple.parser.JSONParser;

import com.pathplanner.lib.auto.AutoBuilder;
import com.pathplanner.lib.commands.PathPlannerAuto;
import com.pathplanner.lib.path.PathConstraints;
import com.pathplanner.lib.path.PathPlannerPath;
import com.pathplanner.lib.util.FlippingUtil;

import edu.wpi.first.math.geometry.Pose2d;
import edu.wpi.first.math.geometry.Rotation2d;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.networktables.DoubleArraySubscriber;
import edu.wpi.first.networktables.DoubleSubscriber;
import edu.wpi.first.networktables.NetworkTable;
import edu.wpi.first.networktables.NetworkTableInstance;
import edu.wpi.first.networktables.PubSubOption;
import edu.wpi.first.networktables.StringPublisher;
import edu.wpi.first.networktables.StringSubscriber;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.Filesystem;
import edu.wpi.first.wpilibj.RobotBase;
import edu.wpi.first.wpilibj.Timer;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.CommandScheduler;
import edu.wpi.first.wpilibj2.command.Commands;
import frc.robot.subsystems.swerve.CommandSwerveDrivetrain;

/**
 * Lets Balta Trace (the path recording app) put the robot at the start of a path, and test autos
 * without redeploying (the Test tab).
 *
 * <pre>
 *   /BaltaTrace/Target       double[] {x m, y m, heading deg}, field coordinates (blue origin), written by the app
 *   /BaltaTrace/Request      string "&lt;n&gt; reset" | "&lt;n&gt; goto" | "&lt;n&gt; cancel"; n grows with every click
 *   /BaltaTrace/Status       string the app shows
 *
 *   /BaltaTrace/Upload       string JSON {id, files:[{kind:"auto"|"path", name, text}]}, written by the app
 *   /BaltaTrace/AutoRequest  string "&lt;n&gt; run:&lt;auto&gt;:&lt;id&gt;[:&lt;limit s&gt;]" | "&lt;n&gt; stop"
 *   /BaltaTrace/Heartbeat    double, changes every 100 ms while the app is running an auto
 *   /BaltaTrace/AutoStatus   string "&lt;n&gt; uploaded:&lt;id&gt;" | running:&lt;auto&gt; | done:&lt;auto&gt;:&lt;s&gt; | stopped:&lt;why&gt; | refused:&lt;why&gt; | error:&lt;text&gt;
 *   /BaltaTrace/Event        string "&lt;n&gt;:&lt;eventName&gt;" each time an event marker fires
 * </pre>
 *
 * reset: sets the pose estimate to Target. Only in simulation or while disabled, so a moving robot
 *        never has its pose changed under it.
 * goto:  drives to Target with PathPlanner pathfinding (uses deploy/pathplanner/navgrid.json).
 *        Only while enabled in teleop. Any stick input from the driver stops it.
 * upload: saves the auto and its paths into the deploy folder on the roboRIO, so the next run uses
 *        them without a deploy. A normal deploy replaces them.
 * run:   runs an uploaded auto. Only while enabled in teleop, only the version that was uploaded last,
 *        and only within 0.5 m / 15 deg of the auto's start (the auto resets the pose to its start).
 *        Stops on the Stop button, any stick input, disabling, the time limit (the game's auto length),
 *        or when the app goes quiet for 0.5 s.
 */
public class BaltaTraceBridge {
    private static final PathConstraints kGotoConstraints = new PathConstraints(
            2.0, 2.0, Units.degreesToRadians(360), Units.degreesToRadians(540));
    private static final double kStartTolMeters = 0.5;
    private static final double kStartTolDegrees = 15.0;
    private static final double kHeartbeatTimeout = 0.5;
    private static final int kMaxUploadChars = 256 * 1024;
    private static final Pattern kName = Pattern.compile("^[^\\\\/:*?\"<>|\\x00-\\x1f]{1,100}$");
    private static final Pattern kRun = Pattern.compile("^run:(.+?):([0-9a-f]{8})(?::(\\d+(?:\\.\\d+)?))?$");

    private final CommandSwerveDrivetrain drivetrain;
    private final BooleanSupplier driverOverride;
    private final DoubleArraySubscriber target;
    private final StringSubscriber request;
    private final StringPublisher status;
    private final StringSubscriber upload;
    private final StringSubscriber autoRequest;
    private final DoubleSubscriber heartbeat;
    private final StringPublisher autoStatus;
    private final StringPublisher event;
    private String lastRequest;
    private String lastUpload;
    private String lastAutoRequest;
    private Command gotoCommand;

    private String uploadedId;
    private final Set<String> uploadedEvents = new LinkedHashSet<>();
    private Command autoCommand;
    private boolean autoStopRequested;
    private String autoStopReason = "";
    private double lastHeartbeat = Double.NaN;
    private double lastHeartbeatAt = -1;
    private int autoSeq = 0;
    private int eventSeq = 0;

    public BaltaTraceBridge(CommandSwerveDrivetrain drivetrain, BooleanSupplier driverOverride) {
        this.drivetrain = drivetrain;
        this.driverOverride = driverOverride;
        NetworkTable table = NetworkTableInstance.getDefault().getTable("BaltaTrace");
        target = table.getDoubleArrayTopic("Target").subscribe(new double[0]);
        request = table.getStringTopic("Request").subscribe("");
        status = table.getStringTopic("Status").publish();
        upload = table.getStringTopic("Upload").subscribe("");
        autoRequest = table.getStringTopic("AutoRequest").subscribe("");
        heartbeat = table.getDoubleTopic("Heartbeat").subscribe(0.0);
        autoStatus = table.getStringTopic("AutoStatus").publish();
        event = table.getStringTopic("Event").publish(PubSubOption.sendAll(true));
        status.set("ready");
        setAuto("ready");
        lastRequest = request.get();
        lastUpload = upload.get();
        lastAutoRequest = autoRequest.get();
    }

    /** Call from robotPeriodic(). */
    public void periodic() {
        watchHeartbeat();
        handleGoto();
        handleUpload();
        handleAutoRequest();
    }

    // ---------------- start position ----------------

    private void handleGoto() {
        String req = request.get();
        if (req.equals(lastRequest)) return;
        lastRequest = req;
        String[] parts = req.trim().split("\\s+");
        String action = parts.length > 1 ? parts[1] : "";
        if (action.equals("cancel")) {
            stopGoto();
            status.set("stopped");
            return;
        }
        double[] v = target.get();
        if (v.length < 3) {
            status.set("refused: no target");
            return;
        }
        Pose2d pose = new Pose2d(v[0], v[1], Rotation2d.fromDegrees(v[2]));
        if (action.equals("reset")) {
            if (!RobotBase.isSimulation() && !DriverStation.isDisabled()) {
                status.set("refused: disable the robot to reset its pose");
                return;
            }
            stopGoto();
            drivetrain.resetPose(pose);
            status.set(String.format("pose reset to %.2f, %.2f, %.0f deg", v[0], v[1], v[2]));
        } else if (action.equals("goto")) {
            if (!DriverStation.isTeleopEnabled()) {
                status.set("refused: enable the robot in teleop first");
                return;
            }
            stopGoto();
            stopAuto("drive there");
            gotoCommand = AutoBuilder.pathfindToPose(pose, kGotoConstraints, 0.0)
                    .until(driverOverride)
                    .finallyDo(interrupted -> status.set(interrupted || driverOverride.getAsBoolean()
                            ? "stopped" : "arrived"));
            CommandScheduler.getInstance().schedule(gotoCommand);
            status.set(String.format("driving to %.2f, %.2f", v[0], v[1]));
        }
    }

    private void stopGoto() {
        if (gotoCommand != null && gotoCommand.isScheduled()) gotoCommand.cancel();
        gotoCommand = null;
    }

    // ---------------- auto test bench ----------------

    private void setAuto(String s) {
        autoStatus.set((++autoSeq) + " " + s);
    }

    private void handleUpload() {
        String text = upload.get();
        if (text.equals(lastUpload)) return;
        lastUpload = text;
        if (text.isEmpty()) return;
        if (text.length() > kMaxUploadChars) {
            setAuto("error:upload too big");
            return;
        }
        if (autoCommand != null && autoCommand.isScheduled()) {
            setAuto("refused:an auto is running, stop it first");
            return;
        }
        try {
            JSONObject u = (JSONObject) new JSONParser().parse(text);
            String id = (String) u.get("id");
            JSONArray files = (JSONArray) u.get("files");
            if (id == null || files == null || files.isEmpty()) throw new IllegalArgumentException("bad upload");
            Path root = Filesystem.getDeployDirectory().toPath().resolve("pathplanner");
            Set<String> events = new LinkedHashSet<>();
            for (Object o : files) {
                JSONObject f = (JSONObject) o;
                String kind = (String) f.get("kind");
                String name = (String) f.get("name");
                String body = (String) f.get("text");
                if (name == null || body == null || !kName.matcher(name).matches() || name.contains(".."))
                    throw new IllegalArgumentException("bad file name");
                Path file;
                if ("auto".equals(kind)) file = root.resolve("autos").resolve(name + ".auto");
                else if ("path".equals(kind)) {
                    file = root.resolve("paths").resolve(name + ".path");
                    collectEvents((JSONObject) new JSONParser().parse(body), events);
                } else throw new IllegalArgumentException("bad file kind");
                Files.createDirectories(file.getParent());
                Files.writeString(file, body, StandardCharsets.UTF_8);
            }
            PathPlannerPath.clearCache(); // the next PathPlannerAuto reads the new files
            uploadedId = id;
            uploadedEvents.clear();
            uploadedEvents.addAll(events);
            setAuto("uploaded:" + id);
        } catch (IOException e) {
            setAuto("error:could not save on the roboRIO: " + e.getMessage());
        } catch (Exception e) {
            setAuto("error:" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
    }

    private static void collectEvents(JSONObject path, Set<String> out) {
        Object markers = path.get("eventMarkers");
        if (!(markers instanceof JSONArray)) return;
        for (Object m : (JSONArray) markers) {
            Object name = ((JSONObject) m).get("name");
            if (name instanceof String s && !s.isEmpty()) out.add(s);
        }
    }

    private void handleAutoRequest() {
        String req = autoRequest.get();
        if (req.equals(lastAutoRequest)) return;
        lastAutoRequest = req;
        String[] parts = req.trim().split("\\s+", 2);
        String body = parts.length > 1 ? parts[1] : "";
        if (body.equals("stop")) {
            if (!stopAuto("stop button")) setAuto("stopped:nothing running");
            return;
        }
        Matcher m = kRun.matcher(body);
        if (!m.matches()) {
            setAuto("error:unknown request");
            return;
        }
        String name = m.group(1), id = m.group(2);
        double limit = m.group(3) == null ? 0 : Double.parseDouble(m.group(3));
        if (!DriverStation.isTeleopEnabled()) {
            setAuto("refused:enable the robot in teleop first");
            return;
        }
        if (!id.equals(uploadedId)) {
            setAuto("refused:this version was not sent to the robot");
            return;
        }
        if (!heartbeatFresh()) {
            setAuto("refused:no heartbeat from the app");
            return;
        }
        PathPlannerAuto auto;
        try {
            auto = new PathPlannerAuto(name);
        } catch (Exception e) {
            setAuto("error:could not build " + name + ": " + e.getMessage());
            return;
        }
        Pose2d start = auto.getStartingPose();
        if (start != null && AutoBuilder.shouldFlip()) start = FlippingUtil.flipFieldPose(start);
        Pose2d now = drivetrain.getState().Pose;
        if (start != null) {
            double away = now.getTranslation().getDistance(start.getTranslation());
            double turn = Math.abs(now.getRotation().minus(start.getRotation()).getDegrees());
            if (away > kStartTolMeters || turn > kStartTolDegrees) {
                setAuto(String.format("refused:not at start (%.1f m, %.0f deg away)", away, turn));
                return;
            }
        }
        stopGoto();
        for (String ev : uploadedEvents) {
            auto.event(ev).onTrue(Commands.runOnce(() -> event.set((++eventSeq) + ":" + ev)));
        }
        double t0 = Timer.getFPGATimestamp();
        autoStopRequested = false;
        autoCommand = auto
                .until(() -> autoStopRequested || driverOverride.getAsBoolean() || !DriverStation.isTeleopEnabled() || !heartbeatFresh()
                        || (limit > 0 && Timer.getFPGATimestamp() - t0 >= limit))
                .finallyDo(interrupted -> {
                    if (autoStopRequested) setAuto("stopped:" + autoStopReason);
                    else if (driverOverride.getAsBoolean()) setAuto("stopped:driver took over");
                    else if (!DriverStation.isTeleopEnabled()) setAuto("stopped:robot disabled");
                    else if (!heartbeatFresh()) setAuto("stopped:app disconnected");
                    else if (limit > 0 && Timer.getFPGATimestamp() - t0 >= limit) setAuto(String.format("stopped:time limit (%.0f s)", limit));
                    else if (interrupted) setAuto("stopped:interrupted");
                    else setAuto(String.format("done:%s:%.2f", name, Timer.getFPGATimestamp() - t0));
                });
        CommandScheduler.getInstance().schedule(autoCommand);
        setAuto("running:" + name);
    }

    private boolean stopAuto(String why) {
        if (autoCommand == null || !autoCommand.isScheduled()) return false;
        autoStopReason = why;
        autoStopRequested = true;
        autoCommand.cancel();
        return true;
    }

    private void watchHeartbeat() {
        double hb = heartbeat.get();
        if (hb != lastHeartbeat) {
            lastHeartbeat = hb;
            lastHeartbeatAt = Timer.getFPGATimestamp();
        }
    }

    private boolean heartbeatFresh() {
        return lastHeartbeatAt >= 0 && Timer.getFPGATimestamp() - lastHeartbeatAt < kHeartbeatTimeout;
    }
}
