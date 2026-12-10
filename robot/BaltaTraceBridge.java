package frc.robot.lib;

import java.util.function.BooleanSupplier;

import com.pathplanner.lib.auto.AutoBuilder;
import com.pathplanner.lib.path.PathConstraints;

import edu.wpi.first.math.geometry.Pose2d;
import edu.wpi.first.math.geometry.Rotation2d;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.networktables.DoubleArraySubscriber;
import edu.wpi.first.networktables.NetworkTable;
import edu.wpi.first.networktables.NetworkTableInstance;
import edu.wpi.first.networktables.StringPublisher;
import edu.wpi.first.networktables.StringSubscriber;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.RobotBase;
import edu.wpi.first.wpilibj2.command.Command;
import frc.robot.subsystems.swerve.CommandSwerveDrivetrain;

/**
 * Lets Balta Trace (the path recording app) put the robot at the start of a path.
 *
 * <pre>
 *   /BaltaTrace/Target   double[] {x m, y m, heading deg}, field coordinates (blue origin), written by the app
 *   /BaltaTrace/Request  string "&lt;n&gt; reset" | "&lt;n&gt; goto" | "&lt;n&gt; cancel"; n grows with every click
 *   /BaltaTrace/Status   string the app shows
 * </pre>
 *
 * reset: sets the pose estimate to Target. Only in simulation or while disabled, so a moving robot
 *        never has its pose changed under it.
 * goto:  drives to Target with PathPlanner pathfinding (uses deploy/pathplanner/navgrid.json).
 *        Only while enabled in teleop. Any stick input from the driver stops it.
 */
public class BaltaTraceBridge {
    private static final PathConstraints kGotoConstraints = new PathConstraints(
            2.0, 2.0, Units.degreesToRadians(360), Units.degreesToRadians(540));

    private final CommandSwerveDrivetrain drivetrain;
    private final BooleanSupplier driverOverride;
    private final DoubleArraySubscriber target;
    private final StringSubscriber request;
    private final StringPublisher status;
    private String lastRequest;
    private Command gotoCommand;

    public BaltaTraceBridge(CommandSwerveDrivetrain drivetrain, BooleanSupplier driverOverride) {
        this.drivetrain = drivetrain;
        this.driverOverride = driverOverride;
        NetworkTable table = NetworkTableInstance.getDefault().getTable("BaltaTrace");
        target = table.getDoubleArrayTopic("Target").subscribe(new double[0]);
        request = table.getStringTopic("Request").subscribe("");
        status = table.getStringTopic("Status").publish();
        status.set("ready");
        lastRequest = request.get();
    }

    /** Call from robotPeriodic(). */
    public void periodic() {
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
            gotoCommand = AutoBuilder.pathfindToPose(pose, kGotoConstraints, 0.0)
                    .until(driverOverride)
                    .finallyDo(interrupted -> status.set(interrupted || driverOverride.getAsBoolean()
                            ? "stopped" : "arrived"));
            gotoCommand.schedule();
            status.set(String.format("driving to %.2f, %.2f", v[0], v[1]));
        }
    }

    private void stopGoto() {
        if (gotoCommand != null && gotoCommand.isScheduled()) gotoCommand.cancel();
        gotoCommand = null;
    }
}
