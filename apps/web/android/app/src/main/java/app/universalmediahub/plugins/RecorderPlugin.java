package app.universalmediahub.plugins;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

/** Enregistrement d'une chaîne sur l'appareil, tout de suite ou programmé */
@CapacitorPlugin(name = "Recorder")
public class RecorderPlugin extends Plugin {
    @PluginMethod
    public void add(PluginCall call) {
        try {
            JSObject r = new JSObject(call.getData().toString());
            int id = r.getInt("id");
            long now = System.currentTimeMillis();
            if (r.optLong("stop") <= now) {
                call.reject("stop");
                return;
            }
            r.put("path", new File(Storage.dir(getContext(), r.optInt("volume")), "rec-" + id + ".ts").getAbsolutePath());
            r.put("state", "planned");
            Recs.put(getContext(), id, r);
            if (r.optLong("start") <= now) Recs.begin(getContext(), id);
            else Recs.set(getContext(), id, r.optLong("start"));
            list(call);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void list(PluginCall call) {
        Recs.reschedule(getContext());
        JSArray out = new JSArray();
        JSONArray l = Recs.all(getContext());
        for (int i = 0; i < l.length(); i++) {
            JSONObject r = l.optJSONObject(i);
            if (r == null) continue;
            try {
                r.put("bytes", new File(r.optString("path")).length());
                // L'adresse contient souvent les identifiants de l'abonnement : elle reste ici
                r.remove("url");
                r.remove("headers");
            } catch (Exception ignored) {}
            out.put(r);
        }
        JSObject o = new JSObject();
        o.put("list", out);
        o.put("exact", Alarms.allowed(getContext()));
        call.resolve(o);
    }

    /** Arrête un enregistrement en cours : le début est gardé */
    @PluginMethod
    public void finish(PluginCall call) {
        RecordService.finish(call.getInt("id", 0));
        call.resolve();
    }

    /** Oublie un enregistrement ; `file` : supprime aussi ce qui a été enregistré */
    @PluginMethod
    public void forget(PluginCall call) {
        int id = call.getInt("id", 0);
        JSONObject r = Recs.find(getContext(), id);
        Recs.cancel(getContext(), id);
        Recs.put(getContext(), id, null);
        RecordService.finish(id);
        if (r != null && Boolean.TRUE.equals(call.getBoolean("file", false))) {
            File f = new File(r.optString("path"));
            //noinspection ResultOfMethodCallIgnored
            if (Storage.inside(getContext(), f)) f.delete();
        }
        call.resolve();
    }
}
