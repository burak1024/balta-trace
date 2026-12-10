package frc.robot;
public class Robot extends LoggedRobot {
  private final GameController controller;
  public Robot() {
    NamedCommands.registerCommand("Intake", setState(state.intaking));
    NamedCommands.registerCommand("Shoot", setState(state.shooting));
    controller = new GameController(Constants.OperatorConstants.kDriverControllerPort, chooser::getSelected);
    drivetrain.setDefaultCommand(
        drivetrain.applyRequest(() -> drive
            .withVelocityX(controller.get(GameController.Axis.FORWARD) * MaxSpeed)
            .withVelocityY(controller.get(GameController.Axis.STRAFE) * MaxSpeed)
            .withRotationalRate(controller.get(GameController.Axis.ROTATION) * MaxAngularRate)));
    controller.get(state.intaking).onTrue(setState(state.intaking));
    controller.get(state.shooting).onTrue(setState(state.shooting));
    controller.get(SuperStructure.state.idle).onTrue(setState(state.idle));
  }
}
