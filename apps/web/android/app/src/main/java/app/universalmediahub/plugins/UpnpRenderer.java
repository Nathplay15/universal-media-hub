package app.universalmediahub.plugins;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Télé, ampli ou enceinte DLNA (UPnP MediaRenderer) : on lui donne une adresse à lire et on la télécommande. */
public class UpnpRenderer {
    private static final String AV = "urn:schemas-upnp-org:service:AVTransport:1";
    private static final String RC = "urn:schemas-upnp-org:service:RenderingControl:1";
    private static final String CM = "urn:schemas-upnp-org:service:ConnectionManager:1";

    public String id;
    public String name;
    public String model = "";
    public String host;
    private String av;
    private String rc;
    private String cm;
    private Set<String> mimes;
    private double lastPosition = 0;
    private double lastDuration = 0;
    private boolean played = false;
    private int maxVolume = 100;

    /** Lit la fiche de l'appareil ; null si ce n'est pas un appareil de lecture */
    public static UpnpRenderer load(String location) throws IOException {
        String xml = get(location);
        // Une même fiche peut contenir plusieurs appareils : on ne garde que la partie MediaRenderer
        String part = xml;
        for (String d : xml.split("<device>")) if (d.contains(":MediaRenderer:")) part = d;
        UpnpRenderer r = new UpnpRenderer();
        URL base = new URL(location);
        String declared = tag(xml, "URLBase");
        if (declared != null && declared.startsWith("http")) base = new URL(declared);
        r.host = new URL(location).getHost();
        Matcher m = Pattern.compile("<service>(.*?)</service>", Pattern.DOTALL).matcher(xml);
        while (m.find()) {
            String type = tag(m.group(1), "serviceType");
            String c = tag(m.group(1), "controlURL");
            if (type == null || c == null) continue;
            String u = new URL(base, unescape(c)).toString();
            if (type.contains(":AVTransport:")) r.av = u;
            else if (type.contains(":RenderingControl:")) r.rc = u;
            else if (type.contains(":ConnectionManager:")) r.cm = u;
        }
        if (r.av == null) return null;
        String udn = tag(part, "UDN");
        r.id = udn != null ? udn : location;
        String n = tag(part, "friendlyName");
        r.name = n != null && !n.isEmpty() ? unescape(n) : r.host;
        String mod = tag(part, "modelName");
        if (mod != null) r.model = unescape(mod);
        return r;
    }

    /** Formats annoncés par l'appareil (vide = inconnu) */
    public synchronized Set<String> mimes() {
        if (mimes != null) return mimes;
        Set<String> out = new LinkedHashSet<>();
        if (cm != null) {
            try {
                String sink = tag(soap(cm, CM, "GetProtocolInfo", ""), "Sink");
                if (sink != null) {
                    for (String p : unescape(sink).split(",")) {
                        String[] f = p.trim().split(":");
                        if (f.length >= 3 && f[0].equals("http-get")) out.add(f[2].toLowerCase(Locale.ROOT));
                    }
                }
            } catch (Exception ignored) {}
        }
        mimes = out;
        return out;
    }

    public void play(String url, String mime, String title, String image, String subtitles, double start, boolean live) throws IOException {
        played = false;
        lastPosition = lastDuration = 0;
        try {
            soap(av, AV, "Stop", "<InstanceID>0</InstanceID>");
        } catch (IOException ignored) {
            // Rien n'était en cours : certaines télés répondent par une erreur
        }
        String cls = mime.startsWith("image/") ? "object.item.imageItem.photo" : mime.startsWith("audio/") ? "object.item.audioItem.musicTrack" : "object.item.videoItem";
        String flags = live ? "DLNA.ORG_OP=00;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=8D700000000000000000000000000000" : "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
        String didl = "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\" xmlns:sec=\"http://www.sec.co.kr/\">"
                + "<item id=\"0\" parentID=\"-1\" restricted=\"1\"><dc:title>" + escape(title) + "</dc:title><upnp:class>" + cls + "</upnp:class>"
                + (image != null && image.startsWith("http") ? "<upnp:albumArtURI>" + escape(image) + "</upnp:albumArtURI>" : "")
                + (subtitles != null ? "<sec:CaptionInfoEx sec:type=\"srt\">" + escape(subtitles) + "</sec:CaptionInfoEx>" : "")
                + "<res protocolInfo=\"http-get:*:" + escape(mime) + ":" + flags + "\">" + escape(url) + "</res></item></DIDL-Lite>";
        String head = "<InstanceID>0</InstanceID><CurrentURI>" + escape(url) + "</CurrentURI><CurrentURIMetaData>";
        try {
            soap(av, AV, "SetAVTransportURI", head + escape(didl) + "</CurrentURIMetaData>");
        } catch (IOException e) {
            // Quelques appareils refusent la description : on n'envoie que l'adresse
            soap(av, AV, "SetAVTransportURI", head + "</CurrentURIMetaData>");
        }
        IOException last = null;
        for (int i = 0; i < 8; i++) {
            try {
                soap(av, AV, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>");
                last = null;
                break;
            } catch (IOException e) {
                // « Transition » : la télé n'a pas fini d'ouvrir l'adresse
                last = e;
                pause(700);
            }
        }
        if (last != null) throw last;
        if (start > 5 && !live && !mime.startsWith("image/")) {
            for (int i = 0; i < 20; i++) {
                String st = transport();
                if ("PLAYING".equals(st)) break;
                pause(500);
            }
            try {
                seek(start);
            } catch (IOException ignored) {
                // Reprise impossible sur cet appareil : lecture depuis le début
            }
        }
    }

    public void resume() throws IOException {
        soap(av, AV, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>");
    }

    public void pause() throws IOException {
        soap(av, AV, "Pause", "<InstanceID>0</InstanceID>");
    }

    public void stop() throws IOException {
        soap(av, AV, "Stop", "<InstanceID>0</InstanceID>");
    }

    public void seek(double seconds) throws IOException {
        soap(av, AV, "Seek", "<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>" + clock(seconds) + "</Target>");
    }

    public void volume(double v) throws IOException {
        if (rc == null) throw new IOException("volume non réglable");
        soap(rc, RC, "SetVolume", "<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>" + Math.round(Math.max(0, Math.min(1, v)) * maxVolume) + "</DesiredVolume>");
    }

    private String transport() throws IOException {
        String s = tag(soap(av, AV, "GetTransportInfo", "<InstanceID>0</InstanceID>"), "CurrentTransportState");
        return s == null ? "" : s;
    }

    public CastStatus status(boolean withVolume) throws IOException {
        CastStatus out = new CastStatus();
        String st = transport();
        boolean active = st.equals("PLAYING") || st.startsWith("PAUSED") || st.equals("TRANSITIONING");
        if (active) {
            try {
                String p = soap(av, AV, "GetPositionInfo", "<InstanceID>0</InstanceID>");
                double pos = seconds(tag(p, "RelTime"));
                double dur = seconds(tag(p, "TrackDuration"));
                if (pos >= 0) lastPosition = pos;
                if (dur > 0) lastDuration = dur;
            } catch (IOException ignored) {}
        }
        if (st.equals("PLAYING")) played = true;
        out.position = lastPosition;
        out.duration = lastDuration;
        if (st.equals("PLAYING")) out.state = "playing";
        else if (st.startsWith("PAUSED")) out.state = "paused";
        else if (st.equals("TRANSITIONING")) out.state = "buffering";
        else out.state = played && lastDuration > 0 && lastPosition >= lastDuration - Math.max(6, lastDuration * 0.01) ? "ended" : "idle";
        if (withVolume && rc != null) {
            try {
                String v = tag(soap(rc, RC, "GetVolume", "<InstanceID>0</InstanceID><Channel>Master</Channel>"), "CurrentVolume");
                if (v != null) out.volume = Math.min(1, Double.parseDouble(v) / maxVolume);
            } catch (Exception ignored) {}
        }
        return out;
    }

    static String clock(double s) {
        long t = Math.max(0, Math.round(s));
        return String.format(Locale.ROOT, "%02d:%02d:%02d", t / 3600, (t / 60) % 60, t % 60);
    }

    static double seconds(String t) {
        if (t == null) return -1;
        String[] p = t.trim().split(":");
        if (p.length != 3) return -1;
        try {
            return Integer.parseInt(p[0]) * 3600 + Integer.parseInt(p[1]) * 60 + Double.parseDouble(p[2]);
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private static void pause(long ms) throws IOException {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("interrompu");
        }
    }

    static String get(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(4000);
        c.setReadTimeout(5000);
        return new String(HlsConcat.readAll(c.getInputStream()), StandardCharsets.UTF_8);
    }

    private static String soap(String url, String service, String action, String args) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setConnectTimeout(5000);
        c.setReadTimeout(12000);
        c.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
        c.setRequestProperty("SOAPACTION", "\"" + service + "#" + action + "\"");
        byte[] body = ("<?xml version=\"1.0\" encoding=\"utf-8\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:"
                + action + " xmlns:u=\"" + service + "\">" + args + "</u:" + action + "></s:Body></s:Envelope>").getBytes(StandardCharsets.UTF_8);
        c.setFixedLengthStreamingMode(body.length);
        try (OutputStream o = c.getOutputStream()) {
            o.write(body);
        }
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        String text = in == null ? "" : new String(HlsConcat.readAll(in), StandardCharsets.UTF_8);
        if (code >= 400) {
            String d = tag(text, "errorDescription");
            String n = tag(text, "errorCode");
            throw new IOException((d != null && !d.isEmpty() ? d : "erreur UPnP") + " (" + (n != null ? n : code) + ")");
        }
        return text;
    }

    static String tag(String xml, String name) {
        Matcher m = Pattern.compile("<(?:\\w+:)?" + name + "(?:\\s[^>]*)?>(.*?)</(?:\\w+:)?" + name + ">", Pattern.DOTALL).matcher(xml);
        return m.find() ? m.group(1).trim() : null;
    }

    static String escape(String s) {
        return s == null ? "" : s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    static String unescape(String s) {
        return s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&#39;", "'").replace("&amp;", "&");
    }
}
