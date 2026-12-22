package app.universalmediahub.plugins;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.Arrays;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Livres en un seul fichier (CBZ, EPUB, PDF) : lecture par morceaux, pages de PDF dessinées par Android,
 * et copie locale des livres d'un catalogue ou d'un partage réseau (les plus anciennes sont effacées).
 */
@CapacitorPlugin(name = "Books")
public class BooksPlugin extends Plugin {
    private static final long KEEP_BYTES = 1500L * 1024 * 1024;
    /** Un seul fil : PdfRenderer n'accepte qu'une page ouverte à la fois */
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private final ExecutorService net = Executors.newFixedThreadPool(2);

    private String openUri;
    private ParcelFileDescriptor fd;
    private FileInputStream in;
    private PdfRenderer pdf;

    private interface Job { JSObject run() throws Exception; }

    private void on(ExecutorService where, PluginCall call, Job job) {
        where.execute(() -> {
            try {
                call.resolve(job.run());
            } catch (Exception e) {
                call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
            } catch (OutOfMemoryError e) {
                call.reject("memory");
            }
        });
    }

    private File dir() throws IOException {
        File d = new File(getContext().getCacheDir(), "books");
        if (!d.isDirectory() && !d.mkdirs()) throw new IOException("cache");
        return d;
    }

    /** Fichier de la page web : un livre choisi par l'utilisateur, ou une copie faite ici, rien d'autre */
    private ParcelFileDescriptor descriptor(String uri) throws IOException {
        Uri u = Uri.parse(uri);
        if ("content".equals(u.getScheme())) {
            ParcelFileDescriptor p = getContext().getContentResolver().openFileDescriptor(u, "r");
            if (p == null) throw new IOException("gone");
            return p;
        }
        File f = new File(String.valueOf(u.getPath())).getCanonicalFile();
        if (!dir().getCanonicalFile().equals(f.getParentFile())) throw new IOException("path");
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    private void close() {
        try { if (pdf != null) pdf.close(); } catch (Exception ignored) { /* déjà fermé */ }
        try { if (in != null) in.close(); } catch (Exception ignored) { /* déjà fermé */ }
        try { if (fd != null) fd.close(); } catch (Exception ignored) { /* déjà fermé */ }
        pdf = null;
        in = null;
        fd = null;
        openUri = null;
    }

    private void use(String uri) throws IOException {
        if (uri.equals(openUri) && in != null) return;
        close();
        fd = descriptor(uri);
        in = new ParcelFileDescriptor.AutoCloseInputStream(fd);
        openUri = uri;
    }

    private JSObject described(File f) {
        JSObject r = new JSObject();
        r.put("uri", Uri.fromFile(f).toString());
        r.put("size", f.length());
        return r;
    }

    private static String nameOf(String key) {
        try {
            byte[] h = java.security.MessageDigest.getInstance("SHA-256").digest(key.getBytes("UTF-8"));
            StringBuilder s = new StringBuilder();
            for (int i = 0; i < 16; i++) s.append(String.format("%02x", h[i]));
            return s.toString();
        } catch (Exception e) {
            return "h" + key.hashCode();
        }
    }

    /** Garde de la place : les copies les moins récemment ouvertes partent d'abord */
    private void trim(File keep) throws IOException {
        File[] all = dir().listFiles();
        if (all == null) return;
        Arrays.sort(all, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        long sum = 0;
        for (File f : all) {
            if (f.getName().endsWith(".part")) {
                if (System.currentTimeMillis() - f.lastModified() > 3600_000L) f.delete();
                continue;
            }
            sum += f.length();
            if (sum > KEEP_BYTES && !f.equals(keep)) f.delete();
        }
    }

    private JSObject store(InputStream from, String name) throws IOException {
        File part = File.createTempFile(name, ".part", dir());
        try {
            try (InputStream i = from; OutputStream o = new FileOutputStream(part)) {
                byte[] b = new byte[128 * 1024];
                int n;
                while ((n = i.read(b)) > 0) o.write(b, 0, n);
            }
            File f = new File(dir(), name);
            if (!part.renameTo(f)) throw new IOException("rename");
            trim(f);
            return described(f);
        } finally {
            part.delete();
        }
    }

    /** Livre du téléphone : lu sur place ; copié d'abord s'il vient d'un service en ligne (lecture d'une traite seulement) */
    @PluginMethod
    public void prepare(PluginCall call) {
        final String uri = call.getString("uri", "");
        on(disk, call, () -> {
            use(uri);
            long size = fd.getStatSize();
            boolean seek = size > 0;
            if (seek) {
                try {
                    in.getChannel().position(size - 1);
                    seek = in.read() >= 0;
                } catch (IOException e) {
                    seek = false;
                }
            }
            if (seek) {
                JSObject r = new JSObject();
                r.put("uri", uri);
                r.put("size", size);
                return r;
            }
            close();
            InputStream s = getContext().getContentResolver().openInputStream(Uri.parse(uri));
            if (s == null) throw new IOException("gone");
            return store(s, nameOf(uri));
        });
    }

    @PluginMethod
    public void fetch(PluginCall call) {
        final String url = call.getString("url", "");
        final String name = nameOf(call.getString("key", url));
        final JSObject headers = call.getObject("headers", new JSObject());
        on(net, call, () -> {
            File have = new File(dir(), name);
            if (have.length() > 0) {
                have.setLastModified(System.currentTimeMillis());
                return described(have);
            }
            URL u = new URL(url);
            String host = u.getHost();
            for (int hop = 0; hop < 6; hop++) {
                HttpURLConnection c = (HttpURLConnection) u.openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(60000);
                c.setInstanceFollowRedirects(false);
                // Les identifiants ne suivent pas une redirection vers un autre site
                if (host.equals(u.getHost())) {
                    for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                        String k = it.next();
                        c.setRequestProperty(k, headers.getString(k));
                    }
                }
                int code = c.getResponseCode();
                String to = c.getHeaderField("Location");
                if (code >= 300 && code < 400 && to != null) {
                    c.disconnect();
                    u = new URL(u, to);
                    continue;
                }
                if (code < 200 || code >= 300) {
                    c.disconnect();
                    throw new IOException("HTTP " + code);
                }
                return store(c.getInputStream(), name);
            }
            throw new IOException("redirect");
        });
    }

    @PluginMethod
    public void read(PluginCall call) {
        final String uri = call.getString("uri", "");
        final long offset = call.getData().optLong("offset", 0);
        final int length = call.getData().optInt("length", 0);
        on(disk, call, () -> {
            if (offset < 0 || length < 0 || length > 200 * 1024 * 1024) throw new IOException("range");
            use(uri);
            ByteBuffer b = ByteBuffer.allocate(length);
            FileChannel ch = in.getChannel();
            long at = offset;
            while (b.hasRemaining()) {
                int n = ch.read(b, at);
                if (n < 0) break;
                at += n;
            }
            JSObject r = new JSObject();
            r.put("data", Base64.encodeToString(b.array(), 0, b.position(), Base64.NO_WRAP));
            return r;
        });
    }

    private PdfRenderer renderer(String uri) throws IOException {
        if (!uri.equals(openUri) || pdf == null) {
            close();
            // PdfRenderer prend possession du descripteur : il le ferme lui-même
            pdf = new PdfRenderer(descriptor(uri));
            openUri = uri;
        }
        return pdf;
    }

    @PluginMethod
    public void pdfOpen(PluginCall call) {
        final String uri = call.getString("uri", "");
        on(disk, call, () -> {
            JSObject r = new JSObject();
            r.put("count", renderer(uri).getPageCount());
            return r;
        });
    }

    @PluginMethod
    public void pdfPage(PluginCall call) {
        final String uri = call.getString("uri", "");
        final int page = call.getData().optInt("page", 0);
        final int max = Math.max(200, Math.min(3000, call.getData().optInt("width", 1600)));
        on(disk, call, () -> {
            try (PdfRenderer.Page p = renderer(uri).openPage(page)) {
                // Le plus grand côté fait `max` pixels
                float k = (float) max / Math.max(p.getWidth(), p.getHeight());
                Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(p.getWidth() * k)), Math.max(1, Math.round(p.getHeight() * k)), Bitmap.Config.ARGB_8888);
                b.eraseColor(Color.WHITE);
                p.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                ByteArrayOutputStream o = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.JPEG, 88, o);
                b.recycle();
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP));
                return r;
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        disk.execute(this::close);
        disk.shutdown();
        net.shutdownNow();
        super.handleOnDestroy();
    }
}
