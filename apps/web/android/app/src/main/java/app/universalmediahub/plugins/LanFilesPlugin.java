package app.universalmediahub.plugins;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

import org.apache.commons.net.ftp.FTPClient;
import org.apache.commons.net.ftp.FTPFile;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.Security;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.Iterator;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.io.FileOutputStream;
import android.os.Environment;

import fi.iki.elonen.NanoHTTPD;

import com.hierynomus.smbj.SMBClient;
import com.hierynomus.smbj.auth.AuthenticationContext;
import com.hierynomus.smbj.connection.Connection;
import com.hierynomus.smbj.session.Session;
import com.hierynomus.smbj.share.DiskShare;
import com.hierynomus.smbj.share.Directory;
import com.hierynomus.smbj.share.DiskEntry;
import com.hierynomus.smbj.share.File;
import com.hierynomus.msdtyp.AccessMask;
import com.hierynomus.mssmb2.SMB2ShareAccess;
import com.hierynomus.mssmb2.SMB2CreateDisposition;
import com.hierynomus.msfscc.fileinformation.FileStandardInformation;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

import net.schmizz.sshj.SSHClient;
import net.schmizz.sshj.sftp.RemoteFile;
import net.schmizz.sshj.sftp.RemoteResourceInfo;
import net.schmizz.sshj.sftp.SFTPClient;

import org.bouncycastle.jce.provider.BouncyCastleProvider;

@CapacitorPlugin(name = "LanFiles")
public class LanFilesPlugin extends Plugin {

    interface RemoteResource {
        long size() throws Exception;
        InputStream open(long offset) throws Exception;
        String mime();
        void close();
    }

    final Map<String, RemoteResource> sessions = new ConcurrentHashMap<>();
    private final java.util.concurrent.ConcurrentLinkedQueue<String> order = new java.util.concurrent.ConcurrentLinkedQueue<>();
    private ProxyServer server;

    @Override
    public void load() {
        if (Security.getProvider(BouncyCastleProvider.PROVIDER_NAME) == null) {
            Security.addProvider(new BouncyCastleProvider());
        }
    }

    private void ensureServer() throws IOException {
        if (server == null || !server.isAlive()) {
            server = new ProxyServer();
            server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false);
        }
    }

    private static String mimeOf(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".mkv")) return "video/x-matroska";
        if (n.endsWith(".mp4") || n.endsWith(".m4v")) return "video/mp4";
        if (n.endsWith(".webm")) return "video/webm";
        if (n.endsWith(".avi")) return "video/x-msvideo";
        if (n.endsWith(".mov")) return "video/quicktime";
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".flac")) return "audio/flac";
        if (n.endsWith(".m4a")) return "audio/mp4";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".srt")) return "application/x-subrip";
        if (n.endsWith(".vtt")) return "text/vtt";
        return "application/octet-stream";
    }

    private static String basicAuth(String user, String pass) {
        return android.util.Base64.encodeToString((user + ":" + pass).getBytes(StandardCharsets.UTF_8), android.util.Base64.NO_WRAP);
    }

    private RemoteResource createResource(PluginCall call) throws Exception {
        String type = call.getString("type", "http");
        switch (type) {
            case "smb": return new SmbResource(call);
            case "ftp": return new FtpResource(call);
            case "sftp": return new SftpResource(getContext(), call);
            default: return new HttpResource(call);
        }
    }

    @PluginMethod
    public void ping(PluginCall call) {
        new Thread(() -> {
            try {
                RemoteResource r = createResource(call);
                long size = r.size();
                r.close();
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("size", size);
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", e.getMessage());
                call.resolve(res);
            }
        }).start();
    }

    /** Serveur SFTP réinstallé : sa nouvelle identité sera retenue à la prochaine connexion (demandé par l'utilisateur) */
    @PluginMethod
    public void forgetHost(PluginCall call) {
        new SshHosts(getContext()).forget(call.getString("host", ""), call.getInt("port", 22));
        call.resolve();
    }

    @PluginMethod
    public void browse(PluginCall call) {
        new Thread(() -> {
            try {
                String type = call.getString("type", "http");
                String path = call.getString("path", "");
                JSArray arr = new JSArray();
                if ("smb".equals(type)) {
                    SMBClient client = new SMBClient();
                    Connection conn = client.connect(call.getString("host"), call.getInt("port", 445));
                    Session session = conn.authenticate(new AuthenticationContext(call.getString("user", ""), call.getString("pass", "").toCharArray(), call.getString("domain", "")));
                    DiskShare share = (DiskShare) session.connectShare(call.getString("share", ""));
                    try {
                        Set<AccessMask> access = EnumSet.of(AccessMask.GENERIC_READ);
                        Set<SMB2ShareAccess> shareAccess = EnumSet.of(SMB2ShareAccess.FILE_SHARE_READ);
                        Directory dir = share.openDirectory(
                                path,
                                access,
                                null,
                                shareAccess,
                                SMB2CreateDisposition.FILE_OPEN,
                                null);
                        List<?> entries = dir.list();
                        for (Object o : entries) {
                            DiskEntry e = (DiskEntry) o;
                            FileStandardInformation info = e.getFileInformation(FileStandardInformation.class);
                            boolean isDir = info.isDirectory();
                            long size = isDir ? 0 : info.getEndOfFile();
                            String name = e.getFileName();
                            JSObject jo = new JSObject();
                            jo.put("name", name);
                            jo.put("path", path + (path.endsWith("/") || path.isEmpty() ? "" : "/") + name);
                            jo.put("isDir", isDir);
                            jo.put("size", size);
                            arr.put(jo);
                        }
                        dir.close();
                    } finally {
                        share.close();
                        session.close();
                        conn.close();
                        client.close();
                    }
                } else if ("ftp".equals(type)) {
                    FTPClient ftp = new FTPClient();
                    ftp.connect(call.getString("host"), call.getInt("port", 21));
                    ftp.login(call.getString("user", ""), call.getString("pass", ""));
                    ftp.setFileType(FTPClient.BINARY_FILE_TYPE);
                    for (FTPFile f : ftp.listFiles(path)) {
                        JSObject o = new JSObject();
                        o.put("name", f.getName());
                        o.put("path", path + (path.endsWith("/") || path.isEmpty() ? "" : "/") + f.getName());
                        o.put("isDir", f.isDirectory());
                        o.put("size", f.getSize());
                        arr.put(o);
                    }
                    ftp.logout();
                    ftp.disconnect();
                } else if ("sftp".equals(type)) {
                    SSHClient ssh = SshHosts.connect(getContext(), call.getString("host"), call.getInt("port", 22), call.getString("user", ""), call.getString("pass", ""));
                    try (SFTPClient sftp = ssh.newSFTPClient()) {
                        for (RemoteResourceInfo e : sftp.ls(path)) {
                            JSObject o = new JSObject();
                            o.put("name", e.getName());
                            o.put("path", path + (path.endsWith("/") || path.isEmpty() ? "" : "/") + e.getName());
                            o.put("isDir", e.isDirectory());
                            o.put("size", e.getAttributes().getSize());
                            arr.put(o);
                        }
                    } finally {
                        ssh.disconnect();
                    }
                } else {
                    call.reject("browse: utiliser propfind pour le type http/webdav");
                    return;
                }
                JSObject res = new JSObject();
                res.put("items", arr);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("browse: " + e.getMessage());
            }
        }).start();
    }

    private static OkHttpClient dav;

    /** Contenu d'un dossier WebDAV. HttpURLConnection refuse la méthode PROPFIND sur Android : OkHttp l'accepte. */
    @PluginMethod
    public void propfind(PluginCall call) {
        new Thread(() -> {
            try {
                long wait = call.getInt("timeoutMs", 20000);
                synchronized (LanFilesPlugin.class) {
                    if (dav == null) dav = new OkHttpClient();
                }
                OkHttpClient client = dav.newBuilder().connectTimeout(wait, TimeUnit.MILLISECONDS).readTimeout(wait, TimeUnit.MILLISECONDS).build();
                Request.Builder b = new Request.Builder().url(call.getString("url", ""));
                JSObject headers = call.getObject("headers", new JSObject());
                for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                    String k = it.next();
                    b.header(k, headers.getString(k));
                }
                b.method("PROPFIND", RequestBody.create(call.getString("body", ""), MediaType.parse("application/xml; charset=utf-8")));
                try (Response r = client.newCall(b.build()).execute()) {
                    JSObject res = new JSObject();
                    res.put("status", r.code());
                    res.put("xml", r.body() == null ? "" : r.body().string());
                    call.resolve(res);
                }
            } catch (Exception e) {
                call.reject("propfind: " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void openStream(PluginCall call) {
        new Thread(() -> {
            try {
                RemoteResource r = createResource(call);
                r.size();
                String id = UUID.randomUUID().toString();
                sessions.put(id, r);
                order.add(id);
                // Chaque fichier ouvert garde une connexion au serveur : on referme les plus anciens
                while (order.size() > 8) {
                    String old = order.poll();
                    RemoteResource o = old == null ? null : sessions.remove(old);
                    if (o != null) o.close();
                }
                ensureServer();
                JSObject res = new JSObject();
                res.put("id", id);
                res.put("url", "http://127.0.0.1:" + server.getListeningPort() + "/s/" + id);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("openStream: " + e.getMessage());
            }
        }).start();
    }

    /* ------------------------------------------------------------ Téléchargements hors ligne */

    static class Job {
        volatile long bytes;
        volatile long total = -1;
        volatile String state = "queued";
        volatile boolean cancel;
        String path;
    }

    final Map<String, Job> jobs = new ConcurrentHashMap<>();
    private final ExecutorService pool = Executors.newFixedThreadPool(2);

    /** Même dossier que les téléchargements Android (films, épisodes…) */
    private java.io.File downloadsDir() {
        java.io.File d = getContext().getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (d == null) d = new java.io.File(getContext().getFilesDir(), "downloads");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /**
     * Copie un fichier SMB / FTP / SFTP / WebDAV dans le dossier de l'app. Reprend là où il s'était
     * arrêté si le fichier partiel existe (même nom).
     */
    @PluginMethod
    public void download(PluginCall call) {
        String name = call.getString("fileName", "media").replaceAll("[\\\\/:*?\"<>|#%\\n\\r]+", " ").trim();
        if (name.isEmpty()) name = "media";
        java.io.File out = new java.io.File(Storage.dir(getContext(), call.getInt("volume", 0)), name);
        String id = UUID.randomUUID().toString();
        Job job = new Job();
        job.path = out.getAbsolutePath();
        jobs.put(id, job);
        pool.submit(() -> {
            RemoteResource r = null;
            try {
                job.state = "running";
                r = createResource(call);
                long total = r.size();
                job.total = total;
                long have = out.exists() ? out.length() : 0;
                if (have > total) {
                    out.delete();
                    have = 0;
                }
                job.bytes = have;
                if (have < total) {
                    try (InputStream in = r.open(have); FileOutputStream fos = new FileOutputStream(out, have > 0)) {
                        byte[] buf = new byte[256 * 1024];
                        int n;
                        while (!job.cancel && (n = in.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                            job.bytes += n;
                        }
                    }
                }
                job.state = !job.cancel && job.bytes >= total ? "done" : "failed";
            } catch (Exception e) {
                job.state = "failed";
            } finally {
                if (r != null) {
                    try { r.close(); } catch (Exception ignored) {}
                }
                if (job.cancel) out.delete();
            }
        });
        JSObject res = new JSObject();
        res.put("id", id);
        res.put("path", job.path);
        call.resolve(res);
    }

    @PluginMethod
    public void downloadStatus(PluginCall call) {
        JSArray items = new JSArray();
        JSArray ids = call.getArray("ids");
        try {
            for (int i = 0; ids != null && i < ids.length(); i++) {
                String id = ids.getString(i);
                Job j = jobs.get(id);
                if (j == null) continue;
                JSObject o = new JSObject();
                o.put("id", id);
                o.put("state", j.state);
                o.put("bytes", j.bytes);
                o.put("total", j.total);
                items.put(o);
            }
        } catch (Exception ignored) {}
        JSObject res = new JSObject();
        res.put("items", items);
        call.resolve(res);
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        Job j = jobs.remove(call.getString("id", ""));
        if (j != null) j.cancel = true;
        String path = call.getString("path");
        if (path != null) {
            java.io.File f = new java.io.File(path);
            try {
                if (Storage.inside(getContext(), f)) f.delete();
            } catch (Exception ignored) {}
        }
        call.resolve();
    }

    @PluginMethod
    public void closeStream(PluginCall call) {
        String id = call.getString("id");
        RemoteResource r = sessions.remove(id);
        if (r != null) {
            try { r.close(); } catch (Exception ignored) {}
        }
        call.resolve();
    }

    class ProxyServer extends NanoHTTPD {
        ProxyServer() {
            super("127.0.0.1", 0);
        }

        @Override
        public Response serve(IHTTPSession session) {
            String uri = session.getUri();
            if (uri.startsWith("/s/")) {
                RemoteResource res = sessions.get(uri.substring(3));
                if (res == null) return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "session inconnue");
                try {
                    long size = res.size();
                    String range = session.getHeaders().get("range");
                    long start = 0;
                    long end = size - 1;
                    Response.Status st = Response.Status.OK;
                    if (range != null && range.startsWith("bytes=")) {
                        String[] parts = range.substring(6).split("-", -1);
                        if (!parts[0].isEmpty()) start = Long.parseLong(parts[0]);
                        if (parts.length > 1 && !parts[1].isEmpty()) end = Math.min(Long.parseLong(parts[1]), size - 1);
                        if (start >= size) {
                            Response r = newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE, "text/plain", "");
                            r.addHeader("Content-Range", "bytes */" + size);
                            return r;
                        }
                        st = Response.Status.PARTIAL_CONTENT;
                    }
                    if (end < start) end = size - 1;
                    InputStream in = res.open(start);
                    Response resp = newFixedLengthResponse(st, res.mime(), in, end - start + 1);
                    resp.addHeader("Accept-Ranges", "bytes");
                    resp.addHeader("Access-Control-Allow-Origin", "*");
                    if (st == Response.Status.PARTIAL_CONTENT) {
                        resp.addHeader("Content-Range", "bytes " + start + "-" + end + "/" + size);
                    }
                    return resp;
                } catch (Exception e) {
                    return newFixedLengthResponse(Response.Status.INTERNAL_ERROR, "text/plain", "erreur: " + e.getMessage());
                }
            }
            return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "not found");
        }
    }

    static class SmbResource implements RemoteResource {
        private final SMBClient client = new SMBClient();
        private final Connection conn;
        private final Session session;
        private final DiskShare share;
        private final File file;

        SmbResource(PluginCall call) throws Exception {
            conn = client.connect(call.getString("host"), call.getInt("port", 445));
            session = conn.authenticate(new AuthenticationContext(call.getString("user", ""), call.getString("pass", "").toCharArray(), call.getString("domain", "")));
            share = (DiskShare) session.connectShare(call.getString("share", ""));
            Set<AccessMask> access = EnumSet.of(AccessMask.GENERIC_READ);
            Set<SMB2ShareAccess> fileAccess = EnumSet.of(SMB2ShareAccess.FILE_SHARE_READ);
            file = share.openFile(
                    call.getString("path", ""),
                    access,
                    null,
                    fileAccess,
                    SMB2CreateDisposition.FILE_OPEN,
                    null);
        }

        public long size() { return file.getFileInformation(FileStandardInformation.class).getEndOfFile(); }
        public String mime() { return mimeOf(file.getFileName()); }

        public InputStream open(long offset) throws Exception {
            InputStream in = file.getInputStream();
            long skipped = 0;
            while (skipped < offset) {
                long s = in.skip(offset - skipped);
                if (s <= 0) {
                    if (in.read() == -1) break;
                    s = 1;
                }
                skipped += s;
            }
            return in;
        }

        public void close() {
            try { file.close(); } catch (Exception ignored) {}
            try { share.close(); } catch (Exception ignored) {}
            try { session.close(); } catch (Exception ignored) {}
            try { conn.close(); } catch (Exception ignored) {}
            try { client.close(); } catch (Exception ignored) {}
        }
    }

    static class FtpResource implements RemoteResource {
        private final String host; private final int port;
        private final String user; private final String pass; private final String path;

        FtpResource(PluginCall call) {
            this.host = call.getString("host");
            this.port = call.getInt("port", 21);
            this.user = call.getString("user", "");
            this.pass = call.getString("pass", "");
            this.path = call.getString("path", "/");
        }

        private FTPClient connect() throws IOException {
            FTPClient ftp = new FTPClient();
            ftp.connect(host, port);
            ftp.login(user, pass);
            ftp.setFileType(FTPClient.BINARY_FILE_TYPE);
            ftp.enterLocalPassiveMode();
            return ftp;
        }

        public long size() throws IOException {
            FTPClient ftp = connect();
            try {
                FTPFile f = ftp.mlistFile(path);
                return f != null ? f.getSize() : 0;
            } finally {
                try { ftp.logout(); ftp.disconnect(); } catch (Exception ignored) {}
            }
        }

        public String mime() { return mimeOf(path); }

        public InputStream open(long offset) throws IOException {
            FTPClient ftp = connect();
            if (offset > 0) ftp.setRestartOffset(offset);
            InputStream in = ftp.retrieveFileStream(path);
            if (in == null) throw new IOException("retrieveFileStream null (code " + ftp.getReplyCode() + ")");
            final FTPClient f = ftp;
            return new InputStream() {
                @Override public int read() throws IOException { return in.read(); }
                @Override public int read(byte[] b, int off, int len) throws IOException { return in.read(b, off, len); }
                @Override public void close() throws IOException {
                    try { in.close(); } finally {
                        try { f.completePendingCommand(); } catch (Exception ignored) {}
                        try { f.logout(); f.disconnect(); } catch (Exception ignored) {}
                    }
                }
            };
        }

        public void close() {}
    }

    static class SftpResource implements RemoteResource {
        private final SSHClient ssh;
        private final SFTPClient sftp;
        private final String path;

        SftpResource(android.content.Context ctx, PluginCall call) throws IOException {
            ssh = SshHosts.connect(ctx, call.getString("host"), call.getInt("port", 22), call.getString("user", ""), call.getString("pass", ""));
            try {
                sftp = ssh.newSFTPClient();
            } catch (IOException e) {
                try { ssh.disconnect(); } catch (Exception ignored) {}
                throw e;
            }
            path = call.getString("path", "/");
        }

        public long size() throws IOException {
            return sftp.stat(path).getSize();
        }

        public String mime() { return mimeOf(path); }

        public InputStream open(long offset) throws IOException {
            final RemoteFile rf = sftp.open(path);
            return new InputStream() {
                private long pos = offset;
                private final byte[] buf = new byte[65536];
                private int bufLen = 0;
                private int bufPos = 0;

                @Override
                public int read() throws IOException {
                    byte[] one = new byte[1];
                    int n = read(one, 0, 1);
                    return n == -1 ? -1 : one[0] & 0xFF;
                }

                @Override
                public int read(byte[] b, int off, int len) throws IOException {
                    if (bufPos >= bufLen) {
                        int n = rf.read(pos, buf, 0, buf.length);
                        if (n <= 0) return -1;
                        pos += n;
                        bufLen = n;
                        bufPos = 0;
                    }
                    int n = Math.min(len, bufLen - bufPos);
                    System.arraycopy(buf, bufPos, b, off, n);
                    bufPos += n;
                    return n;
                }

                @Override
                public void close() throws IOException {
                    rf.close();
                }
            };
        }

        public void close() {
            try { sftp.close(); } catch (Exception ignored) {}
            try { ssh.disconnect(); } catch (Exception ignored) {}
        }
    }

    static class HttpResource implements RemoteResource {
        private final String url;
        private final String auth;

        HttpResource(PluginCall call) {
            this.url = call.getString("url");
            String user = call.getString("user", "");
            String pass = call.getString("pass", "");
            this.auth = (user.isEmpty() && pass.isEmpty()) ? null : basicAuth(user, pass);
        }

        private HttpURLConnection openConn(Long rangeStart) throws IOException {
            HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            if (auth != null) conn.setRequestProperty("Authorization", "Basic " + auth);
            if (rangeStart != null) conn.setRequestProperty("Range", "bytes=" + rangeStart + "-");
            conn.connect();
            return conn;
        }

        public long size() throws IOException {
            HttpURLConnection conn = openConn(null);
            try {
                long len = DownloadsPlugin.length(conn);
                if (len <= 0) {
                    String cr = conn.getHeaderField("Content-Range");
                    if (cr != null && cr.contains("/")) len = Long.parseLong(cr.substring(cr.indexOf('/') + 1).trim());
                }
                return len;
            } finally {
                conn.disconnect();
            }
        }

        public String mime() {
            try {
                HttpURLConnection conn = openConn(null);
                String ct = conn.getContentType();
                conn.disconnect();
                if (ct != null && !ct.isEmpty()) return ct;
            } catch (Exception ignored) {}
            return mimeOf(url);
        }

        public InputStream open(long offset) throws IOException {
            HttpURLConnection conn = openConn(offset);
            int code = conn.getResponseCode();
            if (code >= 400) throw new IOException("HTTP " + code + " pour " + url);
            return conn.getInputStream();
        }

        public void close() {}
    }
}
