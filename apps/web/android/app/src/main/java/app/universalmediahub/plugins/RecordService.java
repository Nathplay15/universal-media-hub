package app.universalmediahub.plugins;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import app.universalmediahub.R;

/** Enregistre des chaînes sur l'appareil, écran éteint ou app fermée. Le flux est copié tel quel, sans conversion. */
public class RecordService extends Service {
    private static final String CHANNEL = "record";
    private static final String STOP = "app.universalmediahub.RECORD_STOP";
    private static final long SPARE = 400L * 1024 * 1024;
    private static final Map<Integer, Job> jobs = new ConcurrentHashMap<>();
    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;

    static boolean active(int id) {
        return jobs.containsKey(id);
    }

    /** Arrêt demandé : ce qui est déjà enregistré est gardé */
    static void finish(int id) {
        Job j = jobs.get(id);
        if (j != null) j.end();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        int id = intent == null ? 0 : intent.getIntExtra("id", 0);
        if (intent != null && STOP.equals(intent.getAction())) {
            finish(id);
            if (jobs.isEmpty()) stopSelf();
            return START_NOT_STICKY;
        }
        JSONObject r = Recs.find(this, id);
        try {
            ServiceCompat.startForeground(this, 4713, notification(r), Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
        } catch (Exception e) {
            Recs.mark(this, id, "failed", "blocked");
            if (jobs.isEmpty()) stopSelf();
            return START_NOT_STICKY;
        }
        // Service relancé par Android après avoir été tué : les enregistrements interrompus reprennent
        if (intent == null) Recs.reschedule(this);
        if (r != null && !active(id) && r.optLong("stop") > System.currentTimeMillis() && ("planned".equals(r.optString("state")) || "running".equals(r.optString("state")))) {
            Recs.mark(this, id, "running", null);
            awake();
            Job j = new Job(r);
            jobs.put(id, j);
            j.start();
        }
        if (jobs.isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    private void awake() {
        if (wake == null) {
            wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mediahub:record");
            wake.setReferenceCounted(false);
            wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "mediahub:record");
            wifi.setReferenceCounted(false);
        }
        wake.acquire(12 * 3600 * 1000L);
        wifi.acquire();
    }

    private Notification notification(JSONObject r) {
        String notice = r != null ? r.optString("notice", "Media Hub") : "Media Hub";
        if (Build.VERSION.SDK_INT >= 26) {
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(new NotificationChannel(CHANNEL, notice, NotificationManager.IMPORTANCE_LOW));
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_launcher_monochrome)
                .setContentTitle(r != null ? r.optString("title", "Media Hub") : "Media Hub")
                .setContentText(notice)
                .setOngoing(true)
                .setSilent(true);
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (open != null) b.setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        if (r != null) {
            Intent stop = new Intent(this, RecordService.class).setAction(STOP).putExtra("id", r.optInt("id"));
            // Temps restant, compté par Android lui-même
            if (Build.VERSION.SDK_INT >= 24 && r.optLong("stop") > System.currentTimeMillis()) {
                b.setWhen(r.optLong("stop")).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
            }
            b.addAction(0, r.optString("stopLabel", "Stop"), PendingIntent.getService(this, r.optInt("id"), stop, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        return Live.ask(b).build();
    }

    private synchronized void over(Job j, String state, String error) {
        Recs.mark(this, j.id, state, error);
        jobs.remove(j.id);
        if (jobs.isEmpty()) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            stopSelf();
            return;
        }
        // La notification suit un enregistrement encore en cours
        JSONObject r = Recs.find(this, jobs.keySet().iterator().next());
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(4713, notification(r));
    }

    @Override
    public void onDestroy() {
        for (Job j : jobs.values()) j.interruptOnly();
        jobs.clear();
        if (wake != null && wake.isHeld()) wake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private final class Job extends Thread {
        final int id;
        private final String url;
        private final boolean hls;
        private final long stop;
        private File file;
        private final Map<String, String> headers = new HashMap<>();
        private volatile boolean ended = false;
        private volatile boolean dropped = false;
        private volatile InputStream current;

        Job(JSONObject r) {
            super("record-" + r.optInt("id"));
            id = r.optInt("id");
            url = r.optString("url");
            hls = r.optBoolean("hls");
            stop = r.optLong("stop");
            file = new File(r.optString("path"));
            JSONObject h = r.optJSONObject("headers");
            if (h != null) for (Iterator<String> it = h.keys(); it.hasNext(); ) {
                String k = it.next();
                headers.put(k, h.optString(k));
            }
        }

        void end() {
            ended = true;
            interrupt();
            InputStream in = current;
            // Fermé hors du fil appelant : la fermeture d'une connexion peut attendre le réseau
            if (in != null) new Thread(() -> {
                try {
                    in.close();
                } catch (Exception ignored) {}
            }).start();
        }

        void interruptOnly() {
            dropped = true;
            end();
        }

        private boolean on() {
            return !ended && System.currentTimeMillis() < stop;
        }

        @Override
        public void run() {
            String error = null;
            int misses = 0;
            byte[] buf = new byte[188 * 348];
            if (file.getName().endsWith(".m3u8")) error = split();
            else try (FileOutputStream out = new FileOutputStream(file, true)) {
                while (on()) {
                    long began = System.currentTimeMillis();
                    boolean got = false;
                    try (InputStream in = new CastRelay(null).stream(url, hls, headers)) {
                        current = in;
                        int filled = 0;
                        while (on()) {
                            int n = in.read(buf, filled, buf.length - filled);
                            if (n < 0) break;
                            filled += n;
                            // Le tout début dit si c'est bien de la vidéo, et pas une page d'erreur
                            if (!got && filled < 188 * 6) continue;
                            if (!got && !isTs(buf, filled)) throw new FormatException();
                            got = true;
                            out.write(buf, 0, filled);
                            filled = 0;
                            if (file.getUsableSpace() < SPARE) {
                                error = "space";
                                break;
                            }
                        }
                    } catch (FormatException e) {
                        error = "format";
                    } catch (IOException e) {
                        // « Liste HLS illisible », son à part, flux protégé : réessayer n'y changera rien
                        if (e instanceof HlsConcat.Unsupported) {
                            if (hls && file.length() == 0) error = "split";
                            else error = "format";
                        }
                    }
                    current = null;
                    if (error != null) break;
                    // Coupure : on se reconnecte, sans jamais insister plus d'une fois toutes les 20 s
                    misses = got && System.currentTimeMillis() - began > 20000 ? 0 : misses + 1;
                    if (on()) {
                        try {
                            Thread.sleep(Math.min(20000, 1000L * misses));
                        } catch (InterruptedException ignored) {}
                    }
                }
            } catch (IOException e) {
                error = "space";
            }
            if ("split".equals(error)) error = split();
            // Service arrêté par Android : reste « en cours », repris au prochain passage
            if (dropped) return;
            boolean some = HlsSaver.size(file) > 2048;
            if (!some) HlsSaver.delete(file);
            over(this, some ? "done" : "failed", error != null ? error : some ? null : "network");
        }

        /** Son à part de l'image ou MP4 en morceaux : une liste HLS locale au lieu d'un seul fichier */
        private String split() {
            File index = new File(file.getParentFile(), file.getName().replace(".ts", ".m3u8"));
            if (!index.equals(file)) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                file = index;
                Recs.path(RecordService.this, id, index.getAbsolutePath());
            }
            int misses = 0;
            HlsSaver saver = null;
            while (on()) {
                try {
                    if (saver == null) saver = new HlsSaver(new CastRelay(null).fetcher(headers), url, index);
                    if (!saver.step(this::on)) return null;
                    misses = 0;
                    if (index.getUsableSpace() < SPARE) return "space";
                } catch (HlsConcat.Unsupported e) {
                    return "format";
                } catch (IOException e) {
                    if (index.getUsableSpace() < SPARE) return "space";
                    // Adresse périmée : on repart de la liste principale, à la suite
                    if (++misses % 3 == 0) saver = null;
                }
                try {
                    Thread.sleep(misses > 0 ? Math.min(20000, 1000L * misses) : saver == null ? 1000 : saver.pause());
                } catch (InterruptedException ignored) {}
            }
            return null;
        }

        private boolean isTs(byte[] b, int len) {
            for (int i = 0; i < 188; i++) if (b[i] == 0x47 && b[i + 188] == 0x47 && b[i + 376] == 0x47 && i + 376 < len) return true;
            return false;
        }
    }

    private static final class FormatException extends IOException {}
}
