package app.universalmediahub.plugins;

import android.content.Intent;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.MediaLibraryService;
import androidx.media3.session.MediaSession;

/** Garde la musique en vie écran éteint et répond à Android Auto, même app fermée (voir MusicEngine) */
@OptIn(markerClass = UnstableApi.class)
public class MusicService extends MediaLibraryService {
    @Override
    public void onCreate() {
        super.onCreate();
        // Numéro différent de celui du lecteur vidéo : les deux notifications ne se remplacent pas
        setMediaNotificationProvider(new DefaultMediaNotificationProvider.Builder(this).setNotificationId(1002).build());
        addSession(MusicEngine.get(this).session);
    }

    @Nullable
    @Override
    public MediaLibrarySession onGetSession(@NonNull MediaSession.ControllerInfo info) {
        return MusicEngine.get(this).session;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        MusicEngine e = MusicEngine.instance;
        // App balayée : la musique lancée par l'app s'arrête, celle lancée en voiture continue
        if (e != null && e.car && e.player.isPlaying()) return;
        if (e != null) e.stop();
        stopSelf();
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        MusicEngine e = MusicEngine.instance;
        // L'app encore ouverte se sert du lecteur : il reste prêt
        if (e != null && e.events == null) e.release();
    }
}
