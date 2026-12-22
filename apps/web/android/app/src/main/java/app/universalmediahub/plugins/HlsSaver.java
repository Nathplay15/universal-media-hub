package app.universalmediahub.plugins;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Enregistre une chaîne que HlsConcat ne sait pas recoller (son à part de l'image, ou MP4 en morceaux) : les morceaux
 * sont mis bout à bout dans un fichier par piste, avec une petite liste HLS locale que le lecteur sait ouvrir.
 */
final class HlsSaver {
    interface Going {
        boolean going();
    }

    private final HlsConcat.Fetcher fetcher;
    /** Liste principale (rec-12.m3u8) ; les autres fichiers portent le même début de nom */
    private final File index;
    private final Track video;
    private final Track audio;
    private double target = 4;

    HlsSaver(HlsConcat.Fetcher fetcher, String url, File index) throws IOException {
        this.fetcher = fetcher;
        this.index = index;
        String[] at = {url};
        String text = text(url, at);
        String v = url, a = null, codecs = "";
        String best = HlsConcat.best(text);
        if (best != null) {
            String[] b = best.split("\n");
            v = new URL(new URL(at[0]), b[1]).toString();
            Matcher c = Pattern.compile("CODECS=\"[^\"]+\"").matcher(b[0]);
            if (c.find()) codecs = "," + c.group();
            Matcher g = Pattern.compile("[:,]AUDIO=\"([^\"]+)\"").matcher(b[0]);
            if (g.find()) {
                for (String l : text.split("\r?\n")) {
                    if (!l.startsWith("#EXT-X-MEDIA:") || !l.contains("TYPE=AUDIO") || !l.contains("GROUP-ID=\"" + g.group(1) + "\"")) continue;
                    Matcher u = Pattern.compile("URI=\"([^\"]+)\"").matcher(l);
                    // La piste par défaut, sinon la première
                    if (u.find() && (a == null || l.contains("DEFAULT=YES"))) a = new URL(new URL(at[0]), u.group(1)).toString();
                }
            }
        }
        video = new Track(v, "-v");
        audio = a == null ? null : new Track(a, "-a");
        if (index.exists() && some()) lost();
        StringBuilder m = new StringBuilder("#EXTM3U\n#EXT-X-VERSION:7\n");
        if (audio != null) m.append("#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"a\",DEFAULT=YES,AUTOSELECT=YES,URI=\"").append(audio.list.getName()).append("\"\n");
        m.append("#EXT-X-STREAM-INF:BANDWIDTH=4000000").append(codecs).append(audio != null ? ",AUDIO=\"a\"" : "").append("\n").append(video.list.getName()).append("\n");
        write(index, m.toString());
    }

    /** Un passage : récupère les nouveaux morceaux. Renvoie faux si la chaîne est terminée. */
    boolean step(Going on) throws IOException {
        boolean more = video.pull(on);
        if (audio != null) more |= audio.pull(on);
        return more;
    }

    /** Une coupure s'annonce toujours sur les deux pistes, sinon le lecteur ne sait plus les aligner */
    private void lost() {
        video.gaps++;
        if (audio != null) audio.gaps++;
    }

    long pause() {
        return (long) Math.min(4000, target * 400);
    }

    boolean some() {
        return video.data.length() > 0;
    }

    /** Fichiers d'un enregistrement, liste principale comprise */
    static File[] parts(File index) {
        String n = index.getName().replace(".m3u8", "");
        File d = index.getParentFile();
        return new File[]{index, new File(d, n + "-v.m3u8"), new File(d, n + "-v.bin"), new File(d, n + "-a.m3u8"), new File(d, n + "-a.bin")};
    }

    /** Taille réelle, que ce soit un seul fichier ou plusieurs */
    static long size(File f) {
        if (!f.getName().endsWith(".m3u8")) return f.length();
        long s = 0;
        for (File p : parts(f)) s += p.length();
        return s;
    }

    static void delete(File f) {
        for (File p : f.getName().endsWith(".m3u8") ? parts(f) : new File[]{f}) //noinspection ResultOfMethodCallIgnored
            p.delete();
    }

    private String text(String url, String[] at) throws IOException {
        String t = new String(fetcher.get(url, at), StandardCharsets.UTF_8);
        if (!t.contains("#EXTM3U")) throw new IOException("ce n'est pas une liste HLS");
        return t;
    }

    private static void write(File f, String s) throws IOException {
        File tmp = new File(f.getPath() + ".tmp");
        try (FileOutputStream o = new FileOutputStream(tmp)) {
            o.write(s.getBytes(StandardCharsets.UTF_8));
        }
        if (!tmp.renameTo(f)) throw new IOException("écriture");
    }

    private final class Track {
        final String url;
        final File data;
        final File list;
        private final StringBuilder lines = new StringBuilder();
        private long last = -1;
        private double longest = 1;
        private String map = "";
        /** Coupures à annoncer avant le prochain morceau */
        private int gaps = 0;
        private String keyUrl;
        private byte[] key;

        Track(String url, String suffix) throws IOException {
            this.url = url;
            String n = index.getName().replace(".m3u8", suffix);
            data = new File(index.getParentFile(), n + ".bin");
            list = new File(index.getParentFile(), n + ".m3u8");
            // Reprise après une coupure : on continue à la suite
            if (list.exists() && data.length() > 0) {
                byte[] b = new byte[(int) list.length()];
                try (java.io.DataInputStream in = new java.io.DataInputStream(new java.io.FileInputStream(list))) {
                    in.readFully(b);
                }
                for (String l : new String(b, StandardCharsets.UTF_8).split("\n")) {
                    if (l.equals("#EXTM3U") || l.equals("#EXT-X-ENDLIST") || l.startsWith("#EXT-X-VERSION") || l.startsWith("#EXT-X-PLAYLIST-TYPE")) continue;
                    if (l.startsWith("#EXT-X-TARGETDURATION:")) longest = Double.parseDouble(l.substring(22));
                    else lines.append(l).append('\n');
                }
            }
        }

        private long[] append(byte[] b) throws IOException {
            long at = data.length();
            try (FileOutputStream o = new FileOutputStream(data, true)) {
                o.write(b);
            }
            return new long[]{b.length, at};
        }

        private byte[] fetch(String u, long len, long off) throws IOException {
            byte[] all = fetcher.get(u, null);
            if (len < 0) return all;
            // Morceau désigné par un intervalle dans un plus gros fichier
            if (off + len > all.length) throw new IOException("intervalle");
            byte[] b = new byte[(int) len];
            System.arraycopy(all, (int) off, b, 0, (int) len);
            return b;
        }

        boolean pull(Going on) throws IOException {
            String[] at = {url};
            String text = text(url, at);
            URL base = new URL(at[0]);
            boolean ended = text.contains("#EXT-X-ENDLIST");
            String[] ls = text.split("\r?\n");
            long seq = 0;
            int count = 0;
            for (String l : ls) {
                if (l.startsWith("#EXT-X-MEDIA-SEQUENCE:")) seq = Long.parseLong(l.substring(22).trim());
                else if (l.startsWith("#EXT-X-TARGETDURATION:")) target = Math.max(1, Double.parseDouble(l.substring(22).trim()));
                else if (!l.trim().isEmpty() && !l.startsWith("#")) count++;
            }
            // Numérotation repartie de zéro
            if (seq + count - 1 < last - 5) {
                last = -1;
                lost();
            }
            // En direct, on démarre sur les trois derniers morceaux
            long from = last >= 0 ? last + 1 : ended ? seq : Math.max(seq, seq + count - 3);
            if (last >= 0 && from < seq) lost();
            String mapUri = null, mapRange = null, ku = null, dur = "4", range = null;
            byte[] iv = null;
            boolean cut = false, any = false;
            long next = 0;
            for (String raw : ls) {
                String l = raw.trim();
                if (l.isEmpty()) continue;
                if (l.startsWith("#EXT-X-MAP:")) {
                    mapUri = attr(l, "URI");
                    mapRange = attr(l, "BYTERANGE");
                } else if (l.startsWith("#EXTINF:")) dur = l.substring(8).split(",")[0].trim();
                else if (l.startsWith("#EXT-X-BYTERANGE:")) range = l.substring(17).trim();
                else if (l.equals("#EXT-X-DISCONTINUITY")) cut = true;
                else if (l.startsWith("#EXT-X-KEY:")) {
                    ku = null;
                    iv = null;
                    if (l.contains("METHOD=AES-128")) {
                        ku = new URL(base, attr(l, "URI")).toString();
                        Matcher m = Pattern.compile("IV=0[xX]([0-9a-fA-F]+)").matcher(l);
                        if (m.find()) iv = HlsConcat.hex(m.group(1));
                    } else if (!l.contains("METHOD=NONE")) throw new HlsConcat.Unsupported("chaîne protégée");
                } else if (!l.startsWith("#")) {
                    long n = seq++;
                    long len = -1, off = 0;
                    if (range != null) {
                        String[] p = range.split("@");
                        len = Long.parseLong(p[0]);
                        off = p.length > 1 ? Long.parseLong(p[1]) : next;
                        next = off + len;
                        range = null;
                    }
                    if (n >= from) {
                        if (!on.going()) break;
                        try {
                            byte[] b = fetch(new URL(base, l).toString(), len, off);
                            if (ku != null) b = decrypt(b, ku, iv, n);
                            for (int i = gaps + (cut ? 1 : 0); i > 0; i--) lines.append("#EXT-X-DISCONTINUITY\n");
                            gaps = 0;
                            String m = mapUri == null ? "" : new URL(base, mapUri) + "|" + mapRange;
                            if (!m.isEmpty() && !m.equals(map)) {
                                long ml = -1, mo = 0;
                                if (mapRange != null) {
                                    String[] p = mapRange.split("@");
                                    ml = Long.parseLong(p[0]);
                                    mo = p.length > 1 ? Long.parseLong(p[1]) : 0;
                                }
                                long[] w = append(fetch(new URL(base, mapUri).toString(), ml, mo));
                                lines.append("#EXT-X-MAP:URI=\"").append(data.getName()).append("\",BYTERANGE=\"").append(w[0]).append('@').append(w[1]).append("\"\n");
                                map = m;
                            }
                            long[] w = append(b);
                            lines.append("#EXTINF:").append(dur).append(",\n#EXT-X-BYTERANGE:").append(w[0]).append('@').append(w[1]).append('\n').append(data.getName()).append('\n');
                            longest = Math.max(longest, Double.parseDouble(dur));
                            any = true;
                        } catch (HlsConcat.Unsupported e) {
                            throw e;
                        } catch (IOException e) {
                            // Morceau perdu : la suite est collée après une coupure annoncée
                            if (data.getUsableSpace() < 1024 * 1024) throw e;
                            lost();
                        }
                        last = n;
                    }
                    cut = false;
                }
            }
            if (any) write(list, String.format(Locale.US, "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-TARGETDURATION:%d\n", (int) Math.ceil(longest)) + lines + "#EXT-X-ENDLIST\n");
            return !ended;
        }

        private byte[] decrypt(byte[] b, String ku, byte[] iv, long n) throws IOException {
            try {
                if (!ku.equals(keyUrl)) {
                    key = fetcher.get(ku, null);
                    keyUrl = ku;
                }
                byte[] v = iv;
                if (v == null) {
                    v = new byte[16];
                    for (int i = 0; i < 8; i++) v[15 - i] = (byte) (n >> (8 * i));
                }
                Cipher c = Cipher.getInstance("AES/CBC/PKCS5Padding");
                c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(v));
                return c.doFinal(b);
            } catch (java.security.GeneralSecurityException e) {
                throw new IOException(e);
            }
        }
    }

    private static String attr(String line, String name) {
        Matcher m = Pattern.compile("[:,]" + name + "=\"([^\"]+)\"").matcher(line);
        return m.find() ? m.group(1) : null;
    }
}
