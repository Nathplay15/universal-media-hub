package app.universalmediahub.plugins;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Widget d'écran d'accueil « Reprendre » : l'app lui envoie ses derniers éléments en cours
 * (titre, sous-titre, progression, image) ; un appui rouvre l'app sur la fiche.
 */
@CapacitorPlugin(name = "HomeWidget")
public class WidgetPlugin extends Plugin {
    static final String PREFS = "umh_widget";
    static WidgetPlugin instance;
    static String pendingRoute;

    @Override
    public void load() {
        instance = this;
    }

    /** Appelé par MainActivity quand l'app est ouverte depuis le widget */
    public static void deliver(String route) {
        if (route == null || !route.startsWith("/")) return;
        if (instance != null) {
            JSObject o = new JSObject();
            o.put("route", route);
            instance.notifyListeners("open", o, true);
        } else {
            pendingRoute = route;
        }
    }

    static File dir(Context ctx) {
        File d = new File(ctx.getFilesDir(), "widget");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** Couleur d'accent du fond d'écran (Material You, Android 12+) */
    @PluginMethod
    public void systemAccent(PluginCall call) {
        JSObject r = new JSObject();
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            int c = getContext().getColor(android.R.color.system_accent1_400);
            r.put("color", String.format("#%06x", c & 0xFFFFFF));
        }
        call.resolve(r);
    }

    /** Feuille de partage Android (lien, texte) */
    @PluginMethod
    public void share(PluginCall call) {
        android.content.Intent send = new android.content.Intent(android.content.Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(android.content.Intent.EXTRA_TEXT, call.getString("text", ""));
        String subject = call.getString("title");
        if (subject != null) send.putExtra(android.content.Intent.EXTRA_SUBJECT, subject);
        android.content.Intent chooser = android.content.Intent.createChooser(send, subject);
        chooser.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void consumeLaunch(PluginCall call) {
        JSObject r = new JSObject();
        if (pendingRoute != null) r.put("route", pendingRoute);
        pendingRoute = null;
        call.resolve(r);
    }

    @PluginMethod
    public void update(PluginCall call) {
        final JSArray items = call.getArray("items", new JSArray());
        final String title = call.getString("title", "");
        final String empty = call.getString("empty", "");
        final String prefix = "upcoming".equals(call.getString("kind", "")) ? "up_" : "";
        final Context ctx = getContext();
        new Thread(() -> {
            try {
                JSONArray out = new JSONArray();
                for (int i = 0; i < Math.min(items.length(), ResumeWidget.ROWS); i++) {
                    JSONObject it = items.getJSONObject(i);
                    JSONObject o = new JSONObject();
                    o.put("title", it.optString("title"));
                    o.put("sub", it.optString("sub"));
                    o.put("route", it.optString("route"));
                    o.put("progress", it.optDouble("progress", 0));
                    File f = new File(dir(ctx), prefix + "img" + i + ".jpg");
                    f.delete();
                    String img = it.optString("image", "");
                    if (img.matches("(?i)^https?://.*") && fetchThumb(img, f)) o.put("file", f.getAbsolutePath());
                    out.put(o);
                }
                SharedPreferences.Editor e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
                e.putString(prefix + "items", out.toString());
                e.putString(prefix + "title", title);
                e.putString(prefix + "empty", empty);
                e.apply();
                ResumeWidget.refresh(ctx, prefix);
                call.resolve();
            } catch (Exception ex) {
                call.reject(ex.getMessage());
            }
        }).start();
    }

    /** Commande d'un bouton du widget « En cours » vers le lecteur audio de l'app */
    void notifyNow(JSObject o) {
        notifyListeners("command", o, true);
    }

    /** État du lecteur audio pour le widget « En cours » (image téléchargée seulement quand elle change) */
    @PluginMethod
    public void nowPlaying(PluginCall call) {
        final String title = call.getString("title", "");
        final String sub = call.getString("sub", "");
        final boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        final String image = call.getString("image", "");
        final Context ctx = getContext();
        new Thread(() -> {
            try {
                SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                SharedPreferences.Editor e = prefs.edit();
                e.putString("now_title", title);
                e.putString("now_sub", sub);
                e.putBoolean("now_playing", playing);
                if (!image.equals(prefs.getString("now_image", ""))) {
                    File f = new File(dir(ctx), "now.jpg");
                    f.delete();
                    boolean ok = image.matches("(?i)^https?://.*") && fetchThumb(image, f);
                    e.putString("now_image", image);
                    e.putString("now_file", ok ? f.getAbsolutePath() : "");
                }
                e.apply();
                NowPlayingWidget.refresh(ctx);
                call.resolve();
            } catch (Exception ex) {
                call.reject(ex.getMessage());
            }
        }).start();
    }

    /** Télécharge et réduit l'image (~320 px de large) pour rester sous la limite des widgets */
    private static boolean fetchThumb(String url, File f) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(12000);
            if (c.getResponseCode() / 100 != 2) return false;
            byte[] data;
            try (InputStream in = c.getInputStream()) {
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    bo.write(buf, 0, n);
                    if (bo.size() > 8 * 1024 * 1024) return false;
                }
                data = bo.toByteArray();
            }
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, o);
            int s = 1;
            while (o.outWidth / (s * 2) >= 320) s *= 2;
            o = new BitmapFactory.Options();
            o.inSampleSize = s;
            Bitmap b = BitmapFactory.decodeByteArray(data, 0, data.length, o);
            if (b == null) return false;
            if (b.getWidth() > 400) {
                Bitmap r = Bitmap.createScaledBitmap(b, 400, Math.max(1, b.getHeight() * 400 / b.getWidth()), true);
                if (r != b) b.recycle();
                b = r;
            }
            try (FileOutputStream os = new FileOutputStream(f)) {
                b.compress(Bitmap.CompressFormat.JPEG, 85, os);
            }
            b.recycle();
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
