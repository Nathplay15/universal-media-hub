package app.universalmediahub;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import app.universalmediahub.plugins.CastPlugin;
import app.universalmediahub.plugins.DlnaPlugin;
import app.universalmediahub.plugins.DownloadsPlugin;
import app.universalmediahub.plugins.LanFilesPlugin;
import app.universalmediahub.plugins.LiveUpdatePlugin;
import app.universalmediahub.plugins.NativePlayerPlugin;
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
        super.onCreate(savedInstanceState);
        if (savedInstanceState == null) fromWidget(getIntent());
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
