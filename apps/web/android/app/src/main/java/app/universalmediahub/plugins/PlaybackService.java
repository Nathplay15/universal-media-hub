package app.universalmediahub.plugins;

import android.content.Intent;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/**
 * Service de lecture du lecteur natif : notification média (lecture, pause, avance), contrôles sur
 * l'écran de verrouillage et lecture qui continue quand l'app passe en arrière-plan.
 * La session est créée par NativePlayerPlugin ; le service ne fait que l'héberger.
 */
@OptIn(markerClass = UnstableApi.class)
public class PlaybackService extends MediaSessionService {
    static MediaSession session;

    @Override
    public void onCreate() {
        super.onCreate();
        if (session != null) addSession(session);
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        // App balayée depuis les récents : tout s'arrête
        if (session != null) session.getPlayer().pause();
        stopSelf();
    }
}
