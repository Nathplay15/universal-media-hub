package app.universalmediahub.plugins;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

/**
 * Séries à enregistrer, app fermée : relit le guide TV et programme les prochains épisodes.
 * Mêmes règles que showRecorder.ts et parseXmltv (util.ts), qui font le même travail app ouverte.
 */
final class ShowPlanner {
    /** Un guide pèse parfois des dizaines de mégaoctets : pas à chaque passage */
    private static final long EVERY = 8 * 3600_000L;
    private static final long AHEAD = 3 * 86400_000L;
    /** Une émission plus longue que ça dans le guide est une erreur du guide */
    private static final int MAX_BLOCK = 200_000;

    private ShowPlanner() {}

    static final class Program {
        long start;
        long stop;
        String channel;
        String title;
        String desc;

        String episode() {
            return desc.length() > 120 ? desc.substring(0, 120) : desc;
        }
    }

    /* --------------------------------------------------------------- Guide */

    private static final Pattern DATE = Pattern.compile("^(\\d{4})(\\d{2})(\\d{2})(\\d{2})(\\d{2})(\\d{2})?\\s*([+-]\\d{4})?");

    static long date(String s) {
        Matcher m = DATE.matcher(s == null ? "" : s.trim());
        if (!m.find()) return -1;
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("UTC"), Locale.ROOT);
        c.clear();
        c.set(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)) - 1, Integer.parseInt(m.group(3)), Integer.parseInt(m.group(4)), Integer.parseInt(m.group(5)), m.group(6) == null ? 0 : Integer.parseInt(m.group(6)));
        long t = c.getTimeInMillis();
        String tz = m.group(7);
        if (tz != null) t -= (tz.charAt(0) == '-' ? -1 : 1) * (Integer.parseInt(tz.substring(1, 3)) * 60L + Integer.parseInt(tz.substring(3, 5))) * 60_000L;
        return t;
    }

    private static final Pattern CODE = Pattern.compile("&#(\\d+);");

    static String text(String s) {
        s = s.replaceAll("(?s)<!\\[CDATA\\[(.*?)\\]\\]>", "$1").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'");
        Matcher m = CODE.matcher(s);
        StringBuffer b = new StringBuffer();
        while (m.find()) m.appendReplacement(b, Matcher.quoteReplacement(m.group(1).length() > 6 ? "" : String.valueOf((char) Integer.parseInt(m.group(1)))));
        m.appendTail(b);
        return b.toString().replace("&amp;", "&").trim();
    }

    private static String attr(String head, String name) {
        int i = head.indexOf(name + "=\"");
        if (i < 0) return "";
        int from = i + name.length() + 2;
        int to = head.indexOf('"', from);
        return to < 0 ? "" : head.substring(from, to);
    }

    private static String tag(String body, String name) {
        Matcher m = Pattern.compile("(?s)<" + name + "[^>]*>(.*?)</" + name + ">").matcher(body);
        return m.find() ? text(m.group(1)) : "";
    }

    /** Lit le guide au fil de l'eau : jamais plus d'une émission en mémoire */
    static Map<String, List<Program>> read(Reader in, Set<String> channels, long from, long to) throws IOException {
        Map<String, List<Program>> out = new HashMap<>();
        StringBuilder b = new StringBuilder();
        char[] buf = new char[32768];
        int n;
        while ((n = in.read(buf)) > 0) {
            b.append(buf, 0, n);
            int pos = 0;
            for (;;) {
                int a = b.indexOf("<programme", pos);
                if (a < 0) {
                    // Le mot peut être coupé entre deux lectures
                    pos = Math.max(pos, b.length() - 10);
                    break;
                }
                int z = b.indexOf("</programme>", a);
                if (z < 0) {
                    pos = b.length() - a > MAX_BLOCK ? a + 10 : a;
                    if (pos != a) continue;
                    break;
                }
                add(out, b.substring(a, z), channels, from, to);
                pos = z + 12;
            }
            b.delete(0, pos);
        }
        for (List<Program> l : out.values()) Collections.sort(l, (x, y) -> Long.compare(x.start, y.start));
        return out;
    }

    private static void add(Map<String, List<Program>> out, String block, Set<String> channels, long from, long to) {
        int end = block.indexOf('>');
        if (end < 0) return;
        String head = block.substring(0, end);
        String channel = text(attr(head, "channel"));
        if (!channels.contains(channel)) return;
        Program p = new Program();
        p.start = date(attr(head, "start"));
        p.stop = date(attr(head, "stop"));
        if (p.start < 0 || p.stop < from || p.start > to) return;
        p.channel = channel;
        String body = block.substring(end + 1);
        p.title = tag(body, "title");
        p.desc = tag(body, "desc");
        List<Program> l = out.get(channel);
        if (l == null) out.put(channel, l = new ArrayList<>());
        l.add(p);
    }

    /* --------------------------------------------------------------- Choix */

    private static final Pattern NUMBER = Pattern.compile("\\b(s\\d+\\s*)?(e|ep|episode|n)\\s*[°.]?\\s*\\d+(\\s*/\\s*\\d+)?\\b.*$|\\bs(aison)?\\s*\\d+\\b.*$", Pattern.CASE_INSENSITIVE);

    /** « Plus belle la vie, encore plus (S2 E14) » et « Plus belle la vie, encore plus » : même programme */
    static String name(String t) {
        String s = Normalizer.normalize(t.toLowerCase(Locale.ROOT), Normalizer.Form.NFD).replaceAll("[\\u0300-\\u036f]", "").replaceAll("[(\\[].*?[)\\]]", " ");
        return NUMBER.matcher(s).replaceFirst(" ").replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

    static List<Program> pick(JSONObject show, Map<String, List<Program>> guide, long now) {
        List<Program> all = null;
        JSONArray ids = show.optJSONArray("ids");
        for (int i = 0; ids != null && all == null && i < ids.length(); i++) all = guide.get(ids.optString(i));
        List<Program> out = new ArrayList<>();
        if (all == null) return out;
        Set<String> had = strings(show.optJSONArray("had"));
        Set<String> seen = strings(show.optJSONArray("seen"));
        for (Program p : all) {
            if (p.stop <= now + 60_000 || !name(p.title).equals(show.optString("name")) || seen.contains(String.valueOf(p.start))) continue;
            if (!p.episode().isEmpty() && !had.add(p.episode())) continue;
            out.add(p);
        }
        return out;
    }

    private static Set<String> strings(JSONArray a) {
        Set<String> s = new HashSet<>();
        for (int i = 0; a != null && i < a.length(); i++) s.add(a.optString(i));
        return s;
    }

    /* ---------------------------------------------------------- Programmation */

    static void run(Context ctx) throws Exception {
        String raw = SecureStore.get(ctx, BackgroundPlugin.SHOWS);
        if (raw == null) return;
        long now = System.currentTimeMillis();
        android.content.SharedPreferences prefs = ctx.getSharedPreferences("umh_shows", Context.MODE_PRIVATE);
        if (Math.abs(now - prefs.getLong("at", 0)) < EVERY) return;
        JSONArray shows = new JSONObject(raw).optJSONArray("shows");
        if (shows == null || shows.length() == 0) return;
        // Un guide par abonnement, même pour plusieurs séries
        Map<String, Set<String>> wanted = new HashMap<>();
        for (int i = 0; i < shows.length(); i++) {
            JSONObject s = shows.getJSONObject(i);
            Set<String> c = wanted.get(s.getString("guide"));
            if (c == null) wanted.put(s.getString("guide"), c = new HashSet<>());
            c.addAll(strings(s.optJSONArray("ids")));
        }
        boolean read = false;
        for (Map.Entry<String, Set<String>> w : wanted.entrySet()) {
            Map<String, List<Program>> guide;
            try (Reader in = open(w.getKey())) {
                guide = read(in, w.getValue(), now, now + AHEAD);
                read = true;
            } catch (Exception e) {
                continue; // guide injoignable : au prochain passage
            }
            for (int i = 0; i < shows.length(); i++) {
                JSONObject s = shows.getJSONObject(i);
                if (!w.getKey().equals(s.getString("guide"))) continue;
                List<Program> found = pick(s, guide, now);
                if (!found.isEmpty()) plan(ctx, s, found, now);
            }
        }
        if (read) prefs.edit().putLong("at", now).apply();
    }

    private static Reader open(String url) throws Exception {
        URL at = new URL(url);
        for (int hop = 0; hop < 6; hop++) {
            HttpURLConnection c = (HttpURLConnection) at.openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            c.setInstanceFollowRedirects(false);
            int code = c.getResponseCode();
            String to = c.getHeaderField("Location");
            if (code >= 300 && code < 400 && to != null) {
                c.disconnect();
                at = new URL(at, to);
                continue;
            }
            if (code != 200) {
                c.disconnect();
                throw new IOException("HTTP " + code);
            }
            return new InputStreamReader(plain(c.getInputStream()), StandardCharsets.UTF_8);
        }
        throw new IOException("HTTP 310");
    }

    /** Guide compressé (.xml.gz) ou non : reconnu à ses deux premiers octets */
    static InputStream plain(InputStream in) throws IOException {
        BufferedInputStream b = new BufferedInputStream(in, 65536);
        b.mark(2);
        boolean gz = b.read() == 0x1f && b.read() == 0x8b;
        b.reset();
        return gz ? new GZIPInputStream(b, 65536) : b;
    }

    /** Programme ces diffusions, et les note : l'app ne les reprendra pas une deuxième fois */
    static void plan(Context ctx, JSONObject show, List<Program> found, long now) throws Exception {
        synchronized (BackgroundWorker.LOCK) {
            // L'app a pu changer la liste pendant la lecture du guide (série oubliée, épisode déjà pris)
            String raw = SecureStore.get(ctx, BackgroundPlugin.SHOWS);
            if (raw == null || BackgroundPlugin.visible) return;
            JSONObject cfg = new JSONObject(raw);
            JSONArray shows = cfg.optJSONArray("shows");
            JSONObject cur = null;
            for (int i = 0; shows != null && i < shows.length(); i++) {
                JSONObject s = shows.getJSONObject(i);
                if (s.getString("channel").equals(show.getString("channel")) && s.getString("title").equals(show.getString("title"))) cur = s;
            }
            if (cur == null) return;
            JSONObject base = cur.getJSONObject("record");
            Set<String> seen = strings(cur.optJSONArray("seen"));
            JSONArray learned = cur.optJSONArray("learned");
            if (learned == null) cur.put("learned", learned = new JSONArray());
            for (Program p : found) {
                if (seen.contains(String.valueOf(p.start))) continue;
                if (!planned(ctx, cur.getString("channel"), p.start)) {
                    JSONObject r = new JSONObject(base.toString());
                    int id = new Random().nextInt(2_000_000_000) + 1;
                    r.put("id", id).put("title", p.title).put("from", p.start).put("asked", now)
                        .put("start", p.start - base.optLong("before")).put("stop", p.stop + base.optLong("after"))
                        .put("path", new File(Storage.dir(ctx, base.optInt("volume")), "rec-" + id + ".ts").getAbsolutePath())
                        .put("state", "planned");
                    if (!p.desc.isEmpty()) r.put("desc", p.desc.substring(0, Math.min(600, p.desc.length())));
                    r.remove("before");
                    r.remove("after");
                    Recs.put(ctx, id, r);
                    Recs.set(ctx, id, Math.max(now + 1500, r.getLong("start")));
                }
                cur.getJSONArray("seen").put(p.start);
                if (!p.episode().isEmpty()) cur.getJSONArray("had").put(p.episode());
                learned.put(new JSONObject().put("start", p.start).put("episode", p.episode()));
            }
            SecureStore.put(ctx, BackgroundPlugin.SHOWS, cfg.toString());
        }
    }

    private static boolean planned(Context ctx, String channel, long from) {
        JSONArray l = Recs.all(ctx);
        for (int i = 0; i < l.length(); i++) {
            JSONObject r = l.optJSONObject(i);
            if (r != null && channel.equals(r.optString("ref")) && r.optLong("from") == from) return true;
        }
        return false;
    }

    /** Ce qui a été programmé depuis, pour l'app (sans les adresses) */
    static com.getcapacitor.JSObject state(Context ctx) {
        com.getcapacitor.JSObject out = new com.getcapacitor.JSObject();
        try {
            String raw = SecureStore.get(ctx, BackgroundPlugin.SHOWS);
            if (raw == null) return out;
            JSONObject cfg = new JSONObject(raw);
            out.put("profile", cfg.optString("profile"));
            com.getcapacitor.JSArray list = new com.getcapacitor.JSArray();
            JSONArray shows = cfg.optJSONArray("shows");
            for (int i = 0; shows != null && i < shows.length(); i++) {
                JSONObject s = shows.getJSONObject(i);
                if (s.optJSONArray("learned") == null) continue;
                list.put(new JSONObject().put("channel", s.getString("channel")).put("title", s.getString("title")).put("learned", s.getJSONArray("learned")));
            }
            out.put("shows", list);
        } catch (Exception ignored) {}
        return out;
    }
}
