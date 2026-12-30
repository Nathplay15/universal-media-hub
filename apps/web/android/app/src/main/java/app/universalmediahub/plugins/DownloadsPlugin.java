package app.universalmediahub.plugins;

import android.app.DownloadManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.provider.MediaStore;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;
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
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * Téléchargements hors ligne via le gestionnaire de téléchargements d'Android : tâche de fond,
 * notification, reprise après coupure réseau. Les fichiers vont dans le dossier propre à l'app
 * (aucune autorisation nécessaire, supprimés avec l'app).
 */
@CapacitorPlugin(name = "Downloads")
public class DownloadsPlugin extends Plugin {
    /** Taille annoncée par le serveur (-1 si inconnue) ; getContentLengthLong n'existe qu'à partir d'Android 7 */
    static long length(java.net.URLConnection c) {
        try {
            String v = c.getHeaderField("Content-Length");
            return v == null ? -1 : Long.parseLong(v.trim());
        } catch (NumberFormatException e) {
            return -1;
        }
    }


    private DownloadManager dm() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }

    private File dir() {
        File d = getContext().getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (d == null) d = new File(getContext().getFilesDir(), "downloads");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** Mises à jour de l'app (APK), à part des films téléchargés */
    private File updatesDir() {
        File d = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "updates");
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
            JSObject headers = call.getObject("headers", new JSObject());
            Map<String, String> all = new HashMap<>();
            for (Iterator<String> keys = headers.keys(); keys.hasNext(); ) {
                String k = keys.next();
                all.put(k, headers.optString(k));
            }
            String at = Hop.settle(url, all);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(at));
            for (Map.Entry<String, String> h : all.entrySet()) r.addRequestHeader(h.getKey(), h.getValue());
            r.setTitle(call.getString("title", name));
            r.setDescription("MediaHub");
            r.setAllowedOverMetered(!Boolean.TRUE.equals(call.getBoolean("wifiOnly", false)));
            r.setAllowedOverRoaming(false);
            int volume = call.getInt("volume", 0);
            File target = new File("updates".equals(call.getString("folder")) ? updatesDir() : Storage.dir(getContext(), volume), name);
            if (target.exists()) target.delete();
            r.setDestinationUri(Uri.fromFile(target));
            // Android 16 : notre propre suivi en haut de l'écran, à la place de celui d'Android
            r.setNotificationVisibility(DownloadWatch.begin(getContext()) ? DownloadManager.Request.VISIBILITY_HIDDEN : DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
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
                    if (st == DownloadManager.STATUS_RUNNING) {
                        s = "running";
                        // Suivi arrêté (longue attente du Wi-Fi…) : il reprend avec le téléchargement
                        if (!DownloadWatch.running()) DownloadWatch.begin(getContext());
                    }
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
        long id = call.getData().optLong("id", 0);
        String path = call.getString("path");
        try {
            if (id > 0) dm().remove(id);
            if (path != null) {
                File f = new File(path);
                // Seulement dans le dossier de l'app
                String c = f.getCanonicalPath();
                if ((Storage.inside(getContext(), f) || c.startsWith(updatesDir().getCanonicalPath())) && f.exists()) HlsSaver.delete(f);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void space(PluginCall call) {
        File d = Storage.dir(getContext(), call.getInt("volume", 0));
        long used = 0;
        for (File r : Storage.roots(getContext())) {
            File[] files = r.listFiles();
            if (files != null) for (File f : files) used += f.length();
        }
        JSObject o = new JSObject();
        o.put("free", d.getUsableSpace());
        o.put("used", used);
        call.resolve(o);
    }

    /** Emplacements possibles : mémoire du téléphone, carte SD… */
    @PluginMethod
    public void volumes(PluginCall call) {
        JSArray out = new JSArray();
        java.util.List<File> roots = Storage.roots(getContext());
        for (int i = 0; i < roots.size(); i++) {
            File f = roots.get(i);
            JSObject o = new JSObject();
            o.put("index", i);
            o.put("removable", i > 0 && Storage.removable(f));
            o.put("mounted", i == 0 || Storage.isUsable(f));
            o.put("free", f.getUsableSpace());
            o.put("total", f.getTotalSpace());
            out.put(o);
        }
        JSObject r = new JSObject();
        r.put("items", out);
        call.resolve(r);
    }

    /** Ouvre l'installeur Android sur un APK téléchargé dans le dossier des mises à jour. */
    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        try {
            File f = new File(path == null ? "" : path);
            if (!f.exists() || !f.getCanonicalPath().startsWith(updatesDir().getCanonicalPath())) {
                call.reject("Fichier de mise à jour introuvable");
                return;
            }
            Context ctx = getContext();
            JSObject o = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
                // Première fois : Android demande d'autoriser l'app à installer des mises à jour
                Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
                s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(s);
                o.put("needsPermission", true);
                call.resolve(o);
                return;
            }
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            o.put("needsPermission", false);
            call.resolve(o);
        } catch (Exception e) {
            call.reject("Installation impossible : " + e.getMessage());
        }
    }

    /**
     * Enregistre un petit fichier texte (sauvegarde…) dans le dossier public Téléchargements/MediaHub,
     * visible dans l'app Fichiers. Avant Android 10, dossier de l'app (puis partage).
     */
    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "mediahub.json").replaceAll("[\\\\/:*?\"<>|\\n\\r]+", " ").trim();
        String text = call.getString("text", "");
        String mime = call.getString("mime", "application/json");
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        try {
            JSObject o = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MediaHub");
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("MediaStore");
                try (OutputStream os = cr.openOutputStream(uri)) {
                    if (os == null) throw new Exception("MediaStore");
                    os.write(bytes);
                }
                o.put("uri", uri.toString());
                o.put("location", Environment.DIRECTORY_DOWNLOADS + "/MediaHub/" + name);
                o.put("public", true);
            } else {
                File d = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "backups");
                if (!d.exists()) d.mkdirs();
                File f = new File(d, name);
                try (FileOutputStream os = new FileOutputStream(f)) {
                    os.write(bytes);
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
                o.put("uri", uri.toString());
                o.put("location", f.getAbsolutePath());
                o.put("public", false);
            }
            call.resolve(o);
        } catch (Exception e) {
            call.reject("Enregistrement impossible : " + e.getMessage());
        }
    }

    /** Image fabriquée par l'app (base64) : rangée dans la galerie */
    @PluginMethod
    public void savePicture(PluginCall call) {
        File tmp = new File(getContext().getCacheDir(), "picture-" + System.nanoTime());
        try {
            try (FileOutputStream os = new FileOutputStream(tmp)) {
                os.write(android.util.Base64.decode(call.getString("data", ""), android.util.Base64.DEFAULT));
            }
            call.resolve(publish(getContext(), tmp, call.getString("name", "mediahub.png"), "image/jpeg".equals(call.getString("mime")) ? "image/jpeg" : "image/png"));
        } catch (Exception e) {
            call.reject("Enregistrement impossible : " + e.getMessage());
        } finally {
            tmp.delete();
        }
    }

    /** Range une image ou une vidéo dans la galerie du téléphone (dossier MediaHub) et rend de quoi la partager */
    static JSObject publish(Context ctx, File f, String rawName, String mime) throws Exception {
        String name = rawName.replaceAll("[\\\\/:*?\"<>|\\n\\r]+", " ").trim();
        boolean video = mime.startsWith("video/");
        JSObject o = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver cr = ctx.getContentResolver();
            String dir = (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/MediaHub";
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, dir);
            Uri uri = cr.insert(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (uri == null) throw new Exception("MediaStore");
            try (java.io.InputStream in = new java.io.FileInputStream(f); OutputStream os = cr.openOutputStream(uri)) {
                if (os == null) throw new Exception("MediaStore");
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            }
            //noinspection ResultOfMethodCallIgnored
            f.delete();
            o.put("uri", uri.toString());
            o.put("location", dir + "/" + name);
            return o;
        }
        // Avant Android 10 : dans le dossier de l'app, à partager
        File d = new File(ctx.getExternalFilesDir(null), "captures");
        if (!d.exists()) d.mkdirs();
        File to = new File(d, name);
        if (!f.renameTo(to)) {
            try (java.io.InputStream in = new java.io.FileInputStream(f); OutputStream os = new FileOutputStream(to)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            }
        }
        o.put("uri", FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", to).toString());
        o.put("location", to.getAbsolutePath());
        return o;
    }

    /** Ouvre un fichier enregistré par saveFile avec l'app qui sait le lire (agenda pour un .ics…) */
    @PluginMethod
    public void openFile(PluginCall call) {
        String uri = call.getString("uri");
        String mime = call.getString("mime", "*/*");
        if (uri == null || !uri.startsWith("content://")) {
            call.reject("Fichier introuvable");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(Uri.parse(uri), mime);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(i, call.getString("title", "MediaHub"));
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Aucune app pour ouvrir ce fichier");
        }
    }

    /** Ouvre le menu de partage Android pour un fichier enregistré par saveFile */
    @PluginMethod
    public void shareFile(PluginCall call) {
        String uri = call.getString("uri");
        String mime = call.getString("mime", "application/json");
        if (uri == null || !uri.startsWith("content://")) {
            call.reject("Fichier introuvable");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType(mime);
            i.putExtra(Intent.EXTRA_STREAM, Uri.parse(uri));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(i, call.getString("title", "MediaHub"));
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Partage impossible : " + e.getMessage());
        }
    }
}
