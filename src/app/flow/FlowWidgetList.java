package app.flow;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

/** A list of the Home-screen buttons, each with its workflow name. */
public class FlowWidgetList extends AppWidgetProvider {
    static RemoteViews build(Context c, int wid) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.flow_widget_list); WTheme t = WTheme.of(c, wid);
        int[] rows = {R.id.lr1, R.id.lr2, R.id.lr3, R.id.lr4}, lb = {R.id.lb1, R.id.lb2, R.id.lb3, R.id.lb4}, ll = {R.id.ll1, R.id.ll2, R.id.ll3, R.id.ll4}, ln = {R.id.ln1, R.id.ln2, R.id.ln3, R.id.ln4}, lc = {R.id.lc1, R.id.lc2, R.id.lc3, R.id.lc4}, lg = {R.id.lg1, R.id.lg2, R.id.lg3, R.id.lg4};
        String[][] items = FlowWidget.items(c);
        rv.setInt(R.id.wbg, "setColorFilter", t.bg); rv.setTextColor(R.id.whead, t.subOpaque()); rv.setTextColor(R.id.wempty, t.subOpaque());
        rv.setViewVisibility(R.id.wempty, items.length == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < 4; i++) {
            if (i >= items.length) { rv.setViewVisibility(rows[i], View.GONE); continue; }
            rv.setViewVisibility(rows[i], View.VISIBLE); rv.setInt(lb[i], "setColorFilter", t.soft(0.12f)); rv.setInt(lc[i], "setColorFilter", t.accent);
            rv.setTextViewText(ll[i], items[i][0]); rv.setTextColor(ll[i], t.text); rv.setTextViewText(ln[i], items[i][1].length() > 0 ? items[i][1] : "Home-screen button"); rv.setTextColor(ln[i], t.subOpaque()); rv.setTextColor(lg[i], t.onAccent);
            rv.setOnClickPendingIntent(rows[i], FlowWidget.tap(c, 2000 + i, items[i][0]));
        }
        return rv;
    }

    static void refresh(Context c) {
        try { AppWidgetManager m = AppWidgetManager.getInstance(c); int[] ids = m.getAppWidgetIds(new ComponentName(c, FlowWidgetList.class)); if (ids != null) for (int id : ids) m.updateAppWidget(id, build(c, id)); } catch (Throwable t) { /* none placed */ }
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) m.updateAppWidget(id, build(c, id)); }
}
