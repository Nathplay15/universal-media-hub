package app.universalmediahub.plugins;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;

/**
 * Téléphones et tablettes : la stéréo est faite par l'app, pas par Android. Sur certains appareils (Xiaomi avec Dolby),
 * le mélange du 5.1 par le système repart trop bas au début et après chaque déplacement.
 */
@OptIn(markerClass = UnstableApi.class)
final class StereoProcessor extends BaseAudioProcessor {
    private Downmix mix;
    private short[] frame = new short[0];
    private final short[] pair = new short[2];

    @Override
    protected AudioProcessor.AudioFormat onConfigure(AudioProcessor.AudioFormat in) throws UnhandledAudioFormatException {
        if (in.encoding != C.ENCODING_PCM_16BIT) throw new UnhandledAudioFormatException(in);
        return in.channelCount <= 2 ? AudioProcessor.AudioFormat.NOT_SET : new AudioProcessor.AudioFormat(in.sampleRate, 2, C.ENCODING_PCM_16BIT);
    }

    @Override
    public void queueInput(ByteBuffer in) {
        int channels = frame.length;
        int frames = channels == 0 ? 0 : in.remaining() / (2 * channels);
        if (frames == 0) return;
        ByteBuffer out = replaceOutputBuffer(frames * 4);
        for (int i = 0; i < frames; i++) {
            for (int c = 0; c < channels; c++) frame[c] = in.getShort();
            mix.mix(frame, pair);
            out.putShort(pair[0]);
            out.putShort(pair[1]);
        }
        out.flip();
    }

    @Override
    protected void onFlush() {
        // Le format a pu changer
        int channels = inputAudioFormat.channelCount;
        frame = new short[channels > 2 ? channels : 0];
        mix = channels > 2 ? new Downmix(channels, inputAudioFormat.sampleRate) : null;
    }

    @Override
    protected void onReset() {
        frame = new short[0];
        mix = null;
    }
}
