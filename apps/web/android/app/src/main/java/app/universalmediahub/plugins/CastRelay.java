package app.universalmediahub.plugins;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import fi.iki.elonen.NanoHTTPD;

/**
 * Petit serveur du téléphone qui repasse un média à la télé (Chromecast, DLNA…) quand elle ne peut pas l'atteindre
 * ou le lire elle-même : fichier du téléphone, partage réseau, serveur derrière un VPN ou en HTTPS privé, chaîne
 * qui exige un en-tête, flux MPEG-TS continu. Chaque diffusion a son adresse secrète, oubliée à l'arrêt.
 */
public class CastRelay extends NanoHTTPD {

    /** Réponse d'une source : corps, type, taille (-1 inconnue) et plage servie */
    public static final class Opened {
        public InputStream in;
        public int status = 200;
        public String mime;
        public long length = -1;
        public String contentRange;
        public String finalUrl;
        public boolean ranges = false;
    }

    /** Ouvre les adresses qui ne sont pas du HTTP (content://, file://) */
    public interface LocalOpener {
        Opened open(String url, long from, long to) throws IOException;
    }

    private static final class Entry {
        String url;
        String mode;
        String mime;
        Map<String, String> headers = new HashMap<>();
        TsHls cutter;
        /** Morceaux d'une liste HLS : numéro → adresse d'origine (les plus anciens sont oubliés) */
        final Map<Integer, String> parts = new LinkedHashMap<Integer, String>() {
            @Override
            protected boolean removeEldestEntry(Map.Entry<Integer, String> e) {
                return size() > 6000;
            }
        };
        final Map<String, Integer> ids = new HashMap<>();
        int next = 1;

        synchronized int idOf(String u) {
            Integer id = ids.get(u);
            if (id != null && parts.containsKey(id)) return id;
            if (ids.size() > 12000) ids.clear();
            int n = next++;
            ids.put(u, n);
            parts.put(n, u);
            return n;
        }

        synchronized String part(int id) {
            return parts.get(id);
        }
    }

    private static final String DLNA = "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
    private static final String DLNA_LIVE = "DLNA.ORG_OP=00;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=8D700000000000000000000000000000";

    private final Map<String, Entry> entries = new ConcurrentHashMap<>();
    private final LocalOpener local;

    public CastRelay(LocalOpener local) {
        super("0.0.0.0", 0);
        this.local = local;
    }

    /** Pause et retour en arrière sur le direct : la chaîne est enregistrée au fur et à mesure dans `dir` */
    public String addShift(String token, String url, boolean hls, Map<String, String> headers, java.io.File dir, double keepSeconds) {
        Entry e = new Entry();
        e.url = url;
        e.mode = "ts2hls";
        if (headers != null) e.headers.putAll(headers);
        e.cutter = new TsHls(() -> hls ? concat(e) : raw(e), dir, keepSeconds);
        e.cutter.start();
        entries.put(token, e);
        return "/c/" + token + "/index.m3u8";
    }

    /** La chaîne en un flux MPEG-TS continu, sans passer par le serveur (enregistrement) */
    InputStream stream(String url, boolean hls, Map<String, String> headers) throws IOException {
        Entry e = new Entry();
        e.url = url;
        e.headers.putAll(headers);
        return hls ? concat(e) : raw(e);
    }

    private InputStream raw(Entry e) throws IOException {
        Opened o = open(e, e.url, null, false);
        if (o.status >= 400) {
            if (o.in != null) o.in.close();
            throw new IOException("HTTP " + o.status);
        }
        return o.in;
    }

    private InputStream concat(Entry e) throws IOException {
        return new HlsConcat(fetcher(e), e.url);
    }

    /** Pour enregistrer les chaînes que `stream` ne sait pas recoller */
    HlsConcat.Fetcher fetcher(Map<String, String> headers) {
        Entry e = new Entry();
        e.headers.putAll(headers);
        return fetcher(e);
    }

    private HlsConcat.Fetcher fetcher(Entry e) {
        return (u, at) -> {
            Opened o = open(e, u, null, false);
            if (o.status >= 400) {
                if (o.in != null) o.in.close();
                throw new IOException("HTTP " + o.status);
            }
            if (at != null) at[0] = o.finalUrl;
            return HlsConcat.readAll(o.in);
        };
    }

    /** mode : file (tel quel), hls (liste réécrite), ts2hls (découpage), hls2ts (recollage). Renvoie le chemin à donner à la télé. */
    public String add(String token, String url, String mode, String mime, Map<String, String> headers) {
        Entry e = new Entry();
        e.url = url;
        e.mode = mode;
        e.mime = mime;
        if (headers != null) e.headers.putAll(headers);
        if ("ts2hls".equals(mode)) {
            e.cutter = new TsHls(() -> raw(e));
            e.cutter.start();
        }
        entries.put(token, e);
        boolean hls = "hls".equals(mode) || "ts2hls".equals(mode);
        return "/c/" + token + "/" + (hls ? "index.m3u8" : "media" + extension(mime, url));
    }

    public TsHls cutter(String token) {
        Entry e = entries.get(token);
        return e == null ? null : e.cutter;
    }

    public void remove(String token) {
        Entry e = entries.remove(token);
        if (e != null && e.cutter != null) e.cutter.stop();
    }

    public void clear() {
        // « k… » : prêté à un autre téléphone (écoute à plusieurs, envoi de fichiers), sans rapport avec la télé
        for (String t : entries.keySet()) if (!t.startsWith("k")) remove(t);
    }

    public boolean isEmpty() {
        return entries.isEmpty();
    }

    /** Certaines télés se fient à l'extension de l'adresse */
    static String extension(String mime, String url) {
        String m = mime == null ? "" : mime.toLowerCase(Locale.ROOT);
        if (m.contains("matroska")) return ".mkv";
        if (m.contains("mp2t")) return ".ts";
        if (m.equals("video/mp4")) return ".mp4";
        if (m.contains("webm")) return ".webm";
        if (m.contains("audio/mpeg")) return ".mp3";
        if (m.contains("flac")) return ".flac";
        if (m.contains("jpeg")) return ".jpg";
        if (m.contains("png")) return ".png";
        if (m.contains("vtt")) return ".vtt";
        Matcher x = Pattern.compile("\\.([a-z0-9]{2,4})$", Pattern.CASE_INSENSITIVE).matcher(url.split("[?#]")[0]);
        return x.find() ? "." + x.group(1).toLowerCase(Locale.ROOT) : "";
    }

    @Override
    protected boolean useGzipWhenAccepted(Response r) {
        return false;
    }

    @Override
    public Response serve(IHTTPSession s) {
        Response r;
        try {
            r = Method.OPTIONS.equals(s.getMethod()) ? newFixedLengthResponse(Response.Status.OK, "text/plain", "") : route(s);
        } catch (Exception e) {
            r = newFixedLengthResponse(Response.Status.INTERNAL_ERROR, "text/plain", String.valueOf(e.getMessage()));
        }
        // Le Chromecast refuse les listes HLS sans ces autorisations
        r.addHeader("Access-Control-Allow-Origin", "*");
        r.addHeader("Access-Control-Allow-Headers", "*");
        r.addHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        r.addHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
        return r;
    }

    private Response route(IHTTPSession s) throws IOException {
        String[] p = s.getUri().split("/");
        Entry e = p.length >= 4 && "c".equals(p[1]) ? entries.get(p[2]) : null;
        if (e == null) return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "introuvable");
        boolean head = Method.HEAD.equals(s.getMethod());
        if (e.cutter != null) {
            if (p[3].endsWith(".m3u8")) return text("application/x-mpegURL", e.cutter.playlist("", 25000));
            byte[] seg = null;
            try {
                seg = e.cutter.segment(Long.parseLong(p[3].replace(".ts", "")));
            } catch (NumberFormatException ignored) {}
            if (seg == null) return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "morceau oublié");
            return newFixedLengthResponse(Response.Status.OK, "video/mp2t", new ByteArrayInputStream(seg), seg.length);
        }
        if ("hls".equals(e.mode)) {
            String url = p[3].startsWith("index") ? e.url : e.part(Integer.parseInt(p[3].split("\\.")[0]));
            if (url == null) return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "morceau oublié");
            return hls(e, url, s.getHeaders().get("range"), head);
        }
        if ("hls2ts".equals(e.mode)) {
            Response r;
            if (head) r = newFixedLengthResponse(Response.Status.OK, "video/mp2t", "");
            else r = newChunkedResponse(Response.Status.OK, "video/mp2t", concat(e));
            return dlna(r, true);
        }
        return pass(open(e, e.url, s.getHeaders().get("range"), head), e.mime, head);
    }

    private static Response text(String mime, String body) {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        Response r = newFixedLengthResponse(Response.Status.OK, mime, new ByteArrayInputStream(b), b.length);
        r.addHeader("Cache-Control", "no-cache");
        return r;
    }

    private static Response dlna(Response r, boolean live) {
        r.addHeader("transferMode.dlna.org", "Streaming");
        r.addHeader("contentFeatures.dlna.org", live ? DLNA_LIVE : DLNA);
        return r;
    }

    private Response pass(Opened o, String mime, boolean head) {
        Response.IStatus st = o.status == 206 ? Response.Status.PARTIAL_CONTENT : o.status == 200 ? Response.Status.OK : status(o.status);
        String type = mime != null && !mime.isEmpty() ? mime : o.mime != null ? o.mime : "application/octet-stream";
        InputStream in = o.in != null ? o.in : new ByteArrayInputStream(new byte[0]);
        Response r = o.length >= 0 ? newFixedLengthResponse(st, type, in, o.length) : head ? newFixedLengthResponse(st, type, "") : newChunkedResponse(st, type, in);
        if (o.contentRange != null) r.addHeader("Content-Range", o.contentRange);
        if (o.ranges) r.addHeader("Accept-Ranges", "bytes");
        return dlna(r, o.length < 0);
    }

    private static Response.IStatus status(final int code) {
        return new Response.IStatus() {
            @Override public String getDescription() { return code + " Source"; }
            @Override public int getRequestStatus() { return code; }
        };
    }

    /** Liste HLS : chaque adresse est remplacée par une adresse du relais ; un morceau passe tel quel */
    private Response hls(Entry e, String url, String range, boolean head) throws IOException {
        Opened o = open(e, url, range, false);
        boolean list = url.split("[?#]")[0].toLowerCase(Locale.ROOT).endsWith(".m3u8") || (o.mime != null && o.mime.toLowerCase(Locale.ROOT).contains("mpegurl"));
        if (o.status >= 400) return pass(o, null, head);
        if (!list && url.equals(e.url)) list = true;
        if (!list) return pass(o, null, head);
        String text = new String(HlsConcat.readAll(o.in), StandardCharsets.UTF_8);
        return text("application/x-mpegURL", rewrite(text, o.finalUrl != null ? o.finalUrl : url, e));
    }

    private static String rewrite(String text, String base, Entry e) throws IOException {
        StringBuilder out = new StringBuilder();
        Pattern uri = Pattern.compile("URI=\"([^\"]+)\"");
        boolean child = false;
        for (String raw : text.split("\r?\n")) {
            String l = raw.trim();
            if (l.startsWith("#")) {
                if (l.startsWith("#EXT-X-STREAM-INF")) child = true;
                Matcher m = uri.matcher(l);
                if (m.find() && !m.group(1).startsWith("data:")) {
                    boolean media = l.startsWith("#EXT-X-MEDIA") || l.startsWith("#EXT-X-I-FRAME");
                    l = l.substring(0, m.start()) + "URI=\"" + name(e, base, m.group(1), media) + "\"" + l.substring(m.end());
                }
            } else if (!l.isEmpty()) {
                l = name(e, base, l, child);
                child = false;
            }
            out.append(l).append('\n');
        }
        return out.toString();
    }

    private static String name(Entry e, String base, String u, boolean playlist) throws IOException {
        String full = new URL(new URL(base), u).toString();
        String ext = playlist ? ".m3u8" : extension(null, full);
        return e.idOf(full) + (ext.isEmpty() ? ".ts" : ext);
    }

    private Opened open(Entry e, String url, String range, boolean head) throws IOException {
        if (!url.startsWith("http")) {
            long from = 0;
            long to = -1;
            Matcher m = Pattern.compile("bytes=(\\d+)-(\\d*)").matcher(range == null ? "" : range);
            boolean partial = m.find();
            if (partial) {
                from = Long.parseLong(m.group(1));
                if (!m.group(2).isEmpty()) to = Long.parseLong(m.group(2));
            }
            Opened o = local.open(url, from, to);
            if (!partial) o.status = 200;
            if (!partial) o.contentRange = null;
            return o;
        }
        HttpURLConnection c = null;
        String at = url;
        // Redirections suivies à la main : Java ne passe pas de http à https
        for (int i = 0; i < 6; i++) {
            c = (HttpURLConnection) new URL(at).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(40000);
            c.setRequestMethod(head ? "HEAD" : "GET");
            c.setRequestProperty("Accept-Encoding", "identity");
            c.setRequestProperty("User-Agent", "MediaHub/Android");
            for (Map.Entry<String, String> h : e.headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
            if (range != null) c.setRequestProperty("Range", range);
            int code = c.getResponseCode();
            String to = c.getHeaderField("Location");
            if (code < 300 || code >= 400 || code == 304 || to == null) break;
            at = new URL(new URL(at), to).toString();
            c.disconnect();
        }
        int code = c.getResponseCode();
        // Serveur qui refuse HEAD : on redemande normalement sans lire le corps
        if (head && (code == 405 || code == 501 || code == 404 || code == 400)) return open(e, url, range, false);
        Opened o = new Opened();
        o.status = code;
        o.finalUrl = at;
        o.mime = c.getContentType();
        o.contentRange = c.getHeaderField("Content-Range");
        o.ranges = code == 206 || "bytes".equalsIgnoreCase(c.getHeaderField("Accept-Ranges"));
        String len = c.getHeaderField("Content-Length");
        o.length = len == null ? -1 : Long.parseLong(len.trim());
        final HttpURLConnection conn = c;
        InputStream body = head ? null : code >= 400 ? c.getErrorStream() : c.getInputStream();
        if (body == null) {
            o.in = new ByteArrayInputStream(new byte[0]);
            if (!head) o.length = 0;
        } else {
            o.in = new java.io.FilterInputStream(body) {
                @Override
                public void close() {
                    // Couper la connexion sans vider le reste du fichier (plusieurs Go sinon)
                    conn.disconnect();
                }
            };
        }
        return o;
    }
}
