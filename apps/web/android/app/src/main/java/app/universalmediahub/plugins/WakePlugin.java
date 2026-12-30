package app.universalmediahub.plugins;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;

/** Wake-on-LAN : « paquet magique » envoyé sur le réseau local pour réveiller un NAS ou un PC en veille */
@CapacitorPlugin(name = "Wake")
public class WakePlugin extends Plugin {

    @PluginMethod
    public void wake(PluginCall call) {
        String mac = call.getString("mac", "");
        String host = call.getString("broadcast", "255.255.255.255");
        byte[] m = parseMac(mac);
        if (m == null) {
            call.reject("Adresse MAC invalide");
            return;
        }
        new Thread(() -> {
            byte[] p = new byte[6 + 16 * 6];
            for (int i = 0; i < 6; i++) p[i] = (byte) 0xff;
            for (int i = 6; i < p.length; i += 6) System.arraycopy(m, 0, p, i, 6);
            int sent = 0;
            try (DatagramSocket s = new DatagramSocket()) {
                s.setBroadcast(true);
                InetAddress[] targets = host.equals("255.255.255.255")
                    ? new InetAddress[] { InetAddress.getByName("255.255.255.255") }
                    : new InetAddress[] { InetAddress.getByName(host), InetAddress.getByName("255.255.255.255") };
                // Ports 9 et 7, deux fois : un paquet UDP perdu est vite arrivé
                for (int round = 0; round < 2; round++) {
                    for (InetAddress a : targets) {
                        for (int port : new int[] { 9, 7 }) {
                            try {
                                s.send(new DatagramPacket(p, p.length, a, port));
                                sent++;
                            } catch (Exception ignored) {}
                        }
                    }
                }
            } catch (Exception ignored) {}
            JSObject r = new JSObject();
            r.put("sent", sent);
            if (sent > 0) call.resolve(r);
            else call.reject("Envoi impossible (Wi-Fi ?)");
        }).start();
    }

    static byte[] parseMac(String mac) {
        if (mac == null) return null;
        String hex = mac.replaceAll("[^0-9A-Fa-f]", "");
        if (hex.length() != 12) return null;
        byte[] b = new byte[6];
        for (int i = 0; i < 6; i++) b[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        return b;
    }

    /** La liseuse tourne ses pages avec les touches de volume : MainActivity les lui passe */
    public static volatile boolean volumeToPage = false;

    @PluginMethod
    public void volumeKeys(PluginCall call) {
        volumeToPage = Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
    }

    /** Boutons de la télécommande programmés (appui long) ; `learning` : le prochain bouton est donné à la page */
    public static volatile java.util.Set<Integer> keys = java.util.Collections.emptySet();
    public static volatile boolean learning = false;

    @PluginMethod
    public void remoteKeys(PluginCall call) {
        java.util.Set<Integer> l = new java.util.HashSet<>();
        com.getcapacitor.JSArray a = call.getArray("codes", new com.getcapacitor.JSArray());
        for (int i = 0; i < a.length(); i++) if (a.optInt(i) > 0) l.add(a.optInt(i));
        keys = l;
        learning = Boolean.TRUE.equals(call.getBoolean("learn", false));
        call.resolve();
    }

    /** Réseau actuel : Wi-Fi / Ethernet ou données mobiles (facturées au volume), pour le mode voyage */
    @PluginMethod
    public void network(PluginCall call) {
        JSObject r = new JSObject();
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        boolean metered = false, cellular = false, online = false;
        if (cm != null) {
            metered = cm.isActiveNetworkMetered();
            NetworkCapabilities nc = cm.getNetworkCapabilities(cm.getActiveNetwork());
            if (nc != null) {
                online = true;
                cellular = nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR);
            }
        }
        r.put("online", online);
        r.put("metered", metered);
        r.put("cellular", cellular);
        call.resolve(r);
    }
}
