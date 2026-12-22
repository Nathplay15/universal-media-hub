package app.universalmediahub.plugins;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.ResolvingDataSource;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.mp3.Mp3Extractor;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaLibraryService.LibraryParams;
import androidx.media3.session.MediaLibraryService.MediaLibrarySession;
import androidx.media3.session.MediaSession;
import androidx.media3.session.SessionError;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Lecteur de musique, podcasts et livres audio (ExoPlayer) : enchaînement sans blanc, notification, écran
 * verrouillé, voiture. Deux façons de l'utiliser :
 *  - « app » : l'app choisit les titres et donne les suivants à l'avance (MusicPlugin) ;
 *  - « car » : Android Auto lance un dossier de la bibliothèque déposée, sans que l'app soit ouverte.
 * Tout se passe sur le fil principal.
 */
@OptIn(markerClass = UnstableApi.class)
final class MusicEngine {
    interface Events {
        void on(String type, JSObject data);
    }

    static MusicEngine instance;
    /** L'app écoute déjà, mais le lecteur n'est créé qu'à la première musique : le démarrage est plus rapide */
    @Nullable static Events listener;
    private static boolean eqOn = false;
    private static float[] eqGains = new float[0];
    private static float eqPreamp = 0;

    static MusicEngine get(Context ctx) {
        if (instance == null) instance = new MusicEngine(ctx.getApplicationContext());
        return instance;
    }

    final ExoPlayer player;
    final MediaLibrarySession session;
    private final ResolvingDataSource.Factory data;
    private final Context ctx;
    private final EqProcessor eq = new EqProcessor();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<String, Map<String, String>> headers = new ConcurrentHashMap<>();
    /** Volume propre à chaque titre (normalisation), appliqué au moment exact de l'enchaînement */
    private final Map<String, Float> gains = new ConcurrentHashMap<>();
    private Runnable ticker;
    private Runnable fader;
    private int netRetries = 0;
    boolean car = false;
    @Nullable Events events;

    private MusicEngine(Context c) {
        ctx = c;
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(c) {
            @Override
            protected AudioSink buildAudioSink(Context x, boolean floatOut, boolean params) {
                return new DefaultAudioSink.Builder(x).setAudioProcessors(new AudioProcessor[] { eq }).setEnableAudioTrackPlaybackParams(params).build();
            }
        }.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON).setEnableDecoderFallback(true);
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setUserAgent("MediaHub/Android ExoPlayer")
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(20000)
            .setReadTimeoutMs(40000);
        ResolvingDataSource.Factory withHeaders = new ResolvingDataSource.Factory(new DefaultDataSource.Factory(c, http), (spec) -> {
            Map<String, String> h = headers.get(String.valueOf(spec.uri.getAuthority()));
            return h == null ? spec : spec.withAdditionalHeaders(h);
        });
        data = withHeaders;
        DefaultMediaSourceFactory sources = new DefaultMediaSourceFactory(withHeaders, new DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true));
        sources.setLoadErrorHandlingPolicy(new DefaultLoadErrorHandlingPolicy(6));
        player = new ExoPlayer.Builder(c, renderers)
            .setMediaSourceFactory(sources)
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .setSeekBackIncrementMs(15000)
            .setSeekForwardIncrementMs(30000)
            .build();
        player.addListener(new Listener());
        events = listener;
        eq.set(eqOn, eqGains, eqPreamp);
        MediaLibrarySession.Builder sb = new MediaLibrarySession.Builder(c, new Facade(player), new Callback()).setId("mediahub-music");
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (open != null) sb.setSessionActivity(PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        session = sb.build();
    }

    void release() {
        stopTicker();
        stopFade();
        session.release();
        player.release();
        if (instance == this) instance = null;
    }

    /* ------------------------------------------------------- Pilotage par l'app */

    private MediaItem item(JSONObject o) {
        String token = o.optString("token");
        gains.put(token, (float) o.optDouble("gain", 1));
        String url = o.optString("url");
        JSONObject h = o.optJSONObject("headers");
        if (h != null && h.length() > 0) {
            Map<String, String> m = new ConcurrentHashMap<>();
            JSONArray n = h.names();
            for (int i = 0; n != null && i < n.length(); i++) m.put(n.optString(i), h.optString(n.optString(i)));
            headers.put(String.valueOf(Uri.parse(url).getAuthority()), m);
        }
        MediaMetadata.Builder m = new MediaMetadata.Builder().setTitle(o.optString("title")).setArtist(o.optString("artist")).setAlbumTitle(o.optString("album"));
        String art = o.optString("artwork");
        if (art.startsWith("http")) m.setArtworkUri(Uri.parse(art));
        MediaItem.Builder b = new MediaItem.Builder().setMediaId(token).setUri(url).setMediaMetadata(m.build());
        if (o.optBoolean("hls")) b.setMimeType(androidx.media3.common.MimeTypes.APPLICATION_M3U8);
        return b.build();
    }

    void load(JSONObject o, long startMs, boolean play) {
        car = false;
        netRetries = 0;
        gains.clear();
        headers.clear();
        stopFade();
        MediaItem it = item(o);
        // Le son seulement : un film peut être écouté ici pendant que la télé montre l'image
        String lang = o.optString("lang");
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true)
            .setPreferredAudioLanguage(lang.isEmpty() ? null : lang)
            .build());
        player.setRepeatMode(o.optBoolean("loop") ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
        player.setShuffleModeEnabled(false);
        player.setPlayWhenReady(play);
        // Écoute à plusieurs : la position doit être vraie à la milliseconde, même dans un MP3 à débit variable
        if (o.optBoolean("exact")) player.setMediaSource(new DefaultMediaSourceFactory(data, new DefaultExtractorsFactory().setMp3ExtractorFlags(Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING)).createMediaSource(it), Math.max(0, startMs));
        else player.setMediaItem(it, Math.max(0, startMs));
        player.prepare();
    }

    /** Titres à enchaîner après celui en cours */
    void setNext(JSONArray items) {
        if (car || player.getMediaItemCount() == 0) return;
        int cur = player.getCurrentMediaItemIndex();
        List<MediaItem> l = new ArrayList<>();
        for (int i = 0; i < items.length(); i++) if (items.optJSONObject(i) != null) l.add(item(items.optJSONObject(i)));
        // Début de liste inchangé : gardé tel quel, le titre déjà préchargé n'est pas rechargé
        int same = 0;
        while (same < l.size() && cur + 1 + same < player.getMediaItemCount() && l.get(same).mediaId.equals(player.getMediaItemAt(cur + 1 + same).mediaId)) same++;
        if (cur + 1 + same < player.getMediaItemCount()) player.removeMediaItems(cur + 1 + same, player.getMediaItemCount());
        if (same < l.size()) player.addMediaItems(l.subList(same, l.size()));
    }

    /** Passe au titre préparé s'il s'agit bien de lui */
    boolean advance(String token, float volume) {
        int n = player.getCurrentMediaItemIndex() + 1;
        if (car || n >= player.getMediaItemCount() || !player.getMediaItemAt(n).mediaId.equals(token)) return false;
        stopFade();
        gains.put(token, volume);
        player.seekToNextMediaItem();
        return true;
    }

    void play() {
        if (player.getPlaybackState() == Player.STATE_ENDED) player.seekTo(0);
        if (player.getPlaybackState() == Player.STATE_IDLE && player.getMediaItemCount() > 0) player.prepare();
        player.play();
    }

    void stop() {
        stopFade();
        player.stop();
        player.clearMediaItems();
        car = false;
    }

    void volume(float to, long fadeMs) {
        stopFade();
        if (fadeMs <= 0) {
            player.setVolume(to);
            return;
        }
        final float from = player.getVolume();
        final long t0 = android.os.SystemClock.elapsedRealtime();
        fader = new Runnable() {
            @Override
            public void run() {
                float k = Math.min(1f, (android.os.SystemClock.elapsedRealtime() - t0) / (float) fadeMs);
                player.setVolume(from + (to - from) * k);
                if (k < 1f) handler.postDelayed(this, 30);
                else fader = null;
            }
        };
        handler.post(fader);
    }

    private void stopFade() {
        if (fader != null) handler.removeCallbacks(fader);
        fader = null;
    }

    static void equalizer(boolean on, float[] g, float preamp) {
        eqOn = on;
        eqGains = g;
        eqPreamp = preamp;
        if (instance != null) instance.eq.set(on, g, preamp);
    }

    JSObject state() {
        JSObject o = new JSObject();
        o.put("mode", player.getMediaItemCount() == 0 ? "" : car ? "car" : "app");
        o.put("playing", player.getPlayWhenReady() && player.getPlaybackState() != Player.STATE_ENDED);
        o.put("position", player.getCurrentPosition() / 1000.0);
        o.put("index", player.getCurrentMediaItemIndex());
        if (car) {
            JSArray l = new JSArray();
            for (int i = 0; i < player.getMediaItemCount(); i++) {
                JSONObject x = CarLibrary.find(ctx, player.getMediaItemAt(i).mediaId);
                JSObject y = new JSObject();
                for (String k : new String[] { "ref", "title", "artist", "album", "art", "kind" }) if (x != null && x.has(k)) y.put(k, x.optString(k));
                y.put("token", player.getMediaItemAt(i).mediaId);
                l.put(y);
            }
            o.put("items", l);
        }
        return o;
    }

    /* ------------------------------------------------------------ Événements */

    private void emit(String type, @Nullable JSObject data) {
        if (events == null) return;
        JSObject o = data == null ? new JSObject() : data;
        MediaItem m = player.getCurrentMediaItem();
        o.put("type", type);
        o.put("token", m == null ? "" : m.mediaId);
        events.on(type, o);
    }

    private JSObject time() {
        JSObject o = new JSObject();
        long d = player.getDuration();
        o.put("position", player.getCurrentPosition() / 1000.0);
        o.put("duration", d == C.TIME_UNSET ? 0 : d / 1000.0);
        return o;
    }

    private void startTicker() {
        stopTicker();
        ticker = new Runnable() {
            @Override
            public void run() {
                emit("time", time());
                handler.postDelayed(this, 500);
            }
        };
        handler.post(ticker);
    }

    private void stopTicker() {
        if (ticker != null) handler.removeCallbacks(ticker);
        ticker = null;
    }

    private final class Listener implements Player.Listener {
        /** Position du titre quitté : l'app en a besoin pour sa progression */
        private double leftAt = 0;

        @Override
        public void onPositionDiscontinuity(@NonNull Player.PositionInfo from, @NonNull Player.PositionInfo to, int reason) {
            if (from.mediaItemIndex != to.mediaItemIndex) leftAt = from.positionMs / 1000.0;
        }

        @Override
        public void onMediaItemTransition(@Nullable MediaItem it, int reason) {
            if (it == null || reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) return;
            stopFade();
            Float g = gains.get(it.mediaId);
            if (!car) player.setVolume(g == null ? 1f : g);
            JSObject o = time();
            o.put("index", player.getCurrentMediaItemIndex());
            o.put("playing", player.isPlaying());
            o.put("auto", reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO);
            o.put("left", leftAt);
            emit("item", o);
        }

        @Override
        public void onPlaybackStateChanged(int s) {
            if (s == Player.STATE_BUFFERING) emit("waiting", null);
            else if (s == Player.STATE_READY) {
                netRetries = 0;
                emit("ready", time());
            } else if (s == Player.STATE_ENDED) emit("ended", time());
        }

        @Override
        public void onPlayWhenReadyChanged(boolean on, int reason) {
            emit(on ? "play" : "pause", null);
        }

        @Override
        public void onIsPlayingChanged(boolean on) {
            if (on) {
                emit("playing", time());
                startTicker();
            } else {
                stopTicker();
                // Son suspendu par Android (appel, GPS…) : l'app doit figer sa position
                JSObject o = time();
                o.put("playing", false);
                emit("time", o);
            }
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException e) {
            int c = e.errorCode;
            boolean net = c == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED || c == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT || c == PlaybackException.ERROR_CODE_IO_UNSPECIFIED || c == PlaybackException.ERROR_CODE_TIMEOUT;
            if (net && netRetries < 4) {
                netRetries++;
                emit("waiting", null);
                handler.postDelayed(() -> {
                    if (player.getMediaItemCount() > 0) player.prepare(); // reprend au même endroit
                }, 1500L * netRetries);
                return;
            }
            if (car && player.hasNextMediaItem()) {
                // En voiture, personne ne peut corriger : on passe au titre suivant
                player.seekToNextMediaItem();
                player.prepare();
                return;
            }
            JSObject o = new JSObject();
            o.put("code", c);
            o.put("message", e.getErrorCodeName());
            emit("error", o);
        }
    }

    /** Ce que voient la notification, la montre et la voiture : « précédent » et « suivant » passent par l'app */
    private final class Facade extends ForwardingPlayer {
        private final Map<Player.Listener, Player.Listener> proxies = new IdentityHashMap<>();

        Facade(Player p) {
            super(p);
        }

        private boolean app() {
            return !car && events != null && getMediaItemCount() > 0;
        }

        @NonNull
        @Override
        public Commands getAvailableCommands() {
            Commands c = super.getAvailableCommands();
            if (!app()) return c;
            return c.buildUpon().addAll(COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM).build();
        }

        @Override
        public boolean isCommandAvailable(int command) {
            return getAvailableCommands().contains(command);
        }

        // La session apprend les commandes possibles par ses écouteurs : on leur donne la même liste que ci-dessus
        @Override
        public void addListener(@NonNull Player.Listener l) {
            Player.Listener p = (Player.Listener) Proxy.newProxyInstance(Player.Listener.class.getClassLoader(), new Class<?>[] { Player.Listener.class }, (self, m, args) -> {
                if (m.getDeclaringClass() == Object.class) {
                    if ("equals".equals(m.getName())) return self == args[0];
                    if ("hashCode".equals(m.getName())) return System.identityHashCode(self);
                    return "MusicEngine.Listener";
                }
                if ("onAvailableCommandsChanged".equals(m.getName())) args = new Object[] { getAvailableCommands() };
                try {
                    return m.invoke(l, args);
                } catch (InvocationTargetException e) {
                    throw e.getCause() == null ? e : e.getCause();
                }
            });
            proxies.put(l, p);
            super.addListener(p);
        }

        @Override
        public void removeListener(@NonNull Player.Listener l) {
            Player.Listener p = proxies.remove(l);
            super.removeListener(p == null ? l : p);
        }

        @Override
        public void seekToNext() {
            seekToNextMediaItem();
        }

        @Override
        public void seekToNextMediaItem() {
            if (super.hasNextMediaItem()) super.seekToNextMediaItem();
            else if (app()) emit("next", null);
        }

        @Override
        public void seekToPrevious() {
            if (app()) emit("prev", null);
            else super.seekToPrevious();
        }

        @Override
        public void seekToPreviousMediaItem() {
            if (app()) emit("prev", null);
            else super.seekToPreviousMediaItem();
        }

        @Override
        public void play() {
            MusicEngine.this.play();
        }
    }

    /* ---------------------------------------------------------------- Voiture */

    private final class Callback implements MediaLibrarySession.Callback {
        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetLibraryRoot(@NonNull MediaLibrarySession s, @NonNull MediaSession.ControllerInfo b, @Nullable LibraryParams p) {
            MediaItem root = new MediaItem.Builder().setMediaId(CarLibrary.ROOT)
                .setMediaMetadata(new MediaMetadata.Builder().setTitle("MediaHub").setIsBrowsable(true).setIsPlayable(false).setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED).build()).build();
            return Futures.immediateFuture(LibraryResult.ofItem(root, p));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetChildren(@NonNull MediaLibrarySession s, @NonNull MediaSession.ControllerInfo b, @NonNull String parent, int page, int size, @Nullable LibraryParams p) {
            return Futures.immediateFuture(LibraryResult.ofItemList(page(CarLibrary.children(ctx, parent), page, size), p));
        }

        private ImmutableList<MediaItem> page(List<MediaItem> all, int page, int size) {
            long from = (long) page * size;
            if (from >= all.size()) return ImmutableList.of();
            return ImmutableList.copyOf(all.subList((int) from, (int) Math.min(all.size(), from + size)));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetItem(@NonNull MediaLibrarySession s, @NonNull MediaSession.ControllerInfo b, @NonNull String id) {
            JSONObject o = CarLibrary.find(ctx, id);
            return Futures.immediateFuture(o == null ? LibraryResult.ofError(SessionError.ERROR_BAD_VALUE) : LibraryResult.ofItem(CarLibrary.browse(ctx, o), null));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<Void>> onSearch(@NonNull MediaLibrarySession s, @NonNull MediaSession.ControllerInfo b, @NonNull String q, @Nullable LibraryParams p) {
            s.notifySearchResultChanged(b, q, CarLibrary.search(ctx, q).length(), p);
            return Futures.immediateFuture(LibraryResult.ofVoid());
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetSearchResult(@NonNull MediaLibrarySession s, @NonNull MediaSession.ControllerInfo b, @NonNull String q, int page, int size, @Nullable LibraryParams p) {
            JSONArray a = CarLibrary.search(ctx, q);
            List<MediaItem> l = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) l.add(CarLibrary.browse(ctx, a.optJSONObject(i)));
            return Futures.immediateFuture(LibraryResult.ofItemList(page(l, page, size), p));
        }

        /** Un titre choisi en voiture lance tout son dossier à partir de lui ; une demande vocale, ce qui correspond */
        @NonNull
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onSetMediaItems(@NonNull MediaSession s, @NonNull MediaSession.ControllerInfo b, @NonNull List<MediaItem> items, int index, long pos) {
            JSONArray list = new JSONArray();
            String wanted = "";
            if (!items.isEmpty()) {
                MediaItem first = items.get(index >= 0 && index < items.size() ? index : 0);
                String q = first.requestMetadata.searchQuery;
                wanted = first.mediaId;
                if (q != null && !q.trim().isEmpty()) list = CarLibrary.search(ctx, q);
                else if (q != null || wanted.isEmpty()) list = firstFolder();
                else list = CarLibrary.raw(ctx, CarLibrary.folderOf(wanted));
            }
            List<MediaItem> out = new ArrayList<>();
            int start = 0;
            for (int i = 0; i < list.length(); i++) {
                JSONObject o = list.optJSONObject(i);
                if (o == null || o.optString("url").isEmpty()) continue;
                if (o.optString("id").equals(wanted)) start = out.size();
                out.add(CarLibrary.playable(o));
            }
            if (out.isEmpty()) return Futures.immediateFailedFuture(new UnsupportedOperationException());
            car = true;
            headers.clear();
            stopFade();
            player.setVolume(1f);
            player.setPlaybackSpeed(1f);
            handler.post(() -> emit("car", null)); // une fois la file en place
            return Futures.immediateFuture(new MediaSession.MediaItemsWithStartPosition(out, start, C.TIME_UNSET));
        }

        /** « Mets de la musique » sans rien préciser : le premier dossier qui contient des titres */
        private JSONArray firstFolder() {
            JSONArray root = CarLibrary.raw(ctx, CarLibrary.ROOT);
            for (int i = 0; i < root.length(); i++) {
                JSONArray a = CarLibrary.raw(ctx, root.optJSONObject(i).optString("id"));
                if (a.length() == 0) continue;
                if (!a.optJSONObject(0).optBoolean("folder")) return a;
                JSONArray sub = CarLibrary.raw(ctx, a.optJSONObject(0).optString("id"));
                if (sub.length() > 0) return sub;
            }
            return new JSONArray();
        }
    }
}
