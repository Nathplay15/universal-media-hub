package app.universalmediahub.plugins;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import okhttp3.Cache;
import okhttp3.CacheControl;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.Dispatcher;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Affiches gardées sur l'appareil : une image déjà vue s'affiche aussitôt, même après avoir fermé l'app ou sans réseau.
 * Aucune dépendance à Android : testable seul.
 */
class ImageStore {
    private final OkHttpClient http;
    /** En-têtes d'authentification par serveur (« http://hôte:port ») */
    private final Map<String, Map<String, String>> auth = new ConcurrentHashMap<>();

    ImageStore(File dir, long maxBytes) {
        Dispatcher d = new Dispatcher();
        d.setMaxRequests(24);
        d.setMaxRequestsPerHost(10);
        http = SafeHttp.guard(new OkHttpClient.Builder(), null)
                .dispatcher(d)
                .cache(new Cache(dir, maxBytes))
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .addNetworkInterceptor(chain -> {
                    Response r = chain.proceed(chain.request());
                    if (r.code() != 200) return r;
                    // L'adresse change avec l'image (étiquette, date) : inutile de redemander. Sinon, on revérifie après un jour.
                    String u = chain.request().url().toString();
                    boolean fixed = u.contains("tag=") || u.contains("ts=") || u.contains("/photo/:/transcode") || u.contains("image.tmdb.org");
                    return r.newBuilder()
                            .removeHeader("Pragma").removeHeader("Expires").removeHeader("Vary").removeHeader("Set-Cookie")
                            .header("Cache-Control", "max-age=" + (fixed ? 7776000 : 86400))
                            .build();
                })
                .build();
    }

    void setAuth(String origin, Map<String, String> headers) {
        auth.put(origin, headers == null ? Collections.emptyMap() : headers);
    }

    /** Rend la main tout de suite : le téléchargement commence, la lecture attendra les octets. Null si l'adresse n'est pas valable. */
    InputStream open(String url, String accept) {
        HttpUrl u = url == null ? null : HttpUrl.parse(url);
        if (u == null) return null;
        Request.Builder b = new Request.Builder().url(u).header("Accept", accept == null || accept.isEmpty() ? "image/webp,image/*,*/*;q=0.8" : accept);
        Map<String, String> h = auth.get(originOf(u));
        if (h != null) for (Map.Entry<String, String> e : h.entrySet()) b.header(e.getKey(), e.getValue());
        return new Pending(http, b.build());
    }

    static String originOf(HttpUrl u) {
        boolean def = u.port() == HttpUrl.defaultPort(u.scheme());
        String host = u.host().contains(":") ? "[" + u.host() + "]" : u.host();
        return u.scheme() + "://" + host + (def ? "" : ":" + u.port());
    }

    private static final class Pending extends InputStream implements Callback {
        private final OkHttpClient http;
        private final Request request;
        private final Call call;
        private final CountDownLatch ready = new CountDownLatch(1);
        private volatile Response response;
        private volatile IOException error;
        private volatile boolean closed;
        private InputStream in;

        Pending(OkHttpClient http, Request request) {
            this.http = http;
            this.request = request;
            call = http.newCall(request);
            call.enqueue(this);
        }

        @Override
        public void onFailure(Call c, IOException e) {
            Response old = null;
            if (!closed) {
                // Serveur injoignable : la copie gardée, même ancienne
                try {
                    old = http.newCall(request.newBuilder().cacheControl(CacheControl.FORCE_CACHE).build()).execute();
                } catch (IOException ignored) {
                    // rien en réserve
                }
            }
            if (old != null && old.code() == 200) done(old);
            else {
                if (old != null) old.close();
                error = e;
                ready.countDown();
            }
        }

        @Override
        public void onResponse(Call c, Response r) {
            done(r);
        }

        private void done(Response r) {
            ResponseBody body = r.body();
            MediaType t = body == null ? null : body.contentType();
            if (r.code() != 200 || body == null || (t != null && ("text".equals(t.type()) || "json".equals(t.subtype())))) {
                r.close();
                error = new IOException("HTTP " + r.code());
            } else response = r;
            ready.countDown();
            if (closed) r.close();
        }

        private InputStream body() throws IOException {
            if (in != null) return in;
            try {
                if (!ready.await(40, TimeUnit.SECONDS)) throw new IOException("timeout");
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException(e);
            }
            Response r = response;
            if (r == null || r.body() == null) throw error != null ? error : new IOException("vide");
            return in = r.body().byteStream();
        }

        @Override
        public int read() throws IOException {
            return body().read();
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            return body().read(b, off, len);
        }

        @Override
        public void close() {
            closed = true;
            Response r = response;
            if (r != null) r.close();
            // Image sortie de l'écran avant d'arriver : la place va aux suivantes
            else call.cancel();
        }
    }
}
