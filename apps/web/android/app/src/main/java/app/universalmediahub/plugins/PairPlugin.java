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
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Collections;

/**
 * Configuration de la TV depuis le téléphone : la TV sert une petite page web sur le Wi-Fi
 * (adresse affichée en QR code). Le téléphone la remplit, la TV reçoit les champs et ajoute la source.
 * Un jeton aléatoire dans l'adresse empêche un autre appareil du réseau d'envoyer quoi que ce soit.
 */
@CapacitorPlugin(name = "Pair")
public class PairPlugin extends Plugin {
    private ServerSocket server;
    private Thread thread;
    private String token = "";
    private String page = "";
    private String done = "";

    @PluginMethod
    public void start(PluginCall call) {
        stopServer();
        page = call.getString("page", "");
        done = call.getString("done", "OK");
        String ip = localIp();
        if (ip == null) {
            call.reject("Pas de connexion Wi-Fi");
            return;
        }
        try {
            byte[] b = new byte[9];
            new SecureRandom().nextBytes(b);
            StringBuilder t = new StringBuilder();
            for (byte x : b) t.append(String.format("%02x", x));
            token = t.toString();
            ServerSocket s = null;
            // Port fixe si possible (adresse stable), sinon le système en choisit un
            for (int p : new int[] {8737, 8738, 8739, 0}) {
                try {
                    s = new ServerSocket(p);
                    break;
                } catch (Exception ignored) {}
            }
            if (s == null) throw new Exception("port");
            server = s;
            final ServerSocket srv = s;
            thread = new Thread(() -> {
                while (!srv.isClosed()) {
                    try {
                        Socket c = srv.accept();
                        new Thread(() -> handle(c)).start();
                    } catch (Exception e) {
                        break;
                    }
                }
            });
            thread.start();
            JSObject r = new JSObject();
            r.put("url", "http://" + ip + ":" + s.getLocalPort() + "/?k=" + token);
            r.put("ip", ip);
            r.put("port", s.getLocalPort());
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Serveur de jumelage : " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopServer();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        stopServer();
    }

    private void stopServer() {
        try {
            if (server != null) server.close();
        } catch (Exception ignored) {}
        server = null;
        thread = null;
    }

    private void handle(Socket c) {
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
            if (!path.contains("k=" + token)) {
                respond(out, 403, "text/plain; charset=utf-8", "Forbidden");
                return;
            }
            if ("GET".equals(method)) {
                respond(out, 200, "text/html; charset=utf-8", page);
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
                ev.put("fields", fields);
                notifyListeners("submit", ev);
                respond(out, 200, "text/html; charset=utf-8", done);
                return;
            }
            respond(out, 400, "text/plain; charset=utf-8", "Bad request");
        } catch (Exception ignored) {}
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
        String status = code == 200 ? "OK" : code == 403 ? "Forbidden" : "Bad Request";
        String h = "HTTP/1.1 " + code + " " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + data.length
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
