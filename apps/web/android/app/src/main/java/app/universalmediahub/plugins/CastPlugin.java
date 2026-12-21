package app.universalmediahub.plugins;

import android.net.Uri;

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
import com.google.android.gms.cast.framework.media.RemoteMediaClient;

@CapacitorPlugin(name = "Cast")
public class CastPlugin extends Plugin {

    private CastContext castContext;

    @Override
    public void load() {
        try {
            castContext = CastContext.getSharedInstance(getContext());
        } catch (Exception e) {
            castContext = null;
        }
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject res = new JSObject();
        res.put("available", castContext != null);
        res.put("state", castContext != null ? castContext.getCastState() : 0);
        call.resolve(res);
    }

    @PluginMethod
    public void state(PluginCall call) {
        JSObject res = new JSObject();
        int state = castContext != null ? castContext.getCastState() : 0;
        res.put("state", state);
        res.put("connected", state == CastState.CONNECTED);
        call.resolve(res);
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
        if (castContext == null) {
            call.reject("Cast non initialisé");
            return;
        }
        if (castContext.getCastState() != CastState.CONNECTED) {
            call.reject("Aucun Chromecast connecté — connecte-toi d'abord via le menu Cast du système Android");
            return;
        }
        CastSession session = castContext.getSessionManager().getCurrentCastSession();
        if (session == null) {
            call.reject("Pas de session Cast");
            return;
        }
        RemoteMediaClient client = session.getRemoteMediaClient();
        if (client == null) {
            call.reject("RemoteMediaClient indisponible");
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

    /** Session Cast active, ou null après avoir rejeté l'appel avec un message clair */
    private RemoteMediaClient client(PluginCall call) {
        if (castContext == null) {
            call.reject("Cast non initialisé");
            return null;
        }
        if (castContext.getCastState() != CastState.CONNECTED) {
            call.reject("Aucun Chromecast connecté — connecte-toi d'abord via le menu Cast du système Android");
            return null;
        }
        CastSession session = castContext.getSessionManager().getCurrentCastSession();
        RemoteMediaClient c = session != null ? session.getRemoteMediaClient() : null;
        if (c == null) call.reject("Pas de session Cast");
        return c;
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
        RemoteMediaClient client = client(call);
        if (client == null) return;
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
        } catch (Exception e) {
            call.reject("Cast: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (castContext != null) {
            CastSession session = castContext.getSessionManager().getCurrentCastSession();
            if (session != null && session.getRemoteMediaClient() != null) {
                session.getRemoteMediaClient().stop();
            }
        }
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }
}
