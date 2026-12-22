package app.universalmediahub.plugins;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;

/**
 * Découpe une chaîne diffusée en MPEG-TS continu (ce que donnent beaucoup de box et d'abonnements TV) en petits
 * morceaux HLS : un Chromecast ne sait pas lire le flux continu, mais lit très bien la version découpée.
 * Rien n'est converti : image et son partent tels quels. Classe sans dépendance Android (testable seule).
 */
public class TsHls {
    public interface Source {
        InputStream open() throws IOException;
    }

    static final int PACKET = 188;
    /** Morceaux gardés en mémoire (les plus anciens sont oubliés) */
    private static final int KEEP = 8;
    private static final int LISTED = 5;
    private static final double TARGET = 3;
    private static final double MAX = 10;
    private static final int MAX_BYTES = 24 * 1024 * 1024;

    private static final class Segment {
        final long number;
        final double seconds;
        final byte[] data;
        final boolean cut;

        Segment(long number, double seconds, byte[] data, boolean cut) {
            this.number = number;
            this.seconds = seconds;
            this.data = data;
            this.cut = cut;
        }
    }

    private final Source source;
    private final ArrayDeque<Segment> segments = new ArrayDeque<>();
    private volatile boolean stopped = false;
    private volatile String failure = null;
    private Thread thread;
    private volatile InputStream current;
    private long nextNumber = 0;

    private int pmtPid = -1;
    private int videoPid = -1;
    private int videoType = -1;
    private int audioPid = -1;
    private volatile String audio = "";
    private volatile String video = "";
    private byte[] pat;
    private byte[] pmt;

    public TsHls(Source source) {
        this.source = source;
    }

    public synchronized void start() {
        if (thread != null) return;
        thread = new Thread(this::run, "ts-hls");
        thread.setDaemon(true);
        thread.start();
    }

    public void stop() {
        stopped = true;
        InputStream in = current;
        if (in != null) {
            // Fermé hors du fil appelant : la fermeture d'une connexion peut attendre le réseau
            Thread t = new Thread(() -> {
                try {
                    in.close();
                } catch (Exception ignored) {}
            });
            t.setDaemon(true);
            t.start();
        }
        synchronized (segments) {
            segments.clear();
            segments.notifyAll();
        }
    }

    /** « aac », « ac3 », « eac3 », « mp2 », « latm », « dts » ou vide si inconnu */
    public String audioCodec() {
        return audio;
    }

    public String videoCodec() {
        return video;
    }

    /** Liste HLS ; attend que les premiers morceaux soient prêts. Lève une erreur si la chaîne ne répond pas. */
    public String playlist(String prefix, long waitMs) throws IOException {
        long end = System.currentTimeMillis() + waitMs;
        synchronized (segments) {
            while (segments.size() < 2 && !stopped && failure == null) {
                long left = end - System.currentTimeMillis();
                if (left <= 0) break;
                try {
                    segments.wait(left);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IOException("interrompu");
                }
            }
            if (segments.isEmpty()) throw new IOException(failure != null ? failure : "la chaîne n'envoie rien");
            List<Segment> list = new ArrayList<>(segments);
            if (list.size() > LISTED) list = list.subList(list.size() - LISTED, list.size());
            double longest = TARGET;
            for (Segment s : list) longest = Math.max(longest, s.seconds);
            StringBuilder b = new StringBuilder("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:")
                    .append((int) Math.ceil(longest)).append("\n#EXT-X-MEDIA-SEQUENCE:").append(list.get(0).number).append('\n');
            for (Segment s : list) {
                if (s.cut) b.append("#EXT-X-DISCONTINUITY\n");
                b.append("#EXTINF:").append(String.format(java.util.Locale.ROOT, "%.3f", s.seconds)).append(",\n")
                        .append(prefix).append(s.number).append(".ts\n");
            }
            return b.toString();
        }
    }

    public byte[] segment(long number) {
        synchronized (segments) {
            for (Segment s : segments) if (s.number == number) return s.data;
        }
        return null;
    }

    private void run() {
        int errors = 0;
        while (!stopped) {
            long began = System.currentTimeMillis();
            try (InputStream in = source.open()) {
                current = in;
                read(in);
                failure = null;
            } catch (Exception e) {
                if (stopped) return;
                if (segmentsEmpty()) failure = e.getMessage() != null ? e.getMessage() : e.toString();
            }
            if (stopped) return;
            // La chaîne a coupé : on se reconnecte, de plus en plus lentement si elle ne tient pas
            errors = System.currentTimeMillis() - began > 20000 ? 0 : errors + 1;
            if (errors > 8) {
                failure = failure != null ? failure : "la chaîne s'est arrêtée";
                synchronized (segments) {
                    segments.notifyAll();
                }
                return;
            }
            try {
                Thread.sleep(Math.min(8000, 500L * errors));
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    private boolean segmentsEmpty() {
        synchronized (segments) {
            return segments.isEmpty();
        }
    }

    private void read(InputStream in) throws IOException {
        byte[] p = new byte[PACKET];
        ByteArrayOutputStream seg = null;
        double segStart = -1;
        double last = -1;
        boolean cut = nextNumber > 0;
        pmtPid = videoPid = audioPid = -1;
        pat = pmt = null;
        while (!stopped) {
            if (!packet(in, p)) {
                if (seg != null && last > segStart) push(seg, last - segStart, cut);
                return;
            }
            int pid = ((p[1] & 0x1f) << 8) | (p[2] & 0xff);
            boolean start = (p[1] & 0x40) != 0;
            int control = (p[3] >> 4) & 3;
            int off = 4;
            boolean random = false;
            if ((control & 2) != 0) {
                int len = p[4] & 0xff;
                if (len > 0) random = (p[5] & 0x40) != 0;
                off = 5 + len;
            }
            boolean payload = (control & 1) != 0 && off < PACKET;
            if (pid == 0 && start && payload) {
                pat = p.clone();
                parsePat(p, off);
            } else if (pid == pmtPid && start && payload) {
                pmt = p.clone();
                parsePmt(p, off);
            }
            int clock = videoPid >= 0 ? videoPid : audioPid;
            if (pid == clock && clock >= 0 && start && payload) {
                double pts = pts(p, off);
                boolean key = videoPid < 0 || random || keyframe(p, off);
                if (pts >= 0) {
                    // Saut d'horloge (boucle, publicité) : on repart sur un nouveau morceau
                    boolean jump = last >= 0 && (pts < last - 3 || pts > last + 10);
                    double length = seg == null ? 0 : (jump ? last : pts) - segStart;
                    if (seg != null && ((key && length >= TARGET) || length >= MAX || jump || seg.size() > MAX_BYTES)) {
                        push(seg, Math.max(0.2, length), cut);
                        cut = jump;
                        seg = null;
                    }
                    if (seg == null && (key || nextNumber > 0) && pat != null && pmt != null) {
                        seg = new ByteArrayOutputStream(1 << 20);
                        seg.write(pat, 0, PACKET);
                        seg.write(pmt, 0, PACKET);
                        segStart = pts;
                    }
                    last = pts;
                }
            }
            if (seg != null) seg.write(p, 0, PACKET);
        }
    }

    private void push(ByteArrayOutputStream seg, double seconds, boolean cut) {
        synchronized (segments) {
            segments.add(new Segment(nextNumber++, seconds, seg.toByteArray(), cut));
            while (segments.size() > KEEP) segments.poll();
            segments.notifyAll();
        }
    }

    /** Lit un paquet, en se recalant sur l'octet de synchronisation si besoin */
    private static boolean packet(InputStream in, byte[] p) throws IOException {
        if (!fill(in, p, 0, PACKET)) return false;
        int guard = 0;
        while (p[0] != 0x47) {
            int i = 1;
            while (i < PACKET && p[i] != 0x47) i++;
            System.arraycopy(p, i, p, 0, PACKET - i);
            if (!fill(in, p, PACKET - i, i)) return false;
            if (++guard > 20000) throw new IOException("ce n'est pas un flux MPEG-TS");
        }
        return true;
    }

    private static boolean fill(InputStream in, byte[] b, int off, int len) throws IOException {
        while (len > 0) {
            int n = in.read(b, off, len);
            if (n < 0) return false;
            off += n;
            len -= n;
        }
        return true;
    }

    private void parsePat(byte[] p, int off) {
        int t = off + 1 + (p[off] & 0xff);
        if (t + 12 > PACKET || p[t] != 0) return;
        int end = Math.min(PACKET, t + 3 + (((p[t + 1] & 0x0f) << 8) | (p[t + 2] & 0xff)) - 4);
        for (int i = t + 8; i + 4 <= end; i += 4) {
            int program = ((p[i] & 0xff) << 8) | (p[i + 1] & 0xff);
            if (program != 0) {
                pmtPid = ((p[i + 2] & 0x1f) << 8) | (p[i + 3] & 0xff);
                return;
            }
        }
    }

    private void parsePmt(byte[] p, int off) {
        int t = off + 1 + (p[off] & 0xff);
        if (t + 12 > PACKET || p[t] != 2) return;
        int end = Math.min(PACKET, t + 3 + (((p[t + 1] & 0x0f) << 8) | (p[t + 2] & 0xff)) - 4);
        int i = t + 12 + (((p[t + 10] & 0x0f) << 8) | (p[t + 11] & 0xff));
        int v = -1;
        int a = -1;
        while (i + 5 <= end) {
            int type = p[i] & 0xff;
            int pid = ((p[i + 1] & 0x1f) << 8) | (p[i + 2] & 0xff);
            int len = ((p[i + 3] & 0x0f) << 8) | (p[i + 4] & 0xff);
            String vc = type == 0x1b ? "h264" : type == 0x24 ? "hevc" : type == 0x01 || type == 0x02 ? "mpeg2" : null;
            if (vc != null && v < 0) {
                v = pid;
                videoType = type;
                video = vc;
            }
            String ac = audioOf(type, p, i + 5, Math.min(end, i + 5 + len));
            if (ac != null && a < 0) {
                a = pid;
                audio = ac;
            }
            i += 5 + len;
        }
        videoPid = v;
        audioPid = a;
    }

    private static String audioOf(int type, byte[] p, int from, int to) {
        switch (type) {
            case 0x03:
            case 0x04: return "mp2";
            case 0x0f: return "aac";
            case 0x11: return "latm";
            case 0x81: return "ac3";
            case 0x87: return "eac3";
            case 0x82:
            case 0x8a: return "dts";
            case 0x06:
                // Données privées : le descripteur dit s'il s'agit de Dolby, DTS ou AAC (télévision européenne)
                for (int i = from; i + 2 <= to; i += 2 + (p[i + 1] & 0xff)) {
                    int tag = p[i] & 0xff;
                    if (tag == 0x6a) return "ac3";
                    if (tag == 0x7a) return "eac3";
                    if (tag == 0x7b) return "dts";
                    if (tag == 0x7c) return "aac";
                }
                return null;
            default: return null;
        }
    }

    private static double pts(byte[] p, int o) {
        if (o + 14 > PACKET || p[o] != 0 || p[o + 1] != 0 || p[o + 2] != 1 || (p[o + 7] & 0x80) == 0) return -1;
        long v = ((long) (p[o + 9] & 0x0e) << 29) | ((p[o + 10] & 0xffL) << 22) | ((p[o + 11] & 0xfeL) << 14) | ((p[o + 12] & 0xffL) << 7) | ((p[o + 13] & 0xfeL) >> 1);
        return v / 90000.0;
    }

    /** Début d'une image complète (où un lecteur peut commencer) */
    private boolean keyframe(byte[] p, int o) {
        if (o + 9 >= PACKET) return false;
        for (int i = o + 9 + (p[o + 8] & 0xff); i + 3 < PACKET; i++) {
            if (p[i] != 0 || p[i + 1] != 0 || p[i + 2] != 1) continue;
            int b = p[i + 3] & 0xff;
            if (videoType == 0x1b && ((b & 0x1f) == 5 || (b & 0x1f) == 7)) return true;
            if (videoType == 0x24) {
                int n = (b >> 1) & 0x3f;
                if ((n >= 16 && n <= 21) || (n >= 32 && n <= 33)) return true;
            }
            if (videoType <= 2 && b == 0xb3) return true;
        }
        return false;
    }
}
