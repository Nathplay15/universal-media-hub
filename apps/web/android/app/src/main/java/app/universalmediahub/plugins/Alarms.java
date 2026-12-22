package app.universalmediahub.plugins;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/** Réveils programmés : gardés ici pour être remis après un redémarrage du téléphone, app fermée */
final class Alarms {
    static final String RING = "app.universalmediahub.ALARM";
    private static final int SNOOZE = 9000;

    private Alarms() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("umh_alarms", Context.MODE_PRIVATE);
    }

    static JSONArray all(Context c) {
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

    static boolean allowed(Context c) {
        return Build.VERSION.SDK_INT < 31 || ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).canScheduleExactAlarms();
    }

    /** Remplace tous les réveils */
    static void save(Context c, JSONArray list) {
        JSONArray old = all(c);
        for (int i = 0; i < old.length(); i++) if (old.optJSONObject(i) != null) cancel(c, old.optJSONObject(i).optInt("id"));
        prefs(c).edit().putString("list", list.toString()).apply();
        reschedule(c);
    }

    static void reschedule(Context c) {
        JSONArray l = all(c);
        for (int i = 0; i < l.length(); i++) {
            JSONObject a = l.optJSONObject(i);
            if (a == null || !a.optBoolean("on")) continue;
            long at = next(a, System.currentTimeMillis());
            if (at > 0) set(c, a.optInt("id"), a.optInt("id"), at);
        }
    }

    /** Prochaine sonnerie ; jours : 0 = dimanche ; liste vide = une seule fois */
    static long next(JSONObject a, long now) {
        JSONArray days = a.optJSONArray("days");
        boolean once = days == null || days.length() == 0;
        Calendar k = Calendar.getInstance();
        k.setTimeInMillis(now);
        k.set(Calendar.HOUR_OF_DAY, a.optInt("hour"));
        k.set(Calendar.MINUTE, a.optInt("minute"));
        k.set(Calendar.SECOND, 0);
        k.set(Calendar.MILLISECOND, 0);
        for (int i = 0; i < 8; i++) {
            boolean day = once;
            if (!once) for (int j = 0; j < days.length(); j++) if (days.optInt(j, -1) == k.get(Calendar.DAY_OF_WEEK) - 1) day = true;
            if (day && k.getTimeInMillis() > now) return k.getTimeInMillis();
            k.add(Calendar.DAY_OF_MONTH, 1);
        }
        return 0;
    }

    static void snooze(Context c, int id, int minutes) {
        set(c, SNOOZE + id, id, System.currentTimeMillis() + minutes * 60000L);
    }

    private static PendingIntent ring(Context c, int request, int id) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(RING).putExtra("id", id);
        return PendingIntent.getBroadcast(c, request, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void set(Context c, int request, int id, long at) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (open == null) open = new Intent();
        PendingIntent show = PendingIntent.getActivity(c, 8800, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            if (!allowed(c)) throw new SecurityException();
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), ring(c, request, id));
        } catch (SecurityException e) {
            // Autorisation retirée : sonne quand même, à quelques minutes près
            if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring(c, request, id));
        }
    }

    private static void cancel(Context c, int id) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        am.cancel(ring(c, id, id));
        am.cancel(ring(c, SNOOZE + id, id));
    }

    /** Sonnerie partie : réveil unique désactivé, réveil répété reprogrammé */
    static void rang(Context c, int id) {
        JSONArray l = all(c);
        for (int i = 0; i < l.length(); i++) {
            JSONObject a = l.optJSONObject(i);
            if (a == null || a.optInt("id") != id) continue;
            JSONArray days = a.optJSONArray("days");
            if (days == null || days.length() == 0) {
                try {
                    a.put("on", false);
                } catch (Exception ignored) {}
                prefs(c).edit().putString("list", l.toString()).apply();
            } else if (a.optBoolean("on")) {
                long at = next(a, System.currentTimeMillis() + 60000);
                if (at > 0) set(c, id, id, at);
            }
        }
    }
}
