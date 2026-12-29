package app.universalmediahub.plugins;

import android.content.Context;
import android.os.Handler;
import android.os.HandlerThread;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.TrackGroup;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.audio.AudioCapabilities;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.audio.ForwardingAudioSink;

import com.getcapacitor.JSObject;

import java.nio.ByteBuffer;

/** Parcourt le son d'une vidéo sans la jouer, aussi vite que l'appareil et le réseau le permettent */
@OptIn(markerClass = UnstableApi.class)
final class AudioScan {
    interface Out {
        void hear(float[] mono, int len, int rate, double at);

        /** `error` nul : arrivé au bout */
        void over(String error);
    }

    private final HandlerThread thread = new HandlerThread("audio-scan", android.os.Process.THREAD_PRIORITY_BACKGROUND);
    private final Handler handler;
    private final Out out;
    private ExoPlayer player;
    private boolean finished = false;
    /** On n'écoute pas au-delà de cet instant (s) : inutile de prendre trop d'avance */
    private volatile double limit = Double.MAX_VALUE;

    AudioScan(Context ctx, String url, String kind, JSObject headers, long startMs, int track, Out out) {
        this.out = out;
        thread.start();
        handler = new Handler(thread.getLooper());
        handler.post(() -> {
            try {
                open(ctx, url, kind, headers, startMs, track);
            } catch (Exception e) {
                end(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    void limit(double s) {
        limit = s;
    }

    void stop() {
        handler.post(() -> {
            // `over` est toujours appelé : c'est lui qui libère la mémoire de l'écoute
            end("stopped");
        });
    }

    private void end(String error) {
        if (finished) return;
        finished = true;
        close();
        out.over(error);
    }

    private void close() {
        if (player != null) player.release();
        player = null;
        thread.quitSafely();
    }

    private void open(Context ctx, String url, String kind, JSObject headers, long startMs, int track) {
        if (finished) return;
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(ctx) {
            @Override
            @SuppressWarnings("deprecation")
            protected AudioSink buildAudioSink(@NonNull Context c, boolean f, boolean p) {
                return new Silent(new DefaultAudioSink.Builder().setAudioCapabilities(AudioCapabilities.DEFAULT_AUDIO_CAPABILITIES).build());
            }
        }.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER).setEnableDecoderFallback(true);
        player = new ExoPlayer.Builder(ctx, renderers).setLooper(thread.getLooper()).build();
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
        player.addListener(new Player.Listener() {
            private boolean picked = false;

            @Override
            public void onTracksChanged(@NonNull Tracks t) {
                if (picked || track <= 0 || player == null) return;
                int n = 0;
                for (Tracks.Group g : t.getGroups()) {
                    if (g.getType() != C.TRACK_TYPE_AUDIO) continue;
                    for (int i = 0; i < g.length; i++) {
                        if (n++ != track) continue;
                        picked = true;
                        TrackGroup tg = g.getMediaTrackGroup();
                        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().setOverrideForType(new TrackSelectionOverride(tg, i)).build());
                        return;
                    }
                }
            }

            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_ENDED) end(null);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException e) {
                end(e.getErrorCodeName());
            }
        });
        player.setMediaSource(NativePlayerPlugin.sources(ctx, url, kind, headers, false).createMediaSource(NativePlayerPlugin.item(url, kind).build()), Math.max(0, startMs));
        player.prepare();
        player.play();
    }

    /** Sortie muette : l'horloge avance au rythme du décodage */
    private final class Silent extends ForwardingAudioSink {
        private Format format;
        private long at = AudioSink.CURRENT_POSITION_NOT_SET;
        private boolean over = false;

        Silent(AudioSink s) {
            super(s);
        }

        @Override
        public void configure(@NonNull Format f, int size, int[] channels) {
            format = f;
        }

        @Override
        public boolean handleBuffer(@NonNull ByteBuffer b, long us, int units) {
            double s = Pcm.seconds(us);
            if (at == AudioSink.CURRENT_POSITION_NOT_SET) at = us;
            if (s > limit) return false;
            float[] m = format == null ? null : Pcm.mono(b, format);
            if (m == null) throw new IllegalStateException("format audio");
            out.hear(m, m.length, format.sampleRate, s);
            b.position(b.limit());
            at = Math.max(at, us + m.length * 1_000_000L / Math.max(1, format.sampleRate));
            return true;
        }

        @Override
        public long getCurrentPositionUs(boolean ended) {
            return at;
        }

        @Override
        public void handleDiscontinuity() {}

        @Override
        public void play() {}

        @Override
        public void pause() {}

        @Override
        public void playToEndOfStream() {
            over = true;
        }

        @Override
        public boolean isEnded() {
            return over;
        }

        @Override
        public boolean hasPendingData() {
            return at != AudioSink.CURRENT_POSITION_NOT_SET && !over;
        }

        @Override
        public void setPlaybackParameters(@NonNull PlaybackParameters p) {}

        @NonNull
        @Override
        public PlaybackParameters getPlaybackParameters() {
            return PlaybackParameters.DEFAULT;
        }

        @Override
        public void flush() {
            at = AudioSink.CURRENT_POSITION_NOT_SET;
            over = false;
        }

        @Override
        public void reset() {
            flush();
        }
    }
}
