package app.universalmediahub.plugins;

import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Écoute le son d'une vidéo : volume au fil du temps (coupures pub) et paroles (sous-titres), sur l'appareil */
@CapacitorPlugin(name = "Ear")
public class EarPlugin extends Plugin {
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private AudioScan levels;
    private AudioScan speech;
    private volatile int round = 0;

    /** Volume (0 à 127 dB sous le maximum), une mesure toutes les 50 ms */
    @PluginMethod
    public void levels(PluginCall call) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        if (levels != null) levels.stop();
        levels = new AudioScan(getContext(), call.getString("url", ""), call.getString("kind", "direct"), call.getObject("headers", new JSObject()), 0, 0, new AudioScan.Out() {
            private double sum = 0;
            private int n = 0;

            @Override
            public void hear(float[] m, int len, int rate, double at) {
                int step = Math.max(1, rate / 20);
                for (int i = 0; i < len; i++) {
                    sum += m[i] * m[i];
                    if (++n < step) continue;
                    double db = -10 * Math.log10(sum / n + 1e-13);
                    bytes.write((int) Math.max(0, Math.min(127, Math.round(db))));
                    sum = 0;
                    n = 0;
                }
            }

            @Override
            public void over(String error) {
                if (error != null) {
                    call.reject(error);
                    return;
                }
                JSObject o = new JSObject();
                o.put("step", 0.05);
                o.put("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
                call.resolve(o);
            }
        });
    }

    /* --------------------------------------------------------------- Paroles */

    private File dir(String lang) {
        return new File(getContext().getNoBackupFilesDir(), "voices/" + lang.replaceAll("[^a-z]", ""));
    }

    @PluginMethod
    public void voices(PluginCall call) {
        JSArray l = new JSArray();
        File[] all = new File(getContext().getNoBackupFilesDir(), "voices").listFiles();
        if (all != null) for (File f : all) if (new File(f, "ok").exists()) l.put(f.getName());
        JSObject o = new JSObject();
        o.put("list", l);
        call.resolve(o);
    }

    @PluginMethod
    public void removeVoice(PluginCall call) {
        String lang = call.getString("lang", "");
        if (lang.matches("[a-z]+")) wipe(dir(lang));
        call.resolve();
    }

    private static void wipe(File f) {
        File[] l = f.listFiles();
        if (l != null) for (File x : l) wipe(x);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** Télécharge le modèle d'une langue (30 à 80 Mo), une seule fois */
    @PluginMethod
    public void fetchVoice(PluginCall call) {
        String lang = call.getString("lang", "");
        String url = call.getString("url", "");
        if (!lang.matches("[a-z]+") || !url.startsWith("https://")) {
            call.reject("adresse");
            return;
        }
        work.execute(() -> {
            File to = dir(lang);
            try {
                wipe(to);
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(40000);
                if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
                long total = c.getContentLength();
                Counter in = new Counter(new BufferedInputStream(c.getInputStream(), 65536), total);
                unzip(in, to);
                if (!new File(to, "ok").createNewFile()) throw new IOException("écriture");
                call.resolve();
            } catch (Exception e) {
                wipe(to);
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    private final class Counter extends java.io.FilterInputStream {
        private final long total;
        private long got = 0;
        private int told = -1;

        Counter(InputStream in, long total) {
            super(in);
            this.total = total;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            int n = super.read(b, off, len);
            if (n > 0) got += n;
            int pct = total > 0 ? (int) (got * 100 / total) : 0;
            if (pct != told) {
                told = pct;
                JSObject o = new JSObject();
                o.put("percent", pct);
                notifyListeners("voice", o);
            }
            return n;
        }
    }

    /** L'archive contient un seul dossier : son contenu va directement dans `to` */
    static void unzip(InputStream in, File to) throws IOException {
        String root = to.getCanonicalPath() + File.separator;
        byte[] buf = new byte[65536];
        try (ZipInputStream z = new ZipInputStream(in)) {
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                int cut = e.getName().indexOf('/');
                String name = cut < 0 ? "" : e.getName().substring(cut + 1);
                if (name.isEmpty()) continue;
                File f = new File(to, name);
                if (!f.getCanonicalPath().startsWith(root)) throw new IOException("archive");
                if (e.isDirectory()) continue;
                File d = f.getParentFile();
                if (d != null && !d.isDirectory() && !d.mkdirs()) throw new IOException("écriture");
                try (FileOutputStream out = new FileOutputStream(f)) {
                    int n;
                    while ((n = z.read(buf)) > 0) out.write(buf, 0, n);
                }
            }
        }
    }

    /** Écrit ce qui se dit à partir de `startMs`, avec un peu d'avance sur la lecture (voir `ahead`) */
    @PluginMethod
    public void listen(PluginCall call) {
        String lang = call.getString("lang", "");
        double start = call.getData().optDouble("startMs", 0);
        stopSpeech();
        int mine = ++round;
        work.execute(() -> {
            try {
                Model model = new Model(dir(lang).getAbsolutePath());
                Recognizer rec = new Recognizer(model, 16000f);
                rec.setWords(true);
                getActivity().runOnUiThread(() -> {
                    if (mine != round) {
                        rec.close();
                        model.close();
                        return;
                    }
                    speech = new AudioScan(getContext(), call.getString("url", ""), call.getString("kind", "direct"), call.getObject("headers", new JSObject()), Math.round(start), call.getInt("track", 0), new Words(model, rec, mine));
                    speech.limit(start / 1000 + 90);
                    call.resolve();
                });
            } catch (Exception | LinkageError e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    /** Jusqu'où écouter (s) : suit la lecture */
    @PluginMethod
    public void ahead(PluginCall call) {
        if (speech != null) speech.limit(call.getData().optDouble("to", 0));
        call.resolve();
    }

    @PluginMethod
    public void hush(PluginCall call) {
        stopSpeech();
        call.resolve();
    }

    private void stopSpeech() {
        round++;
        if (speech != null) speech.stop();
        speech = null;
    }

    private final class Words implements AudioScan.Out {
        private final Model model;
        private final Recognizer rec;
        private final int mine;
        private double from = -1;
        private double phase = 0;
        private double sum = 0;
        private int count = 0;
        private boolean closed = false;

        Words(Model model, Recognizer rec, int mine) {
            this.model = model;
            this.rec = rec;
            this.mine = mine;
        }

        @Override
        public void hear(float[] m, int len, int rate, double at) {
            if (closed) return;
            if (mine != round) {
                shut();
                return;
            }
            if (from < 0) from = at;
            short[] pcm = new short[(int) (len * 16000L / rate) + 2];
            int n = 0;
            double step = 16000.0 / rate;
            for (int i = 0; i < len; i++) {
                sum += m[i];
                count++;
                phase += step;
                if (phase < 1) continue;
                phase -= 1;
                pcm[n++] = (short) Math.max(-32768, Math.min(32767, Math.round(sum / count * 32767)));
                sum = 0;
                count = 0;
            }
            if (rec.acceptWaveForm(pcm, n)) tell(rec.getResult());
        }

        private void tell(String json) {
            try {
                JSONArray w = new JSONObject(json).optJSONArray("result");
                if (w == null || w.length() == 0) return;
                JSObject o = new JSObject();
                o.put("from", from);
                o.put("words", w);
                notifyListeners("words", o);
            } catch (Exception ignored) {}
        }

        private void shut() {
            if (closed) return;
            closed = true;
            rec.close();
            model.close();
        }

        @Override
        public void over(String error) {
            if (!closed && error == null) tell(rec.getFinalResult());
            shut();
            if (mine != round) return;
            JSObject o = new JSObject();
            o.put("over", true);
            if (error != null) o.put("error", error);
            notifyListeners("words", o);
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopSpeech();
        if (levels != null) levels.stop();
        work.shutdown();
    }
}
