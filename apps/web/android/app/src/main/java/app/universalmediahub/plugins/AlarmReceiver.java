package app.universalmediahub.plugins;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** L'heure du réveil est arrivée, ou le téléphone a redémarré / changé d'heure */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        if (Recs.RECORD.equals(intent.getAction())) {
            Recs.begin(c, intent.getIntExtra("id", 0));
            return;
        }
        if (!Alarms.RING.equals(intent.getAction())) {
            Alarms.reschedule(c);
            Recs.reschedule(c);
            return;
        }
        int id = intent.getIntExtra("id", 0);
        Intent s = new Intent(c, AlarmService.class).setAction(AlarmService.START).putExtra("id", id);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(s);
            else c.startService(s);
        } catch (Exception ignored) {}
        Alarms.rang(c, id);
    }
}
