package app.universalmediahub.plugins;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;

/**
 * Sélecteur de vidéos et de musiques du téléphone : renvoie des adresses content:// lisibles par ExoPlayer
 * (MKV, DTS, HEVC…) et gardées d'un lancement à l'autre (autorisation persistante).
 */
@CapacitorPlugin(name = "MediaPicker")
public class MediaPickerPlugin extends Plugin {

    @PluginMethod
    public void pick(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        boolean books = Boolean.TRUE.equals(call.getBoolean("books", false));
        // Un jeu rétro n'a pas de type à lui : tout est proposé
        if (!Boolean.TRUE.equals(call.getBoolean("games", false))) i.putExtra(Intent.EXTRA_MIME_TYPES, books
            ? new String[] { "application/pdf", "application/epub+zip", "application/zip", "application/x-zip-compressed", "application/x-cbz", "application/x-cbr", "application/vnd.comicbook+zip", "application/vnd.comicbook-rar", "application/octet-stream" }
            : new String[] { "video/*", "audio/*", "application/x-matroska", "application/octet-stream" });
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(call, i, "onPicked");
        } catch (Exception e) {
            call.reject("no_picker");
        }
    }

    /** Le fichier est-il encore accessible (pas supprimé, autorisation toujours valable) ? */
    @PluginMethod
    public void check(PluginCall call) {
        String uri = call.getString("uri");
        JSObject ret = new JSObject();
        boolean ok = false;
        if (uri != null) {
            try (Cursor c = getContext().getContentResolver().query(Uri.parse(uri), null, null, null, null)) {
                ok = c != null && c.moveToFirst();
            } catch (Exception ignored) {
                ok = false;
            }
        }
        ret.put("ok", ok);
        call.resolve(ret);
    }

    /** Oublie un fichier : rend l'autorisation persistante */
    @PluginMethod
    public void release(PluginCall call) {
        String uri = call.getString("uri");
        if (uri != null) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
                /* déjà rendue */
            }
        }
        call.resolve();
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSArray files = new JSArray();
        Intent data = result.getData();
        if (data != null) {
            List<Uri> uris = new ArrayList<>();
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int k = 0; k < clip.getItemCount(); k++) uris.add(clip.getItemAt(k).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
            ContentResolver cr = getContext().getContentResolver();
            for (Uri u : uris) {
                try {
                    cr.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception ignored) {
                    /* certains fournisseurs ne l'autorisent pas : lisible pendant la session seulement */
                }
                JSObject f = new JSObject();
                f.put("uri", u.toString());
                String name = null;
                long size = -1;
                try (Cursor c = cr.query(u, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
                    if (c != null && c.moveToFirst()) {
                        name = c.getString(0);
                        if (!c.isNull(1)) size = c.getLong(1);
                    }
                } catch (Exception ignored) {
                    /* nom inconnu */
                }
                f.put("name", name != null ? name : u.getLastPathSegment());
                f.put("size", size);
                f.put("mime", cr.getType(u));
                files.put(f);
            }
        }
        JSObject ret = new JSObject();
        ret.put("files", files);
        call.resolve(ret);
    }
}
