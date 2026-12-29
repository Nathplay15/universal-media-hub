package app.universalmediahub.plugins;

import android.content.Context;
import android.content.SharedPreferences;

import net.schmizz.sshj.SSHClient;
import net.schmizz.sshj.common.KeyType;
import net.schmizz.sshj.transport.verification.HostKeyVerifier;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Identité des serveurs SFTP : retenue à la première connexion, exigée ensuite. Un autre appareil qui se fait
 * passer pour le NAS est refusé avant l'envoi du mot de passe.
 */
final class SshHosts implements HostKeyVerifier {
    /** Reconnu par l'app (files.ts), qui explique quoi faire */
    static final String CHANGED = "ssh-host-changed";

    private final SharedPreferences prefs;
    private boolean changed;

    SshHosts(Context ctx) {
        prefs = ctx.getApplicationContext().getSharedPreferences("umh_ssh_hosts", Context.MODE_PRIVATE);
    }

    static SSHClient connect(Context ctx, String host, int port, String user, String pass) throws IOException {
        SSHClient ssh = new SSHClient();
        SshHosts hosts = new SshHosts(ctx);
        ssh.addHostKeyVerifier(hosts);
        try {
            ssh.connect(host, port);
            ssh.authPassword(user, pass);
            return ssh;
        } catch (IOException e) {
            try { ssh.disconnect(); } catch (Exception ignored) {}
            throw hosts.changed ? new IOException(CHANGED) : e;
        }
    }

    void forget(String host, int port) {
        prefs.edit().remove(id(host, port)).commit();
    }

    private static String id(String host, int port) {
        return host.toLowerCase(java.util.Locale.ROOT) + ":" + port;
    }

    @Override
    public boolean verify(String host, int port, PublicKey key) {
        String mine;
        try {
            StringBuilder sb = new StringBuilder(KeyType.fromKey(key).toString()).append(' ');
            for (byte b : MessageDigest.getInstance("SHA-256").digest(key.getEncoded())) sb.append(String.format("%02x", b));
            mine = sb.toString();
        } catch (Exception e) {
            return false;
        }
        synchronized (SshHosts.class) {
            String known = prefs.getString(id(host, port), null);
            if (known == null) return prefs.edit().putString(id(host, port), mine).commit();
            changed = !known.equals(mine);
            return !changed;
        }
    }

    /** Un serveur a souvent plusieurs clés : on redemande celle qu'on connaît */
    @Override
    public List<String> findExistingAlgorithms(String host, int port) {
        String known = prefs.getString(id(host, port), null);
        if (known == null) return Collections.emptyList();
        String type = known.substring(0, known.indexOf(' '));
        return "ssh-rsa".equals(type) ? Arrays.asList("rsa-sha2-512", "rsa-sha2-256", "ssh-rsa") : Collections.singletonList(type);
    }
}
