package app.flow;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import org.json.JSONObject;

/** Lets Tasker, MacroDroid, adb or any other app start a workflow:
 *  am broadcast -a app.flow.TRIGGER -p app.flow --es token TOKEN --es name my-event --es text "hello"
 *  The token (Settings → Connections) keeps other apps from doing it without your say-so. */
public class TriggerReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        try {
            if (i == null || !"app.flow.TRIGGER".equals(i.getAction())) return;
            String given = i.getStringExtra("token");
            String want = c.getSharedPreferences("flow_native", Context.MODE_PRIVATE).getString("hookToken", "");
            if (given == null || want.length() == 0 || !java.security.MessageDigest.isEqual(given.getBytes("UTF-8"), want.getBytes("UTF-8"))) return;
            JSONObject o = new JSONObject(); o.put("type", "intent");
            o.put("name", i.getStringExtra("name") == null ? "" : i.getStringExtra("name"));
            o.put("text", i.getStringExtra("text") == null ? "" : i.getStringExtra("text"));
            JSONObject data = new JSONObject(); Bundle b = i.getExtras();
            if (b != null) for (String k : b.keySet()) { if (k.equals("token") || k.equals("name") || k.equals("text")) continue; Object v = b.get(k); if (v instanceof String || v instanceof Number || v instanceof Boolean) data.put(k, v); }
            o.put("data", data);
            Events.emit(o);
        } catch (Throwable t) { /* ignore */ }
    }
}
