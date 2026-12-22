package app.universalmediahub.plugins;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.util.Locale;

/**
 * Livres lus à voix haute avec la voix du téléphone. Les paragraphes sont mis en file d'avance :
 * la lecture continue écran éteint, même si Android endort la page.
 */
@CapacitorPlugin(name = "Tts")
public class TtsPlugin extends Plugin {
    private TextToSpeech tts;
    private boolean ready = false;
    private boolean service = false;
    private AudioFocusRequest focus;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioManager.OnAudioFocusChangeListener onFocus = (change) -> {
        // Appel, vidéo ou musique lancée ailleurs : la page met la lecture en pause
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) emit("interrupted", null);
    };

    private void emit(String type, String id) {
        JSObject o = new JSObject();
        o.put("type", type);
        if (id != null) o.put("id", id);
        notifyListeners("tts", o);
    }

    private interface Job { void run(); }

    private void withEngine(PluginCall call, Job job) {
        main.post(() -> {
            if (ready) {
                job.run();
                return;
            }
            if (tts != null) tts.shutdown();
            tts = new TextToSpeech(getContext(), (status) -> main.post(() -> {
                if (status != TextToSpeech.SUCCESS) {
                    call.reject("no-voice");
                    return;
                }
                ready = true;
                tts.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { emit("start", id); }
                    @Override public void onDone(String id) { emit("done", id); }
                    @Override public void onError(String id) { emit("error", id); }
                });
                job.run();
            }));
        });
    }

    /** Ajoute des paragraphes à la file ; flush : remplace ce qui était en train d'être lu */
    @PluginMethod
    public void speak(PluginCall call) {
        withEngine(call, () -> {
            try {
                String lang = call.getString("lang", "");
                Locale l = lang == null || lang.isEmpty() ? Locale.getDefault() : Locale.forLanguageTag(lang);
                int r = tts.setLanguage(l);
                if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                    call.reject("no-lang");
                    return;
                }
                tts.setSpeechRate(call.getFloat("rate", 1f));
                boolean flush = Boolean.TRUE.equals(call.getBoolean("flush", false));
                if (flush) {
                    takeFocus();
                    if (!service) {
                        RelayService.start(getContext(), call.getString("title", "Media Hub"), call.getString("text", ""));
                        service = true;
                    }
                }
                JSArray items = call.getArray("items", new JSArray());
                int max = TextToSpeech.getMaxSpeechInputLength() - 1;
                for (int i = 0; i < items.length(); i++) {
                    JSONObject o = items.getJSONObject(i);
                    String text = o.getString("text");
                    if (text.length() > max) text = text.substring(0, max);
                    tts.speak(text, flush && i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, new Bundle(), o.getString("id"));
                }
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            quiet();
            call.resolve();
        });
    }

    private void quiet() {
        if (tts != null && ready) tts.stop();
        if (service) {
            RelayService.stop(getContext());
            service = false;
        }
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            if (focus != null) am.abandonAudioFocusRequest(focus);
            focus = null;
        } else am.abandonAudioFocus(onFocus);
    }

    private void takeFocus() {
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            if (focus != null) return;
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                    .setOnAudioFocusChangeListener(onFocus, main)
                    .build();
            am.requestAudioFocus(focus);
        } else am.requestAudioFocus(onFocus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
    }

    @Override
    protected void handleOnDestroy() {
        quiet();
        if (tts != null) tts.shutdown();
        tts = null;
        ready = false;
    }
}
