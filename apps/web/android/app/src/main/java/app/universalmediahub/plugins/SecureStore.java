package app.universalmediahub.plugins;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Petites données privées (adresses et jetons des serveurs) gardées pour le travail en arrière-plan et la voiture,
 * chiffrées avec une clé du coffre d'Android qui ne quitte jamais l'appareil.
 */
final class SecureStore {
    private static final String ALIAS = "umh_background";

    private SecureStore() {}

    /** Dossier exclu des sauvegardes Google : ces données ne servent que sur cet appareil */
    private static File file(Context ctx, String name) {
        return new File(ctx.getNoBackupFilesDir(), "umh_" + name);
    }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        SecretKey k = (SecretKey) ks.getKey(ALIAS, null);
        if (k != null) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return g.generateKey();
    }

    static synchronized boolean put(Context ctx, String name, String value) {
        try {
            if (value == null) return !file(ctx, name).exists() || file(ctx, name).delete();
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = c.getIV();
            byte[] ct = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] all = new byte[1 + iv.length + ct.length];
            all[0] = (byte) iv.length;
            System.arraycopy(iv, 0, all, 1, iv.length);
            System.arraycopy(ct, 0, all, 1 + iv.length, ct.length);
            // Écrit à côté puis renommé : jamais de fichier à moitié écrit
            File tmp = new File(file(ctx, name).getPath() + ".tmp");
            try (FileOutputStream o = new FileOutputStream(tmp)) {
                o.write(all);
            }
            if (!tmp.renameTo(file(ctx, name))) return false;
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Valeur rangée, ou null (absente, ou clé perdue après une restauration sur un autre appareil) */
    static synchronized String get(Context ctx, String name) {
        try {
            File f = file(ctx, name);
            if (!f.exists()) return null;
            byte[] all = new byte[(int) f.length()];
            try (DataInputStream in = new DataInputStream(new FileInputStream(f))) {
                in.readFully(all);
            }
            int n = all[0];
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, all, 1, n));
            return new String(c.doFinal(Arrays.copyOfRange(all, 1 + n, all.length)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }
}
