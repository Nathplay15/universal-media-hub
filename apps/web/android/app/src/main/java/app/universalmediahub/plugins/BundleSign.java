package app.universalmediahub.plugins;

import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.security.Signature;

/** Signature des mises à jour rapides : la même clé que l'APK installé (voir tools/SignBundle.java) */
final class BundleSign {
    private BundleSign() {}

    static byte[] message(String version, String sha256) {
        return ("mediahub-web\n" + version + "\n" + sha256.toLowerCase(java.util.Locale.ROOT)).getBytes(StandardCharsets.UTF_8);
    }

    static boolean valid(PublicKey key, String version, String sha256, byte[] signature) {
        try {
            Signature s = Signature.getInstance("EC".equals(key.getAlgorithm()) ? "SHA256withECDSA" : "SHA256withRSA");
            s.initVerify(key);
            s.update(message(version, sha256));
            return s.verify(signature);
        } catch (Exception e) {
            return false;
        }
    }
}
