package app.flow;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.widget.RemoteViews;

/** One button per widget: the owner picks which Home-screen button it runs and its colour when placing it. Shows the workflow name so it is clear what it does. */
public class FlowWidgetOne extends AppWidgetProvider {
    static SharedPreferences cfg(Context c) { return c.getSharedPreferences("flow_widget_cfg", Context.MODE_PRIVATE); }

    static RemoteViews build(Context c, int id) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.flow_widget_one); WTheme t = WTheme.of(c, id);
        String[][] items = FlowWidget.items(c); String want = cfg(c).getString("b" + id, "");
        String[] hit = null; for (String[] it : items) if (it[0].equals(want)) hit = it;
        if (hit == null && want.length() == 0 && items.length > 0) hit = items[0];
        rv.setInt(R.id.wbg, "setColorFilter", t.bg); rv.setInt(R.id.wcirc, "setColorFilter", t.accent);
        rv.setTextColor(R.id.wlabel, t.text); rv.setTextColor(R.id.wname, t.subOpaque()); rv.setTextColor(R.id.wgo, t.onAccent);
        if (hit == null) {
            rv.setTextViewText(R.id.wlabel, want.length() > 0 ? want : "No button yet"); rv.setTextViewText(R.id.wname, want.length() > 0 ? "Not set up in Flow" : "Open Flow to add one");
            rv.setOnClickPendingIntent(R.id.wroot, android.app.PendingIntent.getActivity(c, 7, new android.content.Intent(c, MainActivity.class), android.app.PendingIntent.FLAG_UPDATE_CURRENT | (android.os.Build.VERSION.SDK_INT >= 23 ? android.app.PendingIntent.FLAG_IMMUTABLE : 0)));
        } else {
            rv.setTextViewText(R.id.wlabel, hit[0]); rv.setTextViewText(R.id.wname, hit[1].length() > 0 ? hit[1] : "Flow");
            rv.setOnClickPendingIntent(R.id.wroot, FlowWidget.tap(c, 1000 + id, hit[0]));
        }
        return rv;
    }

    static void refresh(Context c) {
        try { AppWidgetManager m = AppWidgetManager.getInstance(c); int[] ids = m.getAppWidgetIds(new ComponentName(c, FlowWidgetOne.class)); if (ids != null) for (int id : ids) m.updateAppWidget(id, build(c, id)); } catch (Throwable t) { /* none placed */ }
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) m.updateAppWidget(id, build(c, id)); }

    @Override public void onDeleted(Context c, int[] ids) { SharedPreferences.Editor e = cfg(c).edit(); for (int id : ids) e.remove("b" + id).remove("t" + id); e.apply(); }
}
