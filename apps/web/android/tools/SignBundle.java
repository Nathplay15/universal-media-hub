import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.Signature;
import java.util.Base64;

/**
 * Signs a quick update with the APK signing key: java SignBundle.java <version> <sha256>
 * Prints the base64 signature. Same message as BundleSign.java in the app.
 */
public class SignBundle {
    public static void main(String[] a) throws Exception {
        String store = System.getenv("ANDROID_KEYSTORE_FILE");
        char[] storePass = System.getenv("ANDROID_KEYSTORE_PASSWORD").toCharArray();
        String over = System.getenv("ANDROID_KEY_ALIAS_OVERRIDE");
        String alias = over != null && !over.isEmpty() ? over : System.getenv("ANDROID_KEY_ALIAS");
        String keyPass = System.getenv("ANDROID_KEY_PASSWORD");
        boolean same = "1".equals(System.getenv("ANDROID_KEY_USE_STORE_PASSWORD")) || keyPass == null || keyPass.isEmpty();
        KeyStore ks = KeyStore.getInstance(new java.io.File(store), storePass);
        PrivateKey key = (PrivateKey) ks.getKey(alias, same ? storePass : keyPass.toCharArray());
        byte[] msg = ("mediahub-web\n" + a[0] + "\n" + a[1].toLowerCase(java.util.Locale.ROOT)).getBytes(StandardCharsets.UTF_8);
        String alg = "EC".equals(key.getAlgorithm()) ? "SHA256withECDSA" : "SHA256withRSA";
        Signature s = Signature.getInstance(alg);
        s.initSign(key);
        s.update(msg);
        byte[] sig = s.sign();
        // Checked against the certificate before publishing
        Signature v = Signature.getInstance(alg);
        v.initVerify(ks.getCertificate(alias).getPublicKey());
        v.update(msg);
        if (!v.verify(sig)) throw new IllegalStateException("signature check failed");
        System.out.println(Base64.getEncoder().encodeToString(sig));
    }
}
