package app.universalmediahub.plugins;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

/** Widget « Prochains épisodes » : mêmes lignes que « Reprendre », avec la date de sortie */
public class UpcomingWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        RemoteViews rv = ResumeWidget.build(ctx, "up_");
        for (int id : ids) mgr.updateAppWidget(id, rv);
    }
}
