package app.universalmediahub.plugins;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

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
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Petits serveurs web servis par l'appareil sur le Wi-Fi (adresse affichée en QR code) :
 * - « pair » : le téléphone remplit un formulaire et la TV ajoute la source ;
 * - « remote » : télécommande dans le navigateur du téléphone, et envoi d'une vidéo depuis l'app du téléphone.
 * - « guest » : page des invités (recherche et envoi d'un titre, rien d'autre).
 * - « music » et « files » : un autre téléphone de la maison écoute la même musique, ou envoie ses téléchargements.
 *   L'appareil s'annonce sur le Wi-Fi ; c'est l'interface qui accepte ou refuse chaque demande.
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
        NsdManager.RegistrationListener announced;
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
        int[] ports = "guest".equals(id) ? new int[] {8743, 8744, 8745, 0} : "music".equals(id) ? new int[] {8746, 8747, 0} : "files".equals(id) ? new int[] {8748, 8749, 0} : "remote".equals(id) ? new int[] {8740, 8741, 8742, 0} : new int[] {8737, 8738, 8739, 0};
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
            if (!call.getString("name", "").isEmpty()) announce(srv, id, call.getString("name", ""));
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
        stopBrowse();
        synchronized (servers) {
            for (String k : servers.keySet().toArray(new String[0])) stopServer(k);
        }
    }

    /* --------------------------------------------- Appareils proches (mDNS) */

    private static final String SERVICE = "_umhub._tcp.";
    private NsdManager.DiscoveryListener browsing;
    private final ArrayDeque<NsdServiceInfo> toResolve = new ArrayDeque<>();
    private boolean resolving = false;

    private NsdManager nsd() {
        return (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
    }

    private void announce(Srv srv, String kind, String name) {
        try {
            NsdServiceInfo i = new NsdServiceInfo();
            // Un attribut ne dépasse pas 255 octets, un nom 63
            i.setServiceName("umh-" + srv.token.substring(0, 6) + "-" + kind);
            i.setServiceType(SERVICE);
            i.setPort(srv.socket.getLocalPort());
            i.setAttribute("k", srv.token);
            i.setAttribute("kind", kind);
            i.setAttribute("name", name.length() > 40 ? name.substring(0, 40) : name);
            NsdManager.RegistrationListener l = new NsdManager.RegistrationListener() {
                @Override public void onRegistrationFailed(NsdServiceInfo s, int e) { srv.announced = null; }
                @Override public void onUnregistrationFailed(NsdServiceInfo s, int e) {}
                @Override public void onServiceRegistered(NsdServiceInfo s) {}
                @Override public void onServiceUnregistered(NsdServiceInfo s) {}
            };
            srv.announced = l;
            nsd().registerService(i, NsdManager.PROTOCOL_DNS_SD, l);
        } catch (Exception e) {
            // Réseau sans mDNS : l'adresse affichée reste utilisable
            srv.announced = null;
        }
    }

    @PluginMethod
    public void browse(PluginCall call) {
        stopBrowse();
        NsdManager.DiscoveryListener l = new NsdManager.DiscoveryListener() {
            @Override public void onStartDiscoveryFailed(String t, int e) { browsing = null; }
            @Override public void onStopDiscoveryFailed(String t, int e) {}
            @Override public void onDiscoveryStarted(String t) {}
            @Override public void onDiscoveryStopped(String t) {}

            @Override
            public void onServiceFound(NsdServiceInfo s) {
                if (!s.getServiceName().startsWith("umh-")) return;
                synchronized (toResolve) {
                    toResolve.add(s);
                }
                resolveNext();
            }

            @Override
            public void onServiceLost(NsdServiceInfo s) {
                JSObject o = new JSObject();
                o.put("id", s.getServiceName());
                o.put("lost", true);
                notifyListeners("near", o);
            }
        };
        browsing = l;
        try {
            nsd().discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, l);
        } catch (Exception e) {
            browsing = null;
        }
        call.resolve();
    }

    @PluginMethod
    public void browseStop(PluginCall call) {
        stopBrowse();
        call.resolve();
    }

    private void stopBrowse() {
        NsdManager.DiscoveryListener l = browsing;
        browsing = null;
        synchronized (toResolve) {
            toResolve.clear();
        }
        if (l != null) try {
            nsd().stopServiceDiscovery(l);
        } catch (Exception ignored) {}
    }

    /** Android n'interroge qu'un appareil à la fois */
    private void resolveNext() {
        NsdServiceInfo s;
        synchronized (toResolve) {
            if (resolving || toResolve.isEmpty()) return;
            resolving = true;
            s = toResolve.poll();
        }
        try {
            nsd().resolveService(s, new NsdManager.ResolveListener() {
                @Override
                public void onResolveFailed(NsdServiceInfo i, int e) {
                    done();
                }

                @Override
                public void onServiceResolved(NsdServiceInfo i) {
                    Map<String, byte[]> a = i.getAttributes();
                    InetAddress h = i.getHost();
                    String own = localIp();
                    if (h instanceof Inet4Address && a.get("k") != null && !h.getHostAddress().equals(own)) {
                        JSObject o = new JSObject();
                        o.put("id", i.getServiceName());
                        o.put("kind", text(a.get("kind")));
                        o.put("name", text(a.get("name")));
                        o.put("url", "http://" + h.getHostAddress() + ":" + i.getPort() + "/?k=" + text(a.get("k")));
                        notifyListeners("near", o);
                    }
                    done();
                }

                private void done() {
                    synchronized (toResolve) {
                        resolving = false;
                    }
                    resolveNext();
                }
            });
        } catch (Exception e) {
            synchronized (toResolve) {
                resolving = false;
            }
        }
    }

    private static String text(byte[] b) {
        return b == null ? "" : new String(b, StandardCharsets.UTF_8);
    }

    /* ------------------------------------------------------- Horloge commune */

    /** Position de la musique et heure exacte à laquelle elle a été lue */
    private static JSObject clock() throws Exception {
        JSObject o = new JSObject();
        CountDownLatch l = new CountDownLatch(1);
        new Handler(Looper.getMainLooper()).post(() -> {
            MusicEngine e = MusicEngine.instance;
            if (e != null) {
                o.put("pos", e.player.getCurrentPosition());
                o.put("at", SystemClock.elapsedRealtime());
                o.put("playing", e.player.isPlaying());
                o.put("rate", e.player.getPlaybackParameters().speed);
                o.put("token", e.player.getCurrentMediaItem() == null ? "" : e.player.getCurrentMediaItem().mediaId);
            }
            l.countDown();
        });
        l.await(2, TimeUnit.SECONDS);
        o.put("now", SystemClock.elapsedRealtime());
        return o;
    }

    /**
     * Écart (ms) entre la musique d'ici et celle de l'autre téléphone. L'aller-retour est mesuré une fois la connexion
     * ouverte, et la réponse est supposée partie au milieu.
     */
    @PluginMethod
    public void sync(PluginCall call) {
        String url = call.getString("url", "");
        new Thread(() -> {
            try {
                URL u = new URL(url);
                try (Socket s = new Socket()) {
                    s.setTcpNoDelay(true);
                    s.setSoTimeout(3000);
                    s.connect(new InetSocketAddress(u.getHost(), u.getPort()), 3000);
                    byte[] req = ("GET /clock?" + u.getQuery() + " HTTP/1.1\r\nHost: " + u.getHost() + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8);
                    InputStream in = new BufferedInputStream(s.getInputStream());
                    long t0 = SystemClock.elapsedRealtime();
                    s.getOutputStream().write(req);
                    s.getOutputStream().flush();
                    String head = readHead(in);
                    long t1 = SystemClock.elapsedRealtime();
                    if (head == null || !head.startsWith("HTTP/1.1 200")) throw new Exception("HTTP");
                    ByteArrayOutputStream b = new ByteArrayOutputStream();
                    for (int c; (c = in.read()) >= 0; ) b.write(c);
                    JSObject far = new JSObject(b.toString("UTF-8"));
                    JSObject here = clock();
                    JSObject r = new JSObject();
                    r.put("rtt", t1 - t0);
                    r.put("playing", far.optBoolean("playing"));
                    r.put("token", far.optString("token"));
                    r.put("mine", here.optString("token"));
                    r.put("active", here.optBoolean("playing"));
                    r.put("rate", far.optDouble("rate", 1));
                    double rate = far.optDouble("rate", 1);
                    // Heure d'ici au moment où l'autre a répondu
                    double mid = (t0 + t1) / 2.0;
                    double at = here.optLong("at");
                    double there = far.optLong("pos") + (far.optBoolean("playing") ? (at - mid + (far.optLong("now") - far.optLong("at"))) * rate : 0);
                    r.put("there", there);
                    r.put("here", here.optLong("pos"));
                    call.resolve(r);
                }
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        }).start();
    }

    private void stopServer(String id) {
        Srv s;
        synchronized (servers) {
            s = servers.remove(id);
        }
        if (s == null) return;
        if (s.announced != null) try {
            nsd().unregisterService(s.announced);
        } catch (Exception ignored) {}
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
                if (path.startsWith("/clock")) respond(out, 200, "application/json; charset=utf-8", clock().toString());
                else if (path.startsWith("/ask")) ask(id, param(path, "q"), out);
                else if (path.startsWith("/img")) image(srv, param(path, "i"), out);
                else if (path.startsWith("/info")) respond(out, 200, "application/json; charset=utf-8", srv.info);
                else respond(out, 200, "text/html; charset=utf-8", srv.page);
                return;
            }
            // Entre deux applis : la question est dans le corps (la fiche d'un titre dépasse la taille d'une adresse)
            if ("POST".equals(method) && path.startsWith("/ask") && len > 0 && len < 1024 * 1024) {
                byte[] b = new byte[len];
                int n = 0;
                for (int r; n < len && (r = in.read(b, n, len - n)) >= 0; ) n += r;
                ask(id, new String(b, 0, n, StandardCharsets.UTF_8), out);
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
    private void ask(String id, String q0, OutputStream out) throws Exception {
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
            ev.put("q", q0);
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
