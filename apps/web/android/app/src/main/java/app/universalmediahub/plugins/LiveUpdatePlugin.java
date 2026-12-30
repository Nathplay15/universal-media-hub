package app.universalmediahub.plugins;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Mise à jour de l'interface sans réinstaller l'APK : l'app télécharge le site web compilé
 * (zip publié avec chaque release), le décompresse dans son dossier privé et demande à
 * Capacitor de le servir à la place de celui embarqué dans l'APK.
 *
 * Sécurités :
 * - le zip doit venir des versions publiées et porter la signature de la clé qui a signé l'APK installé ;
 * - NATIVE_API : une interface qui a besoin d'un code natif plus récent n'est jamais proposée ;
 * - Capacitor ignore lui-même le dossier après l'installation d'un nouvel APK ;
 * - si l'interface ne confirme pas son démarrage (ready) deux lancements de suite, retour
 *   automatique à l'interface d'origine.
 */
@CapacitorPlugin(name = "LiveUpdate")
public class LiveUpdatePlugin extends Plugin {
    /** À augmenter (avec REQUIRED_NATIVE dans src/lib/version.ts) à chaque changement du code natif utilisé par le web */
    public static final int NATIVE_API = 15;
    private static final String PREFS = "umh_live";
    /** Seule adresse acceptée : les versions publiées de l'app */
    private static final String RELEASES = "https://github.com/Nathplay15/universal-media-hub/releases/download/";
    private static final String CAP_PREFS = "CapWebViewSettings";
    private static final String CAP_PATH = "serverBasePath";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private File root() {
        File d = new File(getContext().getFilesDir(), "web-bundles");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    @Override
    public void load() {
        SharedPreferences p = prefs();
        if (p.getBoolean("trial", false)) {
            int boots = p.getInt("boots", 0) + 1;
            p.edit().putInt("boots", boots).commit();
            // Chargé avant la page : il suffit d'effacer le chemin pour repartir sur l'interface de l'APK
            if (boots > 2) forget();
        }
    }

    /** Oublie la mise à jour : la prochaine page chargée sera celle de l'APK */
    private void forget() {
        getContext().getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit().remove(CAP_PATH).commit();
        prefs().edit().remove("version").remove("path").putBoolean("trial", false).putInt("boots", 0).commit();
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("nativeApi", NATIVE_API);
        String path = getContext().getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).getString(CAP_PATH, "");
        String v = prefs().getString("version", "");
        r.put("bundle", path != null && !path.isEmpty() && new File(path).exists() ? v : "");
        call.resolve(r);
    }

    /** L'interface a bien démarré : la version d'essai devient définitive, ménage des anciennes */
    @PluginMethod
    public void ready(PluginCall call) {
        prefs().edit().putBoolean("trial", false).putInt("boots", 0).apply();
        // Le dossier réellement servi (vide après l'installation d'un nouvel APK : tout part)
        String keep = getContext().getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).getString(CAP_PATH, "");
        File[] all = root().listFiles();
        if (all != null) for (File f : all) if (!f.getAbsolutePath().equals(keep)) deleteTree(f);
        call.resolve();
    }

    @PluginMethod
    public void reset(PluginCall call) {
        forget();
        call.resolve();
        getActivity().runOnUiThread(() -> getBridge().setServerAssetPath("public"));
    }

    @PluginMethod
    public void install(PluginCall call) {
        final String url = call.getString("url");
        final String version = call.getString("version", "");
        final String sha = call.getString("sha256", "");
        final String sig = call.getString("sig", "");
        if (url == null || !url.startsWith(RELEASES) || url.contains("..") || !sha.matches("[0-9a-fA-F]{64}") || !version.matches("[0-9A-Za-z.\\-]+")) {
            call.reject("bad request");
            return;
        }
        new Thread(() -> {
            File zip = new File(getContext().getCacheDir(), "web-bundle.zip");
            File dest = new File(root(), "v" + version + "-" + System.currentTimeMillis());
            try {
                if (!signedLikeApk(version, sha, sig)) throw new Exception("signature");
                download(url, zip);
                if (!sha.equalsIgnoreCase(sha256(zip))) throw new Exception("checksum");
                unzip(zip, dest);
                if (!new File(dest, "index.html").exists()) throw new Exception("index.html missing");
                getContext().getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit().putString(CAP_PATH, dest.getAbsolutePath()).commit();
                prefs().edit().putString("version", version).putString("path", dest.getAbsolutePath()).putBoolean("trial", true).putInt("boots", 0).commit();
                call.resolve();
                // Recharge la WebView sur la nouvelle interface
                getActivity().runOnUiThread(() -> getBridge().setServerBasePath(dest.getAbsolutePath()));
            } catch (Exception e) {
                deleteTree(dest);
                call.reject(e.getMessage() != null ? e.getMessage() : "error");
            } finally {
                zip.delete();
            }
        }).start();
    }

    @SuppressWarnings("deprecation")
    private boolean signedLikeApk(String version, String sha, String sig) throws Exception {
        byte[] signature = android.util.Base64.decode(sig, android.util.Base64.DEFAULT);
        PackageManager pm = getContext().getPackageManager();
        String me = getContext().getPackageName();
        android.content.pm.Signature[] certs;
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            android.content.pm.SigningInfo info = pm.getPackageInfo(me, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo;
            certs = info == null ? null : info.getApkContentsSigners();
        } else {
            certs = pm.getPackageInfo(me, PackageManager.GET_SIGNATURES).signatures;
        }
        if (certs == null) return false;
        CertificateFactory f = CertificateFactory.getInstance("X.509");
        for (android.content.pm.Signature c : certs) {
            if (BundleSign.valid(f.generateCertificate(new ByteArrayInputStream(c.toByteArray())).getPublicKey(), version, sha, signature)) return true;
        }
        return false;
    }

    private void download(String url, File out) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true);
        try {
            int code = c.getResponseCode();
            if (code / 100 != 2) throw new Exception("HTTP " + code);
            long total = DownloadsPlugin.length(c);
            long done = 0;
            long last = 0;
            try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    os.write(buf, 0, n);
                    done += n;
                    if (done > 200L * 1024 * 1024) throw new Exception("too large");
                    long now = System.currentTimeMillis();
                    if (total > 0 && now - last > 250) {
                        last = now;
                        JSObject p = new JSObject();
                        p.put("progress", (double) done / total);
                        notifyListeners("progress", p);
                    }
                }
            }
        } finally {
            c.disconnect();
        }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static void unzip(File zip, File dest) throws Exception {
        String base = dest.getCanonicalPath() + File.separator;
        try (ZipInputStream zin = new ZipInputStream(new FileInputStream(zip))) {
            ZipEntry e;
            byte[] buf = new byte[65536];
            while ((e = zin.getNextEntry()) != null) {
                File f = new File(dest, e.getName());
                // Pas de sortie du dossier (../)
                if (!f.getCanonicalPath().startsWith(base)) throw new Exception("bad entry");
                if (e.isDirectory()) {
                    f.mkdirs();
                    continue;
                }
                File parent = f.getParentFile();
                if (parent != null) parent.mkdirs();
                try (OutputStream os = new FileOutputStream(f)) {
                    int n;
                    while ((n = zin.read(buf)) > 0) os.write(buf, 0, n);
                }
            }
        }
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }
}
