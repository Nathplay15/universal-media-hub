package app.universalmediahub.cast;

import android.content.Context;
import com.google.android.gms.cast.CastMediaControlIntent;
import com.google.android.gms.cast.framework.CastOptions;
import com.google.android.gms.cast.framework.OptionsProvider;
import com.google.android.gms.cast.framework.SessionProvider;
import com.google.android.gms.cast.framework.media.CastMediaOptions;
import com.google.android.gms.cast.framework.media.NotificationOptions;
import app.universalmediahub.MainActivity;
import java.util.Collections;
import java.util.List;

public class MediaHubCastOptionsProvider implements OptionsProvider {
    @Override
    public CastOptions getCastOptions(Context context) {
        // Notification et écran verrouillé : lecture / pause de ce qui passe sur la télé, même app fermée
        NotificationOptions note = new NotificationOptions.Builder().setTargetActivityClassName(MainActivity.class.getName()).build();
        CastMediaOptions media = new CastMediaOptions.Builder().setNotificationOptions(note).build();
        return new CastOptions.Builder()
                .setCastMediaOptions(media)
                .setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)
                .build();
    }

    @Override
    public List<SessionProvider> getAdditionalSessionProviders(Context context) {
        return Collections.emptyList();
    }
}
