package app.universalmediahub.plugins;

import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.database.Cursor;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.text.format.Formatter;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import app.universalmediahub.R;

/**
 * Android 16 : une seule notification pour les téléchargements en cours, visible en haut de l'écran.
 * Android continue de télécharger lui-même : si ce suivi s'arrête, rien n'est perdu.
 */
public class DownloadWatch extends Service {
    private static final String CHANNEL = "downloads";
    private static final String HIDE = "app.universalmediahub.DOWNLOADS_HIDE";
    private static final int ID = 4716;
    /** Sans avancée (Wi-Fi attendu…), le suivi s'arrête ; il revient à la reprise, quand l'app est ouverte */
    private static final long IDLE = 5 * 60_000L;
    private static volatile boolean on;
    /** Dernière demande de suivi : un téléchargement peut ne pas être encore dans la liste */
    private static volatile long asked;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private final Map<Long, String> known = new HashMap<>();
    private long lastBytes = -1;
    private long lastMove;
    private boolean hidden;
    private boolean over;

    static boolean can(Context c) {
        return Live.available() && NotificationManagerCompat.from(c).areNotificationsEnabled();
    }

    /** Vrai si le suivi tourne : Android peut alors se passer de sa propre notification */
    static boolean begin(Context c) {
        if (!can(c)) return false;
        asked = System.currentTimeMillis();
        if (on) return true;
        try {
            c.startForegroundService(new Intent(c, DownloadWatch.class));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    static boolean running() {
        return on;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && HIDE.equals(intent.getAction())) {
            hidden = true;
            if (!on) stopSelf();
            return START_NOT_STICKY;
        }
        if (Build.VERSION.SDK_INT < 36) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (on) return START_NOT_STICKY;
        try {
            getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.shortcut_downloads), NotificationManager.IMPORTANCE_LOW));
            ServiceCompat.startForeground(this, ID, card(getString(R.string.shortcut_downloads), "", 0, true), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        on = true;
        lastMove = System.currentTimeMillis();
        main.postDelayed(this::turn, 1500);
        return START_NOT_STICKY;
    }

    private void turn() {
        if (over) return;
        try {
            work.execute(this::look);
        } catch (Exception ignored) {
            // arrêt en cours
        }
    }

    private void look() {
        int open = 0;
        long bytes = 0;
        long total = 0;
        boolean unknown = false;
        String title = "";
        Map<Long, String> gone = new HashMap<>(known);
        known.clear();
        DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        int wanted = DownloadManager.STATUS_PENDING | DownloadManager.STATUS_RUNNING | DownloadManager.STATUS_PAUSED;
        try (Cursor c = dm.query(new DownloadManager.Query().setFilterByStatus(wanted))) {
            while (c != null && c.moveToNext()) {
                open++;
                long id = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
                String name = c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE));
                boolean runs = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_RUNNING;
                if (title.isEmpty() || runs) title = name == null ? "" : name;
                known.put(id, name == null ? "" : name);
                gone.remove(id);
                bytes += Math.max(0, c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)));
                long t = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                if (t > 0) total += t;
                else unknown = true;
            }
        } catch (Exception e) {
            // La base d'Android est occupée : on relira au prochain tour
            known.putAll(gone);
            main.postDelayed(this::turn, 2000);
            return;
        }
        for (Map.Entry<Long, String> g : gone.entrySet()) tell(dm, g.getKey(), g.getValue());
        long now = System.currentTimeMillis();
        if (bytes != lastBytes) lastMove = now;
        lastBytes = bytes;
        if ((open == 0 && now - asked > 6000) || now - lastMove > IDLE) {
            main.post(this::end);
            return;
        }
        if (!hidden && open > 0) {
            String head = open > 1 ? title + " (+" + (open - 1) + ")" : title;
            int pct = unknown || total <= 0 ? 0 : (int) Math.min(100, bytes * 100 / total);
            String text = unknown || total <= 0 ? Formatter.formatShortFileSize(this, bytes) : pct + " % · " + Formatter.formatShortFileSize(this, bytes) + " / " + Formatter.formatShortFileSize(this, total);
            show(ID, card(head, text, pct, unknown || total <= 0));
        }
        main.postDelayed(this::turn, 2000);
    }

    private void show(int id, android.app.Notification n) {
        try {
            if (!over) getSystemService(NotificationManager.class).notify(id, n);
        } catch (Exception ignored) {
            // notifications coupées entre-temps
        }
    }

    /** Un téléchargement a quitté la liste : fini (à dire), raté ou annulé */
    private void tell(DownloadManager dm, long id, String title) {
        try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
            if (c == null || !c.moveToFirst()) return;
            int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (st != DownloadManager.STATUS_SUCCESSFUL && st != DownloadManager.STATUS_FAILED) return;
            show(100_000 + (int) (id % 100_000), new NotificationCompat.Builder(this, CHANNEL)
                    .setSmallIcon(R.drawable.ic_launcher_monochrome)
                    .setContentTitle(title)
                    .setContentText(getString(st == DownloadManager.STATUS_SUCCESSFUL ? R.string.download_done : R.string.download_failed))
                    .setAutoCancel(true)
                    .setContentIntent(open())
                    .build());
        } catch (Exception ignored) {
            // rien à dire
        }
    }

    private PendingIntent open() {
        Intent i = getPackageManager().getLaunchIntentForPackage(getPackageName());
        return i == null ? null : PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private android.app.Notification card(String title, String text, int pct, boolean unknown) {
        PendingIntent hide = PendingIntent.getService(this, ID, new Intent(this, DownloadWatch.class).setAction(HIDE), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return Live.ask(new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_launcher_monochrome)
                .setContentTitle(title)
                .setContentText(text)
                .setProgress(100, pct, unknown)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(open())
                .setDeleteIntent(hide)).build();
    }

    private void end() {
        over = true;
        on = false;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** Android limite ce suivi à quelques heures par jour */
    @Override
    public void onTimeout(int startId, int type) {
        end();
    }

    @Override
    public void onDestroy() {
        over = true;
        on = false;
        main.removeCallbacksAndMessages(null);
        work.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
