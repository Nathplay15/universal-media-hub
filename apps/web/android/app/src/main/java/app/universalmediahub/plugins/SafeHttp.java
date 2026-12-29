package app.universalmediahub.plugins;

import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.TimeUnit;

import okhttp3.ConnectionSpec;
import okhttp3.Dispatcher;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;

/** Client web dont les identifiants ne quittent jamais leur serveur : ni par une redirection, ni par une liste de lecture */
final class SafeHttp {
    private SafeHttp() {}

    /** Serveur auquel les identifiants de la demande appartiennent */
    private static final class Home {
        final HttpUrl url;

        Home(HttpUrl url) {
            this.url = url;
        }
    }

    /** `home` : serveur des identifiants ; null = celui de chaque demande */
    static OkHttpClient.Builder guard(OkHttpClient.Builder b, HttpUrl home) {
        return b
            .addInterceptor(chain -> {
                Request r = chain.request();
                return chain.proceed(r.newBuilder().tag(Home.class, new Home(home != null ? home : r.url())).build());
            })
            // Appelé à chaque étape, redirections comprises
            .addNetworkInterceptor(chain -> {
                Request r = chain.request();
                Home h = r.tag(Home.class);
                if (h == null || Hop.same(h.url.url(), r.url().url())) return chain.proceed(r);
                Request.Builder n = r.newBuilder();
                for (String k : r.headers().names()) if (Hop.secret(k)) n.removeHeader(k);
                return chain.proceed(n.build());
            });
    }

    private static OkHttpClient media;

    /** Lecteurs vidéo et musique : mêmes délais et même tolérance qu'avant (vieux serveurs de la maison) */
    static synchronized OkHttpClient media(HttpUrl home) {
        if (media == null) {
            Dispatcher d = new Dispatcher();
            d.setMaxRequests(64);
            d.setMaxRequestsPerHost(32);
            media = new OkHttpClient.Builder()
                .dispatcher(d)
                .protocols(Collections.singletonList(Protocol.HTTP_1_1))
                .connectionSpecs(Arrays.asList(ConnectionSpec.MODERN_TLS, ConnectionSpec.COMPATIBLE_TLS, ConnectionSpec.CLEARTEXT))
                .connectTimeout(20, TimeUnit.SECONDS)
                .readTimeout(40, TimeUnit.SECONDS)
                .build();
        }
        return guard(media.newBuilder(), home).build();
    }
}
