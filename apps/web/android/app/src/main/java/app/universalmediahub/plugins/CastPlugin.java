package app.universalmediahub.plugins;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.mediarouter.app.MediaRouteChooserDialog;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.MediaQueueData;
import com.google.android.gms.cast.MediaQueueItem;
import com.google.android.gms.common.images.WebImage;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.CastState;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;

@CapacitorPlugin(name = "Cast")
public class CastPlugin extends Plugin {

    private CastContext castContext;
    private final Handler main = new Handler(Looper.getMainLooper());

    /**
     * Le framework Cast de Google exige le thread principal : appelé depuis le thread des plugins,
     * il lève une exception qui fermait l'app. Tout passe donc par ici, erreurs rattrapées.
     */
    private void onMain(PluginCall call, Runnable r) {
        main.post(() -> {
            try {
                if (castContext == null) castContext = CastContext.getSharedInstance(getContext());
                r.run();
            } catch (Throwable e) {
                call.reject("Cast : " + e.getMessage());
            }
        });
    }

    @Override
    public void load() {
        main.post(() -> {
            try {
                castContext = CastContext.getSharedInstance(getContext());
            } catch (Throwable e) {
                castContext = null;
            }
        });
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        onMain(call, () -> {
            JSObject res = new JSObject();
            res.put("available", castContext != null);
            res.put("state", castContext != null ? castContext.getCastState() : 0);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void state(PluginCall call) {
        onMain(call, () -> {
            JSObject res = new JSObject();
            int state = castContext != null ? castContext.getCastState() : 0;
            res.put("state", state);
            res.put("connected", state == CastState.CONNECTED);
            call.resolve(res);
        });
    }

    /** Choix du Chromecast : sélecteur d'appareils dans l'app, puis attente de la connexion */
    @PluginMethod
    public void pick(PluginCall call) {
        onMain(call, () -> withSession(call, () -> {
            JSObject res = new JSObject();
            res.put("connected", true);
            call.resolve(res);
        }));
    }

    /** Lance « then » une fois connecté ; sans connexion, ouvre d'abord le sélecteur d'appareils */
    private void withSession(PluginCall call, Runnable then) {
        if (castContext == null) {
            call.reject("Chromecast indisponible sur cet appareil (services Google Play absents)");
            return;
        }
        CastSession cur = castContext.getSessionManager().getCurrentCastSession();
        if (cur != null && cur.isConnected()) {
            then.run();
            return;
        }
        final boolean[] done = { false };
        final boolean[] starting = { false };
        final SessionManagerListener<CastSession>[] holder = new SessionManagerListener[1];
        final MediaRouteChooserDialog dialog = new MediaRouteChooserDialog(getActivity());
        Runnable finish = () -> {
            done[0] = true;
            castContext.getSessionManager().removeSessionManagerListener(holder[0], CastSession.class);
        };
        holder[0] = new SessionManagerListener<CastSession>() {
            @Override public void onSessionStarting(CastSession s) { starting[0] = true; }
            @Override public void onSessionStarted(CastSession s, String id) {
                if (done[0]) return;
                finish.run();
                if (dialog.isShowing()) dialog.dismiss();
                // Le récepteur a besoin d'un instant avant d'accepter un média
                main.postDelayed(then, 400);
            }
            @Override public void onSessionResumed(CastSession s, boolean b) { onSessionStarted(s, ""); }
            @Override public void onSessionStartFailed(CastSession s, int err) {
                if (done[0]) return;
                finish.run();
                call.reject("Connexion au Chromecast impossible (" + err + ")");
            }
            @Override public void onSessionEnding(CastSession s) {}
            @Override public void onSessionEnded(CastSession s, int err) {}
            @Override public void onSessionResuming(CastSession s, String id) { starting[0] = true; }
            @Override public void onSessionResumeFailed(CastSession s, int err) { onSessionStartFailed(s, err); }
            @Override public void onSessionSuspended(CastSession s, int reason) {}
        };
        castContext.getSessionManager().addSessionManagerListener(holder[0], CastSession.class);
        dialog.setRouteSelector(castContext.getMergedSelector());
        dialog.setOnDismissListener(d -> main.postDelayed(() -> {
            // Fermé sans choisir d'appareil (ou la connexion ne démarre pas) : on abandonne proprement
            if (!done[0] && !starting[0]) {
                finish.run();
                call.reject("Aucun Chromecast choisi");
            }
        }, 1500));
        dialog.show();
        // Filet de sécurité : la connexion ne répond pas
        main.postDelayed(() -> {
            if (!done[0]) {
                finish.run();
                call.reject("Le Chromecast ne répond pas");
            }
        }, 45000);
    }

    @PluginMethod
    public void cast(PluginCall call) {
        String url = call.getString("url");
        String contentType = call.getString("contentType", "video/mp4");
        String title = call.getString("title", "MediaHub");
        if (url == null || url.isEmpty()) {
            call.reject("url requis");
            return;
        }
        onMain(call, () -> withSession(call, () -> {
            try {
                loadOne(call, url, contentType, title);
            } catch (Throwable e) {
                call.reject("Cast : " + e.getMessage());
            }
        }));
    }

    private void loadOne(PluginCall call, String url, String contentType, String title) {
        CastSession session = castContext.getSessionManager().getCurrentCastSession();
        RemoteMediaClient client = session != null ? session.getRemoteMediaClient() : null;
        if (client == null) {
            call.reject("Pas de session Cast");
            return;
        }
        MediaMetadata metadata = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE);
        metadata.putString(MediaMetadata.KEY_TITLE, title);
        MediaInfo mediaInfo = new MediaInfo.Builder(url)
                .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                .setContentType(contentType)
                .setMetadata(metadata)
                .build();
        client.load(mediaInfo).setResultCallback(result -> {
            if (result.getStatus().isSuccess()) {
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } else {
                call.reject("Cast: " + result.getStatus().getStatusMessage());
            }
        });
    }

    /** File de titres (musique) : le Chromecast les enchaîne seul, avec titre, artiste et pochette */
    @PluginMethod
    public void castQueue(PluginCall call) {
        JSArray items = call.getArray("items", new JSArray());
        int start = call.getInt("start", 0);
        if (items.length() == 0) {
            call.reject("File vide");
            return;
        }
        onMain(call, () -> withSession(call, () -> loadQueue(call, items, start)));
    }

    private void loadQueue(PluginCall call, JSArray items, int start) {
        CastSession session = castContext.getSessionManager().getCurrentCastSession();
        RemoteMediaClient client = session != null ? session.getRemoteMediaClient() : null;
        if (client == null) {
            call.reject("Pas de session Cast");
            return;
        }
        try {
            List<MediaQueueItem> queue = new ArrayList<>();
            for (int i = 0; i < Math.min(items.length(), 60); i++) {
                JSONObject it = items.getJSONObject(i);
                MediaMetadata md = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MUSIC_TRACK);
                md.putString(MediaMetadata.KEY_TITLE, it.optString("title", "MediaHub"));
                if (!it.optString("artist").isEmpty()) md.putString(MediaMetadata.KEY_ARTIST, it.optString("artist"));
                if (!it.optString("album").isEmpty()) md.putString(MediaMetadata.KEY_ALBUM_TITLE, it.optString("album"));
                String img = it.optString("image", "");
                if (img.startsWith("http")) md.addImage(new WebImage(Uri.parse(img)));
                MediaInfo info = new MediaInfo.Builder(it.getString("url"))
                        .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                        .setContentType(it.optString("contentType", "audio/mpeg"))
                        .setMetadata(md)
                        .build();
                queue.add(new MediaQueueItem.Builder(info).setAutoplay(true).setPreloadTime(15).build());
            }
            MediaQueueData data = new MediaQueueData.Builder()
                    .setItems(queue)
                    .setStartIndex(Math.max(0, Math.min(start, queue.size() - 1)))
                    .build();
            client.load(new MediaLoadRequestData.Builder().setQueueData(data).setAutoplay(true).build()).setResultCallback(result -> {
                if (result.getStatus().isSuccess()) {
                    JSObject res = new JSObject();
                    res.put("ok", true);
                    call.resolve(res);
                } else {
                    call.reject("Cast: " + result.getStatus().getStatusMessage());
                }
            });
        } catch (Throwable e) {
            call.reject("Cast: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        onMain(call, () -> {
            CastSession session = castContext != null ? castContext.getSessionManager().getCurrentCastSession() : null;
            if (session != null && session.getRemoteMediaClient() != null) session.getRemoteMediaClient().stop();
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        });
    }
}
