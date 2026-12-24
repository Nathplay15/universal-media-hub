package app.universalmediahub.plugins;

/** Son 5.1, 7.1… ramené en stéréo, avec les voix bien présentes et sans saturation */
final class Downmix {
    private static final float C3 = 0.7071f;
    private static final float LFE = 0.5f;
    private static final float TOP = 32000f;

    private final int in;
    private final float[] left;
    private final float[] right;
    private final float release;
    private float gain = 1f;

    Downmix(int channels, int rate) {
        in = channels;
        left = new float[channels];
        right = new float[channels];
        // Ordre d'Android : avant gauche, avant droite, centre, graves, arrière gauche, arrière droite, côtés
        left[0] = 1;
        right[1] = 1;
        if (channels == 3 || channels >= 5) left[2] = right[2] = C3;
        if (channels == 4) back(2);
        else if (channels == 5) back(3);
        else if (channels >= 6) {
            left[3] = right[3] = LFE;
            back(4);
            if (channels == 7) left[6] = right[6] = LFE;
            else if (channels >= 8) back(6);
        }
        release = 1f / (0.25f * Math.max(8000, rate));
    }

    private void back(int i) {
        left[i] = C3;
        right[i + 1] = C3;
    }

    void reset() {
        gain = 1f;
    }

    /** Un instant du son : `src` contient un échantillon par canal, `out` reçoit gauche et droite */
    void mix(short[] src, short[] out) {
        float l = 0;
        float r = 0;
        for (int i = 0; i < in; i++) {
            l += src[i] * left[i];
            r += src[i] * right[i];
        }
        // Passage très fort : baissé aussitôt, puis remonté en douceur
        float peak = Math.max(Math.abs(l), Math.abs(r));
        gain = Math.min(1f, gain + release);
        if (peak * gain > TOP) gain = TOP / peak;
        out[0] = (short) Math.round(l * gain);
        out[1] = (short) Math.round(r * gain);
    }
}
