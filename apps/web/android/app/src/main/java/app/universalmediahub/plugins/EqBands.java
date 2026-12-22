package app.universalmediahub.plugins;

/**
 * Égaliseur 10 bandes (mêmes fréquences et mêmes filtres que la version web : plateaux aux extrémités, cloches
 * entre les deux). Calcul pur, sans dépendance à Android.
 */
final class EqBands {
    static final double[] FREQS = { 31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000 };
    private static final double Q = 1.4;

    private double[][] coef = new double[0][];
    private double gain = 1;
    private double[][][] state = new double[0][][];

    /** Bandes réglées à 0 dB : aucun filtre, aucun coût */
    void configure(int rate, int channels, boolean on, float[] gains, float preamp) {
        double peak = 0;
        int n = 0;
        double[][] c = new double[FREQS.length][];
        for (int i = 0; on && i < FREQS.length; i++) {
            double db = i < gains.length ? gains[i] : 0;
            peak = Math.max(peak, db);
            if (Math.abs(db) < 0.05 || FREQS[i] >= rate * 0.49) continue;
            c[n++] = biquad(i == 0 ? 0 : i == FREQS.length - 1 ? 2 : 1, FREQS[i], db, rate);
        }
        double[][] used = new double[n][];
        System.arraycopy(c, 0, used, 0, n);
        // Même forme qu'avant : la mémoire des filtres est gardée, le son ne claque pas quand on bouge un curseur
        if (state.length != channels || (channels > 0 && state[0].length != n)) state = new double[channels][n][4];
        coef = used;
        gain = on ? Math.pow(10, (preamp - peak * 0.5) / 20) : 1;
    }

    boolean idle() {
        return coef.length == 0 && gain == 1;
    }

    void reset() {
        for (double[][] ch : state) for (double[] s : ch) java.util.Arrays.fill(s, 0);
    }

    double process(int channel, double x) {
        double v = x * gain;
        double[][] st = state[channel];
        for (int i = 0; i < coef.length; i++) {
            double[] c = coef[i];
            double[] s = st[i];
            double y = c[0] * v + c[1] * s[0] + c[2] * s[1] - c[3] * s[2] - c[4] * s[3];
            s[1] = s[0];
            s[0] = v;
            s[3] = s[2];
            s[2] = y;
            v = y;
        }
        return v;
    }

    /** kind : 0 = plateau grave, 1 = cloche, 2 = plateau aigu ; formules « Audio EQ Cookbook » */
    static double[] biquad(int kind, double f, double db, int rate) {
        double a = Math.pow(10, db / 40);
        double w = 2 * Math.PI * f / rate;
        double cos = Math.cos(w), sin = Math.sin(w);
        double b0, b1, b2, a0, a1, a2;
        if (kind == 1) {
            double alpha = sin / (2 * Q);
            b0 = 1 + alpha * a;
            b1 = -2 * cos;
            b2 = 1 - alpha * a;
            a0 = 1 + alpha / a;
            a1 = -2 * cos;
            a2 = 1 - alpha / a;
        } else {
            double alpha = sin / 2 * Math.sqrt(2);
            double sq = 2 * Math.sqrt(a) * alpha;
            double sign = kind == 0 ? 1 : -1;
            b0 = a * ((a + 1) - sign * (a - 1) * cos + sq);
            b1 = sign * 2 * a * ((a - 1) - sign * (a + 1) * cos);
            b2 = a * ((a + 1) - sign * (a - 1) * cos - sq);
            a0 = (a + 1) + sign * (a - 1) * cos + sq;
            a1 = -sign * 2 * ((a - 1) + sign * (a + 1) * cos);
            a2 = (a + 1) + sign * (a - 1) * cos - sq;
        }
        return new double[] { b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0 };
    }
}
