package app.universalmediahub.plugins;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Pochettes pour la voiture : Android Auto ne sait pas les charger sur un serveur de la maison, l'app les lui
 * donne. Seules les images de la bibliothèque déposée sont servies, désignées par leur empreinte.
 */
public class ArtProvider extends ContentProvider {
    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        Context ctx = getContext();
        String hash = uri.getLastPathSegment();
        String url = ctx == null || hash == null || !"r".equals(mode) ? null : CarLibrary.artUrl(ctx, hash);
        if (url == null) throw new FileNotFoundException();
        File dir = new File(ctx.getCacheDir(), "car-art");
        File f = new File(dir, hash);
        if (!f.exists()) {
            dir.mkdirs();
            File tmp = new File(dir, hash + "." + Thread.currentThread().getId());
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(6000);
                c.setReadTimeout(10000);
                if (c.getResponseCode() != 200) throw new FileNotFoundException();
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] b = new byte[16384];
                    int n;
                    while ((n = in.read(b)) > 0) out.write(b, 0, n);
                }
                if (!tmp.renameTo(f)) throw new FileNotFoundException();
            } catch (Exception e) {
                tmp.delete();
                throw new FileNotFoundException();
            } finally {
                if (c != null) c.disconnect();
            }
        }
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        return "image/*";
    }

    @Override
    public Cursor query(Uri uri, String[] p, String s, String[] a, String o) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues v) {
        return null;
    }

    @Override
    public int delete(Uri uri, String s, String[] a) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues v, String s, String[] a) {
        return 0;
    }
}
