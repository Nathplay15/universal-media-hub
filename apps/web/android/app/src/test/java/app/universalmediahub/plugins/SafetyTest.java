package app.universalmediahub.plugins;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.net.HttpURLConnection;
import java.net.URL;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PublicKey;
import java.security.Signature;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class)
public class SafetyTest {
    private static KeyPair pair(String type, int size) throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance(type);
        g.initialize(size);
        return g.generateKeyPair();
    }

    private static HttpURLConnection hop(String from, String to) throws Exception {
        Map<String, String> h = new HashMap<>();
        h.put("Authorization", "Basic x");
        h.put("X-Emby-Token", "t");
        h.put("Cookie", "c=1");
        h.put("Referer", "http://a/");
        HttpURLConnection c = (HttpURLConnection) new URL(to).openConnection();
        Hop.headers(c, h, new URL(from), new URL(to));
        return c;
    }

    @Test
    public void credentialsStayOnTheirServer() throws Exception {
        HttpURLConnection same = hop("http://nas:8096/a", "https://NAS/b");
        assertEquals("t", same.getRequestProperty("X-Emby-Token"));
        for (String to : new String[] { "https://other/b", "http://nas.evil/b" }) {
            HttpURLConnection c = hop("http://nas:8096/a", to);
            assertNull(c.getRequestProperty("X-Emby-Token"));
            assertNull(c.getRequestProperty("Cookie"));
            assertEquals("http://a/", c.getRequestProperty("Referer"));
        }
        assertNull(hop("https://nas/a", "http://nas/b").getRequestProperty("X-Emby-Token"));
    }

    @Test
    public void sftpServerIsRemembered() throws Exception {
        PublicKey a = pair("RSA", 2048).getPublic();
        PublicKey b = pair("RSA", 2048).getPublic();
        SshHosts h = new SshHosts(RuntimeEnvironment.getApplication());
        assertEquals(Collections.emptyList(), h.findExistingAlgorithms("nas", 22));
        assertTrue(h.verify("nas", 22, a));
        assertTrue(new SshHosts(RuntimeEnvironment.getApplication()).verify("NAS", 22, a));
        assertFalse(h.verify("nas", 22, b));
        assertTrue(h.verify("nas", 2222, b));
        assertEquals(Arrays.asList("rsa-sha2-512", "rsa-sha2-256", "ssh-rsa"), h.findExistingAlgorithms("nas", 22));
        h.forget("nas", 22);
        assertTrue(h.verify("nas", 22, b));
        PublicKey ec = pair("EC", 256).getPublic();
        assertTrue(h.verify("ec", 22, ec));
        assertEquals(Collections.singletonList("ecdsa-sha2-nistp256"), h.findExistingAlgorithms("ec", 22));
    }

    @Test
    public void quickUpdateNeedsTheRightKey() throws Exception {
        for (KeyPair k : new KeyPair[] { pair("RSA", 2048), pair("EC", 256) }) {
            Signature s = Signature.getInstance("EC".equals(k.getPublic().getAlgorithm()) ? "SHA256withECDSA" : "SHA256withRSA");
            s.initSign(k.getPrivate());
            s.update(BundleSign.message("2.5.0", "ABCD"));
            byte[] sig = s.sign();
            assertTrue(BundleSign.valid(k.getPublic(), "2.5.0", "abcd", sig));
            assertFalse(BundleSign.valid(k.getPublic(), "2.5.1", "abcd", sig));
            assertFalse(BundleSign.valid(k.getPublic(), "2.5.0", "abce", sig));
            assertFalse(BundleSign.valid(pair("RSA", 2048).getPublic(), "2.5.0", "abcd", sig));
            assertFalse(BundleSign.valid(k.getPublic(), "2.5.0", "abcd", new byte[0]));
        }
    }
}
