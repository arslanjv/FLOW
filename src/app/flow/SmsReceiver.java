package app.flow;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.telephony.SmsMessage;
import org.json.JSONObject;
import java.util.LinkedHashMap;
import java.util.Map;

/** Incoming text messages (needs the RECEIVE_SMS permission, asked for inside the app). Long texts arrive in
 *  parts; they are joined per sender before the trigger fires. */
public class SmsReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        try {
            if (i == null || !"android.provider.Telephony.SMS_RECEIVED".equals(i.getAction())) return;
            Bundle b = i.getExtras();
            if (b == null) return;
            Object[] pdus = (Object[]) b.get("pdus");
            if (pdus == null) return;
            String format = b.getString("format");
            Map<String, StringBuilder> by = new LinkedHashMap<String, StringBuilder>();
            for (Object p : pdus) {
                SmsMessage m = android.os.Build.VERSION.SDK_INT >= 23 ? SmsMessage.createFromPdu((byte[]) p, format) : SmsMessage.createFromPdu((byte[]) p);
                if (m == null) continue;
                String from = m.getOriginatingAddress() == null ? "" : m.getOriginatingAddress();
                StringBuilder sb = by.get(from);
                if (sb == null) { sb = new StringBuilder(); by.put(from, sb); }
                if (m.getMessageBody() != null) sb.append(m.getMessageBody());
            }
            for (Map.Entry<String, StringBuilder> e : by.entrySet()) {
                JSONObject o = new JSONObject();
                o.put("type", "sms"); o.put("from", e.getKey()); o.put("text", e.getValue().toString()); o.put("time", System.currentTimeMillis());
                Events.emit(o);
            }
        } catch (Throwable t) { /* ignore */ }
    }
}
