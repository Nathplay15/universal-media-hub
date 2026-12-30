package app.universalmediahub.plugins;

import android.os.Build;

import androidx.core.app.NotificationCompat;

/** Notification suivie en haut de l'écran (Android 16) ; sans effet avant */
final class Live {
    private Live() {}

    static boolean available() {
        return Build.VERSION.SDK_INT >= 36;
    }

    static NotificationCompat.Builder ask(NotificationCompat.Builder b) {
        if (available()) b.getExtras().putBoolean("android.requestPromotedOngoing", true);
        return b;
    }
}
