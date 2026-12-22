package app.universalmediahub.plugins;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import javax.xml.parsers.DocumentBuilderFactory;

@CapacitorPlugin(name = "Dlna")
public class DlnaPlugin extends Plugin {

    private final Map<String, String[]> devices = new ConcurrentHashMap<>();

    @PluginMethod
    public void discover(PluginCall call) {
        new Thread(() -> {
            try {
                JSArray arr = new JSArray();
                DatagramSocket socket = new DatagramSocket();
                socket.setSoTimeout(1500);
                String req = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 3\r\nST: urn:schemas-upnp-org:device:MediaServer:1\r\n\r\n";
                byte[] data = req.getBytes(StandardCharsets.UTF_8);
                socket.send(new DatagramPacket(data, data.length, InetAddress.getByName("239.255.255.250"), 1900));
                socket.send(new DatagramPacket(data, data.length, InetAddress.getByName("239.255.255.250"), 1900));
                Set<String> locations = new HashSet<>();
                long deadline = System.currentTimeMillis() + 6000;
                while (System.currentTimeMillis() < deadline) {
                    try {
                        byte[] buf = new byte[4096];
                        DatagramPacket resp = new DatagramPacket(buf, buf.length);
                        socket.receive(resp);
                        String s = new String(buf, 0, resp.getLength(), StandardCharsets.UTF_8);
                        for (String line : s.split("\r\n")) {
                            if (line.toUpperCase().startsWith("LOCATION:")) {
                                locations.add(line.substring(9).trim());
                            }
                        }
                    } catch (SocketTimeoutException ignored) {}
                }
                socket.close();
                for (String loc : locations) {
                    try {
                        String xml = httpGet(loc, null);
                        String udn = extractTag(xml, "UDN");
                        String name = extractTag(xml, "friendlyName");
                        String control = extractContentDirectoryControl(xml, loc);
                        if (udn != null && control != null) {
                            devices.put(udn, new String[]{loc, name != null && !name.isEmpty() ? name : udn, control});
                            JSObject o = new JSObject();
                            o.put("id", udn);
                            o.put("name", name != null && !name.isEmpty() ? name : udn);
                            o.put("location", loc);
                            arr.put(o);
                        }
                    } catch (Exception ignored) {}
                }
                JSObject res = new JSObject();
                res.put("devices", arr);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("SSDP discover: " + e.getMessage());
            }
        }).start();
    }

    /** Découverte Jellyfin/Emby : diffusion « who is JellyfinServer? » sur le port UDP 7359. */
    @PluginMethod
    public void discoverJellyfin(PluginCall call) {
        new Thread(() -> {
            try {
                JSArray arr = new JSArray();
                Set<String> seen = new HashSet<>();
                DatagramSocket socket = new DatagramSocket();
                socket.setBroadcast(true);
                socket.setSoTimeout(800);
                String[] probes = {"who is JellyfinServer?", "who is EmbyServer?"};
                for (String probe : probes) {
                    byte[] data = probe.getBytes(StandardCharsets.UTF_8);
                    socket.send(new DatagramPacket(data, data.length, InetAddress.getByName("255.255.255.255"), 7359));
                }
                long deadline = System.currentTimeMillis() + 3000;
                while (System.currentTimeMillis() < deadline) {
                    try {
                        byte[] buf = new byte[4096];
                        DatagramPacket resp = new DatagramPacket(buf, buf.length);
                        socket.receive(resp);
                        String s = new String(buf, 0, resp.getLength(), StandardCharsets.UTF_8);
                        JSObject o = new JSObject(s);
                        String address = o.optString("Address", "");
                        String id = o.optString("Id", address);
                        if (address.isEmpty() || seen.contains(id)) continue;
                        seen.add(id);
                        JSObject r = new JSObject();
                        r.put("id", id);
                        r.put("name", o.optString("Name", address));
                        r.put("address", address);
                        r.put("emby", s.contains("Emby") && !s.contains("Jellyfin"));
                        arr.put(r);
                    } catch (SocketTimeoutException ignored) {
                    } catch (org.json.JSONException ignored) {}
                }
                socket.close();
                JSObject res = new JSObject();
                res.put("servers", arr);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Découverte Jellyfin : " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void browse(PluginCall call) {
        String udn = call.getString("deviceId");
        String objectId = call.getString("objectId", "0");
        String[] dev = devices.get(udn);
        if (dev == null) {
            call.reject("Périphérique DLNA inconnu — appeler discover() d'abord");
            return;
        }
        new Thread(() -> {
            try {
                String soap = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
                        + "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">"
                        + "<s:Body><u:Browse xmlns:u=\"urn:schemas-upnp-org:service:ContentDirectory:1\">"
                        + "<ObjectID>" + escapeXml(objectId) + "</ObjectID>"
                        + "<BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter>"
                        + "<StartingIndex>0</StartingIndex><RequestedCount>2000</RequestedCount><SortCriteria></SortCriteria>"
                        + "</u:Browse></s:Body></s:Envelope>";
                HttpURLConnection conn = (HttpURLConnection) new URL(dev[2]).openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(20000);
                conn.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
                conn.setRequestProperty("SOAPACTION", "\"urn:schemas-upnp-org:service:ContentDirectory:1#Browse\"");
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(soap.getBytes(StandardCharsets.UTF_8));
                }
                String resp = readAll(conn.getInputStream());
                String didl = extractSoapResult(resp);
                JSArray items = parseDidl(didl, dev[0]);
                JSObject res = new JSObject();
                res.put("items", items);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Browse: " + e.getMessage());
            }
        }).start();
    }

    private static String httpGet(String urlStr, String auth) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(8000);
        if (auth != null) conn.setRequestProperty("Authorization", "Basic " + auth);
        return readAll(conn.getInputStream());
    }

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
        in.close();
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String extractTag(String xml, String tag) {
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("<" + tag + "[^>]*>(.*?)</" + tag + ">", java.util.regex.Pattern.DOTALL)
                .matcher(xml);
        return m.find() ? m.group(1).trim() : null;
    }

    private static String extractContentDirectoryControl(String xml, String location) {
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("<service>(.*?)</service>", java.util.regex.Pattern.DOTALL)
                .matcher(xml);
        while (m.find()) {
            String block = m.group(1);
            if (block.contains("urn:schemas-upnp-org:service:ContentDirectory:")) {
                String c = extractTag(block, "controlURL");
                if (c != null) return resolveUrl(location, c);
            }
        }
        return null;
    }

    private static String extractSoapResult(String soapResp) {
        String r = extractTag(soapResp, "Result");
        if (r == null) return "";
        return r.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&");
    }

    private static String resolveUrl(String base, String url) {
        if (url == null) return null;
        if (url.startsWith("http://") || url.startsWith("https://")) return url;
        try {
            URL b = new URL(base);
            if (url.startsWith("/")) return b.getProtocol() + "://" + b.getHost() + (b.getPort() > 0 ? ":" + b.getPort() : "") + url;
            String p = b.getPath();
            String dir = p.contains("/") ? p.substring(0, p.lastIndexOf('/') + 1) : "/";
            return b.getProtocol() + "://" + b.getHost() + (b.getPort() > 0 ? ":" + b.getPort() : "") + dir + url;
        } catch (Exception e) {
            return url;
        }
    }

    private static String escapeXml(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    private static JSArray parseDidl(String didl, String baseLocation) throws Exception {
        JSArray arr = new JSArray();
        if (didl == null || didl.isEmpty()) return arr;
        DocumentBuilderFactory f = DocumentBuilderFactory.newInstance();
        f.setNamespaceAware(true);
        Document doc = f.newDocumentBuilder().parse(new java.io.ByteArrayInputStream(("<root xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">" + didl + "</root>").getBytes(StandardCharsets.UTF_8)));
        NodeList containers = doc.getElementsByTagName("container");
        NodeList items = doc.getElementsByTagName("item");
        for (int i = 0; i < containers.getLength(); i++) {
            Element el = (Element) containers.item(i);
            JSObject o = new JSObject();
            o.put("id", el.getAttribute("id"));
            o.put("title", childText(el, "dc:title"));
            o.put("isDir", true);
            arr.put(o);
        }
        for (int i = 0; i < items.getLength(); i++) {
            Element el = (Element) items.item(i);
            JSObject o = new JSObject();
            o.put("id", el.getAttribute("id"));
            o.put("title", childText(el, "dc:title"));
            o.put("isDir", false);
            NodeList resList = el.getElementsByTagName("res");
            for (int j = 0; j < resList.getLength(); j++) {
                Element res = (Element) resList.item(j);
                String proto = res.getAttribute("protocolInfo");
                String url = res.getTextContent().trim();
                if (url.isEmpty()) continue;
                o.put("url", resolveUrl(baseLocation, url));
                if (proto.contains(":")) {
                    String[] parts = proto.split(":");
                    if (parts.length >= 3) o.put("mime", parts[2]);
                }
                String size = res.getAttribute("size");
                if (!size.isEmpty()) o.put("size", Long.parseLong(size));
                break;
            }
            arr.put(o);
        }
        return arr;
    }

    private static String childText(Element el, String tag) {
        NodeList nl = el.getElementsByTagName(tag);
        return nl.getLength() > 0 ? nl.item(0).getTextContent().trim() : "";
    }

    /**
     * Serveurs Plex (GDM, port 32414) et Kodi (Zeroconf _xbmc-jsonrpc-h._tcp) annoncés sur le Wi-Fi.
     * Résultat : { servers: [{ type: "plex" | "kodi", name, address }] }
     */
    @PluginMethod
    public void discoverServers(PluginCall call) {
        new Thread(() -> {
            JSArray arr = new JSArray();
            Set<String> seen = new HashSet<>();
            // Kodi : découverte Zeroconf lancée en parallèle de Plex
            final List<NsdServiceInfo> found = new ArrayList<>();
            NsdManager nsd = null;
            NsdManager.DiscoveryListener dl = null;
            try {
                nsd = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
                dl = new NsdManager.DiscoveryListener() {
                    @Override public void onDiscoveryStarted(String t) {}
                    @Override public void onServiceFound(NsdServiceInfo si) { synchronized (found) { found.add(si); } }
                    @Override public void onServiceLost(NsdServiceInfo si) {}
                    @Override public void onDiscoveryStopped(String t) {}
                    @Override public void onStartDiscoveryFailed(String t, int e) {}
                    @Override public void onStopDiscoveryFailed(String t, int e) {}
                };
                if (nsd != null) nsd.discoverServices("_xbmc-jsonrpc-h._tcp", NsdManager.PROTOCOL_DNS_SD, dl);
            } catch (Exception ignored) {
                dl = null;
            }
            // Plex : GDM
            try (DatagramSocket socket = new DatagramSocket()) {
                socket.setBroadcast(true);
                socket.setSoTimeout(600);
                byte[] probe = "M-SEARCH * HTTP/1.1\r\n\r\n".getBytes(StandardCharsets.UTF_8);
                socket.send(new DatagramPacket(probe, probe.length, InetAddress.getByName("239.0.0.250"), 32414));
                socket.send(new DatagramPacket(probe, probe.length, InetAddress.getByName("255.255.255.255"), 32414));
                long deadline = System.currentTimeMillis() + 2800;
                while (System.currentTimeMillis() < deadline) {
                    try {
                        byte[] buf = new byte[4096];
                        DatagramPacket resp = new DatagramPacket(buf, buf.length);
                        socket.receive(resp);
                        String s = new String(buf, 0, resp.getLength(), StandardCharsets.UTF_8);
                        if (!s.contains("plex/media-server")) continue;
                        String name = header(s, "Name");
                        String port = header(s, "Port");
                        String id = header(s, "Resource-Identifier");
                        String ip = resp.getAddress().getHostAddress();
                        String key = "plex:" + (id.isEmpty() ? ip : id);
                        if (seen.contains(key)) continue;
                        seen.add(key);
                        JSObject r = new JSObject();
                        r.put("type", "plex");
                        r.put("name", name.isEmpty() ? "Plex" : name);
                        r.put("address", "http://" + ip + ":" + (port.isEmpty() ? "32400" : port));
                        arr.put(r);
                    } catch (SocketTimeoutException ignored) {}
                }
            } catch (Exception ignored) {}
            // Kodi : résolution des services trouvés, un par un (Android refuse les résolutions simultanées)
            try {
                if (nsd != null && dl != null) nsd.stopServiceDiscovery(dl);
            } catch (Exception ignored) {}
            List<NsdServiceInfo> list;
            synchronized (found) { list = new ArrayList<>(found); }
            for (NsdServiceInfo si : list) {
                if (nsd == null) break;
                final NsdServiceInfo[] out = new NsdServiceInfo[1];
                final CountDownLatch latch = new CountDownLatch(1);
                try {
                    resolve(nsd, si, out, latch);
                    latch.await(2500, TimeUnit.MILLISECONDS);
                } catch (Exception ignored) {}
                NsdServiceInfo r0 = out[0];
                if (r0 == null || hostOf(r0) == null) continue;
                String ip = hostOf(r0);
                String key = "kodi:" + ip + ":" + r0.getPort();
                if (seen.contains(key)) continue;
                seen.add(key);
                JSObject r = new JSObject();
                r.put("type", "kodi");
                r.put("name", r0.getServiceName());
                r.put("address", "http://" + ip + ":" + r0.getPort());
                arr.put(r);
            }
            JSObject res = new JSObject();
            res.put("servers", arr);
            call.resolve(res);
        }).start();
    }

    @SuppressWarnings("deprecation")
    private static void resolve(NsdManager nsd, NsdServiceInfo si, NsdServiceInfo[] out, CountDownLatch latch) {
        nsd.resolveService(si, new NsdManager.ResolveListener() {
            @Override public void onResolveFailed(NsdServiceInfo s, int e) { latch.countDown(); }
            @Override public void onServiceResolved(NsdServiceInfo s) { out[0] = s; latch.countDown(); }
        });
    }

    @SuppressWarnings("deprecation")
    private static String hostOf(NsdServiceInfo si) {
        InetAddress a = si.getHost();
        if (a == null) return null;
        String h = a.getHostAddress();
        return h != null && h.contains(":") ? null : h; // IPv4 seulement (adresse lisible et utilisable telle quelle)
    }

    private static String header(String resp, String name) {
        for (String line : resp.split("\r?\n")) {
            int i = line.indexOf(':');
            if (i > 0 && line.substring(0, i).trim().equalsIgnoreCase(name)) return line.substring(i + 1).trim();
        }
        return "";
    }
}
