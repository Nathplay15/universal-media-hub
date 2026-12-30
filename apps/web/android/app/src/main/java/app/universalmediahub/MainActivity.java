package app.universalmediahub;

import android.app.SearchManager;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.KeyEvent;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import app.universalmediahub.plugins.CastPlugin;
import app.universalmediahub.plugins.DlnaPlugin;
import app.universalmediahub.plugins.DownloadsPlugin;
import app.universalmediahub.plugins.EarPlugin;
import app.universalmediahub.plugins.ExternalPlayerPlugin;
import app.universalmediahub.plugins.MediaPickerPlugin;
import app.universalmediahub.plugins.VoicePlugin;
import app.universalmediahub.plugins.WatchNextPlugin;
import app.universalmediahub.plugins.WakePlugin;
import app.universalmediahub.plugins.AlarmPlugin;
import app.universalmediahub.plugins.BooksPlugin;
import app.universalmediahub.plugins.AudioDevicesPlugin;
import app.universalmediahub.plugins.TtsPlugin;
import app.universalmediahub.plugins.BackgroundPlugin;
import app.universalmediahub.plugins.BiometricPlugin;
import app.universalmediahub.plugins.LanFilesPlugin;
import app.universalmediahub.plugins.LiveUpdatePlugin;
import app.universalmediahub.plugins.MultiviewPlugin;
import app.universalmediahub.plugins.MusicPlugin;
import app.universalmediahub.plugins.NativePlayerPlugin;
import app.universalmediahub.plugins.PairPlugin;
import app.universalmediahub.plugins.PicturesPlugin;
import app.universalmediahub.plugins.OcrPlugin;
import app.universalmediahub.plugins.RecorderPlugin;
import app.universalmediahub.plugins.RendererPlugin;
import app.universalmediahub.plugins.ResumeWidget;
import app.universalmediahub.plugins.WidgetPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LanFilesPlugin.class);
        registerPlugin(DlnaPlugin.class);
        registerPlugin(CastPlugin.class);
        registerPlugin(RendererPlugin.class);
        registerPlugin(NativePlayerPlugin.class);
        registerPlugin(DownloadsPlugin.class);
        registerPlugin(WidgetPlugin.class);
        registerPlugin(LiveUpdatePlugin.class);
        registerPlugin(PairPlugin.class);
        registerPlugin(ExternalPlayerPlugin.class);
        registerPlugin(MediaPickerPlugin.class);
        registerPlugin(VoicePlugin.class);
        registerPlugin(WatchNextPlugin.class);
        registerPlugin(WakePlugin.class);
        registerPlugin(AudioDevicesPlugin.class);
        registerPlugin(BiometricPlugin.class);
        registerPlugin(BackgroundPlugin.class);
        registerPlugin(MusicPlugin.class);
        registerPlugin(MultiviewPlugin.class);
        registerPlugin(TtsPlugin.class);
        registerPlugin(AlarmPlugin.class);
        registerPlugin(BooksPlugin.class);
        registerPlugin(RecorderPlugin.class);
        registerPlugin(EarPlugin.class);
        registerPlugin(OcrPlugin.class);
        registerPlugin(PicturesPlugin.class);
        super.onCreate(savedInstanceState);
        if (savedInstanceState == null) fromWidget(getIntent());
        // Retour (téléphone, télécommande Fire TV / Android TV) : on remonte dans l'historique de l'app
        // (ferme la feuille ou le lecteur ouvert, revient à la page précédente) au lieu de quitter
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv == null) {
                    moveTaskToBack(true);
                    return;
                }
                // Télé : depuis une page du menu, Retour ramène d'abord au menu de gauche
                wv.evaluateJavascript("window.umhBack ? String(window.umhBack()) : 'false'", (done) -> {
                    if (done != null && done.contains("true")) return;
                    if (wv.canGoBack()) {
                        wv.goBack();
                        return;
                    }
                    // Plus d'historique : depuis une autre page on revient à l'accueil, depuis l'accueil l'app passe en arrière-plan
                    wv.evaluateJavascript("window.umhRootBack ? String(window.umhRootBack()) : 'false'", (r) -> {
                        if (r == null || !r.contains("true")) moveTaskToBack(true);
                    });
                });
            }
        });
    }

    /** Liseuse : les touches de volume tournent les pages, si l'utilisateur l'a choisi */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (WakePlugin.volumeToPage && getBridge() != null && (k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_UP)) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() % 4 == 0) {
                getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent('umh-volume',{detail:" + (k == KeyEvent.KEYCODE_VOLUME_DOWN ? 1 : -1) + "}))", null);
            }
            return true;
        }
        if (getBridge() != null && !fixed(k) && (WakePlugin.learning || WakePlugin.keys.contains(k) || (held != null && held.getKeyCode() == k))) return programmed(e);
        return super.dispatchKeyEvent(e);
    }

    /** Boutons qui gardent toujours leur rôle : sans eux, plus moyen de naviguer */
    private static boolean fixed(int k) {
        switch (k) {
            case KeyEvent.KEYCODE_DPAD_UP: case KeyEvent.KEYCODE_DPAD_DOWN: case KeyEvent.KEYCODE_DPAD_LEFT: case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER: case KeyEvent.KEYCODE_BACK: case KeyEvent.KEYCODE_ESCAPE:
            case KeyEvent.KEYCODE_HOME: case KeyEvent.KEYCODE_POWER: case KeyEvent.KEYCODE_VOLUME_UP: case KeyEvent.KEYCODE_VOLUME_DOWN: case KeyEvent.KEYCODE_VOLUME_MUTE:
            case KeyEvent.KEYCODE_UNKNOWN:
                return true;
            default:
                return false;
        }
    }

    private static final long LONG_PRESS = 600;
    private final android.os.Handler presses = new android.os.Handler(android.os.Looper.getMainLooper());
    /** Bouton programmé enfoncé, en attendant de savoir si l'appui est long */
    private KeyEvent held;
    private boolean fired;

    private void tellKey(int k) {
        String name = KeyEvent.keyCodeToString(k).replaceAll("[^A-Za-z0-9_]", "");
        getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent('umh-key',{detail:{code:" + k + ",key:'" + name + "'}}))", null);
    }

    /** Appui long : la page ouvre ce qui est programmé. Appui court : rendu tel quel au relâchement */
    private boolean programmed(KeyEvent e) {
        final int k = e.getKeyCode();
        if (e.getAction() == KeyEvent.ACTION_DOWN) {
            if (e.getRepeatCount() > 0) return true;
            presses.removeCallbacksAndMessages(null);
            held = new KeyEvent(e);
            fired = WakePlugin.learning;
            if (fired) {
                WakePlugin.learning = false;
                tellKey(k);
            } else presses.postDelayed(() -> {
                fired = true;
                tellKey(k);
            }, LONG_PRESS);
            return true;
        }
        if (e.getAction() == KeyEvent.ACTION_UP && held != null && held.getKeyCode() == k) {
            presses.removeCallbacksAndMessages(null);
            KeyEvent down = held;
            held = null;
            if (fired) return true;
            super.dispatchKeyEvent(down);
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        fromWidget(intent);
    }

    private static final java.util.regex.Pattern ROUTES = java.util.regex.Pattern.compile("/(\\?player=1)?|/(search|downloads|live|remotes)|/(item|play)\\?ref=[^&#]+");

    /** Ouverture depuis le widget « Reprendre » : l'app va directement sur la fiche */
    private void fromWidget(Intent intent) {
        if (intent == null) return;
        // Lien partagé (texte) ou lien vidéo / audio ouvert avec l'app
        String shared = null;
        // « Lance … sur Media Hub » (Assistant, Android Auto) : la recherche s'ouvre avec les mots prononcés
        if (MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH.equals(intent.getAction())) {
            String q = intent.getStringExtra(SearchManager.QUERY);
            intent.setAction(Intent.ACTION_MAIN);
            if (q != null && !q.trim().isEmpty()) WidgetPlugin.deliver("/search?q=" + android.net.Uri.encode(q.trim()));
            return;
        }
        if (Intent.ACTION_SEND.equals(intent.getAction())) shared = intent.getStringExtra(Intent.EXTRA_TEXT);
        else if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            String sc = intent.getData().getScheme();
            if ("mediahub".equals(sc) && "spotify".equals(intent.getData().getHost())) {
                String q = intent.getData().getEncodedQuery();
                intent.setAction(Intent.ACTION_MAIN);
                WidgetPlugin.deliver("/spotify" + (q == null ? "" : "?" + q));
                return;
            }
            if ("http".equals(sc) || "https".equals(sc)) shared = intent.getData().toString();
        }
        if (shared != null && !shared.trim().isEmpty()) {
            intent.setAction(Intent.ACTION_MAIN);
            WidgetPlugin.deliver("/open?url=" + android.net.Uri.encode(shared.trim()));
            return;
        }
        String route = intent.getStringExtra(ResumeWidget.EXTRA_ROUTE);
        if (route != null) {
            intent.removeExtra(ResumeWidget.EXTRA_ROUTE);
            // N'importe quelle app peut envoyer cet extra : seulement les pages des widgets et raccourcis
            if (ROUTES.matcher(route).matches()) WidgetPlugin.deliver(route);
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (NativePlayerPlugin.instance != null) NativePlayerPlugin.instance.onUserLeaveHint();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean on, Configuration config) {
        super.onPictureInPictureModeChanged(on, config);
        if (NativePlayerPlugin.instance != null) NativePlayerPlugin.instance.onPipChanged(on);
    }
}
