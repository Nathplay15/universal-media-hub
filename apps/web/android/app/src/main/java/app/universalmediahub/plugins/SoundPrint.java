package app.universalmediahub.plugins;

/**
 * Empreinte sonore : un nombre de 32 bits toutes les 93 ms, presque identique pour deux copies du même son
 * (Haitsma et Kalker). Sert à reconnaître le générique d'un épisode à l'autre.
 */
final class SoundPrint {
    static final int RATE = 11025;
    static final int HOP = 1024;
    private static final int N = 4096;
    private static final int BANDS = 33;

    interface Out {
        /** `at` : instant (s) du début de la mesure */
        void print(double at, int hash);
    }

    private final Out out;
    private final float[] ring = new float[N];
    private int filled = 0;
    private final double[] re = new double[N];
    private final double[] im = new double[N];
    private final double[] window = new double[N];
    private final int[] edge = new int[BANDS + 1];
    private double[] before = null;
    /** Rééchantillonnage : moyenne des échantillons d'entrée couverts par chaque échantillon de sortie */
    private double phase = 0;
    private double sum = 0;
    private int count = 0;
    /** Instant du premier échantillon gardé dans `ring` */
    private double start = 0;
    private double expected = -1;

    SoundPrint(Out out) {
        this.out = out;
        for (int i = 0; i < N; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
        for (int i = 0; i <= BANDS; i++) edge[i] = (int) Math.round(300 * Math.pow(2000.0 / 300, i / (double) BANDS) * N / RATE);
    }

    void reset() {
        filled = 0;
        before = null;
        phase = 0;
        sum = 0;
        count = 0;
        expected = -1;
    }

    /** Son mono, à la suite du précédent ; un saut (déplacement dans la vidéo) repart de zéro */
    void add(float[] mono, int len, int rate, double at) {
        if (expected >= 0 && Math.abs(at - expected) > 0.12) reset();
        if (expected < 0) start = at;
        expected = at + len / (double) rate;
        double step = RATE / (double) rate;
        for (int i = 0; i < len; i++) {
            sum += mono[i];
            count++;
            phase += step;
            if (phase < 1) continue;
            phase -= 1;
            ring[filled++] = (float) (sum / count);
            sum = 0;
            count = 0;
            if (filled == N) {
                frame();
                System.arraycopy(ring, HOP, ring, 0, N - HOP);
                filled = N - HOP;
                start += HOP / (double) RATE;
            }
        }
    }

    private void frame() {
        for (int i = 0; i < N; i++) {
            re[i] = ring[i] * window[i];
            im[i] = 0;
        }
        fft(re, im);
        double[] e = new double[BANDS];
        for (int b = 0; b < BANDS; b++) {
            double s = 0;
            for (int k = edge[b]; k < Math.max(edge[b] + 1, edge[b + 1]); k++) s += re[k] * re[k] + im[k] * im[k];
            e[b] = Math.log(s + 1e-9);
        }
        if (before != null) {
            int h = 0;
            for (int b = 0; b < BANDS - 1; b++) if (e[b] - e[b + 1] - (before[b] - before[b + 1]) > 0) h |= 1 << b;
            out.print(start, h);
        }
        before = e;
    }

    static void fft(double[] re, double[] im) {
        int n = re.length;
        for (int i = 1, j = 0; i < n; i++) {
            int bit = n >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) {
                double t = re[i]; re[i] = re[j]; re[j] = t;
                t = im[i]; im[i] = im[j]; im[j] = t;
            }
        }
        for (int len = 2; len <= n; len <<= 1) {
            double a = -2 * Math.PI / len;
            double wr = Math.cos(a), wi = Math.sin(a);
            for (int i = 0; i < n; i += len) {
                double cr = 1, ci = 0;
                for (int k = 0; k < len / 2; k++) {
                    int p = i + k, q = p + len / 2;
                    double tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
                    re[q] = re[p] - tr; im[q] = im[p] - ti;
                    re[p] += tr; im[p] += ti;
                    double x = cr * wr - ci * wi;
                    ci = cr * wi + ci * wr;
                    cr = x;
                }
            }
        }
    }
}
