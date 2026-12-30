package app.universalmediahub.plugins;

import android.app.ActivityManager;
import android.media.AudioManager;
import android.os.SystemClock;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.SeekParameters;
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import java.util.Locale;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.UiModeManager;
import android.content.Intent;
import android.util.Rational;
import androidx.media3.common.MediaMetadata;
import androidx.media3.session.MediaSession;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.media.audiofx.DynamicsProcessing;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.PixelCopy;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Metadata;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.extractor.metadata.icy.IcyInfo;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.audio.AudioCapabilities;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.common.util.Clock;
import androidx.media3.datasource.DataSourceBitmapLoader;
import androidx.media3.common.Effect;
import androidx.media3.effect.Brightness;
import androidx.media3.effect.Contrast;
import androidx.media3.effect.HslAdjustment;
import androidx.media3.effect.Presentation;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultAssetLoaderFactory;
import androidx.media3.transformer.DefaultDecoderFactory;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.EditedMediaItemSequence;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.Transformer;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.CaptionStyleCompat;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.SubtitleView;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * Lecteur natif ExoPlayer (Media3) + décodeurs audio FFmpeg de Jellyfin (EAC3, DTS, TrueHD…).
 *
 * La vidéo est affichée DERRIÈRE la WebView, rendue transparente : toute l'interface du lecteur
 * (gestes, menus, saut d'intro, épisode suivant…) reste celle de l'app web, qui pilote ExoPlayer
 * par ce plugin. Les événements remontent sous le nom « event » avec un champ « type ».
 */
@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "NativePlayer")
public class NativePlayerPlugin extends Plugin {

    private ExoPlayer player;
    private PlayerView view;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable ticker;
    /** Sélections demandées avant que les pistes soient connues (-2 = rien à faire, -1 = désactivé) */
    private int pendingAudio = -2;
    private int pendingText = -2;
    private boolean matchFrameRate = false;
    private boolean frameRateDone = false;
    /** Plein écran natif : le plein écran web (requestFullscreen) poserait un calque noir opaque sur la vidéo */
    private boolean fullscreen = false;
    private int videoW = 0;
    private int videoH = 0;
    private MediaSession session;
    /** Lecture qui continue quand l'app passe en arrière-plan (sinon pause) */
    private boolean background = false;
    /** Mode nuit (compression des écarts de volume) et voix plus claires */
    private boolean nightMode = false;
    private boolean dialogBoost = false;
    private DynamicsProcessing fx;
    /** Image dans l'image automatique en quittant l'app pendant la lecture */
    private boolean autoPip = true;
    private boolean inPip = false;
    /** Reprises automatiques après une erreur réseau (transcodage trop lent, Wi-Fi qui décroche) */
    private int netRetries = 0;
    /** Au moins une image ou un son est sorti depuis le chargement */
    private boolean started = false;
    /** Heure du dernier démarrage réussi : le compte des reprises repart de zéro si la lecture a tenu un moment */
    private long readyAt = 0;
    /** Change à chaque chargement : une reprise prévue pour la vidéo précédente est abandonnée */
    private int loadRound = 0;
    /** Chaîne en direct : reconnexion automatique, jamais de « fin » */
    private boolean live = false;
    /** Chaîne lue avec du retard (pause ou retour en arrière) : on reste où l'on est */
    private boolean shifted = false;
    /** Son toujours décodé par l'appareil (téléphones, ou TV si l'envoi Dolby / DTS direct est coupé) */
    private boolean pcmOnly = true;
    public static NativePlayerPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", true);
        r.put("tv", isTv());
        call.resolve(r);
    }

    /** Formats décodés par la puce, HDR et définitions de l'écran, sorties Dolby/DTS */
    @PluginMethod
    public void abilities(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
            JSObject r = Abilities.read(getActivity());
            AudioCapabilities c = AudioCapabilities.getCapabilities(getContext(), AudioAttributes.DEFAULT, null);
            com.getcapacitor.JSArray out = new com.getcapacitor.JSArray();
            if (c.supportsEncoding(C.ENCODING_AC3)) out.put("Dolby Digital");
            if (c.supportsEncoding(C.ENCODING_E_AC3)) out.put("Dolby Digital+");
            if (c.supportsEncoding(C.ENCODING_E_AC3_JOC)) out.put("Dolby Atmos");
            if (c.supportsEncoding(C.ENCODING_DOLBY_TRUEHD)) out.put("TrueHD");
            if (c.supportsEncoding(C.ENCODING_DTS)) out.put("DTS");
            if (c.supportsEncoding(C.ENCODING_DTS_HD)) out.put("DTS-HD");
            r.put("sound", out);
            r.put("channels", c.getMaxChannelCount());
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    @PluginMethod
    public void load(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Adresse du flux manquante");
            return;
        }
        // getLong de Capacitor renvoie la valeur par défaut pour un entier JSON (toujours le cas ici)
        long startMs = Math.round(call.getData().optDouble("startMs", 0));
        String kind = call.getString("kind", "direct");
        JSObject headers = call.getObject("headers", new JSObject());
        pendingAudio = call.getInt("audioOrdinal", -2);
        pendingText = call.getInt("textOrdinal", -2);
        matchFrameRate = Boolean.TRUE.equals(call.getBoolean("matchFrameRate", true));
        frameRateDone = false;
        background = Boolean.TRUE.equals(call.getBoolean("background", false));
        autoPip = Boolean.TRUE.equals(call.getBoolean("pip", true));
        String title = call.getString("title", "");
        String subtitle = call.getString("subtitle", "");
        String artwork = call.getString("artwork", null);
        // Radio : son seul, sans surface vidéo ni WebView transparente, et la lecture continue écran éteint
        final boolean audioOnly = Boolean.TRUE.equals(call.getBoolean("audioOnly", false));
        if (audioOnly) background = true;
        final boolean isLive = Boolean.TRUE.equals(call.getBoolean("live", false));
        // Chaîne mise en pause : on repart du début de ce qui a été enregistré
        final boolean fromStart = Boolean.TRUE.equals(call.getBoolean("fromStart", false));
        final JSObject wanted = call.getObject("picture", new JSObject());
        final boolean pcm = !isTv() || !Boolean.TRUE.equals(call.getBoolean("passthrough", true));

        getActivity().runOnUiThread(() -> {
            try {
                picture = picture(wanted);
                // Sans réglage, l'image ne passe pas par le processeur graphique : aucun coût
                if (player != null && (pcm != pcmOnly || tuned == plain())) {
                    int a = pendingAudio;
                    int t = pendingText;
                    releaseAll();
                    pendingAudio = a;
                    pendingText = t;
                }
                pcmOnly = pcm;
                live = isLive;
                shifted = isLive && Boolean.TRUE.equals(call.getBoolean("shift", false));
                ensurePlayer();
                if (!fromStart) view.setKeepContentOnPlayerReset(false);
                if (audioOnly) {
                    view.setVisibility(View.GONE);
                    view.setKeepScreenOn(false);
                    getBridge().getWebView().setBackgroundColor(Color.parseColor("#0b0b0f"));
                } else {
                    view.setVisibility(View.VISIBLE);
                    view.setKeepScreenOn(true);
                    getBridge().getWebView().setBackgroundColor(Color.TRANSPARENT);
                }
                MediaSource.Factory factory = sources(getContext(), url, kind, headers, isLive);
                // Plusieurs langues sur une chaîne : celle du téléphone d'abord (jamais imposé aux films, qui ont leur propre choix)
                player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
                        .setPreferredAudioLanguage(isLive ? Locale.getDefault().getLanguage() : null)
                        .build());
                // Reprise : l'image clé la plus proche, bien plus rapide que de tout décoder jusqu'à la seconde exacte
                player.setSeekParameters(new SeekParameters(4_000_000, 1_000_000));
                netRetries = 0;
                readyAt = 0;
                started = false;
                loadRound++;
                MediaItem.Builder b = item(url, kind);
                MediaMetadata.Builder meta = new MediaMetadata.Builder().setTitle(title).setArtist(subtitle).setDisplayTitle(title);
                if (artwork != null && artwork.startsWith("http")) meta.setArtworkUri(Uri.parse(artwork));
                b.setMediaMetadata(meta.build());
                MediaSource source = factory.createMediaSource(b.build());
                // Chaîne : au présent, pas au début de ce que le serveur garde en mémoire
                if (isLive && !fromStart) player.setMediaSource(source);
                else player.setMediaSource(source, Math.max(0, startMs));
                player.prepare();
                player.setPlayWhenReady(true);
                startSession();
                call.resolve();
            } catch (Exception e) {
                call.reject("ExoPlayer : " + e.getMessage());
            }
        });
    }

    /** Lecture d'un flux tel que l'app le décrit : en-têtes, HLS ou fichier, réglages de la télévision */
    static MediaSource.Factory sources(Context ctx, String url, String kind, JSObject headers, boolean isLive) {
        Map<String, String> props = new HashMap<>();
        String agent = "MediaHub/Android ExoPlayer";
        Iterator<String> keys = headers.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            // Certains fournisseurs TV n'acceptent que l'application qu'ils ont prévue
            if ("user-agent".equalsIgnoreCase(k)) agent = headers.optString(k);
            else props.put(k, headers.optString(k));
        }
        OkHttpDataSource.Factory http = new OkHttpDataSource.Factory(SafeHttp.media(okhttp3.HttpUrl.parse(url)))
                .setUserAgent(agent)
                .setDefaultRequestProperties(props);
        DefaultDataSource.Factory data = new DefaultDataSource.Factory(ctx, http);
        // Un transcodage lent fait attendre les segments : on insiste plus longtemps avant d'abandonner
        DefaultLoadErrorHandlingPolicy patient = new DefaultLoadErrorHandlingPolicy(8);
        // Télévision : images de départ sans IDR (diffusion entrelacée) et pistes DTS des fichiers M2TS
        int ts = DefaultTsPayloadReaderFactory.FLAG_ENABLE_HDMV_DTS_AUDIO_STREAMS | (isLive ? DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES : 0);
        if ("hls".equals(kind)) {
            // En direct, on ouvre un premier morceau avant de décider des pistes : beaucoup de chaînes
            // n'annoncent que l'image dans leur liste, et le son était alors ignoré
            return new HlsMediaSource.Factory(data)
                    .setExtractorFactory(isLive ? new LiveHlsExtractors(ts) : new DefaultHlsExtractorFactory(ts, true))
                    .setAllowChunklessPreparation(!isLive)
                    .setLoadErrorHandlingPolicy(patient);
        }
        return new DefaultMediaSourceFactory(data, new DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true).setTsExtractorFlags(ts))
                .setLoadErrorHandlingPolicy(patient);
    }

    static MediaItem.Builder item(String url, String kind) {
        MediaItem.Builder b = new MediaItem.Builder().setUri(Uri.parse(url));
        if ("hls".equals(kind)) b.setMimeType(MimeTypes.APPLICATION_M3U8);
        return b;
    }

    @PluginMethod
    public void play(PluginCall call) {
        ui(call, () -> {
            if (player.getPlaybackState() == Player.STATE_ENDED) player.seekTo(0);
            player.play();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        ui(call, () -> player.pause());
    }

    /** Coupe la connexion en gardant la dernière image à l'écran (pause d'une chaîne en direct) */
    @PluginMethod
    public void hold(PluginCall call) {
        ui(call, () -> {
            loadRound++;
            view.setKeepContentOnPlayerReset(true);
            player.setPlayWhenReady(false);
            player.stop();
        });
    }

    /** Agrandit l'image (1 = normale) pour faire disparaître les bandes noires */
    @PluginMethod
    public void setZoom(PluginCall call) {
        float zoom = Math.max(1f, Math.min(3f, call.getFloat("zoom", 1f)));
        ui(call, () -> {
            View content = view.findViewById(androidx.media3.ui.R.id.exo_content_frame);
            if (content == null) return;
            content.setScaleX(zoom);
            content.setScaleY(zoom);
        });
    }

    /** Bandes noires dessinées dans l'image elle-même : part de la hauteur et de la largeur vraiment utile */
    @PluginMethod
    public void measureBars(PluginCall call) {
        shot(call, 320, bmp -> {
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            int[] px = new int[w * h];
            bmp.getPixels(px, 0, w, 0, 0, w, h);
            int top = 0;
            while (top < h / 3 && dark(px, top * w, 1, w)) top++;
            int bottom = 0;
            while (bottom < h / 3 && dark(px, (h - 1 - bottom) * w, 1, w)) bottom++;
            int left = 0;
            while (left < w / 3 && dark(px, left, w, h)) left++;
            int right = 0;
            while (right < w / 3 && dark(px, w - 1 - right, w, h)) right++;
            JSObject o = new JSObject();
            // Une scène entièrement noire ne dit rien
            boolean sure = top < h / 3 && bottom < h / 3 && left < w / 3 && right < w / 3;
            o.put("sure", sure);
            // Vraies bandes : symétriques. On garde la plus petite des deux par prudence.
            o.put("vertical", 1 - 2.0 * Math.min(top, bottom) / h);
            o.put("horizontal", 1 - 2.0 * Math.min(left, right) / w);
            call.resolve(o);
        });
    }

    private static boolean dark(int[] px, int from, int step, int count) {
        int bad = 0;
        for (int i = 0; i < count; i++) {
            int c = px[from + i * step];
            if (((c >> 16) & 0xff) + ((c >> 8) & 0xff) + (c & 0xff) > 90) bad++;
        }
        return bad <= count / 50;
    }

    private interface Shot {
        void done(Bitmap b) throws Exception;
    }

    /** Copie l'image affichée par la vidéo (sans l'interface ni les sous-titres) */
    private void shot(PluginCall call, int maxWidth, Shot then) {
        getActivity().runOnUiThread(() -> {
            View surface = view != null ? view.getVideoSurfaceView() : null;
            if (player == null || !(surface instanceof SurfaceView) || Build.VERSION.SDK_INT < Build.VERSION_CODES.N || videoW <= 0 || videoH <= 0) {
                call.reject("Capture impossible sur cet appareil");
                return;
            }
            int w = Math.min(videoW, maxWidth);
            Bitmap bmp = Bitmap.createBitmap(w, Math.max(1, Math.round(w * (float) videoH / videoW)), Bitmap.Config.ARGB_8888);
            try {
                PixelCopy.request((SurfaceView) surface, bmp, result -> new Thread(() -> {
                    try {
                        if (result != PixelCopy.SUCCESS) throw new Exception("Capture impossible (contenu protégé ?)");
                        then.done(bmp);
                    } catch (Exception e) {
                        call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
                    }
                }).start(), handler);
            } catch (Exception e) {
                call.reject("Capture impossible sur cet appareil");
            }
        });
    }

    /** Enregistre l'image affichée dans la galerie (dossier MediaHub) */
    @PluginMethod
    public void snapshot(PluginCall call) {
        String name = call.getString("name", "Media Hub");
        shot(call, 3840, bmp -> {
            File f = new File(getContext().getCacheDir(), "capture.jpg");
            try (FileOutputStream out = new FileOutputStream(f)) {
                bmp.compress(Bitmap.CompressFormat.JPEG, 93, out);
            }
            call.resolve(DownloadsPlugin.publish(getContext(), f, name + ".jpg", "image/jpeg"));
        });
    }

    private Transformer clipping;

    /** Extrait la vidéo entre deux instants dans un petit MP4 lisible partout (galerie, dossier MediaHub) */
    @PluginMethod
    public void clip(PluginCall call) {
        String url = call.getString("url", "");
        String kind = call.getString("kind", "direct");
        String name = call.getString("name", "Media Hub");
        JSObject headers = call.getObject("headers", new JSObject());
        long from = Math.max(0, Math.round(call.getData().optDouble("startMs", 0)));
        long to = Math.min(from + 60000, Math.round(call.getData().optDouble("endMs", 0)));
        getActivity().runOnUiThread(() -> {
            if (clipping != null || to <= from) {
                call.reject(clipping != null ? "Un extrait est déjà en préparation" : "Extrait vide");
                return;
            }
            File out = new File(getContext().getCacheDir(), "extrait.mp4");
            try {
                MediaItem cut = item(url, kind).setClippingConfiguration(new MediaItem.ClippingConfiguration.Builder().setStartPositionMs(from).setEndPositionMs(to).build()).build();
                EditedMediaItem edited = new EditedMediaItem.Builder(cut)
                        .setEffects(new Effects(Collections.emptyList(), Collections.singletonList(Presentation.createForHeight(720))))
                        .build();
                Composition film = new Composition.Builder(new EditedMediaItemSequence.Builder(edited).build())
                        .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
                        .build();
                DefaultAssetLoaderFactory loader = new DefaultAssetLoaderFactory(getContext(), new DefaultDecoderFactory.Builder(getContext()).build(), Clock.DEFAULT, sources(getContext(), url, kind, headers, false), new DataSourceBitmapLoader(getContext()));
                clipping = new Transformer.Builder(getContext())
                        .setVideoMimeType(MimeTypes.VIDEO_H264)
                        .setAudioMimeType(MimeTypes.AUDIO_AAC)
                        .setAssetLoaderFactory(loader)
                        .addListener(new Transformer.Listener() {
                            @Override
                            public void onCompleted(@NonNull Composition c, @NonNull ExportResult r) {
                                clipping = null;
                                new Thread(() -> {
                                    try {
                                        call.resolve(DownloadsPlugin.publish(getContext(), out, name + ".mp4", "video/mp4"));
                                    } catch (Exception e) {
                                        call.reject(e.getMessage());
                                    }
                                }).start();
                            }

                            @Override
                            public void onError(@NonNull Composition c, @NonNull ExportResult r, @NonNull ExportException e) {
                                clipping = null;
                                call.reject("Extrait impossible : " + e.getErrorCodeName());
                            }
                        })
                        .build();
                clipping.start(film, out.getAbsolutePath());
            } catch (Exception e) {
                clipping = null;
                call.reject("Extrait impossible : " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        long ms = Math.round(call.getData().optDouble("ms", 0));
        boolean exact = Boolean.TRUE.equals(call.getBoolean("exact", false));
        ui(call, () -> {
            // Une image clé toute proche suffit : la reprise est immédiate, même en 4K sur une tablette modeste
            long margin = Math.abs(ms - player.getCurrentPosition()) > 45000 ? 4_000_000 : 1_500_000;
            player.setSeekParameters(exact ? SeekParameters.EXACT : new SeekParameters(margin, margin));
            player.seekTo(Math.max(0, ms));
            emitTime();
        });
    }

    @PluginMethod
    public void setRate(PluginCall call) {
        float rate = call.getFloat("rate", 1f);
        ui(call, () -> player.setPlaybackParameters(new PlaybackParameters(rate)));
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        float v = call.getFloat("volume", 1f);
        ui(call, () -> player.setVolume(Math.max(0f, Math.min(1f, v))));
    }

    /** Volume de l'appareil (0 à 1), comme les touches du téléphone. Sans « value » : lecture seule. */
    @PluginMethod
    public void systemVolume(PluginCall call) {
        double v = call.getData().optDouble("value", -1);
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        boolean ok = max > 0 && !am.isVolumeFixed();
        if (ok && v >= 0) {
            try {
                am.setStreamVolume(AudioManager.STREAM_MUSIC, (int) Math.round(Math.min(1, v) * max), 0);
            } catch (SecurityException e) {
                ok = false; // mode Ne pas déranger
            }
        }
        JSObject r = new JSObject();
        r.put("supported", ok);
        r.put("value", max > 0 ? am.getStreamVolume(AudioManager.STREAM_MUSIC) / (double) max : 1);
        call.resolve(r);
    }

    /** type : "audio" ou "text" ; ordinal : rang de la piste dans le fichier (-1 = sous-titres désactivés) */
    @PluginMethod
    public void selectTrack(PluginCall call) {
        String type = call.getString("type", "audio");
        int ordinal = call.getInt("ordinal", 0);
        ui(call, () -> {
            boolean ok = applyTrack("text".equals(type) ? C.TRACK_TYPE_TEXT : C.TRACK_TYPE_AUDIO, ordinal);
            if (!ok) {
                if ("text".equals(type)) pendingText = ordinal;
                else pendingAudio = ordinal;
            }
        });
    }

    /** mode : contain (adapter), cover (remplir/zoom), fill (étirer) */
    @PluginMethod
    public void setResizeMode(PluginCall call) {
        String mode = call.getString("mode", "contain");
        ui(call, () -> {
            if (view == null) return;
            view.setResizeMode("cover".equals(mode) ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                    : "fill".equals(mode) ? AspectRatioFrameLayout.RESIZE_MODE_FILL
                    : AspectRatioFrameLayout.RESIZE_MODE_FIT);
        });
    }

    /** Luminosité de l'écran (0–1), -1 pour revenir au réglage du système */
    @PluginMethod
    public void setBrightness(PluginCall call) {
        float value = call.getFloat("value", -1f);
        getActivity().runOnUiThread(() -> {
            Window w = getActivity().getWindow();
            WindowManager.LayoutParams lp = w.getAttributes();
            lp.screenBrightness = value < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : Math.max(0.01f, Math.min(1f, value));
            w.setAttributes(lp);
            call.resolve();
        });
    }

    /** Style des sous-titres dessinés par ExoPlayer (PGS et pistes intégrées) */
    @PluginMethod
    public void setSubtitleStyle(PluginCall call) {
        float scale = call.getFloat("scale", 1f);
        float bottom = call.getFloat("bottom", 0.08f);
        ui(call, () -> {
            if (view == null) return;
            SubtitleView sv = view.getSubtitleView();
            if (sv == null) return;
            sv.setApplyEmbeddedStyles(true);
            sv.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale);
            sv.setBottomPaddingFraction(bottom);
        });
    }

    @PluginMethod
    public void setFullscreen(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        getActivity().runOnUiThread(() -> {
            applyFullscreen(on);
            call.resolve();
        });
    }

    /** Passe en image dans l'image (bouton du lecteur) */
    @PluginMethod
    public void enterPip(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (enterPipNow()) call.resolve();
            else call.reject("Image dans l'image indisponible");
        });
    }

    /** Appelé par l'activité quand l'utilisateur quitte l'app (bouton ou geste d'accueil) */
    public void onUserLeaveHint() {
        if (player != null && autoPip && player.isPlaying() && videoW > 0) enterPipNow();
    }

    public void onPipChanged(boolean on) {
        inPip = on;
        JSObject o = new JSObject();
        o.put("on", on);
        emit("pip", o);
    }

    private boolean enterPipNow() {
        if (player == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isTv()) return false;
        try {
            PictureInPictureParams.Builder p = new PictureInPictureParams.Builder();
            if (videoW > 0 && videoH > 0) {
                // Android refuse les formats plus extrêmes que 2,39:1
                double r = Math.max(1 / 2.39, Math.min(2.39, (double) videoW / videoH));
                p.setAspectRatio(new Rational((int) Math.round(r * 1000), 1000));
            }
            return getActivity().enterPictureInPictureMode(p.build());
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    protected void handleOnStop() {
        // Écran éteint, autre app ou fenêtre PiP fermée : pause, sauf si la lecture en arrière-plan est activée
        if (player != null && !background) {
            player.pause();
        }
    }

    private void startSession() {
        try {
            if (session == null) {
                Intent open = getContext().getPackageManager().getLaunchIntentForPackage(getContext().getPackageName());
                MediaSession.Builder sb = new MediaSession.Builder(getContext(), player).setId("mediahub-native");
                if (open != null) sb.setSessionActivity(PendingIntent.getActivity(getContext(), 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
                session = sb.build();
                PlaybackService.session = session;
            }
            getContext().startService(new Intent(getContext(), PlaybackService.class));
        } catch (Exception ignored) {
            // Sans notification, la lecture fonctionne quand même
        }
    }

    private void stopSession() {
        try {
            getContext().stopService(new Intent(getContext(), PlaybackService.class));
        } catch (Exception ignored) {}
        if (session != null) {
            session.release();
            session = null;
            PlaybackService.session = null;
        }
    }

    @PluginMethod
    public void release(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            releaseAll();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        releaseAll();
    }

    /* ---------------------------------------------------------------- interne */

    private void applyFullscreen(boolean on) {
        fullscreen = on;
        try {
            Window w = getActivity().getWindow();
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
            if (on) {
                c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                c.show(WindowInsetsCompat.Type.systemBars());
            }
            applyOrientation();
        } catch (Exception ignored) {}
    }

    private void applyOrientation() {
        if (isTv()) return;
        int o = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        if (fullscreen && videoW > 0 && videoH > 0) {
            o = videoW >= videoH ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT;
        }
        getActivity().setRequestedOrientation(o);
    }

    private void ui(PluginCall call, Runnable r) {
        getActivity().runOnUiThread(() -> {
            if (player == null) {
                call.reject("Lecteur natif non initialisé");
                return;
            }
            try {
                r.run();
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    /** Son toujours décodé par l'app, en stéréo sur téléphone et tablette */
    static AudioSink pcmSink(Context c, boolean stereo, boolean floatOutput, boolean trackParams) {
        return new DefaultAudioSink.Builder(c)
                .setAudioCapabilities(AudioCapabilities.DEFAULT_AUDIO_CAPABILITIES)
                .setAudioProcessors(stereo ? new AudioProcessor[] { new StereoProcessor() } : new AudioProcessor[0])
                .setEnableFloatOutput(floatOutput)
                .setEnableAudioTrackPlaybackParams(trackParams)
                .build();
    }

    private void ensurePlayer() {
        if (player != null) return;
        Context ctx = getContext();
        // Décodeurs du système en priorité (matériel), FFmpeg seulement pour ce que l'appareil ne sait pas décoder
        // Sur téléphone, l'audio est toujours décodé en PCM (FFmpeg en priorité pour AC-3/E-AC-3/DTS) :
        // certains téléphones annoncent à tort une sortie Dolby « directe » et la piste reste muette.
        // Sur TV, le son Dolby/DTS peut partir tel quel vers l'ampli (passthrough).
        final boolean tv = !pcmOnly;
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(ctx) {
            @Override
            @SuppressWarnings("deprecation")
            protected AudioSink buildAudioSink(Context c, boolean enableFloatOutput, boolean enableAudioTrackPlaybackParams) {
                if (tv) return new DelayedAudioSink(super.buildAudioSink(c, enableFloatOutput, enableAudioTrackPlaybackParams), false);
                // Une télévision garde le 5.1 pour ses enceintes
                AudioSink sink = pcmSink(c, !isTv(), enableFloatOutput, enableAudioTrackPlaybackParams);
                return new DelayedAudioSink(sink, !isTv() && "xiaomi".equalsIgnoreCase(Build.MANUFACTURER));
            }
        }
                .setExtensionRendererMode(tv ? DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON : DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)
                .setEnableDecoderFallback(true)
                // Décodage hors du fil principal, aussi avant Android 12 : moins d'images perdues
                .forceEnableMediaCodecAsynchronousQueueing();
        DefaultTrackSelector selector = new DefaultTrackSelector(ctx);
        // Les sous-titres texte sont affichés par l'interface web : ExoPlayer ne dessine que ceux qu'on lui demande
        selector.setParameters(selector.buildUponParameters().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true));
        // Le tampon par défaut (144 Mo) remplit presque toute la mémoire d'une tablette moyenne : tout ralentit.
        // On le règle sur ce dont l'appareil dispose vraiment.
        ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
        int heap = am != null ? am.getMemoryClass() : 192;
        int buffer = Math.max(32, Math.min(120, heap * 35 / 100)) * 1024 * 1024;
        DefaultLoadControl load = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(30000, 50000, 1000, 2000)
                .setTargetBufferBytes(buffer)
                .setPrioritizeTimeOverSizeThresholds(false)
                .setBackBuffer(heap >= 256 ? 15000 : 0, true)
                .build();
        player = new ExoPlayer.Builder(ctx, renderers)
                .setTrackSelector(selector)
                .setLoadControl(load)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
                .setHandleAudioBecomingNoisy(true)
                .setSeekBackIncrementMs(10000)
                .setSeekForwardIncrementMs(10000)
                .build();
        if (!plain()) {
            applyPicture();
            tuned = true;
        }
        player.setVideoChangeFrameRateStrategy(C.VIDEO_CHANGE_FRAME_RATE_STRATEGY_ONLY_IF_SEAMLESS);
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_BUFFERING) emit("waiting", null);
                else if (state == Player.STATE_READY) {
                    readyAt = SystemClock.elapsedRealtime();
                    started = true;
                    JSObject o = new JSObject();
                    o.put("duration", durationSec());
                    o.put("seekable", player.isCurrentMediaItemSeekable());
                    VideoSize vs = player.getVideoSize();
                    o.put("width", vs.width);
                    o.put("height", vs.height);
                    emit("ready", o);
                    applyPending();
                    maybeMatchFrameRate();
                } else if (state == Player.STATE_ENDED) {
                    // Une chaîne ne finit pas : la connexion a été coupée, on la rouvre
                    if (live && retry(true)) return;
                    emit("ended", null);
                }
            }

            /** Radios : titre annoncé dans le flux (« Artiste - Titre ») */
            @Override
            public void onMetadata(@NonNull Metadata m) {
                for (int i = 0; i < m.length(); i++) {
                    if (!(m.get(i) instanceof IcyInfo)) continue;
                    String t = ((IcyInfo) m.get(i)).title;
                    if (t == null || t.trim().isEmpty()) continue;
                    JSObject o = new JSObject();
                    o.put("title", t.trim());
                    emit("song", o);
                }
            }

            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                emit(playWhenReady ? "play" : "pause", null);
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (isPlaying) {
                    emit("playing", null);
                    startTicker();
                } else {
                    emitTime();
                    stopTicker();
                }
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                if (player != null) {
                    int c = error.errorCode;
                    if (c == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                        if (shifted) player.seekTo(0);
                        else player.seekToDefaultPosition();
                        player.prepare();
                        return;
                    }
                    // Chaîne qui marchait : on insiste aussi sur une réponse en erreur ou un morceau abîmé,
                    // fréquents au changement de programme
                    boolean net = c == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                            || c == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
                            || c == PlaybackException.ERROR_CODE_IO_UNSPECIFIED
                            || c == PlaybackException.ERROR_CODE_TIMEOUT
                            || (live && started && c >= 2000 && c < 4000);
                    if (net && retry(false)) return;
                }
                JSObject o = new JSObject();
                o.put("code", error.errorCode);
                o.put("name", error.getErrorCodeName());
                String msg = error.getMessage();
                Throwable cause = error.getCause();
                if (cause != null && cause.getMessage() != null) msg = msg + " — " + cause.getMessage();
                o.put("message", msg);
                emit("error", o);
            }

            @Override
            public void onTracksChanged(@NonNull Tracks tracks) {
                applyPending();
                emit("tracks", describeTracks(tracks));
            }

            @Override
            public void onAudioSessionIdChanged(int audioSessionId) {
                applyFx();
            }

            @Override
            public void onRenderedFirstFrame() {
                emit("firstFrame", null);
            }

            @Override
            public void onVideoSizeChanged(@NonNull VideoSize size) {
                if (size.width > 0 && size.height > 0) {
                    float ratio = size.pixelWidthHeightRatio > 0 ? size.pixelWidthHeightRatio : 1f;
                    videoW = Math.round(size.width * ratio);
                    videoH = size.height;
                    applyOrientation();
                }
                JSObject o = new JSObject();
                o.put("width", size.width);
                o.put("height", size.height);
                emit("size", o);
            }
        });

        view = new PlayerView(getActivity());
        view.setUseController(false);
        view.setKeepScreenOn(true);
        view.setShutterBackgroundColor(Color.BLACK);
        view.setBackgroundColor(Color.BLACK);
        view.setPlayer(player);
        SubtitleView sv = view.getSubtitleView();
        if (sv != null) {
            sv.setStyle(new CaptionStyleCompat(Color.WHITE, Color.TRANSPARENT, Color.TRANSPARENT, CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW, Color.BLACK, null));
            sv.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION);
        }
        WebView web = getBridge().getWebView();
        ViewGroup parent = (ViewGroup) web.getParent();
        parent.addView(view, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setBackgroundColor(Color.TRANSPARENT);
    }

    /** Reprend après une coupure ; faux quand les essais sont épuisés */
    private boolean retry(boolean ended) {
        if (readyAt > 0 && SystemClock.elapsedRealtime() - readyAt > 20000) netRetries = 0;
        readyAt = 0;
        if (player == null || netRetries >= (live ? 8 : 4)) return false;
        netRetries++;
        emit("waiting", null);
        final long pos = player.getCurrentPosition();
        final ExoPlayer mine = player;
        final int round = ++loadRound;
        handler.postDelayed(() -> {
            if (player == null || player != mine || round != loadRound) return;
            // Au même endroit après une courte pause ; en direct, au présent
            if (live && !shifted) player.seekToDefaultPosition();
            else player.seekTo(pos);
            player.prepare();
            if (!ended || live) player.setPlayWhenReady(true);
        }, Math.min(6000, 1500L * netRetries));
        return true;
    }

    /** Décalage du son (ms) : positif = le son arrive plus tard que l'image */
    private static volatile long audioDelayUs = 0;

    @PluginMethod
    public void setAudioDelay(PluginCall call) {
        long ms = Math.round(call.getData().optDouble("ms", 0));
        audioDelayUs = Math.max(-2000, Math.min(2000, ms)) * 1000L;
        call.resolve();
    }

    /**
     * L'horloge de lecture d'ExoPlayer est la position du son : en l'avançant, les images s'affichent plus tôt
     * par rapport au son (le son paraît plus tard) ; en la retardant, l'inverse. C'est la synchronisation des lèvres.
     */
    static final class DelayedAudioSink extends Pcm.Tap {
        /** Seulement sur les appareils concernés, sinon nul */
        private final SoundWake wake;

        DelayedAudioSink(AudioSink sink, boolean lowStart) {
            super(sink);
            wake = lowStart ? new SoundWake(sink::setVolume) : null;
        }

        @Override
        public void setVolume(float v) {
            if (wake != null) wake.wanted(v);
            super.setVolume(v);
        }

        @Override
        public void flush() {
            if (wake != null) wake.restart();
            super.flush();
        }

        @Override
        public void pause() {
            if (wake != null) wake.end();
            super.pause();
        }

        @Override
        public void reset() {
            if (wake != null) wake.restart();
            super.reset();
        }

        @Override
        protected Pcm.Ear ear() {
            return prints;
        }

        @Override
        public long getCurrentPositionUs(boolean sourceEnded) {
            long p = super.getCurrentPositionUs(sourceEnded);
            if (wake != null && p != AudioSink.CURRENT_POSITION_NOT_SET) wake.at(p, SystemClock.elapsedRealtime());
            if (p == AudioSink.CURRENT_POSITION_NOT_SET || audioDelayUs == 0) return p;
            return Math.max(0, p + audioDelayUs);
        }
    }

    /** Écoute de l'empreinte sonore pendant la lecture (reconnaissance du générique), ou nul */
    private static volatile Pcm.Ear prints;

    /** Envoie l'empreinte sonore au fil de la lecture : événements « print » (instant du premier, valeurs) */
    @PluginMethod
    public void setPrints(PluginCall call) {
        if (!Boolean.TRUE.equals(call.getBoolean("on", false))) {
            prints = null;
            call.resolve();
            return;
        }
        final double[] at = {-1};
        final int[] n = {0};
        final JSArray[] batch = {new JSArray()};
        SoundPrint p = new SoundPrint((t, h) -> {
            double hop = SoundPrint.HOP / (double) SoundPrint.RATE;
            boolean jump = n[0] > 0 && Math.abs(t - at[0] - n[0] * hop) > hop / 2;
            if (n[0] >= 11 || jump) {
                JSObject o = new JSObject();
                o.put("position", at[0]);
                o.put("prints", batch[0]);
                emit("print", o);
                batch[0] = new JSArray();
                n[0] = 0;
            }
            if (n[0] == 0) at[0] = t;
            batch[0].put(h);
            n[0]++;
        });
        prints = p::add;
        call.resolve();
    }

    /** Réglage de l'image : -1 à 1 (luminosité, contraste, couleurs), 0 = image d'origine */
    private float[] picture = {0, 0, 0};
    /** Le lecteur actuel fait passer l'image par le processeur graphique (choisi à sa création) */
    private boolean tuned = false;

    private static float[] picture(JSObject o) {
        if (o == null) return new float[]{0, 0, 0};
        return new float[]{clamp(o.optDouble("brightness", 0)), clamp(o.optDouble("contrast", 0)), clamp(o.optDouble("saturation", 0))};
    }

    private boolean plain() {
        return picture[0] == 0 && picture[1] == 0 && picture[2] == 0;
    }

    private void applyPicture() {
        java.util.List<Effect> l = new java.util.ArrayList<>();
        if (picture[0] != 0) l.add(new Brightness(picture[0] * 0.35f));
        if (picture[1] != 0) l.add(new Contrast(picture[1] * 0.5f));
        if (picture[2] != 0) l.add(new HslAdjustment.Builder().adjustSaturation(picture[2] * 70).build());
        player.setVideoEffects(l);
    }

    /** `reload` : la vidéo doit être rouverte pour que le réglage s'applique (seulement la première fois) */
    @PluginMethod
    public void setPicture(PluginCall call) {
        float[] p = picture(call.getData());
        getActivity().runOnUiThread(() -> {
            picture = p;
            if (player != null && tuned) applyPicture();
            JSObject r = new JSObject();
            r.put("reload", player != null && !tuned && !plain());
            call.resolve(r);
        });
    }

    private static float clamp(double v) {
        return (float) Math.max(-1, Math.min(1, v));
    }

    @PluginMethod
    public void setAudioFx(PluginCall call) {
        nightMode = Boolean.TRUE.equals(call.getBoolean("night", false));
        dialogBoost = Boolean.TRUE.equals(call.getBoolean("dialog", false));
        getActivity().runOnUiThread(() -> {
            applyFx();
            JSObject r = new JSObject();
            r.put("supported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P);
            call.resolve(r);
        });
    }

    /** Effets audio Android (9+) sur la session d'ExoPlayer : compresseur + limiteur (nuit), égaliseur centré sur les voix */
    private void applyFx() {
        if (fx != null) {
            try {
                fx.release();
            } catch (Exception ignored) {}
            fx = null;
        }
        if (player == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.P || (!nightMode && !dialogBoost)) return;
        try {
            int session = player.getAudioSessionId();
            if (session == C.AUDIO_SESSION_ID_UNSET) return;
            int channels = 2;
            DynamicsProcessing.Config cfg = new DynamicsProcessing.Config.Builder(
                    DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION, channels,
                    dialogBoost, dialogBoost ? 3 : 0,
                    nightMode, nightMode ? 1 : 0,
                    false, 0,
                    nightMode).build();
            fx = new DynamicsProcessing(0, session, cfg);
            for (int c = 0; c < channels; c++) {
                if (dialogBoost) {
                    DynamicsProcessing.Eq eq = new DynamicsProcessing.Eq(true, true, 3);
                    // Bandes jusqu'à leur fréquence de coupure : graves atténués, 300 Hz – 4 kHz (voix) renforcés
                    eq.getBand(0).setCutoffFrequency(300f);
                    eq.getBand(0).setGain(-3f);
                    eq.getBand(1).setCutoffFrequency(4000f);
                    eq.getBand(1).setGain(5f);
                    eq.getBand(2).setCutoffFrequency(20000f);
                    eq.getBand(2).setGain(-1f);
                    fx.setPreEqByChannelIndex(c, eq);
                }
                if (nightMode) {
                    DynamicsProcessing.Mbc mbc = new DynamicsProcessing.Mbc(true, true, 1);
                    DynamicsProcessing.MbcBand band = mbc.getBand(0);
                    band.setCutoffFrequency(20000f);
                    band.setThreshold(-32f);
                    band.setRatio(4f);
                    band.setKneeWidth(8f);
                    band.setAttackTime(5f);
                    band.setReleaseTime(150f);
                    band.setPostGain(12f);
                    fx.setMbcByChannelIndex(c, mbc);
                    fx.setLimiterByChannelIndex(c, new DynamicsProcessing.Limiter(true, true, 0, 1f, 60f, 10f, -3f, 0f));
                }
            }
            fx.setEnabled(true);
        } catch (Exception e) {
            fx = null;
        }
    }

    private void releaseAll() {
        stopTicker();
        stopSession();
        if (fx != null) {
            try {
                fx.release();
            } catch (Exception ignored) {}
            fx = null;
        }
        if (player != null) {
            player.release();
            player = null;
            tuned = false;
        }
        if (view != null) {
            ViewGroup parent = (ViewGroup) view.getParent();
            if (parent != null) parent.removeView(view);
            view = null;
            if (fullscreen) applyFullscreen(false);
            videoW = 0;
            videoH = 0;
            try {
                getBridge().getWebView().setBackgroundColor(Color.parseColor("#0b0b0f"));
                Window w = getActivity().getWindow();
                WindowManager.LayoutParams lp = w.getAttributes();
                lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
                lp.preferredDisplayModeId = 0;
                w.setAttributes(lp);
            } catch (Exception ignored) {}
        }
        pendingAudio = -2;
        pendingText = -2;
    }

    private void applyPending() {
        if (player == null) return;
        if (pendingAudio != -2 && applyTrack(C.TRACK_TYPE_AUDIO, pendingAudio)) pendingAudio = -2;
        if (pendingText != -2 && applyTrack(C.TRACK_TYPE_TEXT, pendingText)) pendingText = -2;
    }

    /** Sélectionne la n-ième piste d'un type, dans l'ordre du fichier. Faux si les pistes ne sont pas encore connues. */
    private boolean applyTrack(int type, int ordinal) {
        TrackSelectionParameters.Builder p = player.getTrackSelectionParameters().buildUpon();
        if (ordinal < 0) {
            if (type != C.TRACK_TYPE_TEXT) return true;
            player.setTrackSelectionParameters(p.clearOverridesOfType(C.TRACK_TYPE_TEXT).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
            return true;
        }
        Tracks tracks = player.getCurrentTracks();
        if (tracks.isEmpty()) return false;
        int n = 0;
        for (Tracks.Group g : tracks.getGroups()) {
            if (g.getType() != type) continue;
            if (n == ordinal) {
                player.setTrackSelectionParameters(p
                        .setTrackTypeDisabled(type, false)
                        .setOverrideForType(new TrackSelectionOverride(g.getMediaTrackGroup(), 0))
                        .build());
                return true;
            }
            n++;
        }
        return true; // rang introuvable : on ne retente pas
    }

    private JSObject describeTracks(Tracks tracks) {
        JSArray audio = new JSArray();
        JSArray text = new JSArray();
        int na = 0;
        int nt = 0;
        for (Tracks.Group g : tracks.getGroups()) {
            int type = g.getType();
            if (type != C.TRACK_TYPE_AUDIO && type != C.TRACK_TYPE_TEXT) continue;
            Format f = g.getTrackFormat(0);
            JSObject o = new JSObject();
            o.put("ordinal", type == C.TRACK_TYPE_AUDIO ? na++ : nt++);
            o.put("language", f.language);
            o.put("label", f.label);
            o.put("mime", f.sampleMimeType);
            o.put("channels", f.channelCount);
            o.put("selected", g.isSelected());
            o.put("supported", g.isSupported());
            (type == C.TRACK_TYPE_AUDIO ? audio : text).put(o);
        }
        JSObject r = new JSObject();
        r.put("audio", audio);
        r.put("text", text);
        Format v = player.getVideoFormat();
        if (v != null) {
            r.put("videoCodec", v.sampleMimeType);
            r.put("videoDecoder", v.codecs);
        }
        Format a = player.getAudioFormat();
        if (a != null) r.put("audioCodec", a.sampleMimeType);
        return r;
    }

    /** Sur Android TV : bascule l'écran sur une fréquence multiple de celle du film (24p…). */
    private void maybeMatchFrameRate() {
        if (frameRateDone || !matchFrameRate || !isTv() || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        Format f = player.getVideoFormat();
        if (f == null || f.frameRate <= 0) return;
        frameRateDone = true;
        float fps = f.frameRate;
        Display d = getActivity().getWindowManager().getDefaultDisplay();
        Display.Mode cur = d.getMode();
        Display.Mode best = null;
        for (Display.Mode m : d.getSupportedModes()) {
            if (m.getPhysicalWidth() != cur.getPhysicalWidth() || m.getPhysicalHeight() != cur.getPhysicalHeight()) continue;
            float ratio = m.getRefreshRate() / fps;
            long mult = Math.round(ratio);
            if (mult < 1 || Math.abs(ratio - mult) > 0.012f) continue;
            if (best == null || m.getRefreshRate() < best.getRefreshRate()) best = m;
        }
        if (best != null && best.getModeId() != cur.getModeId()) {
            Window w = getActivity().getWindow();
            WindowManager.LayoutParams lp = w.getAttributes();
            lp.preferredDisplayModeId = best.getModeId();
            w.setAttributes(lp);
        }
    }

    private boolean isTv() {
        UiModeManager m = (UiModeManager) getContext().getSystemService(Context.UI_MODE_SERVICE);
        return m != null && m.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
    }

    private double durationSec() {
        long d = player.getDuration();
        return d == C.TIME_UNSET ? 0 : d / 1000.0;
    }

    private void emitTime() {
        if (player == null) return;
        JSObject o = new JSObject();
        o.put("position", player.getCurrentPosition() / 1000.0);
        o.put("duration", durationSec());
        o.put("buffered", player.getBufferedPosition() / 1000.0);
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        if (max > 0) o.put("volume", am.getStreamVolume(AudioManager.STREAM_MUSIC) / (double) max);
        emit("time", o);
    }

    private void startTicker() {
        stopTicker();
        ticker = new Runnable() {
            @Override
            public void run() {
                emitTime();
                handler.postDelayed(this, 500);
            }
        };
        handler.post(ticker);
    }

    private void stopTicker() {
        if (ticker != null) handler.removeCallbacks(ticker);
        ticker = null;
    }

    private void emit(String type, JSObject data) {
        JSObject o = data != null ? data : new JSObject();
        o.put("type", type);
        notifyListeners("event", o);
    }
}
