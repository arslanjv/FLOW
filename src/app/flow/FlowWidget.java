package app.flow;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;

/** Home-screen widget: up to four buttons, one for each enabled workflow that starts from "Home-screen button". */
public class FlowWidget extends AppWidgetProvider {
    static final String TAP = "app.flow.WIDGET_TAP";

    /** Buttons as {label, workflow name}; older saved plans only have labels. */
    static String[][] items(Context c) {
        try {
            android.content.SharedPreferences p = BgRuntime.prefs(c);
            JSONArray a = new JSONArray(p.getString("widgetItems", "[]"));
            if (a.length() > 0) { String[][] out = new String[a.length()][]; for (int i = 0; i < a.length(); i++) { JSONObject o = a.getJSONObject(i); out[i] = new String[]{o.optString("label"), o.optString("name")}; } return out; }
            String[] ls = labels(c); String[][] out = new String[ls.length][]; for (int i = 0; i < ls.length; i++) out[i] = new String[]{ls[i], ""}; return out;
        } catch (Exception e) { return new String[0][]; }
    }

    static PendingIntent tap(Context c, int code, String label) {
        Intent in = new Intent(c, FlowWidget.class).setAction(TAP).putExtra("name", label);
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c, code, in, fl);
    }

    static void refreshAll(Context c) { refresh(c); FlowWidgetOne.refresh(c); FlowWidgetList.refresh(c); }

    static String[] labels(Context c) {
        try {
            JSONArray a = new JSONArray(BgRuntime.prefs(c).getString("widgets", "[]"));
            int n = Math.min(4, a.length()); String[] out = new String[n];
            for (int i = 0; i < n; i++) out[i] = a.getString(i);
            return out;
        } catch (Exception e) { return new String[0]; }
    }

    static RemoteViews build(Context c, int wid) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.flow_widget); WTheme t = WTheme.of(c, wid);
        int[] txt = {R.id.w1, R.id.w2, R.id.w3, R.id.w4}, pill = {R.id.p1, R.id.p2, R.id.p3, R.id.p4}, cell = {R.id.f1, R.id.f2, R.id.f3, R.id.f4}; String[] ls = labels(c);
        rv.setInt(R.id.wbg, "setColorFilter", t.bg); rv.setTextColor(R.id.wempty, t.subOpaque());
        rv.setViewVisibility(R.id.wempty, ls.length == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < 4; i++) {
            if (i >= ls.length) { rv.setViewVisibility(cell[i], View.GONE); continue; }
            rv.setViewVisibility(cell[i], View.VISIBLE); rv.setTextViewText(txt[i], ls[i]); rv.setTextColor(txt[i], t.onAccent); rv.setInt(pill[i], "setColorFilter", t.accent);
            rv.setOnClickPendingIntent(cell[i], tap(c, 100 + i, ls[i]));
        }
        return rv;
    }

    static void refresh(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c); int[] ids = m.getAppWidgetIds(new ComponentName(c, FlowWidget.class));
            if (ids != null) for (int id : ids) m.updateAppWidget(id, build(c, id));
        } catch (Throwable t) { /* no widget placed */ }
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) m.updateAppWidget(id, build(c, id)); }

    @Override public void onReceive(Context c, Intent i) {
        super.onReceive(c, i);
        try {
            if (i == null || !TAP.equals(i.getAction())) return;
            Events.init(c);
            JSONObject o = new JSONObject(); o.put("type", "widget"); o.put("name", i.getStringExtra("name") == null ? "" : i.getStringExtra("name"));
            Events.emit(o);
        } catch (Throwable t) { /* ignore */ }
    }
}
