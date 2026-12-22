package app.universalmediahub.plugins;

import android.content.Context;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Casques et enceintes : prévient l'app quand un appareil Bluetooth (casque, voiture) ou filaire
 * est branché ou débranché. Aucune autorisation Bluetooth nécessaire (sorties audio du système).
 */
@CapacitorPlugin(name = "AudioDevices")
public class AudioDevicesPlugin extends Plugin {
    private AudioDeviceCallback cb;
    private boolean primed = false;

    static boolean isHeadset(int t) {
        return t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || t == AudioDeviceInfo.TYPE_WIRED_HEADSET
            || t == AudioDeviceInfo.TYPE_USB_HEADSET || t == AudioDeviceInfo.TYPE_BLE_HEADSET || t == AudioDeviceInfo.TYPE_BLE_SPEAKER;
    }

    private static JSArray list(AudioDeviceInfo[] devs) {
        JSArray a = new JSArray();
        for (AudioDeviceInfo d : devs) {
            if (!d.isSink() || !isHeadset(d.getType())) continue;
            JSObject o = new JSObject();
            CharSequence n = d.getProductName();
            o.put("name", n != null ? n.toString() : "");
            o.put("bluetooth", d.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || d.getType() == AudioDeviceInfo.TYPE_BLE_HEADSET || d.getType() == AudioDeviceInfo.TYPE_BLE_SPEAKER);
            a.put(o);
        }
        return a;
    }

    @Override
    public void load() {
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        cb = new AudioDeviceCallback() {
            @Override
            public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
                // Le premier appel liste les appareils déjà branchés : ce n'est pas un branchement
                if (!primed) {
                    primed = true;
                    return;
                }
                JSArray l = list(added);
                if (l.length() == 0) return;
                JSObject ev = new JSObject();
                ev.put("added", l);
                notifyListeners("change", ev);
            }

            @Override
            public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
                JSArray l = list(removed);
                if (l.length() == 0) return;
                JSObject ev = new JSObject();
                ev.put("removed", l);
                notifyListeners("change", ev);
            }
        };
        am.registerAudioDeviceCallback(cb, new Handler(Looper.getMainLooper()));
    }

    /** Sortie casque / Bluetooth actuellement branchée (nom), pour l'égaliseur par appareil */
    @PluginMethod
    public void current(PluginCall call) {
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        JSObject r = new JSObject();
        r.put("devices", am != null ? list(am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) : new JSArray());
        call.resolve(r);
    }

    @Override
    protected void handleOnDestroy() {
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (am != null && cb != null) am.unregisterAudioDeviceCallback(cb);
    }
}
