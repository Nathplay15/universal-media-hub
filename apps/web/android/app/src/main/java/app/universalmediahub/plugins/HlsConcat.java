package app.universalmediahub.plugins;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * L'inverse de TsHls : recolle une diffusion HLS en un flux MPEG-TS continu, pour les télés DLNA qui ne savent pas
 * lire les listes HLS. Gère le direct, les listes à plusieurs qualités et le chiffrement AES-128 courant.
 */
public class HlsConcat extends InputStream {
    public interface Fetcher {
        /** Corps complet ; `finalUrl[0]` reçoit l'adresse après redirections */
        byte[] get(String url, String[] finalUrl) throws IOException;
    }

    /** Chaîne que ce recollage ne sait pas traiter : inutile de réessayer */
    public static final class Unsupported extends IOException {
        Unsupported(String m) {
            super(m);
        }
    }

    private static final class Part {
        final String url;
        final String key;
        final byte[] iv;

        Part(String url, String key, byte[] iv) {
            this.url = url;
            this.key = key;
            this.iv = iv;
        }
    }

    private final Fetcher fetcher;
    private String playlist;
    private final ArrayDeque<Part> queue = new ArrayDeque<>();
    private long lastNumber = -1;
    private boolean ended = false;
    private volatile boolean closed = false;
    private double target = 4;
    private InputStream cur = new ByteArrayInputStream(new byte[0]);
    private String keyUrl;
    private byte[] key;

    public HlsConcat(Fetcher fetcher, String url) throws IOException {
        this.fetcher = fetcher;
        this.playlist = url;
        refresh();
        if (queue.isEmpty()) throw new IOException("liste HLS vide");
    }

    private void refresh() throws IOException {
        for (int depth = 0; depth < 4; depth++) {
            String[] at = {playlist};
            String text = new String(fetcher.get(playlist, at), StandardCharsets.UTF_8);
            if (!text.contains("#EXTM3U")) throw new IOException("ce n'est pas une liste HLS");
            String better = variant(text, at[0]);
            if (better == null) {
                parse(text, at[0]);
                return;
            }
            playlist = better;
        }
        throw new IOException("liste HLS illisible");
    }

    /** Meilleure qualité d'une liste principale, ou null si c'est déjà une liste de morceaux */
    static String variant(String text, String base) throws IOException {
        String best = best(text);
        if (best == null) return null;
        String[] lines = text.split("\r?\n");
        String info = best.split("\n")[0];
        String url = new URL(new URL(base), best.split("\n")[1]).toString();
        // Son diffusé à part de l'image : recoller l'image seule donnerait une chaîne muette
        Matcher g = Pattern.compile("[:,]AUDIO=\"([^\"]+)\"").matcher(info);
        if (g.find()) for (String l : lines) {
            if (l.startsWith("#EXT-X-MEDIA:") && l.contains("TYPE=AUDIO") && l.contains("GROUP-ID=\"" + g.group(1) + "\"") && l.contains("URI=")) throw new Unsupported("son séparé de l'image");
        }
        return url;
    }

    /** Meilleure qualité d'une liste principale : ligne d'informations, retour à la ligne, adresse */
    static String best(String text) {
        long top = -1;
        String out = null;
        String[] lines = text.split("\r?\n");
        for (int i = 0; i < lines.length; i++) {
            if (!lines[i].startsWith("#EXT-X-STREAM-INF")) continue;
            Matcher m = Pattern.compile("[:,]BANDWIDTH=(\\d+)").matcher(lines[i]);
            long bw = m.find() ? Long.parseLong(m.group(1)) : 0;
            int j = i + 1;
            while (j < lines.length && (lines[j].trim().isEmpty() || lines[j].startsWith("#"))) j++;
            if (j < lines.length && bw > top) {
                top = bw;
                out = lines[i] + "\n" + lines[j].trim();
            }
        }
        return out;
    }

    private void parse(String text, String base) throws IOException {
        long number = 0;
        String curKey = null;
        byte[] curIv = null;
        ArrayDeque<Part> found = new ArrayDeque<>();
        ArrayDeque<Long> numbers = new ArrayDeque<>();
        ended = text.contains("#EXT-X-ENDLIST");
        if (text.contains("#EXT-X-MAP")) throw new Unsupported("flux HLS en MP4 : la télé ne peut pas le recevoir ainsi");
        for (String raw : text.split("\r?\n")) {
            String l = raw.trim();
            if (l.isEmpty()) continue;
            if (l.startsWith("#EXT-X-MEDIA-SEQUENCE:")) number = Long.parseLong(l.substring(22).trim());
            else if (l.startsWith("#EXT-X-TARGETDURATION:")) target = Math.max(1, Double.parseDouble(l.substring(22).trim()));
            else if (l.startsWith("#EXT-X-KEY:")) {
                curKey = null;
                curIv = null;
                if (l.contains("METHOD=AES-128")) {
                    Matcher m = Pattern.compile("URI=\"([^\"]+)\"").matcher(l);
                    if (m.find()) curKey = new URL(new URL(base), m.group(1)).toString();
                    Matcher iv = Pattern.compile("IV=0[xX]([0-9a-fA-F]+)").matcher(l);
                    if (iv.find()) curIv = hex(iv.group(1));
                } else if (!l.contains("METHOD=NONE")) throw new Unsupported("chaîne protégée");
            } else if (!l.startsWith("#")) {
                byte[] iv = curIv;
                if (curKey != null && iv == null) {
                    iv = new byte[16];
                    for (int i = 0; i < 8; i++) iv[15 - i] = (byte) (number >> (8 * i));
                }
                found.add(new Part(new URL(new URL(base), l).toString(), curKey, iv));
                numbers.add(number++);
            }
        }
        // En direct, on démarre sur les trois derniers morceaux
        int skip = lastNumber < 0 && !ended ? Math.max(0, found.size() - 3) : 0;
        // La chaîne a redémarré sa numérotation
        if (!numbers.isEmpty() && numbers.peekLast() < lastNumber - 5) lastNumber = -1;
        while (!found.isEmpty()) {
            Part p = found.poll();
            long n = numbers.poll();
            if (skip-- > 0 || n <= lastNumber) continue;
            queue.add(p);
            lastNumber = n;
        }
    }

    static byte[] hex(String h) {
        byte[] out = new byte[16];
        StringBuilder b = new StringBuilder(h);
        while (b.length() < 32) b.insert(0, '0');
        for (int i = 0; i < 16; i++) out[i] = (byte) Integer.parseInt(b.substring(i * 2, i * 2 + 2), 16);
        return out;
    }

    private boolean next() throws IOException {
        int misses = 0;
        while (!closed) {
            if (queue.isEmpty()) {
                if (ended) return false;
                try {
                    Thread.sleep((long) Math.min(4000, target * 400));
                } catch (InterruptedException e) {
                    return false;
                }
                try {
                    refresh();
                    if (queue.isEmpty()) misses++;
                } catch (IOException e) {
                    misses += 3;
                }
                if (misses > 30) return false;
                continue;
            }
            Part p = queue.poll();
            try {
                byte[] data = fetcher.get(p.url, null);
                if (p.key != null) {
                    if (!p.key.equals(keyUrl)) {
                        key = fetcher.get(p.key, null);
                        keyUrl = p.key;
                    }
                    Cipher c = Cipher.getInstance("AES/CBC/PKCS5Padding");
                    c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(p.iv));
                    data = c.doFinal(data);
                }
                cur = new ByteArrayInputStream(data);
                return true;
            } catch (Exception e) {
                // Morceau perdu : on passe au suivant plutôt que de couper la chaîne
                if (++misses > 6) return false;
            }
        }
        return false;
    }

    @Override
    public int read() throws IOException {
        byte[] b = new byte[1];
        return read(b, 0, 1) < 0 ? -1 : b[0] & 0xff;
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
        while (true) {
            int n = cur.read(b, off, len);
            if (n > 0) return n;
            if (closed || !next()) return -1;
        }
    }

    @Override
    public void close() {
        closed = true;
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[32768];
        int n;
        while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
        in.close();
        return bos.toByteArray();
    }
}
