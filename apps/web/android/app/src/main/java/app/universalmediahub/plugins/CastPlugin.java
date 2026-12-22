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
import com.google.android.gms.cast.MediaError;
import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.MediaQueueData;
import com.google.android.gms.cast.MediaQueueItem;
import com.google.android.gms.cast.MediaSeekOptions;
import com.google.android.gms.cast.MediaStatus;
import com.google.android.gms.cast.MediaTrack;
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
                castContext.getSessionManager().addSessionManagerListener(follow, CastSession.class);
                CastSession s = castContext.getSessionManager().getCurrentCastSession();
                if (s != null && s.isConnected()) attach(s);
            } catch (Throwable e) {
                castContext = null;
            }
        });
    }

    /* ----------------------------------------------- État raconté à l'interface */

    private RemoteMediaClient followed;
    private boolean played = false;
    private double lastPosition = 0;
    private double lastDuration = 0;

    /** Suit la session en cours : connexion, reprise après un redémarrage de l'app, déconnexion */
    private final SessionManagerListener<CastSession> follow = new SessionManagerListener<CastSession>() {
        @Override public void onSessionStarting(CastSession s) {}
        @Override public void onSessionStarted(CastSession s, String id) { attach(s); }
        @Override public void onSessionResumed(CastSession s, boolean b) { attach(s); }
        @Override public void onSessionStartFailed(CastSession s, int err) {}
        @Override public void onSessionEnding(CastSession s) {}
        @Override public void onSessionEnded(CastSession s, int err) {
            detach();
            JSObject o = new JSObject();
            o.put("state", "disconnected");
            o.put("position", lastPosition);
            o.put("duration", lastDuration);
            notifyListeners("status", o);
        }
        @Override public void onSessionResuming(CastSession s, String id) {}
        @Override public void onSessionResumeFailed(CastSession s, int err) {}
        @Override public void onSessionSuspended(CastSession s, int reason) {}
    };

    private final RemoteMediaClient.Callback changes = new RemoteMediaClient.Callback() {
        @Override public void onStatusUpdated() { emit(); }
        @Override public void onMetadataUpdated() { emit(); }
    };
    private final RemoteMediaClient.ProgressListener progress = (at, total) -> emit();

    private void attach(CastSession s) {
        RemoteMediaClient c = s.getRemoteMediaClient();
        if (c == null || c == followed) return;
        detach();
        followed = c;
        c.registerCallback(changes);
        c.addProgressListener(progress, 1000);
        // Reprise de session : on demande au Chromecast ce qu'il est en train de lire
        c.requestStatus();
    }

    private void detach() {
        if (followed == null) return;
        try {
            followed.unregisterCallback(changes);
            followed.removeProgressListener(progress);
        } catch (Throwable ignored) {}
        followed = null;
    }

    private void emit() {
        RemoteMediaClient c = followed;
        if (c == null || castContext == null) return;
        try {
            CastSession s = castContext.getSessionManager().getCurrentCastSession();
            MediaStatus st = c.getMediaStatus();
            int ps = c.getPlayerState();
            int idle = c.getIdleReason();
            boolean active = ps == MediaStatus.PLAYER_STATE_PLAYING || ps == MediaStatus.PLAYER_STATE_PAUSED || ps == MediaStatus.PLAYER_STATE_BUFFERING || ps == MediaStatus.PLAYER_STATE_LOADING;
            if (active) {
                if (c.getApproximateStreamPosition() > 0) lastPosition = c.getApproximateStreamPosition() / 1000.0;
                if (c.getStreamDuration() > 0) lastDuration = c.getStreamDuration() / 1000.0;
                if (ps == MediaStatus.PLAYER_STATE_PLAYING) played = true;
            }
            String state = ps == MediaStatus.PLAYER_STATE_PLAYING ? "playing" : ps == MediaStatus.PLAYER_STATE_PAUSED ? "paused" : active ? "buffering"
                    : idle == MediaStatus.IDLE_REASON_ERROR ? "error" : idle == MediaStatus.IDLE_REASON_FINISHED && played ? "ended" : "idle";
            JSObject o = new JSObject();
            o.put("state", state);
            o.put("position", lastPosition);
            o.put("duration", lastDuration);
            o.put("live", c.isLiveStream());
            if (s != null) {
                o.put("volume", s.getVolume());
                if (s.getCastDevice() != null) o.put("device", s.getCastDevice().getFriendlyName());
            }
            MediaInfo info = c.getMediaInfo();
            if (info != null) {
                MediaMetadata md = info.getMetadata();
                o.put("url", info.getContentId());
                if (md != null) {
                    o.put("title", md.getString(MediaMetadata.KEY_TITLE));
                    String sub = md.getString(MediaMetadata.KEY_SUBTITLE);
                    o.put("subtitle", sub != null ? sub : md.getString(MediaMetadata.KEY_ARTIST));
                    if (md.hasImages()) o.put("image", md.getImages().get(0).getUrl().toString());
                }
            }
            o.put("queue", st != null ? st.getQueueItemCount() : 0);
            notifyListeners("status", o);
        } catch (Throwable ignored) {}
    }

    /** action : play, pause, seek (secondes), volume (0 à 1), next, prev, status, disconnect */
    @PluginMethod
    public void control(PluginCall call) {
        String action = call.getString("action", "");
        double value = call.getData().optDouble("value", 0);
        onMain(call, () -> {
            CastSession s = castContext != null ? castContext.getSessionManager().getCurrentCastSession() : null;
            RemoteMediaClient c = s != null ? s.getRemoteMediaClient() : null;
            if (c == null) {
                call.reject("Pas de session Cast");
                return;
            }
            switch (action) {
                case "play": c.play(); break;
                case "pause": c.pause(); break;
                case "next": c.queueNext(null); break;
                case "prev": c.queuePrev(null); break;
                case "seek": c.seek(new MediaSeekOptions.Builder().setPosition(Math.round(value * 1000)).build()); break;
                case "volume":
                    try {
                        s.setVolume(Math.max(0, Math.min(1, value)));
                    } catch (java.io.IOException e) {
                        call.reject("Cast : " + e.getMessage());
                        return;
                    }
                    break;
                case "status": c.requestStatus(); emit(); break;
                case "disconnect": castContext.getSessionManager().endCurrentSession(true); break;
                default: break;
            }
            call.resolve();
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
        if (getActivity() == null || getActivity().isFinishing()) {
            call.reject("Aucun Chromecast choisi");
            return;
        }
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

    /**
     * url, contentType, title, subtitle, image ; live (chaîne en direct), start (secondes) ;
     * tracks : sous-titres [{ url, name, language }] et track (rang de celui à afficher, -1 = aucun)
     */
    @PluginMethod
    public void cast(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("url requis");
            return;
        }
        onMain(call, () -> withSession(call, () -> {
            try {
                loadOne(call, url);
            } catch (Throwable e) {
                call.reject("Cast : " + e.getMessage());
            }
        }));
    }

    private void loadOne(PluginCall call, String url) throws Exception {
        CastSession session = castContext.getSessionManager().getCurrentCastSession();
        RemoteMediaClient client = session != null ? session.getRemoteMediaClient() : null;
        if (client == null) {
            call.reject("Pas de session Cast");
            return;
        }
        attach(session);
        String contentType = call.getString("contentType", "video/mp4");
        String subtitle = call.getString("subtitle", "");
        String image = call.getString("image", "");
        boolean live = Boolean.TRUE.equals(call.getBoolean("live", false));
        boolean photo = contentType.startsWith("image/");
        double start = call.getData().optDouble("start", 0);
        MediaMetadata metadata = new MediaMetadata(photo ? MediaMetadata.MEDIA_TYPE_PHOTO : contentType.startsWith("audio/") ? MediaMetadata.MEDIA_TYPE_MUSIC_TRACK : MediaMetadata.MEDIA_TYPE_MOVIE);
        metadata.putString(MediaMetadata.KEY_TITLE, call.getString("title", "MediaHub"));
        if (!subtitle.isEmpty()) metadata.putString(contentType.startsWith("audio/") || photo ? MediaMetadata.KEY_ARTIST : MediaMetadata.KEY_SUBTITLE, subtitle);
        if (image.startsWith("http")) metadata.addImage(new WebImage(Uri.parse(image)));
        MediaInfo.Builder info = new MediaInfo.Builder(url)
                .setStreamType(photo ? MediaInfo.STREAM_TYPE_NONE : live ? MediaInfo.STREAM_TYPE_LIVE : MediaInfo.STREAM_TYPE_BUFFERED)
                .setContentType(contentType)
                .setMetadata(metadata);
        JSArray tracks = call.getArray("tracks", new JSArray());
        int wanted = call.getInt("track", -1);
        List<MediaTrack> list = new ArrayList<>();
        for (int i = 0; i < tracks.length(); i++) {
            JSONObject t = tracks.getJSONObject(i);
            MediaTrack.Builder b = new MediaTrack.Builder(i + 1, MediaTrack.TYPE_TEXT)
                    .setSubtype(MediaTrack.SUBTYPE_SUBTITLES)
                    .setContentId(t.getString("url"))
                    .setContentType("text/vtt")
                    .setName(t.optString("name", "Sous-titres"));
            // Exigée par Google pour des sous-titres
            String lang = t.optString("language", "");
            b.setLanguage(lang.isEmpty() ? "und" : lang);
            list.add(b.build());
        }
        if (!list.isEmpty()) info.setMediaTracks(list);
        played = false;
        lastPosition = start;
        lastDuration = 0;
        MediaLoadRequestData.Builder req = new MediaLoadRequestData.Builder().setMediaInfo(info.build()).setAutoplay(true);
        if (!live && !photo && start > 0) req.setCurrentTime(Math.round(start * 1000));
        if (wanted >= 0 && wanted < list.size()) req.setActiveTrackIds(new long[]{wanted + 1});
        client.load(req.build()).setResultCallback(result -> {
            if (result.getStatus().isSuccess()) {
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } else {
                MediaError err = result.getMediaError();
                String why = err != null && err.getDetailedErrorCode() != null ? "code " + err.getDetailedErrorCode() : result.getStatus().getStatusMessage();
                call.reject("CAST_LOAD " + (why != null ? why : "code " + result.getStatus().getStatusCode()));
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
        attach(session);
        played = false;
        lastPosition = lastDuration = 0;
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
