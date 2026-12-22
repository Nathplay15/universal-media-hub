package app.universalmediahub.plugins;

import android.content.Intent;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

/** Commandes de l'app vers le lecteur de musique (MusicEngine), événements en retour sous le nom « event » */
@CapacitorPlugin(name = "Music")
public class MusicPlugin extends Plugin {
    private interface Action {
        void run(MusicEngine e) throws Exception;
    }

    @Override
    public void load() {
        MusicEngine.listener = (type, o) -> notifyListeners("event", o);
        if (MusicEngine.instance != null) MusicEngine.instance.events = MusicEngine.listener;
    }

    private void ui(PluginCall call, Action a) {
        getActivity().runOnUiThread(() -> {
            try {
                MusicEngine e = MusicEngine.get(getContext());
                if (e.events == null) e.events = MusicEngine.listener;
                a.run(e);
            } catch (Exception x) {
                call.reject("Musique : " + x.getMessage());
            }
        });
    }

    @PluginMethod
    public void load(PluginCall call) {
        ui(call, (e) -> {
            JSObject d = call.getData();
            e.load(d, Math.round(d.optDouble("startMs", 0)), d.optBoolean("play", false));
            try {
                getContext().startService(new Intent(getContext(), MusicService.class));
            } catch (Exception ignored) {} // déjà lancé, ou app en arrière-plan : la lecture marche quand même
            call.resolve();
        });
    }

    @PluginMethod
    public void setNext(PluginCall call) {
        ui(call, (e) -> {
            e.setNext(call.getArray("items", new JSArray()));
            call.resolve();
        });
    }

    @PluginMethod
    public void advance(PluginCall call) {
        ui(call, (e) -> {
            JSObject r = new JSObject();
            r.put("ok", e.advance(call.getString("token", ""), (float) call.getData().optDouble("volume", 1)));
            call.resolve(r);
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        ui(call, (e) -> {
            e.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        ui(call, (e) -> {
            e.player.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        ui(call, (e) -> {
            e.player.seekTo(Math.max(0, Math.round(call.getData().optDouble("ms", 0))));
            call.resolve();
        });
    }

    @PluginMethod
    public void setRate(PluginCall call) {
        ui(call, (e) -> {
            e.player.setPlaybackSpeed((float) Math.max(0.25, Math.min(4, call.getData().optDouble("rate", 1))));
            call.resolve();
        });
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        ui(call, (e) -> {
            e.volume((float) Math.max(0, Math.min(1, call.getData().optDouble("volume", 1))), Math.round(call.getData().optDouble("fadeMs", 0)));
            call.resolve();
        });
    }

    @PluginMethod
    public void setEq(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSONArray g = call.getArray("gains", new JSArray());
            float[] f = new float[g.length()];
            for (int i = 0; i < f.length; i++) f[i] = (float) g.optDouble(i, 0);
            MusicEngine.equalizer(Boolean.TRUE.equals(call.getBoolean("on", false)), f, (float) call.getData().optDouble("preamp", 0));
            call.resolve();
        });
    }

    /** Podcasts : ExoPlayer saute l'essentiel des blancs */
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    @PluginMethod
    public void setSkipSilence(PluginCall call) {
        ui(call, (e) -> {
            e.player.setSkipSilenceEnabled(Boolean.TRUE.equals(call.getBoolean("on", false)));
            call.resolve();
        });
    }

    /** Son d'ambiance fabriqué par l'app, gardé en cache pour être lu en boucle */
    @PluginMethod
    public void saveSound(PluginCall call) {
        String name = call.getString("name", "son").replaceAll("[^a-z0-9-]", "");
        String data = call.getString("data", "");
        new Thread(() -> {
            try {
                java.io.File d = new java.io.File(getContext().getCacheDir(), "sounds");
                if (!d.isDirectory() && !d.mkdirs()) throw new java.io.IOException("cache");
                java.io.File f = new java.io.File(d, name + ".wav");
                try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) {
                    o.write(android.util.Base64.decode(data, android.util.Base64.DEFAULT));
                }
                JSObject r = new JSObject();
                r.put("url", android.net.Uri.fromFile(f).toString());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Son : " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        ui(call, (e) -> {
            e.stop();
            call.resolve();
        });
    }

    @PluginMethod
    public void state(PluginCall call) {
        // Rien n'a encore joué : inutile de créer le lecteur pour le dire
        if (MusicEngine.instance == null) {
            JSObject o = new JSObject();
            o.put("mode", "");
            o.put("playing", false);
            o.put("position", 0);
            o.put("index", 0);
            call.resolve(o);
            return;
        }
        ui(call, (e) -> call.resolve(e.state()));
    }

    /** Bibliothèque pour la voiture (null = l'effacer) */
    @PluginMethod
    public void setLibrary(PluginCall call) {
        JSONObject t = call.getData().optJSONObject("tree");
        new Thread(() -> {
            boolean ok = CarLibrary.save(getContext(), t);
            getActivity().runOnUiThread(() -> {
                MusicEngine e = MusicEngine.instance;
                if (e != null) e.session.notifyChildrenChanged(CarLibrary.ROOT, CarLibrary.raw(getContext(), CarLibrary.ROOT).length(), null);
            });
            if (ok) call.resolve();
            else call.reject("Coffre Android indisponible");
        }).start();
    }

    @Override
    protected void handleOnDestroy() {
        MusicEngine.listener = null;
        MusicEngine e = MusicEngine.instance;
        if (e == null) return;
        e.events = null;
        // Sans l'app, plus personne ne choisit les titres suivants ; en voiture, la file est déjà complète
        if (!e.car) {
            e.stop();
            getContext().stopService(new Intent(getContext(), MusicService.class));
        }
    }
}
