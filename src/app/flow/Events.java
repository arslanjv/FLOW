package app.flow;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;

/** Hands events from background Android components (notification listener, SMS receiver) to the page.
 *  Events a workflow is waiting for are also written to disk, so they survive until an engine (the app or the background engine) is up to take them. */
final class Events {
    interface Sink { void deliver(JSONObject o); }
    private static Sink sink;
    private static Context ctx;
    private static final ArrayList<JSONObject> held = new ArrayList<JSONObject>();
    private static final long KEEP_MS = 2 * 3600 * 1000L;
    private Events() {}

    static void init(Context c) { ctx = c.getApplicationContext(); }
    private static SharedPreferences prefs() { return ctx.getSharedPreferences("flow_events", Context.MODE_PRIVATE); }

    static synchronized void emit(JSONObject o) {
        if (sink != null) { sink.deliver(o); return; }
        String type = o.optString("type");
        if (ctx != null && BgRuntime.wants(ctx, type)) {
            try {
                JSONArray a = new JSONArray(prefs().getString("q", "[]")); JSONObject w = new JSONObject(o.toString()); w.put("_at", System.currentTimeMillis()); a.put(w);
                JSONArray cut = new JSONArray(); for (int i = Math.max(0, a.length() - 60); i < a.length(); i++) cut.put(a.get(i));
                prefs().edit().putString("q", cut.toString()).apply();
            } catch (Exception e) { held.add(o); }
            BgRuntime.wake(ctx, "event:" + type);
            return;
        }
        held.add(o);
        while (held.size() > 40) held.remove(0);
    }
    static synchronized void attach(Sink s) {
        sink = s;
        ArrayList<JSONObject> copy = new ArrayList<JSONObject>();
        if (ctx != null) {
            try {
                JSONArray a = new JSONArray(prefs().getString("q", "[]")); long now = System.currentTimeMillis();
                for (int i = 0; i < a.length(); i++) { JSONObject w = a.getJSONObject(i); if (now - w.optLong("_at", now) <= KEEP_MS) { w.remove("_at"); copy.add(w); } }
                prefs().edit().remove("q").apply();
            } catch (Exception e) { /* none */ }
        }
        copy.addAll(held); held.clear();
        for (JSONObject o : copy) s.deliver(o);
    }
    static synchronized void detach(Sink s) { if (sink == s) sink = null; }
    static synchronized boolean attached() { return sink != null; }
}
