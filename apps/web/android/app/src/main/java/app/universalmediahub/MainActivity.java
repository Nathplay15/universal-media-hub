package app.universalmediahub;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import app.universalmediahub.plugins.CastPlugin;
import app.universalmediahub.plugins.DlnaPlugin;
import app.universalmediahub.plugins.DownloadsPlugin;
import app.universalmediahub.plugins.ExternalPlayerPlugin;
import app.universalmediahub.plugins.MediaPickerPlugin;
import app.universalmediahub.plugins.VoicePlugin;
import app.universalmediahub.plugins.WatchNextPlugin;
import app.universalmediahub.plugins.WakePlugin;
import app.universalmediahub.plugins.AudioDevicesPlugin;
import app.universalmediahub.plugins.LanFilesPlugin;
import app.universalmediahub.plugins.LiveUpdatePlugin;
import app.universalmediahub.plugins.NativePlayerPlugin;
import app.universalmediahub.plugins.PairPlugin;
import app.universalmediahub.plugins.ResumeWidget;
import app.universalmediahub.plugins.WidgetPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LanFilesPlugin.class);
        registerPlugin(DlnaPlugin.class);
        registerPlugin(CastPlugin.class);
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
                if (wv.canGoBack()) {
                    wv.goBack();
                    return;
                }
                // Plus d'historique : depuis une autre page on revient à l'accueil, depuis l'accueil l'app passe en arrière-plan
                wv.evaluateJavascript("window.umhRootBack ? String(window.umhRootBack()) : 'false'", (r) -> {
                    if (r == null || !r.contains("true")) moveTaskToBack(true);
                });
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        fromWidget(intent);
    }

    /** Ouverture depuis le widget « Reprendre » : l'app va directement sur la fiche */
    private void fromWidget(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra(ResumeWidget.EXTRA_ROUTE);
        if (route != null) {
            intent.removeExtra(ResumeWidget.EXTRA_ROUTE);
            WidgetPlugin.deliver(route);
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
