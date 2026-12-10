package frc.robot.lib;
public class GameController {
    public double get(Axis axis) {
        return switch (axis) {
            case FORWARD -> switch (currentType) {
                case XBOX -> -xbox.getLeftY();
                case PS4 -> -ps4.getLeftY();
            };
            case STRAFE -> switch (currentType) { case XBOX -> -xbox.getLeftX(); case PS4 -> -ps4.getLeftX(); };
            case ROTATION -> switch (currentType) {
                case XBOX -> -xbox.getRightX();
                case PS4 -> -ps4.getRightX();
            };
        };
    }
    public Trigger get(state currentState) {
        return new Trigger(() -> switch (currentState) {
            case intaking -> switch (currentType) {
                case XBOX -> xbox.getHID().getAButton();
                case PS4 -> ps4.getHID().getSquareButton();
            };
            case idle -> switch (currentType) {
                case PS4 -> ps4.getHID().getTriangleButton();
                case XBOX -> xbox.getHID().getBButton();
            };
            case shooting -> switch (currentType) {
                case XBOX -> xbox.getHID().getRightTriggerAxis() > 0.5;
                case PS4 -> ps4.getHID().getR2Axis() > 0.5;
            };
        });
    }
}
