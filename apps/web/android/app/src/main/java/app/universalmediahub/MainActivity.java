package app.universalmediahub;

import android.content.res.Configuration;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import app.universalmediahub.plugins.CastPlugin;
import app.universalmediahub.plugins.DlnaPlugin;
import app.universalmediahub.plugins.DownloadsPlugin;
import app.universalmediahub.plugins.LanFilesPlugin;
import app.universalmediahub.plugins.NativePlayerPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LanFilesPlugin.class);
        registerPlugin(DlnaPlugin.class);
        registerPlugin(CastPlugin.class);
        registerPlugin(NativePlayerPlugin.class);
        registerPlugin(DownloadsPlugin.class);
        super.onCreate(savedInstanceState);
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
