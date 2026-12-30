package app.universalmediahub.plugins;

import android.app.Activity;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaFormat;
import android.os.Build;
import android.view.Display;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.util.Locale;

/** Ce que l'appareil sait décoder et afficher (page de test) */
final class Abilities {
    private Abilities() {}

    static final String[][] VIDEO = {
        {"H.264", MediaFormat.MIMETYPE_VIDEO_AVC}, {"HEVC", MediaFormat.MIMETYPE_VIDEO_HEVC}, {"AV1", "video/av01"}, {"VP9", MediaFormat.MIMETYPE_VIDEO_VP9},
        {"Dolby Vision", "video/dolby-vision"}, {"MPEG-2", MediaFormat.MIMETYPE_VIDEO_MPEG2},
    };

    private static boolean soft(MediaCodecInfo c) {
        if (Build.VERSION.SDK_INT >= 29) return c.isSoftwareOnly();
        String n = c.getName().toLowerCase(Locale.ROOT);
        return n.startsWith("omx.google.") || n.startsWith("c2.android.") || n.startsWith("omx.ffmpeg.") || n.contains(".sw.");
    }

    static JSObject read(Activity a) {
        JSObject r = new JSObject();
        JSArray video = new JSArray();
        MediaCodecInfo[] all = new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos();
        for (String[] v : VIDEO) {
            JSObject o = new JSObject();
            o.put("name", v[0]);
            int height = 0;
            boolean hard = false;
            for (MediaCodecInfo c : all) {
                if (c.isEncoder()) continue;
                for (String t : c.getSupportedTypes()) {
                    if (!t.equalsIgnoreCase(v[1])) continue;
                    int h = 0;
                    try {
                        MediaCodecInfo.VideoCapabilities k = c.getCapabilitiesForType(t).getVideoCapabilities();
                        for (int[] s : new int[][] {{7680, 4320}, {3840, 2160}, {1920, 1080}, {1280, 720}, {720, 480}}) {
                            if (h == 0 && k.isSizeSupported(s[0], s[1])) h = s[1];
                        }
                    } catch (Exception ignored) {} // fiche du décodeur illisible sur certains appareils
                    // Un décodeur logiciel annonce la 4K sans savoir la lire à temps : la puce passe d'abord
                    boolean chip = !soft(c);
                    if (chip == hard ? h > height : chip && h > 0) {
                        height = h;
                        hard = chip;
                    }
                }
            }
            o.put("height", height);
            o.put("hard", hard);
            video.put(o);
        }
        r.put("video", video);
        JSArray hdr = new JSArray();
        Display d = a.getWindowManager().getDefaultDisplay();
        if (Build.VERSION.SDK_INT >= 24 && d.getHdrCapabilities() != null) {
            for (int t : d.getHdrCapabilities().getSupportedHdrTypes()) hdr.put(t == 1 ? "Dolby Vision" : t == 2 ? "HDR10" : t == 3 ? "HLG" : "HDR10+");
        }
        r.put("hdr", hdr);
        Display.Mode[] modes = d.getSupportedModes();
        int best = 0;
        JSArray rates = new JSArray();
        java.util.TreeSet<Integer> seen = new java.util.TreeSet<>();
        for (Display.Mode m : modes) {
            best = Math.max(best, Math.min(m.getPhysicalWidth(), m.getPhysicalHeight()));
            seen.add(Math.round(m.getRefreshRate()));
        }
        for (int s : seen) rates.put(s);
        r.put("screen", best);
        r.put("rates", rates);
        return r;
    }
}
