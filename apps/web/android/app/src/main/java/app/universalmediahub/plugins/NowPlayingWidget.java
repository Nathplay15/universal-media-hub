package app.universalmediahub.plugins;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.view.View;
import android.widget.RemoteViews;

import com.getcapacitor.JSObject;

import app.universalmediahub.MainActivity;
import app.universalmediahub.R;

/**
 * Widget « En cours » : pochette, titre et commandes du lecteur audio de l'app.
 * Les boutons envoient la commande à l'app si elle tourne, sinon l'ouvrent.
 */
public class NowPlayingWidget extends AppWidgetProvider {
    static final String ACTION = "app.universalmediahub.NOW_CMD";
    static final String EXTRA_CMD = "cmd";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        RemoteViews rv = build(ctx);
        for (int id : ids) mgr.updateAppWidget(id, rv);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        if (!ACTION.equals(intent.getAction())) return;
        String cmd = intent.getStringExtra(EXTRA_CMD);
        WidgetPlugin p = WidgetPlugin.instance;
        if (p != null && cmd != null) {
            JSObject o = new JSObject();
            o.put("cmd", cmd);
            p.notifyNow(o);
        } else {
            Intent i = new Intent(ctx, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            ctx.startActivity(i);
        }
    }

    static void refresh(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, NowPlayingWidget.class));
        if (ids.length == 0) return;
        RemoteViews rv = build(ctx);
        for (int id : ids) mgr.updateAppWidget(id, rv);
    }

    private static PendingIntent cmd(Context ctx, String cmd, int code) {
        Intent i = new Intent(ctx, NowPlayingWidget.class);
        i.setAction(ACTION);
        i.putExtra(EXTRA_CMD, cmd);
        return PendingIntent.getBroadcast(ctx, 300 + code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static RemoteViews build(Context ctx) {
        RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_now);
        SharedPreferences p = ctx.getSharedPreferences(WidgetPlugin.PREFS, Context.MODE_PRIVATE);
        String title = p.getString("now_title", "");
        String sub = p.getString("now_sub", "");
        boolean playing = p.getBoolean("now_playing", false);
        boolean has = !title.isEmpty();
        if (has) rv.setTextViewText(R.id.n_title, title);
        else rv.setTextViewText(R.id.n_title, ctx.getString(R.string.widget_now_empty));
        rv.setTextViewText(R.id.n_sub, sub);
        rv.setViewVisibility(R.id.n_sub, sub.isEmpty() ? View.GONE : View.VISIBLE);
        rv.setImageViewResource(R.id.n_play, playing ? R.drawable.w_pause : R.drawable.w_play);
        Bitmap b = null;
        String f = p.getString("now_file", "");
        if (has && !f.isEmpty()) b = BitmapFactory.decodeFile(f);
        if (b != null) rv.setImageViewBitmap(R.id.n_img, b);
        else rv.setImageViewResource(R.id.n_img, R.mipmap.ic_launcher);
        rv.setViewVisibility(R.id.n_prev, has ? View.VISIBLE : View.GONE);
        rv.setViewVisibility(R.id.n_next, has ? View.VISIBLE : View.GONE);
        rv.setOnClickPendingIntent(R.id.n_prev, cmd(ctx, "prev", 0));
        rv.setOnClickPendingIntent(R.id.n_play, cmd(ctx, "toggle", 1));
        rv.setOnClickPendingIntent(R.id.n_next, cmd(ctx, "next", 2));
        // Pochette ou titre : ouvre le lecteur dans l'app
        Intent open = new Intent(ctx, MainActivity.class);
        open.setAction("app.universalmediahub.WIDGET_NOW");
        open.putExtra(ResumeWidget.EXTRA_ROUTE, "/?player=1");
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 310, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        rv.setOnClickPendingIntent(R.id.n_img, pi);
        rv.setOnClickPendingIntent(R.id.n_text, pi);
        return rv;
    }
}
