package app.universalmediahub.plugins;

import android.content.Context;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import fi.iki.elonen.NanoHTTPD;

/**
 * Lecture sur les appareils du réseau autres que Chromecast : télés, amplis et enceintes DLNA, récepteurs FCast.
 * Contient aussi le relais (CastRelay), utilisé également par le Chromecast.
 */
@CapacitorPlugin(name = "Renderer")
public class RendererPlugin extends Plugin {
    private static final class FCastDevice {
        final String name;
        final String host;
        final int port;

        FCastDevice(String name, String host, int port) {
            this.name = name;
            this.host = host;
            this.port = port;
        }
    }

    private final Map<String, UpnpRenderer> dlna = new ConcurrentHashMap<>();
    private final Map<String, FCastDevice> fcast = new ConcurrentHashMap<>();
    /** Les ordres partent un par un, dans l'ordre : une télé supporte mal deux commandes à la fois */
    private final ExecutorService orders = Executors.newSingleThreadExecutor();
    private volatile UpnpRenderer tv;
    private volatile FCastClient fc;
    /** Change à chaque nouvelle lecture : arrête la surveillance de la précédente */
    private volatile int session = 0;
    private CastRelay relay;
    /** Appareils qui jouent la même chose en plus du principal (UpnpRenderer ou FCastClient) */
    private final ConcurrentHashMap<String, Object> extras = new ConcurrentHashMap<>();
    private final ExecutorService side = Executors.newCachedThreadPool();

    /* ------------------------------------------------------------ Appareils */

    @PluginMethod
    public void discover(PluginCall call) {
        new Thread(() -> {
            JSArray out = new JSArray();
            final List<NsdServiceInfo> found = new ArrayList<>();
            NsdManager nsd = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
            NsdManager.DiscoveryListener listener = browse(nsd, found);
            List<UpnpRenderer> tvs = ssdp();
            stop(nsd, listener);
            for (UpnpRenderer r : tvs) {
                dlna.put(r.id, r);
                JSObject o = new JSObject();
                o.put("id", r.id);
                o.put("kind", "dlna");
                o.put("name", r.name);
                o.put("model", r.model);
                o.put("host", r.host);
                out.put(o);
            }
            List<NsdServiceInfo> list;
            synchronized (found) {
                list = new ArrayList<>(found);
            }
            for (NsdServiceInfo si : list) {
                NsdServiceInfo ok = resolve(nsd, si);
                InetAddress a = ok != null ? ok.getHost() : null;
                if (!(a instanceof Inet4Address)) continue;
                String id = "fcast:" + a.getHostAddress() + ":" + ok.getPort();
                if (fcast.containsKey(id) && contains(out, id)) continue;
                fcast.put(id, new FCastDevice(ok.getServiceName(), a.getHostAddress(), ok.getPort()));
                JSObject o = new JSObject();
                o.put("id", id);
                o.put("kind", "fcast");
                o.put("name", ok.getServiceName());
                o.put("host", a.getHostAddress());
                out.put(o);
            }
            JSObject res = new JSObject();
            res.put("devices", out);
            call.resolve(res);
        }).start();
    }

    private static boolean contains(JSArray a, String id) {
        for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i) != null && id.equals(a.optJSONObject(i).optString("id"))) return true;
        return false;
    }

    /** Recherche UPnP envoyée sur chaque réseau local (un VPN actif détournerait sinon la question) */
    private List<UpnpRenderer> ssdp() {
        Set<String> locations = Collections.newSetFromMap(new ConcurrentHashMap<>());
        List<Thread> threads = new ArrayList<>();
        for (InetAddress from : localAddresses()) {
            Thread t = new Thread(() -> {
                try (DatagramSocket s = new DatagramSocket(new InetSocketAddress(from, 0))) {
                    s.setSoTimeout(400);
                    InetAddress group = InetAddress.getByName("239.255.255.250");
                    long end = System.currentTimeMillis() + 3600;
                    int sent = 0;
                    while (System.currentTimeMillis() < end) {
                        // Trois vagues : l'UDP se perd facilement en Wi-Fi
                        if (sent < 3 && System.currentTimeMillis() > end - 3600 + sent * 900L) {
                            sent++;
                            for (String st : new String[]{"urn:schemas-upnp-org:device:MediaRenderer:1", "urn:schemas-upnp-org:service:AVTransport:1"}) {
                                byte[] d = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: " + st + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
                                s.send(new DatagramPacket(d, d.length, group, 1900));
                            }
                        }
                        try {
                            byte[] b = new byte[4096];
                            DatagramPacket p = new DatagramPacket(b, b.length);
                            s.receive(p);
                            for (String l : new String(b, 0, p.getLength(), StandardCharsets.UTF_8).split("\r?\n")) {
                                if (l.regionMatches(true, 0, "LOCATION:", 0, 9)) locations.add(l.substring(9).trim());
                            }
                        } catch (SocketTimeoutException ignored) {}
                    }
                } catch (Exception ignored) {}
            });
            t.start();
            threads.add(t);
        }
        join(threads, 5000);
        Map<String, UpnpRenderer> found = new ConcurrentHashMap<>();
        threads.clear();
        for (String l : locations) {
            Thread t = new Thread(() -> {
                try {
                    UpnpRenderer r = UpnpRenderer.load(l);
                    if (r != null) found.put(r.id, r);
                } catch (Exception ignored) {}
            });
            t.start();
            threads.add(t);
        }
        join(threads, 6000);
        return new ArrayList<>(found.values());
    }

    private static void join(List<Thread> threads, long ms) {
        long end = System.currentTimeMillis() + ms;
        for (Thread t : threads) {
            try {
                t.join(Math.max(1, end - System.currentTimeMillis()));
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    private static NsdManager.DiscoveryListener browse(NsdManager nsd, List<NsdServiceInfo> found) {
        if (nsd == null) return null;
        NsdManager.DiscoveryListener l = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String t) {}
            @Override public void onServiceFound(NsdServiceInfo si) { synchronized (found) { found.add(si); } }
            @Override public void onServiceLost(NsdServiceInfo si) {}
            @Override public void onDiscoveryStopped(String t) {}
            @Override public void onStartDiscoveryFailed(String t, int e) {}
            @Override public void onStopDiscoveryFailed(String t, int e) {}
        };
        try {
            nsd.discoverServices("_fcast._tcp", NsdManager.PROTOCOL_DNS_SD, l);
            return l;
        } catch (Exception e) {
            return null;
        }
    }

    private static void stop(NsdManager nsd, NsdManager.DiscoveryListener l) {
        if (l == null) return;
        try {
            nsd.stopServiceDiscovery(l);
        } catch (Exception ignored) {}
    }

    @SuppressWarnings("deprecation")
    private static NsdServiceInfo resolve(NsdManager nsd, NsdServiceInfo si) {
        final NsdServiceInfo[] out = new NsdServiceInfo[1];
        final CountDownLatch done = new CountDownLatch(1);
        try {
            nsd.resolveService(si, new NsdManager.ResolveListener() {
                @Override public void onResolveFailed(NsdServiceInfo s, int e) { done.countDown(); }
                @Override public void onServiceResolved(NsdServiceInfo s) { out[0] = s; done.countDown(); }
            });
            done.await(2500, TimeUnit.MILLISECONDS);
        } catch (Exception ignored) {}
        return out[0];
    }

    /** Adresses du téléphone sur le Wi-Fi ou l'Ethernet, jamais celles d'un VPN ou des données mobiles */
    private static List<InetAddress> localAddresses() {
        List<InetAddress> best = new ArrayList<>();
        List<InetAddress> other = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback() || n.isPointToPoint()) continue;
                String name = n.getName();
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || a.isLinkLocalAddress()) continue;
                    if (name.startsWith("wlan") || name.startsWith("eth") || name.startsWith("ap") || name.startsWith("swlan")) best.add(a);
                    else if (!name.startsWith("rmnet") && !name.startsWith("tun") && !name.startsWith("ccmni") && a.isSiteLocalAddress()) other.add(a);
                }
            }
        } catch (Exception ignored) {}
        best.addAll(other);
        return best;
    }

    private static String localAddress(String target) throws IOException {
        List<InetAddress> all = localAddresses();
        if (target != null && target.contains(".")) {
            // Celle du même réseau que la télé
            String net = target.substring(0, target.lastIndexOf('.') + 1);
            for (InetAddress a : all) if (a.getHostAddress().startsWith(net)) return a.getHostAddress();
        }
        if (all.isEmpty()) throw new IOException("Le téléphone n'est pas connecté au Wi-Fi");
        return all.get(0).getHostAddress();
    }

    /** Formats que l'appareil dit accepter (liste vide = inconnu) */
    @PluginMethod
    public void formats(PluginCall call) {
        UpnpRenderer r = dlna.get(call.getString("id", ""));
        run(call, () -> {
            JSArray a = new JSArray();
            if (r != null) for (String m : r.mimes()) a.put(m);
            JSObject o = new JSObject();
            o.put("mimes", a);
            call.resolve(o);
        });
    }

    /* -------------------------------------------------------------- Lecture */

    private interface Order {
        void run() throws Exception;
    }

    private void run(PluginCall call, Order o) {
        orders.execute(() -> {
            try {
                o.run();
            } catch (Throwable e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        String id = call.getString("id", "");
        String url = call.getString("url", "");
        String mime = call.getString("mime", "video/mp4");
        String title = call.getString("title", "Media Hub");
        String image = call.getString("image");
        String subtitles = call.getString("subtitles");
        double start = call.getData().optDouble("start", 0);
        boolean live = Boolean.TRUE.equals(call.getBoolean("live", false));
        Map<String, String> headers = headers(call);
        final int mine = ++session;
        run(call, () -> {
            UpnpRenderer r = dlna.get(id);
            FCastDevice f = fcast.get(id);
            if (r == null && f == null) throw new IOException("Appareil introuvable : relance la recherche");
            FCastClient old = fc;
            if (old != null) {
                old.close();
                fc = null;
            }
            tv = null;
            if (r != null) {
                r.play(url, mime, title, image, subtitles, start, live);
                tv = r;
            } else {
                FCastClient c = new FCastClient(f.host, f.port);
                c.play(url, mime, live ? 0 : start, headers);
                fc = c;
            }
            call.resolve();
            watch(mine);
        });
    }

    /** Surveille l'appareil et raconte la lecture à l'interface */
    private void watch(int mine) {
        Thread t = new Thread(() -> {
            int misses = 0;
            for (int i = 0; mine == session; i++) {
                UpnpRenderer r = tv;
                FCastClient f = fc;
                if (r == null && f == null) return;
                try {
                    CastStatus s = f != null ? f.status() : r.status(i % 6 == 0);
                    misses = 0;
                    if (mine == session) emit(s);
                } catch (Exception e) {
                    // La télé s'est éteinte ou a quitté le réseau
                    if (++misses >= 6) {
                        CastStatus s = new CastStatus();
                        s.state = "error";
                        s.message = "connexion perdue";
                        if (mine == session) emit(s);
                        return;
                    }
                }
                try {
                    Thread.sleep(1000);
                } catch (InterruptedException e) {
                    return;
                }
            }
        }, "renderer-watch");
        t.setDaemon(true);
        t.start();
    }

    private void emit(CastStatus s) {
        notifyListeners("status", json(s));
    }

    private static JSObject json(CastStatus s) {
        JSObject o = new JSObject();
        o.put("state", s.state);
        o.put("position", s.position);
        o.put("duration", s.duration);
        if (s.volume >= 0) o.put("volume", s.volume);
        if (s.message != null) o.put("message", s.message);
        return o;
    }

    /* ------------------------------------------------- Plusieurs appareils */

    /** Lance aussi la lecture sur cet appareil, et attend qu'elle démarre vraiment */
    @PluginMethod
    public void also(PluginCall call) {
        String id = call.getString("id", "");
        String url = call.getString("url", "");
        String mime = call.getString("mime", "video/mp4");
        String title = call.getString("title", "Media Hub");
        String image = call.getString("image");
        String subtitles = call.getString("subtitles");
        double start = call.getData().optDouble("start", 0);
        boolean live = Boolean.TRUE.equals(call.getBoolean("live", false));
        Map<String, String> headers = headers(call);
        side.execute(() -> {
            Object mine = null;
            try {
                UpnpRenderer r = dlna.get(id);
                FCastDevice f = fcast.get(id);
                if (r == null && f == null) throw new IOException("Appareil introuvable : relance la recherche");
                Object old = extras.remove(id);
                if (old instanceof FCastClient) ((FCastClient) old).close();
                if (r != null) {
                    mine = r;
                    extras.put(id, r);
                    r.play(url, mime, title, image, subtitles, start, live);
                } else {
                    FCastClient c = new FCastClient(f.host, f.port);
                    mine = c;
                    extras.put(id, c);
                    c.play(url, mime, live ? 0 : start, headers);
                }
                long began = System.currentTimeMillis();
                CastStatus s;
                do {
                    Thread.sleep(700);
                    if (extras.get(id) != mine) throw new IOException("annulé");
                    s = statusOf(mine, false);
                    long after = System.currentTimeMillis() - began;
                    if ("error".equals(s.state) && after > 1500) throw new IOException(s.message != null ? s.message : "");
                    // Les premières secondes, on lit encore l'état d'avant
                    if (("idle".equals(s.state) || "ended".equals(s.state)) && after > 6000) throw new IOException("");
                } while (!"playing".equals(s.state) && System.currentTimeMillis() - began < 20000);
                call.resolve(json(statusOf(mine, true)));
            } catch (Throwable e) {
                if (mine != null && extras.remove(id, mine) && mine instanceof FCastClient) ((FCastClient) mine).close();
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    /** Où en est un appareil supplémentaire */
    @PluginMethod
    public void where(PluginCall call) {
        Object o = extras.get(call.getString("id", ""));
        if (o == null) {
            call.reject("Appareil introuvable");
            return;
        }
        side.execute(() -> {
            try {
                call.resolve(json(statusOf(o, true)));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    private static CastStatus statusOf(Object o, boolean volume) throws IOException {
        return o instanceof FCastClient ? ((FCastClient) o).status() : ((UpnpRenderer) o).status(volume);
    }

    private void controlExtra(PluginCall call, String id, String action, double value) {
        Object o = "stop".equals(action) ? extras.remove(id) : extras.get(id);
        if (o == null) {
            call.resolve();
            return;
        }
        side.execute(() -> {
            try {
                if (o instanceof FCastClient) order((FCastClient) o, action, value);
                else order((UpnpRenderer) o, action, value);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    private static void order(FCastClient f, String action, double value) throws IOException {
        switch (action) {
            case "play": f.resume(); break;
            case "pause": f.pause(); break;
            case "seek": f.seek(value); break;
            case "volume": f.volume(value); break;
            case "stop":
                f.stop();
                f.close();
                break;
            default: break;
        }
    }

    private static void order(UpnpRenderer r, String action, double value) throws IOException {
        switch (action) {
            case "play": r.resume(); break;
            case "pause": r.pause(); break;
            case "seek": r.seek(value); break;
            case "volume": r.volume(value); break;
            case "stop": r.stop(); break;
            default: break;
        }
    }

    /** action : play, pause, stop, seek (secondes), volume (0 à 1) ; id : seulement cet appareil supplémentaire */
    @PluginMethod
    public void control(PluginCall call) {
        String action = call.getString("action", "");
        double value = call.getData().optDouble("value", 0);
        String id = call.getString("id");
        if (id != null) {
            controlExtra(call, id, action, value);
            return;
        }
        if ("stop".equals(action)) session++;
        run(call, () -> {
            UpnpRenderer r = tv;
            FCastClient f = fc;
            if (r == null && f == null) {
                call.resolve();
                return;
            }
            if ("stop".equals(action)) {
                tv = null;
                fc = null;
            }
            if (f != null) order(f, action, value);
            else order(r, action, value);
            call.resolve();
        });
    }

    /* --------------------------------------------------------------- Relais */

    private static Map<String, String> headers(PluginCall call) {
        Map<String, String> out = new HashMap<>();
        JSObject h = call.getObject("headers", new JSObject());
        Iterator<String> k = h.keys();
        while (k.hasNext()) {
            String n = k.next();
            out.put(n, h.optString(n));
        }
        return out;
    }

    /** Donne une adresse que la télé peut ouvrir, servie par le téléphone */
    @PluginMethod
    public void relay(PluginCall call) {
        String url = call.getString("url", "");
        String mode = call.getString("mode", "file");
        String mime = call.getString("mime");
        String title = call.getString("title", "Media Hub");
        String notice = call.getString("notice", "Media Hub");
        String target = call.getString("host");
        boolean service = Boolean.TRUE.equals(call.getBoolean("service", true));
        int minutes = call.getInt("minutes", 60);
        Map<String, String> headers = headers(call);
        new Thread(() -> {
            try {
                synchronized (this) {
                    if (relay == null || !relay.isAlive()) {
                        // Restes d'une chaîne en pause si l'app a été fermée brutalement
                        File[] left = getContext().getCacheDir().listFiles((d, n) -> n.startsWith("live-"));
                        if (left != null) for (File d : left) {
                            File[] parts = d.listFiles();
                            if (parts != null) for (File p : parts) p.delete();
                            d.delete();
                        }
                        relay = new CastRelay(this::openLocal);
                        relay.start(NanoHTTPD.SOCKET_READ_TIMEOUT, true);
                    }
                }
                String token = (Boolean.TRUE.equals(call.getBoolean("keep", false)) ? "k" : "") + UUID.randomUUID().toString().replace("-", "");
                boolean shift = mode.startsWith("shift");
                String host = shift ? "127.0.0.1" : localAddress(target);
                String path = shift
                        ? relay.addShift(token, url, "shift-hls".equals(mode), headers, new java.io.File(getContext().getCacheDir(), "live-" + token), minutes * 60.0)
                        : relay.add(token, local(url), mode, mime, headers);
                if (service) RelayService.start(getContext(), title, notice);
                JSObject o = new JSObject();
                o.put("url", "http://" + host + ":" + relay.getListeningPort() + path);
                o.put("token", token);
                TsHls cut = relay.cutter(token);
                if (cut != null) {
                    // Les premiers morceaux disent aussi quels codecs utilise la chaîne
                    try {
                        cut.playlist("", 20000);
                    } catch (Exception e) {
                        relay.remove(token);
                        if (relay.isEmpty()) RelayService.stop(getContext());
                        throw e;
                    }
                    o.put("video", cut.videoCodec());
                    o.put("audio", cut.audioCodec());
                }
                call.resolve(o);
            } catch (Throwable e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        }).start();
    }

    /** Une chaîne répond-elle ? Ouvre l'adresse, lit le tout début et referme. */
    @PluginMethod
    public void probe(PluginCall call) {
        String url = call.getString("url", "");
        int timeout = call.getInt("timeoutMs", 8000);
        Map<String, String> headers = headers(call);
        new Thread(() -> {
            JSObject o = new JSObject();
            java.net.HttpURLConnection c = null;
            try {
                String at = url;
                byte[] head = new byte[2048];
                int n = 0;
                // Les redirections de http vers https (et l'inverse) ne sont pas suivies par Android
                for (int hop = 0; hop < 6; hop++) {
                    c = (java.net.HttpURLConnection) new java.net.URL(at).openConnection();
                    c.setConnectTimeout(timeout);
                    c.setReadTimeout(timeout);
                    c.setInstanceFollowRedirects(false);
                    c.setRequestProperty("User-Agent", "MediaHub/Android ExoPlayer");
                    for (Map.Entry<String, String> h : headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
                    int code = c.getResponseCode();
                    String to = code >= 300 && code < 400 ? c.getHeaderField("Location") : null;
                    if (to == null) break;
                    at = new java.net.URL(new java.net.URL(at), to).toString();
                    c.disconnect();
                }
                int status = c.getResponseCode();
                if (status < 400) {
                    InputStream in = c.getInputStream();
                    while (n < head.length) {
                        int r = in.read(head, n, head.length - n);
                        if (r < 0) break;
                        n += r;
                    }
                }
                o.put("status", status);
                o.put("bytes", n);
                o.put("url", at);
                o.put("mime", c.getContentType());
                o.put("head", new String(head, 0, n, java.nio.charset.StandardCharsets.ISO_8859_1));
            } catch (Exception e) {
                o.put("status", 0);
                o.put("error", e.getMessage() != null ? e.getMessage() : e.toString());
            } finally {
                if (c != null) c.disconnect();
            }
            call.resolve(o);
        }).start();
    }

    /** Oublie les adresses données : une seule (token) ou toutes */
    @PluginMethod
    public void relayStop(PluginCall call) {
        String token = call.getString("token");
        CastRelay r = relay;
        if (r != null) {
            if (token != null) r.remove(token);
            else r.clear();
            if (r.isEmpty()) RelayService.stop(getContext());
        }
        call.resolve();
    }

    /** Adresses internes de la WebView → vraies adresses de fichiers */
    private static String local(String url) {
        Uri u = Uri.parse(url);
        String p = u.getEncodedPath();
        if (p != null && "localhost".equals(u.getHost())) {
            if (p.startsWith("/_capacitor_file_")) return "file://" + p.substring(17);
            if (p.startsWith("/_capacitor_content_/")) return "content://" + p.substring(21);
        }
        return url;
    }

    private CastRelay.Opened openLocal(String url, long from, long to) throws IOException {
        Uri u = Uri.parse(url);
        InputStream in;
        long size;
        CastRelay.Opened o = new CastRelay.Opened();
        if ("data".equals(u.getScheme())) {
            // Page de BD téléchargée : l'image arrive directement de l'interface
            int comma = url.indexOf(',');
            byte[] raw = android.util.Base64.decode(url.substring(comma + 1), android.util.Base64.DEFAULT);
            size = raw.length;
            in = new java.io.ByteArrayInputStream(raw);
        } else if ("content".equals(u.getScheme())) {
            AssetFileDescriptor fd = getContext().getContentResolver().openAssetFileDescriptor(u, "r");
            if (fd == null) throw new IOException("fichier introuvable");
            size = fd.getLength();
            in = fd.createInputStream();
            o.mime = getContext().getContentResolver().getType(u);
        } else {
            if (u.getPath() == null) throw new IOException("fichier introuvable");
            File f = new File(u.getPath());
            size = f.length();
            in = new FileInputStream(f);
        }
        long left = from;
        while (left > 0) {
            long n = in.skip(left);
            if (n <= 0) break;
            left -= n;
        }
        if (size < 0) {
            o.in = in;
            o.status = 200;
            return o;
        }
        long end = to >= 0 ? Math.min(to, size - 1) : size - 1;
        o.status = 206;
        o.ranges = true;
        o.length = Math.max(0, end - from + 1);
        o.contentRange = "bytes " + from + "-" + end + "/" + size;
        o.in = in;
        return o;
    }

    /** Recopie d'écran : réglages Android (Miracast, Smart View, Google Cast) */
    @PluginMethod
    public void mirror(PluginCall call) {
        for (String a : new String[]{Settings.ACTION_CAST_SETTINGS, "android.settings.WIFI_DISPLAY_SETTINGS", Settings.ACTION_DISPLAY_SETTINGS}) {
            try {
                getActivity().startActivity(new Intent(a));
                call.resolve();
                return;
            } catch (Exception ignored) {}
        }
        call.reject("Recopie d'écran indisponible sur cet appareil");
    }

    @Override
    protected void handleOnDestroy() {
        session++;
        FCastClient f = fc;
        if (f != null) f.close();
        for (Object o : extras.values()) if (o instanceof FCastClient) ((FCastClient) o).close();
        extras.clear();
        CastRelay r = relay;
        if (r != null) {
            r.clear();
            r.stop();
        }
        RelayService.stop(getContext());
    }
}
