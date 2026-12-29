package app.universalmediahub.plugins;

import java.io.IOException;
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

    /** Demande simple, redirections suivies une par une */
    static HttpURLConnection open(String url, Map<String, String> headers, int connectMs, int readMs) throws IOException {
        URL from = new URL(url);
        URL at = from;
        for (int hop = 0; ; hop++) {
            HttpURLConnection c = (HttpURLConnection) at.openConnection();
            c.setConnectTimeout(connectMs);
            c.setReadTimeout(readMs);
            c.setInstanceFollowRedirects(false);
            headers(c, headers, from, at);
            int code = c.getResponseCode();
            String to = c.getHeaderField("Location");
            if (code < 300 || code >= 400 || to == null || hop >= 5) return c;
            c.disconnect();
            at = new URL(at, to);
        }
    }

    /**
     * Téléchargements d'Android : le système suit les redirections avec tous les en-têtes. S'il y en a une vers un autre
     * serveur, on lui donne directement l'adresse d'arrivée, et les identifiants sont retirés de `headers`.
     */
    static String settle(String url, Map<String, String> headers) {
        boolean any = false;
        for (String k : headers.keySet()) any |= secret(k);
        if (!any) return url;
        try {
            URL from = new URL(url);
            URL at = from;
            for (int hop = 0; hop < 6; hop++) {
                String to = next(at, from, headers);
                if (to == null) return url;
                at = new URL(at, to);
                if (same(from, at)) continue;
                for (java.util.Iterator<String> it = headers.keySet().iterator(); it.hasNext(); ) if (secret(it.next())) it.remove();
                return at.toString();
            }
        } catch (IOException ignored) {} // serveur muet : le téléchargement dira lui-même ce qui ne va pas
        return url;
    }

    /** Où cette adresse renvoie, ou null. HEAD d'abord ; un serveur qui ne sait pas répondre reçoit une vraie demande, d'un octet. */
    private static String next(URL at, URL from, Map<String, String> headers) throws IOException {
        for (boolean head : new boolean[] { true, false }) {
            HttpURLConnection c = (HttpURLConnection) at.openConnection();
            try {
                c.setRequestMethod(head ? "HEAD" : "GET");
                c.setConnectTimeout(5000);
                c.setReadTimeout(5000);
                c.setInstanceFollowRedirects(false);
                headers(c, headers, from, at);
                // Certains serveurs ajoutent un contenu à une réponse HEAD : il brouillerait la demande suivante
                c.setRequestProperty("Connection", "close");
                if (!head) c.setRequestProperty("Range", "bytes=0-0");
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) return c.getHeaderField("Location");
                if (code < 300) return null;
            } catch (IOException e) {
                if (!head) throw e;
            } finally {
                c.disconnect();
            }
        }
        return null;
    }
}
