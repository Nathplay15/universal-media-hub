package app.universalmediahub.plugins;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

/** Enregistrements TV demandés : gardés ici pour être repris app fermée, ou après un redémarrage de l'appareil */
final class Recs {
    static final String RECORD = "app.universalmediahub.RECORD";

    private Recs() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("umh_recs", Context.MODE_PRIVATE);
    }

    static synchronized JSONArray all(Context c) {
        try {
            return new JSONArray(prefs(c).getString("list", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static JSONObject find(Context c, int id) {
        JSONArray l = all(c);
        for (int i = 0; i < l.length(); i++) if (l.optJSONObject(i) != null && l.optJSONObject(i).optInt("id") == id) return l.optJSONObject(i);
        return null;
    }

    /** Ajoute ou remplace ; `null` retire de la liste */
    static synchronized void put(Context c, int id, JSONObject r) {
        JSONArray l = all(c);
        JSONArray out = new JSONArray();
        for (int i = 0; i < l.length(); i++) if (l.optJSONObject(i) != null && l.optJSONObject(i).optInt("id") != id) out.put(l.optJSONObject(i));
        if (r != null) out.put(r);
        prefs(c).edit().putString("list", out.toString()).commit();
    }

    static synchronized void path(Context c, int id, String path) {
        JSONObject r = find(c, id);
        if (r == null) return;
        try {
            r.put("path", path);
        } catch (Exception ignored) {}
        put(c, id, r);
    }

    /** Change l'état d'un enregistrement s'il existe encore */
    static synchronized void mark(Context c, int id, String state, String error) {
        JSONObject r = find(c, id);
        if (r == null) return;
        try {
            r.put("state", state);
            if (error != null) r.put("error", error);
            if (!"planned".equals(state) && !"running".equals(state)) r.put("ended", System.currentTimeMillis());
        } catch (Exception ignored) {}
        put(c, id, r);
    }

    /** Remet les départs prévus ; ce qui aurait dû commencer commence tout de suite */
    static void reschedule(Context c) {
        JSONArray l = all(c);
        long now = System.currentTimeMillis();
        for (int i = 0; i < l.length(); i++) {
            JSONObject r = l.optJSONObject(i);
            if (r == null) continue;
            int id = r.optInt("id");
            String state = r.optString("state");
            boolean interrupted = "running".equals(state) && !RecordService.active(id);
            if (!"planned".equals(state) && !interrupted) continue;
            if (r.optLong("stop") <= now) {
                // Appareil éteint pendant le programme : on garde ce qui a été enregistré
                boolean some = HlsSaver.size(new File(r.optString("path"))) > 0;
                mark(c, id, some ? "done" : "failed", some ? null : "missed");
            } else set(c, id, Math.max(now + 1500, r.optLong("start")));
        }
    }

    private static PendingIntent intent(Context c, int id) {
        return PendingIntent.getBroadcast(c, id, new Intent(c, AlarmReceiver.class).setAction(RECORD).putExtra("id", id), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void set(Context c, int id, long at) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        try {
            if (!Alarms.allowed(c)) throw new SecurityException();
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent(c, id));
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent(c, id));
        }
    }

    static void cancel(Context c, int id) {
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(intent(c, id));
    }

    static void begin(Context c, int id) {
        Intent s = new Intent(c, RecordService.class).putExtra("id", id);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(s);
            else c.startService(s);
        } catch (Exception e) {
            // Android refuse un départ app fermée sans l'autorisation « Alarmes et rappels »
            mark(c, id, "failed", "blocked");
        }
    }
}
