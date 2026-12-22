package app.universalmediahub.plugins;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Empreinte digitale (ou visage) pour ouvrir un profil protégé par un code */
@CapacitorPlugin(name = "Biometric")
public class BiometricPlugin extends Plugin {
    private static final int AUTH = BiometricManager.Authenticators.BIOMETRIC_WEAK;

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", BiometricManager.from(getContext()).canAuthenticate(AUTH) == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(r);
    }

    @PluginMethod
    public void verify(PluginCall call) {
        FragmentActivity act = getActivity();
        if (act == null) {
            call.reject("no activity");
            return;
        }
        String title = call.getString("title", "Media Hub");
        String subtitle = call.getString("subtitle", "");
        String cancel = call.getString("cancel", "Code");
        act.runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt(act, ContextCompat.getMainExecutor(act), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    JSObject r = new JSObject();
                    r.put("ok", true);
                    call.resolve(r);
                }

                @Override
                public void onAuthenticationError(int code, CharSequence msg) {
                    // Annulé ou trop d'essais : retour au code
                    JSObject r = new JSObject();
                    r.put("ok", false);
                    r.put("error", msg != null ? msg.toString() : "");
                    call.resolve(r);
                }
            });
            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setNegativeButtonText(cancel)
                .setAllowedAuthenticators(AUTH);
            if (!subtitle.isEmpty()) info.setSubtitle(subtitle);
            try {
                prompt.authenticate(info.build());
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }
}
