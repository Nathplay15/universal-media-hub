package app.universalmediahub.plugins;

import android.app.DownloadManager;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.util.Iterator;

/**
 * Téléchargements hors ligne via le gestionnaire de téléchargements d'Android : tâche de fond,
 * notification, reprise après coupure réseau. Les fichiers vont dans le dossier propre à l'app
 * (aucune autorisation nécessaire, supprimés avec l'app).
 */
@CapacitorPlugin(name = "Downloads")
public class DownloadsPlugin extends Plugin {

    private DownloadManager dm() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }

    private File dir() {
        File d = getContext().getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (d == null) d = new File(getContext().getFilesDir(), "downloads");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    @PluginMethod
    public void start(PluginCall call) {
        String url = call.getString("url");
        String name = call.getString("fileName", "media");
        if (url == null || !url.matches("(?i)^https?://.*")) {
            call.reject("Adresse de téléchargement invalide");
            return;
        }
        name = name.replaceAll("[\\\\/:*?\"<>|#%\\n\\r]+", " ").trim();
        if (name.isEmpty()) name = "media";
        try {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            JSObject headers = call.getObject("headers", new JSObject());
            Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                r.addRequestHeader(k, headers.optString(k));
            }
            r.setTitle(call.getString("title", name));
            r.setDescription("MediaHub");
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setAllowedOverMetered(!Boolean.TRUE.equals(call.getBoolean("wifiOnly", false)));
            r.setAllowedOverRoaming(false);
            File target = new File(dir(), name);
            if (target.exists()) target.delete();
            r.setDestinationUri(Uri.fromFile(target));
            long id = dm().enqueue(r);
            JSObject o = new JSObject();
            o.put("id", id);
            o.put("path", target.getAbsolutePath());
            call.resolve(o);
        } catch (Exception e) {
            call.reject("Téléchargement impossible : " + e.getMessage());
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSArray ids = call.getArray("ids", new JSArray());
        JSArray out = new JSArray();
        if (ids.length() == 0) {
            JSObject r = new JSObject();
            r.put("items", out);
            call.resolve(r);
            return;
        }
        try {
            long[] list = new long[ids.length()];
            for (int i = 0; i < ids.length(); i++) list[i] = ids.getLong(i);
            try (Cursor c = dm().query(new DownloadManager.Query().setFilterById(list))) {
                while (c != null && c.moveToNext()) {
                    JSObject o = new JSObject();
                    o.put("id", c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)));
                    int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    String s = "queued";
                    if (st == DownloadManager.STATUS_RUNNING) s = "running";
                    else if (st == DownloadManager.STATUS_PAUSED) s = "paused";
                    else if (st == DownloadManager.STATUS_SUCCESSFUL) s = "done";
                    else if (st == DownloadManager.STATUS_FAILED) s = "failed";
                    o.put("state", s);
                    o.put("bytes", c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)));
                    o.put("total", c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)));
                    o.put("reason", c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)));
                    out.put(o);
                }
            }
            JSObject r = new JSObject();
            r.put("items", out);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        Long id = call.getLong("id");
        String path = call.getString("path");
        try {
            if (id != null && id > 0) dm().remove(id);
            if (path != null) {
                File f = new File(path);
                // Seulement dans le dossier de l'app
                if (f.getCanonicalPath().startsWith(dir().getCanonicalPath()) && f.exists()) f.delete();
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void space(PluginCall call) {
        File d = dir();
        long used = 0;
        File[] files = d.listFiles();
        if (files != null) for (File f : files) used += f.length();
        JSObject o = new JSObject();
        o.put("free", d.getUsableSpace());
        o.put("used", used);
        call.resolve(o);
    }
}
