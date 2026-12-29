package app.universalmediahub.plugins;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.Map;

/** Redirections suivies à la main : les identifiants d'un serveur ne partent jamais vers un autre */
final class Hop {
    private Hop() {}

    /** En-tête qui ouvre un compte (jeton, cookie, mot de passe), à la différence de User-Agent ou Referer */
    static boolean secret(String header) {
        String h = header.toLowerCase(Locale.ROOT);
        return h.contains("auth") || h.contains("token") || h.contains("cookie") || h.contains("key") || h.contains("secret") || h.contains("session");
    }

    /** Même machine, sans perdre le chiffrement : http vers https est permis, l'inverse non */
    static boolean same(URL from, URL to) {
        if (!from.getHost().equalsIgnoreCase(to.getHost())) return false;
        return !("https".equalsIgnoreCase(from.getProtocol()) && "http".equalsIgnoreCase(to.getProtocol()));
    }

    static void headers(HttpURLConnection c, Map<String, String> headers, URL from, URL to) {
        boolean same = same(from, to);
        for (Map.Entry<String, String> h : headers.entrySet()) if (same || !secret(h.getKey())) c.setRequestProperty(h.getKey(), h.getValue());
    }
}
