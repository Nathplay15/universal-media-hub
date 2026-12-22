package app.universalmediahub.plugins;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Parcelable;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Lecteur vidéo externe (VLC, MX Player, Just Player, Kodi…).
 * La vidéo est ouverte avec la position de départ, le titre et les sous-titres ; VLC, MX Player et Just Player
 * renvoient la position d'arrêt, ce qui garde « Reprendre la lecture » à jour.
 */
@CapacitorPlugin(name = "ExternalPlayer")
public class ExternalPlayerPlugin extends Plugin {

    /** Applications installées capables d'ouvrir une vidéo en http (Media Hub exclu) */
    @PluginMethod
    public void list(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Intent probe = new Intent(Intent.ACTION_VIEW);
        probe.setDataAndType(Uri.parse("http://127.0.0.1/video.mkv"), "video/*");
        List<ResolveInfo> res = pm.queryIntentActivities(probe, PackageManager.MATCH_DEFAULT_ONLY);
        JSArray out = new JSArray();
        Set<String> seen = new HashSet<>();
        String self = getContext().getPackageName();
        for (ResolveInfo r : res) {
            String pkg = r.activityInfo.packageName;
            if (pkg.equals(self) || !seen.add(pkg)) continue;
            JSObject o = new JSObject();
            o.put("id", pkg);
            o.put("name", String.valueOf(r.loadLabel(pm)));
            out.put(o);
        }
        JSObject ret = new JSObject();
        ret.put("apps", out);
        call.resolve(ret);
    }

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("url manquante");
            return;
        }
        String pkg = call.getString("app", "");
        String title = call.getString("title", "");
        JSONObject data = call.getData();
        long positionMs = Math.max(0, Math.round(data.optDouble("positionMs", 0)));
        Uri uri = Uri.parse(url);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "video/*");
        // Fichier du téléphone (content://) : le lecteur choisi reçoit le droit de le lire
        if ("content".equals(uri.getScheme())) i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (pkg != null && !pkg.isEmpty()) i.setPackage(pkg);
        i.putExtra("title", title);
        i.putExtra("forcename", title);
        i.putExtra("filename", title);
        i.putExtra("return_result", true);
        i.putExtra("secure_uri", true);
        // VLC lit la position en long, MX Player / Just Player en int
        if (pkg != null && pkg.startsWith("org.videolan")) {
            i.putExtra("position", positionMs);
            i.putExtra("from_start", positionMs == 0);
        } else {
            i.putExtra("position", (int) Math.min(Integer.MAX_VALUE, positionMs));
        }
        JSONArray subs = data.optJSONArray("subtitles");
        if (subs != null && subs.length() > 0) {
            Parcelable[] uris = new Parcelable[subs.length()];
            String[] names = new String[subs.length()];
            for (int k = 0; k < subs.length(); k++) {
                JSONObject s = subs.optJSONObject(k);
                uris[k] = Uri.parse(s != null ? s.optString("url") : "");
                names[k] = s != null ? s.optString("name") : "";
            }
            i.putExtra("subs", uris);
            i.putExtra("subs.name", names);
            i.putExtra("subs.filename", names);
            i.putExtra("subtitles_location", ((Uri) uris[0]).toString());
        }
        JSONObject headers = data.optJSONObject("headers");
        if (headers != null && headers.length() > 0) {
            String[] h = new String[headers.length() * 2];
            int k = 0;
            java.util.Iterator<String> it = headers.keys();
            while (it.hasNext()) {
                String key = it.next();
                h[k++] = key;
                h[k++] = headers.optString(key);
            }
            i.putExtra("headers", h);
        }
        try {
            startActivityForResult(call, i, "onResult");
        } catch (ActivityNotFoundException e) {
            if (pkg != null && !pkg.isEmpty()) {
                // L'application choisie a été désinstallée : on laisse Android proposer les lecteurs disponibles
                i.setPackage(null);
                try {
                    startActivityForResult(call, Intent.createChooser(i, title), "onResult");
                    return;
                } catch (ActivityNotFoundException ignored) {
                    /* aucun lecteur */
                }
            }
            call.reject("no_player");
        }
    }

    @ActivityCallback
    private void onResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        Intent d = result.getData();
        long pos = -1;
        long dur = -1;
        String endBy = "";
        if (d != null) {
            Bundle b = d.getExtras();
            if (b != null) {
                // VLC : extra_position / extra_duration (long) ; MX Player et Just Player : position / duration (int)
                pos = readLong(b, "extra_position", readLong(b, "position", -1));
                dur = readLong(b, "extra_duration", readLong(b, "duration", -1));
                Object e = b.get("end_by");
                if (e != null) endBy = String.valueOf(e);
            }
        }
        ret.put("positionMs", pos);
        ret.put("durationMs", dur);
        ret.put("endBy", endBy);
        ret.put("ok", result.getResultCode() == android.app.Activity.RESULT_OK);
        call.resolve(ret);
    }

    private static long readLong(Bundle b, String key, long def) {
        Object v = b.get(key);
        if (v instanceof Number) return ((Number) v).longValue();
        return def;
    }
}
