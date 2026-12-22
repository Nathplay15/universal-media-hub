package app.universalmediahub.plugins;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/** Affiches et images : demandées à « /_umh_img?u=… », servies depuis la réserve de l'appareil (ImageStore) */
@CapacitorPlugin(name = "Pictures")
public class PicturesPlugin extends Plugin {
    private static final String PATH = "/_umh_img";
    /** Une seule réserve pour toute l'app : deux ouvertures du même dossier l'abîmeraient */
    private static ImageStore store;

    private static synchronized ImageStore store(File cacheDir) {
        if (store == null) {
            // Petites box : jamais plus d'un dixième de la place libre
            long max = Math.max(30L << 20, Math.min(250L << 20, cacheDir.getUsableSpace() / 10));
            store = new ImageStore(new File(cacheDir, "pictures"), max);
        }
        return store;
    }

    @Override
    public void load() {
        ImageStore images = store(getContext().getCacheDir());
        String host = getBridge().getHost();
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!PATH.equals(u.getPath()) || host == null || !host.equals(u.getHost())) return super.shouldInterceptRequest(view, request);
                String src = u.getQueryParameter("u");
                Map<String, String> sent = request.getRequestHeaders();
                InputStream in = request.isForMainFrame() ? null : images.open(src, sent == null ? null : sent.get("Accept"));
                if (in == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), new java.io.ByteArrayInputStream(new byte[0]));
                Map<String, String> h = new HashMap<>();
                h.put("Cache-Control", "max-age=86400");
                h.put("X-Content-Type-Options", "nosniff");
                // Contenu venu d'ailleurs : une image, jamais une page qui s'exécute dans l'app
                h.put("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
                String path = src == null ? "" : src.replaceAll("[?#].*$", "").toLowerCase(java.util.Locale.ROOT);
                return new WebResourceResponse(path.endsWith(".svg") ? "image/svg+xml" : "image/jpeg", null, 200, "OK", h, in);
            }
        });
    }

    @PluginMethod
    public void auth(PluginCall call) {
        String origin = call.getString("origin");
        if (origin == null) {
            call.reject("origin");
            return;
        }
        Map<String, String> h = new HashMap<>();
        JSObject o = call.getObject("headers", new JSObject());
        for (Iterator<String> it = o.keys(); it.hasNext(); ) {
            String k = it.next();
            h.put(k, o.optString(k));
        }
        store(getContext().getCacheDir()).setAuth(origin, h);
        call.resolve();
    }
}
