package app.universalmediahub.plugins;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.ForwardingAudioSink;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Accès au son décodé par ExoPlayer, en mono */
@OptIn(markerClass = UnstableApi.class)
final class Pcm {
    private Pcm() {}

    interface Ear {
        void hear(float[] mono, int len, int rate, double at);
    }

    /** ExoPlayer date le son à partir de cet instant */
    private static final long ORIGIN = 1_000_000_000_000L;

    static double seconds(long us) {
        return (us >= ORIGIN / 2 ? us - ORIGIN : us) / 1e6;
    }

    /** Convertit sans toucher à la position du tampon. Appelé d'un seul fil par lecteur. */
    static float[] mono(ByteBuffer b, Format f) {
        int ch = Math.max(1, f.channelCount);
        boolean fl = f.pcmEncoding == C.ENCODING_PCM_FLOAT;
        if (!fl && f.pcmEncoding != C.ENCODING_PCM_16BIT) return null;
        ByteBuffer d = b.duplicate().order(ByteOrder.nativeOrder());
        int n = d.remaining() / ((fl ? 4 : 2) * ch);
        float[] out = new float[n];
        for (int i = 0; i < n; i++) {
            float s = 0;
            for (int c = 0; c < ch; c++) s += fl ? d.getFloat() : d.getShort() / 32768f;
            out[i] = s / ch;
        }
        return out;
    }

    /** Écoute au passage, sans rien changer à la lecture */
    static class Tap extends ForwardingAudioSink {
        private Format format;
        private ByteBuffer last;
        private long lastAt;

        Tap(AudioSink sink) {
            super(sink);
        }

        protected Ear ear() {
            return null;
        }

        @Override
        public void configure(Format f, int size, int[] channels) throws ConfigurationException {
            format = f;
            last = null;
            super.configure(f, size, channels);
        }

        @Override
        public boolean handleBuffer(ByteBuffer b, long us, int units) throws InitializationException, WriteException {
            Ear e = ear();
            // Un tampon refusé est représenté tel quel : on ne l'écoute qu'une fois
            if (e != null && format != null && (b != last || us != lastAt)) {
                float[] m = mono(b, format);
                if (m != null) e.hear(m, m.length, format.sampleRate, seconds(us));
            }
            last = b;
            lastAt = us;
            boolean done = super.handleBuffer(b, us, units);
            if (done) last = null;
            return done;
        }
    }
}
