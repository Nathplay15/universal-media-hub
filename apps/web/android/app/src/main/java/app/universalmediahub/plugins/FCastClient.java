package app.universalmediahub.plugins;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** FCast : protocole libre de diffusion (récepteurs pour Android TV, Windows, Linux, macOS…). */
public class FCastClient {
    private static final int PLAY = 1;
    private static final int PAUSE = 2;
    private static final int RESUME = 3;
    private static final int STOP = 4;
    private static final int SEEK = 5;
    private static final int PLAYBACK_UPDATE = 6;
    private static final int VOLUME_UPDATE = 7;
    private static final int SET_VOLUME = 8;
    private static final int PLAYBACK_ERROR = 9;
    private static final int VERSION = 11;
    private static final int PING = 12;
    private static final int PONG = 13;

    private final Socket socket = new Socket();
    private final OutputStream out;
    private final CastStatus status = new CastStatus();
    private volatile boolean closed = false;
    private boolean played = false;

    public FCastClient(String host, int port) throws IOException {
        socket.connect(new InetSocketAddress(host, port), 6000);
        socket.setTcpNoDelay(true);
        out = socket.getOutputStream();
        Thread t = new Thread(this::read, "fcast");
        t.setDaemon(true);
        t.start();
        try {
            send(VERSION, new JSONObject().put("version", 2));
        } catch (JSONException e) {
            throw new IOException(e.getMessage());
        }
    }

    private synchronized void send(int opcode, JSONObject body) throws IOException {
        byte[] b = body == null ? new byte[0] : body.toString().getBytes(StandardCharsets.UTF_8);
        int size = b.length + 1;
        byte[] m = new byte[size + 4];
        for (int i = 0; i < 4; i++) m[i] = (byte) (size >> (8 * i));
        m[4] = (byte) opcode;
        System.arraycopy(b, 0, m, 5, b.length);
        out.write(m);
        out.flush();
    }

    private void read() {
        try (DataInputStream in = new DataInputStream(socket.getInputStream())) {
            byte[] h = new byte[4];
            while (!closed) {
                in.readFully(h);
                int size = (h[0] & 0xff) | (h[1] & 0xff) << 8 | (h[2] & 0xff) << 16 | (h[3] & 0xff) << 24;
                if (size < 1 || size > 1024 * 1024) throw new IOException("message FCast invalide");
                byte[] m = new byte[size];
                in.readFully(m);
                String body = new String(m, 1, size - 1, StandardCharsets.UTF_8);
                handle(m[0], body.isEmpty() ? new JSONObject() : new JSONObject(body));
            }
        } catch (Exception e) {
            if (!closed) {
                synchronized (status) {
                    status.state = "error";
                    status.message = "connexion perdue";
                }
            }
        }
    }

    private void handle(int opcode, JSONObject o) throws IOException {
        synchronized (status) {
            switch (opcode) {
                case PLAYBACK_UPDATE:
                    int s = o.optInt("state", 0);
                    if (o.has("time")) {
                        double t = o.optDouble("time", 0);
                        // Le récepteur remet parfois 0 en s'arrêtant : on garde la dernière position connue
                        if (s != 0 || t > 0) status.position = t;
                    }
                    if (o.optDouble("duration", 0) > 0) status.duration = o.optDouble("duration");
                    if (s == 1) played = true;
                    boolean end = played && status.duration > 0 && status.position >= status.duration - 6;
                    status.state = s == 1 ? "playing" : s == 2 ? "paused" : end ? "ended" : played ? "idle" : "buffering";
                    break;
                case VOLUME_UPDATE:
                    status.volume = o.optDouble("volume", status.volume);
                    break;
                case PLAYBACK_ERROR:
                    status.state = "error";
                    status.message = o.optString("message", "");
                    break;
                default:
                    break;
            }
        }
        if (opcode == PING) send(PONG, null);
    }

    public void play(String url, String mime, double start, Map<String, String> headers) throws IOException {
        synchronized (status) {
            status.state = "buffering";
            status.message = null;
            status.position = start;
            status.duration = 0;
            played = false;
        }
        try {
            JSONObject o = new JSONObject().put("container", mime).put("url", url).put("time", start).put("speed", 1);
            if (headers != null && !headers.isEmpty()) o.put("headers", new JSONObject(headers));
            send(PLAY, o);
        } catch (JSONException e) {
            throw new IOException(e.getMessage());
        }
    }

    public void pause() throws IOException {
        send(PAUSE, null);
    }

    public void resume() throws IOException {
        send(RESUME, null);
    }

    public void stop() throws IOException {
        send(STOP, null);
    }

    public void seek(double t) throws IOException {
        json(SEEK, "time", t);
    }

    public void volume(double v) throws IOException {
        json(SET_VOLUME, "volume", Math.max(0, Math.min(1, v)));
    }

    private void json(int op, String k, double v) throws IOException {
        try {
            send(op, new JSONObject().put(k, v));
        } catch (JSONException e) {
            throw new IOException(e.getMessage());
        }
    }

    public CastStatus status() {
        synchronized (status) {
            CastStatus c = new CastStatus();
            c.state = status.state;
            c.position = status.position;
            c.duration = status.duration;
            c.volume = status.volume;
            c.message = status.message;
            return c;
        }
    }

    public void close() {
        closed = true;
        try {
            socket.close();
        } catch (IOException ignored) {}
    }
}
