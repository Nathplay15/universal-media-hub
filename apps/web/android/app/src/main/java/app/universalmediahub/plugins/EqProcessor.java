package app.universalmediahub.plugins;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;

/** Branche l'égaliseur dans la chaîne audio d'ExoPlayer (PCM 16 bits) */
@OptIn(markerClass = UnstableApi.class)
final class EqProcessor extends BaseAudioProcessor {
    private static final class Settings {
        final boolean on;
        final float[] gains;
        final float preamp;

        Settings(boolean on, float[] gains, float preamp) {
            this.on = on;
            this.gains = gains;
            this.preamp = preamp;
        }
    }

    private final EqBands eq = new EqBands();
    private volatile Settings wanted = new Settings(false, new float[0], 0);
    private Settings applied = null;

    void set(boolean on, float[] gains, float preamp) {
        wanted = new Settings(on, gains, preamp);
    }

    @Override
    protected AudioProcessor.AudioFormat onConfigure(AudioProcessor.AudioFormat in) throws UnhandledAudioFormatException {
        if (in.encoding != C.ENCODING_PCM_16BIT) throw new UnhandledAudioFormatException(in);
        return in;
    }

    @Override
    public void queueInput(ByteBuffer in) {
        int size = in.remaining();
        if (size == 0) return;
        ByteBuffer out = replaceOutputBuffer(size);
        Settings w = wanted;
        if (w != applied) {
            eq.configure(inputAudioFormat.sampleRate, inputAudioFormat.channelCount, w.on, w.gains, w.preamp);
            applied = w;
        }
        if (eq.idle()) {
            out.put(in);
        } else {
            int channels = inputAudioFormat.channelCount;
            int ch = 0;
            while (in.remaining() >= 2) {
                double y = eq.process(ch, in.getShort());
                out.putShort((short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, Math.round(y))));
                ch = ch + 1 == channels ? 0 : ch + 1;
            }
        }
        out.flip();
    }

    @Override
    protected void onFlush() {
        applied = null; // le format a pu changer
        eq.reset();
    }

    @Override
    protected void onReset() {
        applied = null;
    }
}
