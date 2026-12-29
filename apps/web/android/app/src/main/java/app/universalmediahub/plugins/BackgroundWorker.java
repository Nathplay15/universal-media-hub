package app.universalmediahub.plugins;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

import app.universalmediahub.MainActivity;
import app.universalmediahub.R;

/** Vérifications faites app fermée, d'après ce que l'app a déposé (voir BackgroundPlugin) */
public class BackgroundWorker extends Worker {
    /** Une seule modification à la fois entre l'app et le travail de fond */
    static final Object LOCK = new Object();
    private static final String CHANNEL = "new_episodes";
    private static final int MAX_NOTIFS = 5;

    public BackgroundWorker(@NonNull Context ctx, @NonNull WorkerParameters p) {
        super(ctx, p);
    }

    @NonNull
    @Override
    public Result doWork() {
        if (BackgroundPlugin.visible) return Result.success();
        try {
            episodes();
        } catch (Exception ignored) {}
        try {
            backup();
        } catch (Exception ignored) {}
        try {
            ShowPlanner.run(getApplicationContext());
        } catch (Exception ignored) {}
        return Result.success();
    }

    /* ----------------------------------------------------- Nouveaux épisodes */

    private void episodes() throws Exception {
        Context ctx = getApplicationContext();
        String raw = SecureStore.get(ctx, BackgroundPlugin.EPISODES);
        if (raw == null) return;
        JSONObject cfg = new JSONObject(raw);
        // Notifications coupées ou heures calmes : rien n'est noté comme vu, le prochain passage s'en charge
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return;
        if (quiet(cfg.optString("quietFrom"), cfg.optString("quietTo"))) return;
        JSONArray series = cfg.optJSONArray("series");
        if (series == null) return;
        JSONObject learned = new JSONObject();
        int sent = 0;
        for (int i = 0; i < series.length() && !isStopped(); i++) {
            JSONObject s = series.getJSONObject(i);
            JSONObject latest;
            try {
                latest = latest(s);
            } catch (Exception e) {
                continue; // serveur éteint : on réessaiera
            }
            if (latest == null) continue;
            int key = latest.getInt("key");
            String id = latest.getString("id");
            boolean isNew = key > s.optInt("key") && !id.equals(s.optString("id"));
            if (!isNew) continue;
            if (!latest.optBoolean("watched")) {
                if (sent >= MAX_NOTIFS) break;
                notifyEpisode(ctx, cfg, s, latest);
                sent++;
            }
            learned.put(s.getString("ref"), new JSONObject().put("key", key).put("id", id));
        }
        if (learned.length() == 0) return;
        // L'app a pu déposer une nouvelle liste entre-temps : seuls les derniers épisodes connus sont mis à jour
        synchronized (LOCK) {
            String now = SecureStore.get(ctx, BackgroundPlugin.EPISODES);
            if (now == null) return;
            JSONObject c = new JSONObject(now);
            JSONArray list = c.optJSONArray("series");
            for (int i = 0; list != null && i < list.length(); i++) {
                JSONObject s = list.getJSONObject(i);
                JSONObject l = learned.optJSONObject(s.optString("ref"));
                if (l != null && l.getInt("key") > s.optInt("key")) s.put("key", l.getInt("key")).put("id", l.getString("id"));
            }
            SecureStore.put(ctx, BackgroundPlugin.EPISODES, c.toString());
        }
    }

    /** Dernier épisode de la série, lu dans la réponse du serveur d'après les noms de champs fournis par l'app */
    static JSONObject latest(JSONObject s) throws Exception {
        String body = request(s.getString("url"), s.optString("method", "GET"), s.optJSONObject("headers"), s.isNull("body") ? null : s.optString("body", null));
        JSONObject f = s.getJSONObject("fields");
        Object list = at(new JSONObject(body), f.getString("list"));
        if (!(list instanceof JSONArray)) return null;
        JSONArray a = (JSONArray) list;
        JSONObject best = null;
        for (int i = 0; i < a.length(); i++) {
            JSONObject e = a.getJSONObject(i);
            int season = num(at(e, f.getString("season")));
            int ep = num(at(e, f.getString("episode")));
            if (season <= 0) continue; // épisodes spéciaux
            int key = season * 10000 + ep;
            if (best != null && best.getInt("key") >= key) continue;
            Object w = at(e, f.getString("watched"));
            best = new JSONObject()
                .put("key", key).put("season", season).put("episode", ep)
                .put("id", s.optString("idPrefix") + at(e, f.getString("id")))
                .put("title", String.valueOf(at(e, f.getString("title"))))
                .put("watched", w instanceof Boolean ? (Boolean) w : num(w) > 0);
        }
        return best;
    }

    /** Champ « a.b.c » d'un objet */
    private static Object at(JSONObject o, String path) {
        Object cur = o;
        for (String p : path.split("\\.")) {
            if (!(cur instanceof JSONObject)) return null;
            cur = ((JSONObject) cur).opt(p);
        }
        return cur;
    }

    private static int num(Object o) {
        return o instanceof Number ? ((Number) o).intValue() : 0;
    }

    private static void notifyEpisode(Context ctx, JSONObject cfg, JSONObject s, JSONObject ep) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, cfg.optString("channel", "Nouveaux épisodes"), NotificationManager.IMPORTANCE_DEFAULT));
        }
        String ref = ep.optString("id");
        int code = ref.hashCode();
        Intent open = new Intent(ctx, MainActivity.class);
        open.setAction("app.universalmediahub.EPISODE_" + code);
        open.putExtra(ResumeWidget.EXTRA_ROUTE, "/item?ref=" + android.net.Uri.encode(ref));
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, code, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_monochrome)
            .setContentTitle(s.optString("notifTitle"))
            .setContentText("S" + ep.optInt("season") + "E" + ep.optInt("episode") + " · " + ep.optString("title"))
            .setContentIntent(pi)
            .setAutoCancel(true);
        try {
            nm.notify(code, b.build());
        } catch (SecurityException ignored) {} // autorisation retirée entre-temps
    }

    /** Heures calmes « 22:00 » → « 08:00 » (désactivées si vides ou égales) */
    static boolean quiet(String from, String to) {
        int a = mins(from), b = mins(to);
        if (a < 0 || b < 0 || a == b) return false;
        Calendar c = Calendar.getInstance();
        int n = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
        return a < b ? n >= a && n < b : n >= a || n < b;
    }

    private static int mins(String hhmm) {
        try {
            String[] p = hhmm.trim().split(":");
            return p.length == 2 ? Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]) : -1;
        } catch (Exception e) {
            return -1;
        }
    }

    static JSObject episodesState(Context ctx) {
        JSObject out = new JSObject();
        try {
            String raw = SecureStore.get(ctx, BackgroundPlugin.EPISODES);
            if (raw == null) return out;
            JSONObject c = new JSONObject(raw);
            out.put("profile", c.optString("profile"));
            JSObject known = new JSObject();
            JSONArray list = c.optJSONArray("series");
            for (int i = 0; list != null && i < list.length(); i++) {
                JSONObject s = list.getJSONObject(i);
                if (s.optInt("key") <= 0) continue;
                JSObject k = new JSObject();
                k.put("key", s.optInt("key"));
                k.put("id", s.optString("id"));
                known.put(s.getString("ref"), k);
            }
            out.put("known", known);
        } catch (Exception ignored) {}
        return out;
    }

    /* --------------------------------------------------- Sauvegarde hebdo */

    private void backup() throws Exception {
        Context ctx = getApplicationContext();
        String raw = SecureStore.get(ctx, BackgroundPlugin.BACKUP);
        if (raw == null) return;
        JSONObject c = new JSONObject(raw);
        if (c.isNull("body") || System.currentTimeMillis() < c.optLong("dueAt")) return;
        String error = null;
        try {
            request(c.getString("url"), "PUT", c.optJSONObject("headers"), c.getString("body"));
        } catch (Exception e) {
            error = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        }
        synchronized (LOCK) {
            String now = SecureStore.get(ctx, BackgroundPlugin.BACKUP);
            if (now == null) return;
            JSONObject n = new JSONObject(now);
            // Remplacée par l'app pendant l'envoi : c'est la nouvelle qui compte
            if (n.optLong("preparedAt") != c.optLong("preparedAt")) return;
            if (error == null) {
                n.put("doneAt", System.currentTimeMillis());
                n.remove("error");
                n.remove("body"); // envoyée : inutile de la garder
            } else {
                n.put("error", error);
            }
            SecureStore.put(ctx, BackgroundPlugin.BACKUP, n.toString());
        }
    }

    static JSObject backupState(Context ctx) {
        JSObject out = new JSObject();
        try {
            String raw = SecureStore.get(ctx, BackgroundPlugin.BACKUP);
            if (raw == null) return out;
            JSONObject c = new JSONObject(raw);
            out.put("profile", c.optString("profile"));
            if (c.has("doneAt")) out.put("doneAt", c.getLong("doneAt"));
            if (c.has("error")) out.put("error", c.getString("error"));
        } catch (Exception ignored) {}
        return out;
    }


    /* -------------------------------------------------------------- Réseau */

    static String request(String url, String method, JSONObject headers, String body) throws Exception {
        URL from = new URL(url);
        URL to = from;
        for (int hop = 0; hop < 6; hop++) {
            HttpURLConnection c = (HttpURLConnection) to.openConnection();
            try {
                c.setConnectTimeout(12000);
                c.setReadTimeout(30000);
                c.setRequestMethod(method);
                c.setInstanceFollowRedirects(false);
                if (headers != null) {
                    Map<String, String> h = new HashMap<>();
                    for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                        String k = it.next();
                        h.put(k, headers.getString(k));
                    }
                    Hop.headers(c, h, from, to);
                }
                if (body != null) {
                    byte[] b = body.getBytes(StandardCharsets.UTF_8);
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(b.length);
                    try (OutputStream o = c.getOutputStream()) {
                        o.write(b);
                    }
                }
                int code = c.getResponseCode();
                String next = c.getHeaderField("Location");
                if (code >= 300 && code < 400 && next != null) {
                    to = new URL(to, next);
                    // Ce qui est envoyé reste sur son serveur
                    if (body != null && !Hop.same(from, to)) throw new Exception("HTTP " + code);
                    continue;
                }
                if (code < 200 || code >= 300) throw new Exception("HTTP " + code);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                return out.toString("UTF-8");
            } finally {
                c.disconnect();
            }
        }
        throw new Exception("HTTP 310");
    }
}
