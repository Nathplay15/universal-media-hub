package app.universalmediahub.plugins;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.media.AudioFormat;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.exoplayer.audio.AudioSink;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAudioTrack;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.List;

/** Le son passe dans le vrai lecteur Media3 ; seule la sortie audio d'Android est simulée */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class)
public class SoundTest {
    private static final int FRAMES = 4800;

    /** Joue 100 ms : chaque canal contient (rang + 1) x 1000. Rend ce que l'appareil a reçu. */
    private static short[] play(AudioSink sink, int channels, int[] outChannels) throws Exception {
        ByteArrayOutputStream heard = new ByteArrayOutputStream();
        ShadowAudioTrack.OnAudioDataWrittenListener l = (track, data, format) -> {
            outChannels[0] = format.getChannelCount();
            assertEquals(AudioFormat.ENCODING_PCM_16BIT, format.getEncoding());
            heard.write(data, 0, data.length);
        };
        ShadowAudioTrack.addAudioDataListener(l);
        try {
            sink.configure(new Format.Builder().setSampleMimeType(MimeTypes.AUDIO_RAW).setPcmEncoding(C.ENCODING_PCM_16BIT)
                    .setChannelCount(channels).setSampleRate(48000).build(), 0, null);
            sink.play();
            ByteBuffer b = ByteBuffer.allocateDirect(FRAMES * channels * 2).order(ByteOrder.nativeOrder());
            for (int i = 0; i < FRAMES; i++) for (int c = 0; c < channels; c++) b.putShort((short) ((c + 1) * 1000));
            b.flip();
            boolean done = false;
            for (int i = 0; i < 500 && !done; i++) {
                done = sink.handleBuffer(b, 0, 1);
                if (!done) Thread.sleep(2);
            }
            assertTrue("son refusé", done);
            sink.playToEndOfStream();
            for (int i = 0; i < 100 && heard.size() < FRAMES * outChannels[0] * 2; i++) {
                sink.playToEndOfStream();
                Thread.sleep(2);
            }
        } finally {
            ShadowAudioTrack.removeAudioDataListener(l);
        }
        ByteBuffer o = ByteBuffer.wrap(heard.toByteArray()).order(ByteOrder.nativeOrder());
        short[] out = new short[o.remaining() / 2];
        for (int i = 0; i < out.length; i++) out[i] = o.getShort();
        return out;
    }

    private static AudioSink sink(boolean stereo) {
        return NativePlayerPlugin.pcmSink(RuntimeEnvironment.getApplication(), stereo, false, true);
    }

    @Test
    public void surroundBecomesStereo() throws Exception {
        int[] ch = new int[1];
        short[] o = play(sink(true), 6, ch);
        assertEquals(2, ch[0]);
        assertEquals(FRAMES * 2, o.length);
        // Gauche : 1000 + centre 3000 x 0,707 + graves 4000 x 0,5 + arrière gauche 5000 x 0,707
        assertEquals(8657, o[2000], 3);
        // Droite : 2000 + centre + graves + arrière droite 6000 x 0,707
        assertEquals(10364, o[2001], 3);
    }

    @Test
    public void everyLayoutPlays() throws Exception {
        for (int n = 1; n <= 8; n++) {
            int[] ch = new int[1];
            short[] o = play(sink(true), n, ch);
            assertEquals("canaux pour " + n, Math.min(2, n), ch[0]);
            assertEquals("durée pour " + n, FRAMES * Math.min(2, n), o.length);
        }
    }

    @Test
    public void stereoIsUntouchedAndFormatCanChange() throws Exception {
        AudioSink s = sink(true);
        int[] ch = new int[1];
        short[] o = play(s, 2, ch);
        assertEquals(1000, o[2000]);
        assertEquals(2000, o[2001]);
        // Épisode suivant, puis déplacement : la même sortie passe du 5.1 au mono
        s.flush();
        assertEquals(FRAMES * 2, play(s, 6, ch).length);
        s.flush();
        assertEquals(FRAMES * 2, play(s, 6, ch).length);
        s.flush();
        o = play(s, 1, ch);
        assertEquals(1, ch[0]);
        assertEquals(1000, o[1000]);
        s.reset();
    }

    @Test
    public void televisionKeepsSurround() throws Exception {
        int[] ch = new int[1];
        play(sink(false), 6, ch);
        assertEquals(6, ch[0]);
    }

    private final List<Float> sent = new ArrayList<>();

    /** Lecture de `ms` millisecondes à partir de `from`, une mesure toutes les 10 ms */
    private void run(SoundWake w, long from, long ms) {
        for (long t = 0; t <= ms; t += 10) w.at((from + t) * 1000, from + t);
    }

    @Test
    public void volumeIsGivenAgainAtStartAndAfterEachJump() {
        SoundWake w = new SoundWake(sent::add);
        w.wanted(1f);
        run(w, 0, 300);
        assertTrue(sent.isEmpty());
        run(w, 310, 5000);
        assertEquals(List.of(0f, 1f), sent);
        for (int i = 1; i <= 3; i++) {
            w.restart();
            // Tant que le son ne coule pas, rien ne bouge
            for (int k = 0; k < 100; k++) w.at(60_000_000L * i, 10_000L * i + k * 10);
            assertEquals(2 * i, sent.size());
            run(w, 60_000L * i, 2000);
            assertEquals(2 * i + 2, sent.size());
            assertEquals(1f, sent.get(sent.size() - 1), 0);
        }
    }

    @Test
    public void soundNeverStaysOff() {
        // Pause, déplacement ou réglage du volume en pleine coupure
        for (int k = 0; k < 2; k++) {
            sent.clear();
            SoundWake w = new SoundWake(sent::add);
            w.wanted(0.6f);
            run(w, 0, 360);
            assertEquals(List.of(0f), sent);
            if (k == 0) w.end();
            else w.restart();
            assertEquals(List.of(0f, 0.6f), sent);
        }
        sent.clear();
        SoundWake w = new SoundWake(sent::add);
        run(w, 0, 360);
        w.wanted(0.4f);
        run(w, 370, 3000);
        assertEquals(List.of(0f), sent);
    }

    @Test
    public void mutedStaysMuted() {
        SoundWake w = new SoundWake(sent::add);
        w.wanted(0f);
        run(w, 0, 3000);
        assertTrue(sent.isEmpty());
        w.wanted(1f);
        run(w, 3010, 3000);
        assertTrue(sent.isEmpty());
    }

    @Test
    public void loudPassagesDoNotClip() {
        Downmix d = new Downmix(6, 48000);
        short[] in = new short[6];
        short[] out = new short[2];
        for (int i = 0; i < 48000; i++) {
            short v = (short) (32767 * Math.sin(i * 0.05));
            for (int c = 0; c < 6; c++) in[c] = v;
            d.mix(in, out);
            assertTrue(Math.abs(out[0]) <= 32001);
            assertFalse("signe inversé", v > 200 && out[0] < 0);
        }
    }
}
