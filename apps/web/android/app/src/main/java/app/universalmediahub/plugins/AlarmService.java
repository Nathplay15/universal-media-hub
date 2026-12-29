package app.universalmediahub.plugins;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import app.universalmediahub.AlarmActivity;
import app.universalmediahub.R;

/**
 * Réveil qui sonne : radio ou titres choisis, son qui monte doucement. Sans réseau, ou si rien ne
 * démarre en vingt secondes, c'est la sonnerie du téléphone : un réveil doit toujours sonner.
 */
@OptIn(markerClass = UnstableApi.class)
public class AlarmService extends Service {
    static final String START = "start";
    public static final String STOP = "stop";
    public static final String SNOOZE = "snooze";
    private static final String CHANNEL = "alarm";
    private static final int NOTE = 4720;

    private final Handler main = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private PowerManager.WakeLock wake;
    private final List<JSONObject> tracks = new ArrayList<>();
    private int index = 0;
    private boolean radio = false;
    private boolean sounded = false;
    private boolean ringtone = false;
    private int id = 0;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : STOP;
        if (!START.equals(action)) {
            if (SNOOZE.equals(action) && player != null) Alarms.snooze(this, id, 10);
            AlarmActivity.closeIfOpen();
            stopSelf();
            return START_NOT_STICKY;
        }
        id = intent.getIntExtra("id", 0);
        JSONObject a = Alarms.find(this, id);
        if (a == null) a = new JSONObject();
        try {
            ServiceCompat.startForeground(this, NOTE, notification(a), Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (wake == null) {
            wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mediahub:alarm");
            wake.setReferenceCounted(false);
            wake.acquire(65 * 60000L);
        }
        ring(a);
        return START_NOT_STICKY;
    }

    private Notification notification(JSONObject a) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, a.optString("channel", "Media Hub"), NotificationManager.IMPORTANCE_HIGH);
            ch.setSound(null, null);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        Intent full = new Intent(this, AlarmActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION)
                .putExtra("title", a.optString("title")).putExtra("stop", a.optString("stop", "Stop")).putExtra("snooze", a.optString("snooze", "+10 min"));
        PendingIntent screen = PendingIntent.getActivity(this, 1, full, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_launcher_monochrome)
                .setContentTitle(a.optString("channel", "Media Hub"))
                .setContentText(a.optString("title"))
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setContentIntent(screen)
                .setFullScreenIntent(screen, true)
                .addAction(0, a.optString("snooze", "+10 min"), action(SNOOZE, 2))
                .addAction(0, a.optString("stop", "Stop"), action(STOP, 3))
                .build();
    }

    private PendingIntent action(String what, int request) {
        return PendingIntent.getService(this, request, new Intent(this, AlarmService.class).setAction(what), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void ring(JSONObject a) {
        release();
        main.removeCallbacksAndMessages(null);
        tracks.clear();
        index = 0;
        sounded = false;
        ringtone = false;
        radio = a.optBoolean("radio");
        JSONArray l = a.optJSONArray("tracks");
        if (l != null) for (int i = 0; i < l.length(); i++) if (l.optJSONObject(i) != null) tracks.add(l.optJSONObject(i));
        player = new ExoPlayer.Builder(this)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_ALARM).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), false)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .build();
        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean playing) {
                if (playing) sounded = true;
            }

            @Override
            public void onPlaybackStateChanged(int state) {
                if (state != Player.STATE_ENDED || ringtone) return;
                // Titre suivant ; une radio ne finit pas : connexion coupée, on la rouvre
                if (!radio) index = index + 1 >= tracks.size() ? 0 : index + 1;
                play();
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException e) {
                index++;
                if (ringtone || index >= tracks.size()) phoneRingtone();
                else play();
            }
        });
        player.setVolume(0.15f);
        play();
        main.postDelayed(() -> { if (!sounded) phoneRingtone(); }, 20000);
        // Une minute pour monter au volume du réveil
        for (int i = 1; i <= 17; i++) {
            final float v = Math.min(1f, 0.15f + i * 0.05f);
            main.postDelayed(() -> { if (player != null) player.setVolume(v); }, i * 3500L);
        }
        main.postDelayed(this::stopSelf, 60 * 60000L);
    }

    private void play() {
        if (player == null) return;
        if (index >= tracks.size()) {
            phoneRingtone();
            return;
        }
        try {
            JSONObject t = tracks.get(index);
            String kind = t.optBoolean("hls") ? "hls" : "direct";
            JSONObject h = t.optJSONObject("headers");
            player.setMediaSource(NativePlayerPlugin.sources(this, t.optString("url"), kind, h != null ? JSObject.fromJSONObject(h) : new JSObject(), radio)
                    .createMediaSource(NativePlayerPlugin.item(t.optString("url"), kind).build()));
            player.prepare();
            player.play();
        } catch (Exception e) {
            phoneRingtone();
        }
    }

    private void phoneRingtone() {
        if (player == null || ringtone) return;
        ringtone = true;
        Uri u = RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_ALARM);
        if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        if (u == null) return;
        player.setMediaItem(androidx.media3.common.MediaItem.fromUri(u));
        player.setRepeatMode(Player.REPEAT_MODE_ONE);
        player.prepare();
        player.play();
    }

    private void release() {
        if (player != null) player.release();
        player = null;
    }

    @Override
    public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        release();
        AlarmActivity.closeIfOpen();
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
