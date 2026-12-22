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

import org.json.JSONArray;
import org.json.JSONObject;

import app.universalmediahub.MainActivity;
import app.universalmediahub.R;

/** Widget « Reprendre » : jusqu'à 3 éléments en cours, un appui ouvre la fiche dans l'app */
public class ResumeWidget extends AppWidgetProvider {
    static final int ROWS = 3;
    public static final String EXTRA_ROUTE = "umh_route";
    private static final int[] ROW = { R.id.w_row0, R.id.w_row1, R.id.w_row2 };
    private static final int[] IMG = { R.id.w_img0, R.id.w_img1, R.id.w_img2 };
    private static final int[] TITLE = { R.id.w_t0, R.id.w_t1, R.id.w_t2 };
    private static final int[] SUB = { R.id.w_s0, R.id.w_s1, R.id.w_s2 };
    private static final int[] PROG = { R.id.w_p0, R.id.w_p1, R.id.w_p2 };

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        RemoteViews rv = build(ctx, "");
        for (int id : ids) mgr.updateAppWidget(id, rv);
    }

    /** prefix "" : widget « Reprendre » ; "up_" : widget « Prochains épisodes » */
    static void refresh(Context ctx, String prefix) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        Class<?> cls = prefix.isEmpty() ? ResumeWidget.class : UpcomingWidget.class;
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, cls));
        if (ids.length == 0) return;
        RemoteViews rv = build(ctx, prefix);
        for (int id : ids) mgr.updateAppWidget(id, rv);
    }

    private static PendingIntent open(Context ctx, String route, int code) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setAction("app.universalmediahub.WIDGET_" + code);
        if (route != null) i.putExtra(EXTRA_ROUTE, route);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 100 + code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static RemoteViews build(Context ctx, String prefix) {
        RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_resume);
        SharedPreferences p = ctx.getSharedPreferences(WidgetPlugin.PREFS, Context.MODE_PRIVATE);
        String title = p.getString(prefix + "title", "");
        String empty = p.getString(prefix + "empty", "");
        int base = prefix.isEmpty() ? 0 : 20;
        if (!title.isEmpty()) rv.setTextViewText(R.id.w_title, title);
        else if (!prefix.isEmpty()) rv.setTextViewText(R.id.w_title, ctx.getString(R.string.widget_up_name));
        if (!empty.isEmpty()) rv.setTextViewText(R.id.w_empty, empty);
        rv.setOnClickPendingIntent(R.id.w_header, open(ctx, prefix.isEmpty() ? null : "/calendar", base + 9));
        JSONArray items;
        try {
            items = new JSONArray(p.getString(prefix + "items", "[]"));
        } catch (Exception e) {
            items = new JSONArray();
        }
        rv.setViewVisibility(R.id.w_empty, items.length() == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < ROWS; i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null) {
                rv.setViewVisibility(ROW[i], View.GONE);
                continue;
            }
            rv.setViewVisibility(ROW[i], View.VISIBLE);
            rv.setTextViewText(TITLE[i], it.optString("title"));
            String sub = it.optString("sub");
            rv.setTextViewText(SUB[i], sub);
            rv.setViewVisibility(SUB[i], sub.isEmpty() ? View.GONE : View.VISIBLE);
            int pct = (int) Math.round(Math.max(0, Math.min(1, it.optDouble("progress", 0))) * 100);
            rv.setViewVisibility(PROG[i], pct > 0 ? View.VISIBLE : View.INVISIBLE);
            rv.setProgressBar(PROG[i], 100, pct, false);
            Bitmap b = null;
            String f = it.optString("file", "");
            if (!f.isEmpty()) b = BitmapFactory.decodeFile(f);
            if (b != null) rv.setImageViewBitmap(IMG[i], b);
            else rv.setImageViewResource(IMG[i], R.mipmap.ic_launcher);
            rv.setOnClickPendingIntent(ROW[i], open(ctx, it.optString("route"), base + i));
        }
        return rv;
    }
}
