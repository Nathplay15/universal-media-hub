package app.universalmediahub.plugins;

import android.annotation.SuppressLint;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;

import androidx.tvprovider.media.tv.TvContractCompat;
import androidx.tvprovider.media.tv.WatchNextProgram;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

import app.universalmediahub.MainActivity;

/**
 * Rangée « Continuer à regarder » de l'écran d'accueil Android TV / Google TV (Watch Next).
 * L'app y publie ses titres en cours ; un appui relance la lecture dans l'app.
 * Fire TV et les téléphones n'ont pas ce fournisseur : l'appel répond simplement supported = false.
 */
// Bibliothèque faite pour être appelée ainsi : ses méthodes sont marquées « privées » par erreur
@SuppressLint("RestrictedApi")
@CapacitorPlugin(name = "WatchNext")
public class WatchNextPlugin extends Plugin {

    @PluginMethod
    public void publish(PluginCall call) {
        JSArray arr = call.getArray("items", new JSArray());
        new Thread(() -> {
            JSObject r = new JSObject();
            if (Build.VERSION.SDK_INT < 26) {
                r.put("supported", false);
                call.resolve(r);
                return;
            }
            try {
                ContentResolver cr = getContext().getContentResolver();
                Map<String, Long> existing = new HashMap<>();
                try (Cursor c = cr.query(TvContractCompat.WatchNextPrograms.CONTENT_URI,
                        new String[] { TvContractCompat.WatchNextPrograms._ID, TvContractCompat.WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID },
                        null, null, null)) {
                    if (c == null) throw new IllegalStateException("no provider");
                    while (c.moveToNext()) {
                        String key = c.getString(1);
                        if (key != null) existing.put(key, c.getLong(0));
                    }
                }
                Set<String> keep = new HashSet<>();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    String key = o.optString("key");
                    if (key.isEmpty() || keep.contains(key)) continue;
                    keep.add(key);
                    Intent open = new Intent(getContext(), MainActivity.class);
                    open.setAction(Intent.ACTION_VIEW);
                    open.setData(Uri.parse("mediahub://watchnext/" + Uri.encode(key)));
                    open.putExtra(ResumeWidget.EXTRA_ROUTE, o.optString("route"));
                    WatchNextProgram.Builder b = new WatchNextProgram.Builder();
                    b.setType("episode".equals(o.optString("kind")) ? TvContractCompat.PreviewProgramColumns.TYPE_TV_EPISODE : TvContractCompat.PreviewProgramColumns.TYPE_MOVIE)
                        .setWatchNextType(TvContractCompat.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE)
                        .setLastEngagementTimeUtcMillis(o.optLong("updatedAt", System.currentTimeMillis()))
                        .setLastPlaybackPositionMillis((int) Math.min(Integer.MAX_VALUE, Math.max(0, o.optLong("positionMs"))))
                        .setDurationMillis((int) Math.min(Integer.MAX_VALUE, Math.max(0, o.optLong("durationMs"))))
                        .setTitle(o.optString("title"))
                        .setDescription(o.optString("subtitle"))
                        .setPosterArtAspectRatio(TvContractCompat.PreviewProgramColumns.ASPECT_RATIO_16_9)
                        .setIntentUri(Uri.parse(open.toUri(Intent.URI_INTENT_SCHEME)))
                        .setInternalProviderId(key);
                    String img = o.optString("image");
                    if (!img.isEmpty()) b.setPosterArtUri(Uri.parse(img));
                    ContentValues v = b.build().toContentValues();
                    Long id = existing.get(key);
                    if (id != null) cr.update(TvContractCompat.buildWatchNextProgramUri(id), v, null, null);
                    else cr.insert(TvContractCompat.WatchNextPrograms.CONTENT_URI, v);
                }
                for (Map.Entry<String, Long> e : existing.entrySet()) {
                    if (!keep.contains(e.getKey())) cr.delete(TvContractCompat.buildWatchNextProgramUri(e.getValue()), null, null);
                }
                r.put("supported", true);
            } catch (Exception e) {
                r.put("supported", false);
            }
            call.resolve(r);
        }).start();
    }
}
