package app.universalmediahub.plugins;

import android.content.Context;

import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

/**
 * Travail app fermée (WorkManager) : nouveaux épisodes des séries suivies, séries à enregistrer et sauvegarde de la semaine.
 * L'app web dépose ce qu'il y a à faire (adresses, dernier épisode connu, sauvegarde déjà chiffrée) ;
 * BackgroundWorker s'en occupe toutes les 3 heures, et l'app récupère le résultat au prochain lancement.
 */
@CapacitorPlugin(name = "Background")
public class BackgroundPlugin extends Plugin {
    static final String EPISODES = "bg_episodes";
    static final String BACKUP = "bg_backup";
    static final String SHOWS = "bg_shows";
    private static final String WORK = "umh_background";

    /** App à l'écran : c'est elle qui vérifie, le travail de fond passe son tour */
    static volatile boolean visible = false;

    @Override
    protected void handleOnResume() {
        visible = true;
    }

    @Override
    protected void handleOnPause() {
        visible = false;
    }

    /** { episodes?, backup?, shows? : objet | null } : une clé absente n'est pas modifiée, null l'efface */
    @PluginMethod
    public void configure(PluginCall call) {
        Context ctx = getContext();
        JSObject d = call.getData();
        synchronized (BackgroundWorker.LOCK) {
            for (String[] k : new String[][] { { "episodes", EPISODES }, { "backup", BACKUP }, { "shows", SHOWS } }) {
                if (!d.has(k[0])) continue;
                JSONObject v = d.optJSONObject(k[0]);
                if (!SecureStore.put(ctx, k[1], v == null ? null : v.toString())) {
                    call.reject("Coffre Android indisponible");
                    return;
                }
            }
        }
        boolean any = SecureStore.get(ctx, EPISODES) != null || SecureStore.get(ctx, BACKUP) != null || SecureStore.get(ctx, SHOWS) != null;
        WorkManager wm = WorkManager.getInstance(ctx);
        if (any) {
            wm.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP,
                new PeriodicWorkRequest.Builder(BackgroundWorker.class, 3, TimeUnit.HOURS)
                    .setInitialDelay(1, TimeUnit.HOURS)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.MINUTES)
                    .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build())
                    .build());
        } else {
            wm.cancelUniqueWork(WORK);
        }
        JSObject r = new JSObject();
        r.put("scheduled", any);
        call.resolve(r);
    }

    /** Ce que le travail de fond a appris depuis : { episodes, backup, shows } (sans les adresses ni les jetons) */
    @PluginMethod
    public void state(PluginCall call) {
        JSObject r = new JSObject();
        synchronized (BackgroundWorker.LOCK) {
            r.put("episodes", BackgroundWorker.episodesState(getContext()));
            r.put("backup", BackgroundWorker.backupState(getContext()));
            r.put("shows", ShowPlanner.state(getContext()));
        }
        call.resolve(r);
    }
}
