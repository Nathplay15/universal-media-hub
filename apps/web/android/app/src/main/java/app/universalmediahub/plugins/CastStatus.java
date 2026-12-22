package app.universalmediahub.plugins;

/** État d'une lecture sur un appareil distant, identique quelle que soit la technologie */
public class CastStatus {
    /** playing, paused, buffering, idle, ended ou error */
    public String state = "idle";
    public double position = 0;
    public double duration = 0;
    /** 0 à 1, -1 si l'appareil ne le dit pas */
    public double volume = -1;
    public String message;
}
