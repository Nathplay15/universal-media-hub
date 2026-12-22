package app.universalmediahub.plugins;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Petits serveurs web servis par l'appareil sur le Wi-Fi (adresse affichée en QR code) :
 * - « pair » : le téléphone remplit un formulaire et la TV ajoute la source ;
 * - « remote » : télécommande dans le navigateur du téléphone, et envoi d'une vidéo depuis l'app du téléphone.
 * - « guest » : page des invités (recherche et envoi d'un titre, rien d'autre).
 * Un jeton dans l'adresse empêche un autre appareil du réseau d'envoyer quoi que ce soit.
 */
@CapacitorPlugin(name = "Pair")
public class PairPlugin extends Plugin {

    private static final class Srv {
        ServerSocket socket;
        String token = "";
        String page = "";
        String done = "";
        String info = "{}";
        final AtomicInteger denied = new AtomicInteger();
        /** Affiches montrées aux invités : ils n'en voient jamais l'adresse, qui peut contenir une clé */
        final Map<String, String> images = Collections.synchronizedMap(new LinkedHashMap<String, String>() {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, String> e) {
                return size() > 500;
            }
        });
    }

    /** Questions des invités en attente d'une réponse de l'interface */
    private final Map<String, BlockingQueue<String>> asks = new ConcurrentHashMap<>();

    private final Map<String, Srv> servers = new HashMap<>();

    @PluginMethod
    public void start(PluginCall call) {
        String id = call.getString("id", "pair");
        stopServer(id);
        String ip = localIp();
        if (ip == null) {
            call.reject("Pas de connexion Wi-Fi");
            return;
        }
        Srv srv = new Srv();
        srv.page = call.getString("page", "");
        srv.done = call.getString("done", "OK");
        srv.info = call.getString("info", "{}");
        String tok = call.getString("token", "");
        if (tok == null || tok.length() < 6) {
            byte[] b = new byte[9];
            new SecureRandom().nextBytes(b);
            StringBuilder t = new StringBuilder();
            for (byte x : b) t.append(String.format("%02x", x));
            tok = t.toString();
        }
        srv.token = tok;
        int[] ports = "guest".equals(id) ? new int[] {8743, 8744, 8745, 0} : "remote".equals(id) ? new int[] {8740, 8741, 8742, 0} : new int[] {8737, 8738, 8739, 0};
        try {
            ServerSocket s = null;
            // Port fixe si possible (adresse stable), sinon le système en choisit un
            for (int p : ports) {
                try {
                    s = new ServerSocket(p);
                    break;
                } catch (Exception ignored) {}
            }
            if (s == null) throw new Exception("port");
            srv.socket = s;
            synchronized (servers) {
                servers.put(id, srv);
            }
            final ServerSocket sock = s;
            final String sid = id;
            Thread th = new Thread(() -> {
                while (!sock.isClosed()) {
                    try {
                        Socket c = sock.accept();
                        new Thread(() -> handle(sid, srv, c)).start();
                    } catch (Exception e) {
                        break;
                    }
                }
            });
            th.setDaemon(true);
            th.start();
            JSObject r = new JSObject();
            r.put("url", "http://" + ip + ":" + s.getLocalPort() + "/?k=" + srv.token);
            r.put("ip", ip);
            r.put("port", s.getLocalPort());
            r.put("token", srv.token);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Serveur Wi-Fi : " + e.getMessage());
        }
    }

    /** Met à jour l'état renvoyé par GET /info (titre en cours…) sans redémarrer le serveur */
    @PluginMethod
    public void setInfo(PluginCall call) {
        String id = call.getString("id", "remote");
        synchronized (servers) {
            Srv s = servers.get(id);
            if (s != null) s.info = call.getString("info", "{}");
        }
        call.resolve();
    }

    /** Réponse de l'interface à une question « ask » ; images : nom court → vraie adresse */
    @PluginMethod
    public void reply(PluginCall call) {
        Srv s;
        synchronized (servers) {
            s = servers.get(call.getString("id", "guest"));
        }
        JSObject img = call.getObject("images", new JSObject());
        if (s != null) for (Iterator<String> it = img.keys(); it.hasNext(); ) {
            String k = it.next();
            s.images.put(k, img.optString(k));
        }
        BlockingQueue<String> q = asks.remove(call.getString("rid", ""));
        if (q != null) q.offer(call.getString("body", "{}"));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopServer(call.getString("id", "pair"));
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (servers) {
            for (String k : servers.keySet().toArray(new String[0])) stopServer(k);
        }
    }

    private void stopServer(String id) {
        Srv s;
        synchronized (servers) {
            s = servers.remove(id);
        }
        if (s == null) return;
        try {
            if (s.socket != null) s.socket.close();
        } catch (Exception ignored) {}
    }

    private void handle(String id, Srv srv, Socket c) {
        try (Socket sock = c) {
            sock.setSoTimeout(15000);
            InputStream in = new BufferedInputStream(sock.getInputStream());
            String head = readHead(in);
            if (head == null) return;
            String[] lines = head.split("\r\n");
            String[] req = lines[0].split(" ");
            if (req.length < 2) return;
            String method = req[0];
            String path = req[1];
            int len = 0;
            for (String l : lines) {
                int i = l.indexOf(':');
                if (i > 0 && l.substring(0, i).trim().equalsIgnoreCase("content-length")) {
                    try {
                        len = Integer.parseInt(l.substring(i + 1).trim());
                    } catch (NumberFormatException ignored) {}
                }
            }
            OutputStream out = sock.getOutputStream();
            if ("OPTIONS".equals(method)) {
                respond(out, 204, "text/plain", "");
                return;
            }
            if (!hasToken(path, srv.token)) {
                // Essais répétés d'un mauvais code : on ralentit
                int n = srv.denied.incrementAndGet();
                if (n > 20) Thread.sleep(Math.min(5000, 250L * (n - 20)));
                respond(out, 403, "text/plain; charset=utf-8", "Forbidden");
                return;
            }
            if ("GET".equals(method)) {
                if (path.startsWith("/ask")) ask(id, path, out);
                else if (path.startsWith("/img")) image(srv, param(path, "i"), out);
                else if (path.startsWith("/info")) respond(out, 200, "application/json; charset=utf-8", srv.info);
                else respond(out, 200, "text/html; charset=utf-8", srv.page);
                return;
            }
            if ("POST".equals(method) && len > 0 && len < 65536) {
                byte[] body = new byte[len];
                int n = 0;
                while (n < len) {
                    int r = in.read(body, n, len - n);
                    if (r < 0) break;
                    n += r;
                }
                JSObject fields = new JSObject();
                for (String kv : new String(body, 0, n, StandardCharsets.UTF_8).split("&")) {
                    int i = kv.indexOf('=');
                    if (i <= 0) continue;
                    String k = URLDecoder.decode(kv.substring(0, i), "UTF-8");
                    String v = URLDecoder.decode(kv.substring(i + 1), "UTF-8");
                    fields.put(k, v);
                }
                JSObject ev = new JSObject();
                ev.put("id", id);
                ev.put("fields", fields);
                notifyListeners("submit", ev);
                respond(out, 200, "text/html; charset=utf-8", srv.done);
                return;
            }
            respond(out, 400, "text/plain; charset=utf-8", "Bad request");
        } catch (Exception ignored) {}
    }

    /** Question posée à l'interface (recherche d'un invité) : on attend sa réponse */
    private void ask(String id, String path, OutputStream out) throws Exception {
        if (asks.size() >= 8) {
            respond(out, 400, "text/plain; charset=utf-8", "Busy");
            return;
        }
        String rid = UUID.randomUUID().toString();
        BlockingQueue<String> q = new ArrayBlockingQueue<>(1);
        asks.put(rid, q);
        try {
            JSObject ev = new JSObject();
            ev.put("id", id);
            ev.put("rid", rid);
            ev.put("q", param(path, "q"));
            notifyListeners("ask", ev);
            String body = q.poll(14, TimeUnit.SECONDS);
            respond(out, 200, "application/json; charset=utf-8", body == null ? "{}" : body);
        } finally {
            asks.remove(rid);
        }
    }

    private static final int MAX_IMAGE = 4 * 1024 * 1024;

    private static void image(Srv srv, String name, OutputStream out) throws Exception {
        String url = srv.images.get(name);
        if (url == null || !url.matches("(?i)https?://.*")) {
            respond(out, 404, "text/plain", "");
            return;
        }
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(6000);
            c.setReadTimeout(8000);
            String type = c.getContentType();
            if (c.getResponseCode() != 200 || type == null || !type.startsWith("image/") || type.contains("svg")) {
                respond(out, 404, "text/plain", "");
                return;
            }
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            InputStream in = c.getInputStream();
            for (int n; (n = in.read(buf)) > 0; ) {
                b.write(buf, 0, n);
                if (b.size() > MAX_IMAGE) return;
            }
            out.write(("HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\nContent-Length: " + b.size() + "\r\nCache-Control: private, max-age=3600\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            b.writeTo(out);
            out.flush();
        } finally {
            c.disconnect();
        }
    }

    private static String param(String path, String name) throws Exception {
        int q = path.indexOf('?');
        if (q >= 0) for (String kv : path.substring(q + 1).split("&")) {
            if (kv.startsWith(name + "=")) return URLDecoder.decode(kv.substring(name.length() + 1), "UTF-8");
        }
        return "";
    }

    /** Le jeton est un paramètre exact de l'adresse (k=…), pas un simple morceau */
    private static boolean hasToken(String path, String token) {
        int q = path.indexOf('?');
        if (q < 0 || token.isEmpty()) return false;
        for (String kv : path.substring(q + 1).split("&")) {
            if (kv.equals("k=" + token)) return true;
        }
        return false;
    }

    private static String readHead(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int prev3 = -1, prev2 = -1, prev1 = -1, cur;
        while ((cur = in.read()) != -1) {
            b.write(cur);
            if (prev3 == '\r' && prev2 == '\n' && prev1 == '\r' && cur == '\n') break;
            prev3 = prev2;
            prev2 = prev1;
            prev1 = cur;
            if (b.size() > 16384) return null;
        }
        return b.size() == 0 ? null : b.toString("UTF-8");
    }

    private static void respond(OutputStream out, int code, String type, String body) throws Exception {
        byte[] data = body.getBytes(StandardCharsets.UTF_8);
        String status = code == 200 ? "OK" : code == 204 ? "No Content" : code == 403 ? "Forbidden" : code == 404 ? "Not Found" : "Bad Request";
        String h = "HTTP/1.1 " + code + " " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + data.length
                + "\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type"
                + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
        out.write(h.getBytes(StandardCharsets.UTF_8));
        out.write(data);
        out.flush();
    }

    /** Adresse IPv4 locale (Wi-Fi ou Ethernet de la box TV) */
    private static String localIp() {
        try {
            String fallback = null;
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress()) continue;
                    String ip = a.getHostAddress();
                    String name = ni.getName();
                    if (name.startsWith("wlan") || name.startsWith("eth")) return ip;
                    if (a.isSiteLocalAddress() && fallback == null) fallback = ip;
                }
            }
            return fallback;
        } catch (Exception e) {
            return null;
        }
    }
}
