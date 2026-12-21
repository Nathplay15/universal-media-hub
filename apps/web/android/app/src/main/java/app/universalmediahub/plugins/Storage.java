package app.universalmediahub.plugins;

import android.content.Context;
import android.os.Environment;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * Emplacements des téléchargements : mémoire du téléphone (0) ou carte SD (1, 2…), toujours
 * dans le dossier propre à l'app (aucune autorisation, supprimé avec l'app).
 */
final class Storage {
    private Storage() {}

    static List<File> roots(Context ctx) {
        List<File> out = new ArrayList<>();
        File[] all = ctx.getExternalFilesDirs(Environment.DIRECTORY_MOVIES);
        if (all != null) for (File f : all) if (f != null) out.add(f);
        if (out.isEmpty()) out.add(new File(ctx.getFilesDir(), "downloads"));
        return out;
    }

    /** Dossier de téléchargement du volume demandé (mémoire interne si absent, carte retirée…) */
    static File dir(Context ctx, int volume) {
        List<File> r = roots(ctx);
        File d = volume > 0 && volume < r.size() && isUsable(r.get(volume)) ? r.get(volume) : r.get(0);
        if (!d.exists()) d.mkdirs();
        return d;
    }

    static boolean isUsable(File f) {
        try {
            return Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState(f));
        } catch (Exception e) {
            return false;
        }
    }

    static boolean removable(File f) {
        try {
            return Environment.isExternalStorageRemovable(f);
        } catch (Exception e) {
            return false;
        }
    }

    /** Le fichier est-il dans un des dossiers de téléchargement de l'app ? */
    static boolean inside(Context ctx, File f) {
        try {
            String c = f.getCanonicalPath();
            for (File r : roots(ctx)) if (c.startsWith(r.getCanonicalPath() + File.separator)) return true;
        } catch (Exception ignored) {}
        return false;
    }
}
