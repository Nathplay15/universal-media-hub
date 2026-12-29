package app.universalmediahub.plugins;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import fi.iki.elonen.NanoHTTPD;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;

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

    /** Deux serveurs : le premier (127.0.0.1) renvoie vers le second (localhost), qui note ce qu'il reçoit */
    @Test
    public void redirectsNeverCarryCredentials() throws Exception {
        List<String> got = Collections.synchronizedList(new ArrayList<>());
        NanoHTTPD other = new NanoHTTPD(0) {
            @Override
            public Response serve(IHTTPSession q) {
                got.add(q.getMethod() + " " + q.getUri() + " " + q.getHeaders().get("x-emby-token") + " " + q.getHeaders().get("referer"));
                return newFixedLengthResponse("film");
            }
        };
        other.start(5000, true);
        NanoHTTPD nas = new NanoHTTPD(0) {
            @Override
            public Response serve(IHTTPSession q) {
                got.add("nas " + q.getUri() + " " + q.getHeaders().get("x-emby-token"));
                if (q.getUri().equals("/strict") && q.getMethod() == Method.HEAD) return newFixedLengthResponse(Response.Status.METHOD_NOT_ALLOWED, "text/plain", "non");
                boolean out = q.getUri().equals("/out") || q.getUri().equals("/strict");
                Response r = newFixedLengthResponse(out || q.getUri().equals("/in") ? Response.Status.REDIRECT : Response.Status.OK, "text/plain", "ok");
                if (out) r.addHeader("Location", "http://localhost:" + other.getListeningPort() + "/film");
                else r.addHeader("Location", "/chez-moi");
                return r;
            }
        };
        nas.start(5000, true);
        try {
            String base = "http://127.0.0.1:" + nas.getListeningPort();
            OkHttpClient c = SafeHttp.media(HttpUrl.parse(base));
            for (String u : new String[] { base + "/out", base + "/in", "http://localhost:" + other.getListeningPort() + "/segment" })
                c.newCall(new Request.Builder().url(u).header("X-Emby-Token", "t").header("Referer", "r").build()).execute().close();
            // Travail de fond, et téléchargements confiés à Android
            assertEquals("film", BackgroundWorker.request(base + "/out", "GET", new JSONObject().put("X-Emby-Token", "t"), null));
            Map<String, String> h = new HashMap<>(Collections.singletonMap("X-Emby-Token", "t"));
            assertEquals(base + "/in", Hop.settle(base + "/in", h));
            assertEquals(1, h.size());
            assertEquals("http://localhost:" + other.getListeningPort() + "/film", Hop.settle(base + "/out", h));
            assertEquals(0, h.size());
            assertEquals(Arrays.asList(
                "nas /out t", "GET /film null r",
                "nas /in t", "nas /chez-moi t",
                "GET /segment null r",
                "nas /out t", "GET /film null null",
                "nas /in t", "nas /chez-moi t",
                "nas /out t"), got);
            // Un serveur qui refuse les demandes HEAD, ou qui y répond de travers
            for (int i = 0; i < 20; i++) {
                h.put("X-Emby-Token", "t");
                assertEquals("http://localhost:" + other.getListeningPort() + "/film", Hop.settle(base + (i % 2 == 0 ? "/strict" : "/out"), h));
                assertEquals(0, h.size());
            }
        } finally {
            nas.stop();
            other.stop();
        }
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
