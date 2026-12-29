package app.universalmediahub.plugins;

import android.graphics.Color;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.ui.PlayerView;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * Mosaïque : deux à quatre chaînes en même temps, derrière l'interface web. Une seule a le son.
 * Chaque case a son lecteur, limité à une définition modeste pour que l'appareil suive.
 */
@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "Multiview")
public class MultiviewPlugin extends Plugin {
    private final List<ExoPlayer> players = new ArrayList<>();
    private FrameLayout grid;

    /** items : [{ url, kind, headers }] ; les cases se rangent en 1, 2 ou 2 × 2 selon la forme de l'écran */
    @PluginMethod
    public void open(PluginCall call) {
        JSArray items = call.getArray("items", new JSArray());
        int sound = call.getInt("sound", 0);
        getActivity().runOnUiThread(() -> {
            try {
                close();
                WebView web = getBridge().getWebView();
                grid = new FrameLayout(getActivity()) {
                    @Override
                    protected void onLayout(boolean changed, int l, int t, int r, int b) {
                        place(r - l, b - t);
                    }

                    @Override
                    protected void onMeasure(int w, int h) {
                        setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h));
                        for (int i = 0; i < getChildCount(); i++) {
                            int[] c = cell(i, getChildCount(), getMeasuredWidth(), getMeasuredHeight());
                            getChildAt(i).measure(MeasureSpec.makeMeasureSpec(c[2], MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(c[3], MeasureSpec.EXACTLY));
                        }
                    }

                    private void place(int w, int h) {
                        for (int i = 0; i < getChildCount(); i++) {
                            int[] c = cell(i, getChildCount(), w, h);
                            getChildAt(i).layout(c[0], c[1], c[0] + c[2], c[1] + c[3]);
                        }
                    }
                };
                grid.setBackgroundColor(Color.BLACK);
                grid.setKeepScreenOn(true);
                for (int i = 0; i < Math.min(4, items.length()); i++) {
                    JSONObject o = items.getJSONObject(i);
                    JSONObject h = o.optJSONObject("headers");
                    add(i, o.getString("url"), o.optString("kind", "direct"), h != null ? JSObject.fromJSONObject(h) : new JSObject(), i == sound);
                }
                ((ViewGroup) web.getParent()).addView(grid, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setBackgroundColor(Color.TRANSPARENT);
                call.resolve();
            } catch (Exception e) {
                close();
                call.reject("Mosaïque : " + e.getMessage());
            }
        });
    }

    /** Place d'une case : x, y, largeur, hauteur (même calcul que l'interface) */
    static int[] cell(int i, int n, int w, int h) {
        if (n <= 1) return new int[] { 0, 0, w, h };
        boolean wide = w >= h;
        if (n == 2) return wide ? new int[] { i * w / 2, 0, w / 2, h } : new int[] { 0, i * h / 2, w, h / 2 };
        if (n == 3 && !wide) return new int[] { 0, i * h / 3, w, h / 3 };
        return new int[] { (i % 2) * w / 2, (i / 2) * h / 2, w / 2, h / 2 };
    }

    private void add(int index, String url, String kind, JSObject headers, boolean sound) {
        DefaultTrackSelector selector = new DefaultTrackSelector(getContext());
        selector.setParameters(selector.buildUponParameters()
                .setMaxVideoSize(1280, 720)
                .setExceedVideoConstraintsIfNecessary(true)
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                // Le son des autres cases n'est même pas décodé
                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, !sound));
        ExoPlayer p = new ExoPlayer.Builder(getContext(), new DefaultRenderersFactory(getContext())
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)
                .setEnableDecoderFallback(true))
                .setTrackSelector(selector)
                .setLoadControl(new DefaultLoadControl.Builder().setBufferDurationsMs(8000, 15000, 1000, 2000).setTargetBufferBytes(16 * 1024 * 1024).setPrioritizeTimeOverSizeThresholds(false).build())
                .build();
        PlayerView v = new PlayerView(getActivity());
        v.setUseController(false);
        v.setShutterBackgroundColor(Color.BLACK);
        v.setPlayer(p);
        v.setClickable(false);
        grid.addView(v);
        players.add(p);
        p.addListener(new Player.Listener() {
            private int tries = 0;

            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) {
                    tries = 0;
                    tell(index, "playing", null);
                } else if (state == Player.STATE_BUFFERING) tell(index, "waiting", null);
                else if (state == Player.STATE_ENDED) again();
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException e) {
                if (!again()) tell(index, "error", e.getErrorCodeName());
            }

            private boolean again() {
                if (tries++ >= 3) return false;
                v.postDelayed(() -> {
                    if (!players.contains(p)) return;
                    p.seekToDefaultPosition();
                    p.prepare();
                }, 1500L * tries);
                return true;
            }
        });
        p.setMediaSource(NativePlayerPlugin.sources(getContext(), url, kind, headers, true).createMediaSource(NativePlayerPlugin.item(url, kind).build()));
        p.prepare();
        p.setPlayWhenReady(true);
    }

    private void tell(int index, String state, String error) {
        JSObject o = new JSObject();
        o.put("index", index);
        o.put("state", state);
        if (error != null) o.put("error", error);
        notifyListeners("state", o);
    }

    /** Donne le son à une case (-1 : aucune) */
    @PluginMethod
    public void sound(PluginCall call) {
        int index = call.getInt("index", 0);
        getActivity().runOnUiThread(() -> {
            for (int i = 0; i < players.size(); i++) {
                ExoPlayer p = players.get(i);
                p.setTrackSelectionParameters(p.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, i != index).build());
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            close();
            call.resolve();
        });
    }

    private void close() {
        for (ExoPlayer p : players) p.release();
        players.clear();
        if (grid != null) {
            ViewGroup parent = (ViewGroup) grid.getParent();
            if (parent != null) parent.removeView(grid);
            grid = null;
            getBridge().getWebView().setBackgroundColor(Color.parseColor("#0b0b0f"));
        }
    }

    @Override
    protected void handleOnStop() {
        for (ExoPlayer p : players) p.pause();
    }

    @Override
    protected void handleOnStart() {
        for (ExoPlayer p : players) {
            p.seekToDefaultPosition();
            p.play();
        }
    }

    @Override
    protected void handleOnDestroy() {
        close();
    }
}
