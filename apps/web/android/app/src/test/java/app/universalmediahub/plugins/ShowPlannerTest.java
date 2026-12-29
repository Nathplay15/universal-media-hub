package app.universalmediahub.plugins;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.GZIPOutputStream;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class)
public class ShowPlannerTest {
    private static final long H = 3600_000L;
    private static final long NOW = ShowPlanner.date("20260310120000 +0000");

    private static String show(String channel, String start, String stop, String title, String desc) {
        return "<programme start=\"" + start + "\" stop=\"" + stop + "\" channel=\"" + channel + "\">\n<title lang=\"fr\">" + title + "</title><desc>" + desc + "</desc></programme>\n";
    }

    private static final String GUIDE = "<?xml version=\"1.0\"?><tv><channel id=\"a.fr\"/>"
        + show("a.fr", "20260311200000 +0100", "20260311210000 +0100", "Le Caf&#233; &amp; Co (S2 E5)", "\u00c9pisode cinq")
        + show("b.fr", "20260311200000 +0100", "20260311210000 +0100", "Le Café & Co", "autre chaîne")
        + show("a.fr", "20260310190000 +0000", "20260310200000 +0000", "<![CDATA[LE CAFÉ & CO]]>", "Épisode quatre")
        + show("a.fr", "20260311230000 +0000", "20260312000000 +0000", "Le café & co", "Épisode quatre")
        + show("a.fr", "20260311010000 +0000", "20260311020000 +0000", "Autre chose", "")
        + show("a.fr", "20260325200000 +0000", "20260325210000 +0000", "Le café & co", "trop loin")
        + show("a.fr", "20260301200000 +0000", "20260301210000 +0000", "Le café & co", "passé")
        + "</tv>";

    /** Rend le texte par tout petits morceaux : les mots sont coupés n'importe où */
    private static Reader drip(String s, int by) {
        return new StringReader(s) {
            @Override
            public int read(char[] b) throws java.io.IOException {
                return read(b, 0, by);
            }
        };
    }

    private static final Set<String> A = Collections.singleton("a.fr");

    private static JSONObject rule() throws Exception {
        return new JSONObject().put("name", ShowPlanner.name("Le Café & Co")).put("ids", new JSONArray().put("absente").put("a.fr")).put("seen", new JSONArray()).put("had", new JSONArray());
    }

    private static List<Long> starts(JSONObject rule, Map<String, List<ShowPlanner.Program>> g) {
        List<Long> l = new ArrayList<>();
        for (ShowPlanner.Program p : ShowPlanner.pick(rule, g, NOW)) l.add((p.start - NOW) / H);
        return l;
    }

    @Test
    public void readsDates() {
        assertEquals(0, ShowPlanner.date("19700101000000"));
        assertEquals(ShowPlanner.date("20260311190000"), ShowPlanner.date("20260311200000 +0100"));
        assertEquals(ShowPlanner.date("202603111900"), ShowPlanner.date("20260311133000 -0530"));
        assertEquals(-1, ShowPlanner.date("demain"));
    }

    @Test
    public void picksTheNextEpisodesOnce() throws Exception {
        for (int by : new int[] { 1, 7, 100, 32768 }) {
            Map<String, List<ShowPlanner.Program>> g = ShowPlanner.read(drip(GUIDE, by), A, NOW, NOW + 72 * H);
            assertEquals(1, g.size());
            assertEquals(4, g.get("a.fr").size());
            assertEquals("Le Café & Co (S2 E5)", g.get("a.fr").get(2).title);
            // La rediffusion de l'épisode quatre n'est pas prise
            assertEquals(java.util.Arrays.asList(7L, 31L), starts(rule(), g));
            JSONObject seen = rule();
            seen.getJSONArray("seen").put(NOW + 7 * H);
            seen.getJSONArray("had").put("Épisode quatre");
            assertEquals(Collections.singletonList(31L), starts(seen, g));
        }
    }

    /** Mêmes réponses que showName (showRecorder.ts) */
    @Test
    public void namesMatchTheApp() {
        String[][] same = { { "Plus belle la vie, encore plus (S2 E14)", "plus belle la vie encore plus" }, { "N'oubliez pas les paroles !", "n oubliez pas les paroles" }, { "Élément 3 Ep. 12/24", "element 3" }, { "Dr House saison 4", "dr house" }, { "Lost [VOST] S01E02", "lost" }, { "24 heures", "24 heures" } };
        for (String[] s : same) assertEquals(s[1], ShowPlanner.name(s[0]));
    }

    @Test
    public void opensCompressedGuides() throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try (GZIPOutputStream z = new GZIPOutputStream(b)) {
            z.write(GUIDE.getBytes(StandardCharsets.UTF_8));
        }
        for (byte[] raw : new byte[][] { b.toByteArray(), GUIDE.getBytes(StandardCharsets.UTF_8) }) {
            Reader r = new InputStreamReader(ShowPlanner.plain(new ByteArrayInputStream(raw)), StandardCharsets.UTF_8);
            assertEquals(4, ShowPlanner.read(r, new HashSet<>(A), NOW, NOW + 72 * H).get("a.fr").size());
        }
    }

    @Test
    public void survivesABrokenGuide() throws Exception {
        StringBuilder big = new StringBuilder("<tv><programme start=\"x\" channel=\"a.fr\">");
        for (int i = 0; i < 300_000; i++) big.append('x');
        assertTrue(ShowPlanner.read(drip(big.toString(), 32768), A, NOW, NOW + H).isEmpty());
        assertTrue(ShowPlanner.read(drip("", 10), A, NOW, NOW + H).isEmpty());
    }
}
