package app.universalmediahub.plugins;

import android.content.Context;
import android.net.Uri;

import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Bibliothèque montrée dans la voiture (Android Auto) : une copie légère déposée par l'app (playlists, albums
 * récents, téléchargements, podcasts, radios), lisible sans l'ouvrir. { "root": [dossiers], "id": [titres] }
 */
final class CarLibrary {
    static final String ROOT = "root";
    static final String KEY = "car";
    private static JSONObject tree;
    /** Adresses des images par empreinte : ArtProvider ne sert que celles-là */
    private static Map<String, String> art = new HashMap<>();

    private CarLibrary() {}

    static synchronized boolean save(Context ctx, JSONObject t) {
        load(t);
        return SecureStore.put(ctx, KEY, t == null ? null : t.toString());
    }

    private static void load(JSONObject t) {
        tree = t == null ? new JSONObject() : t;
        Map<String, String> m = new HashMap<>();
        JSONArray names = tree.names();
        for (int i = 0; names != null && i < names.length(); i++) {
            JSONArray a = tree.optJSONArray(names.optString(i));
            for (int j = 0; a != null && j < a.length(); j++) {
                String u = a.optJSONObject(j) == null ? "" : a.optJSONObject(j).optString("art");
                if (u.startsWith("http")) m.put(hash(u), u);
            }
        }
        art = m;
    }

    private static synchronized JSONObject tree(Context ctx) {
        if (tree == null) {
            JSONObject t = null;
            try {
                String s = SecureStore.get(ctx, KEY);
                if (s != null) t = new JSONObject(s);
            } catch (Exception ignored) {}
            load(t);
        }
        return tree;
    }

    static String artUrl(Context ctx, String hash) {
        tree(ctx);
        return art.get(hash);
    }

    static String hash(String s) {
        return Integer.toHexString(s.hashCode()) + "-" + s.length();
    }

    static JSONArray raw(Context ctx, String id) {
        JSONArray a = tree(ctx).optJSONArray(id);
        return a == null ? new JSONArray() : a;
    }

    /** Contenu d'un dossier, présenté à la voiture (images servies par ArtProvider) */
    static List<MediaItem> children(Context ctx, String id) {
        List<MediaItem> out = new ArrayList<>();
        JSONArray a = raw(ctx, id);
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null) out.add(browse(ctx, o));
        }
        return out;
    }

    static MediaItem browse(Context ctx, JSONObject o) {
        boolean folder = o.optBoolean("folder");
        MediaMetadata.Builder m = new MediaMetadata.Builder()
            .setTitle(o.optString("title"))
            .setArtist(o.optString("artist"))
            .setSubtitle(o.optString("artist"))
            .setIsBrowsable(folder)
            .setIsPlayable(!folder)
            .setMediaType(folder ? MediaMetadata.MEDIA_TYPE_FOLDER_MIXED : MediaMetadata.MEDIA_TYPE_MUSIC);
        String u = o.optString("art");
        if (u.startsWith("http")) m.setArtworkUri(Uri.parse("content://" + ctx.getPackageName() + ".art/" + hash(u)));
        return new MediaItem.Builder().setMediaId(o.optString("id")).setMediaMetadata(m.build()).build();
    }

    /** Élément lisible par le lecteur (vraie adresse, image d'origine) */
    static MediaItem playable(JSONObject o) {
        MediaMetadata.Builder m = new MediaMetadata.Builder()
            .setTitle(o.optString("title"))
            .setArtist(o.optString("artist"))
            .setAlbumTitle(o.optString("album"))
            .setIsPlayable(true)
            .setIsBrowsable(false);
        String u = o.optString("art");
        if (u.startsWith("http")) m.setArtworkUri(Uri.parse(u));
        MediaItem.Builder b = new MediaItem.Builder().setMediaId(o.optString("id")).setUri(o.optString("url")).setMediaMetadata(m.build());
        if (o.optBoolean("hls")) b.setMimeType(androidx.media3.common.MimeTypes.APPLICATION_M3U8);
        return b.build();
    }

    /** Dossier et rang d'un titre : son identifiant est « dossier#rang » */
    static String folderOf(String mediaId) {
        int i = mediaId.lastIndexOf('#');
        return i < 0 ? "" : mediaId.substring(0, i);
    }

    static JSONObject find(Context ctx, String mediaId) {
        JSONArray names = tree(ctx).names();
        String folder = folderOf(mediaId);
        for (int i = 0; names != null && i < names.length(); i++) {
            String n = names.optString(i);
            if (!folder.isEmpty() && !n.equals(folder)) continue;
            JSONArray a = raw(ctx, n);
            for (int j = 0; j < a.length(); j++) {
                JSONObject o = a.optJSONObject(j);
                if (o != null && mediaId.equals(o.optString("id"))) return o;
            }
        }
        return null;
    }

    /** « Ok Google, mets … » : un dossier au bon nom (en entier), sinon les titres qui correspondent */
    static JSONArray search(Context ctx, String query) {
        String q = query.toLowerCase(Locale.ROOT).trim();
        JSONArray hits = new JSONArray();
        JSONArray names = tree(ctx).names();
        for (int pass = 0; pass < 2 && hits.length() == 0; pass++) {
            for (int i = 0; names != null && i < names.length() && hits.length() < 100; i++) {
                JSONArray a = raw(ctx, names.optString(i));
                for (int j = 0; j < a.length(); j++) {
                    JSONObject o = a.optJSONObject(j);
                    if (o == null || o.optBoolean("folder") != (pass == 0)) continue;
                    String t = (o.optString("title") + " " + o.optString("artist")).toLowerCase(Locale.ROOT);
                    if (!t.contains(q)) continue;
                    if (pass == 0) {
                        JSONArray in = raw(ctx, o.optString("id"));
                        if (in.length() > 0 && !in.optJSONObject(0).optBoolean("folder")) return in;
                    } else hits.put(o);
                }
            }
        }
        return hits;
    }
}
