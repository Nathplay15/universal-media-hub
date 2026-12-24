package app.universalmediahub.plugins;

/**
 * Xiaomi, Redmi, Poco : une nouvelle sortie audio (début, déplacement) reste trop basse tant que son volume ne change pas.
 * Une fois que le son coule vraiment, on le coupe un instant puis on le remet, comme avec le bouton Muet.
 */
final class SoundWake {
    interface Out {
        void volume(float v);
    }

    static final long AFTER_US = 350_000;
    static final long DIP_MS = 80;

    private final Out out;
    private float volume = 1f;
    private boolean fresh = true;
    private boolean moving = false;
    private long firstUs = 0;
    private boolean dip = false;
    private long dipAt = 0;

    SoundWake(Out out) {
        this.out = out;
    }

    /** Volume demandé par l'app : il passe toujours tel quel */
    void wanted(float v) {
        volume = v;
        dip = false;
    }

    /** Coupure en cours : le volume est rendu tout de suite */
    void end() {
        if (!dip) return;
        dip = false;
        out.volume(volume);
    }

    /** Nouvelle sortie audio */
    void restart() {
        end();
        fresh = true;
        moving = false;
    }

    /** Position du son, au fil de la lecture */
    void at(long us, long nowMs) {
        if (dip) {
            if (nowMs - dipAt >= DIP_MS) end();
            return;
        }
        if (!fresh) return;
        if (!moving || us < firstUs) {
            moving = true;
            firstUs = us;
        }
        if (us - firstUs < AFTER_US) return;
        fresh = false;
        if (volume <= 0) return;
        dip = true;
        dipAt = nowMs;
        out.volume(0f);
    }
}
