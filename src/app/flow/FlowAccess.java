package app.flow;

import android.accessibilityservice.AccessibilityService;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.provider.Settings;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.List;
import java.util.Locale;

/** Lets workflows press buttons, type, scroll, go Home/Back and read what is on screen, and tells triggers which app came to the front.
 *  It only works after the person switches it on in Android’s Accessibility settings. */
public class FlowAccess extends AccessibilityService {
    static volatile FlowAccess inst;
    private String lastPkg = "";

    static boolean enabled(Context c) {
        String s = Settings.Secure.getString(c.getContentResolver(), "enabled_accessibility_services");
        if (s == null) return false;
        for (String part : s.split(":")) { ComponentName cn = ComponentName.unflattenFromString(part); if (cn != null && cn.getPackageName().equals(c.getPackageName()) && cn.getClassName().endsWith("FlowAccess")) return true; }
        return false;
    }
    @Override protected void onServiceConnected() { inst = this; }
    @Override public void onDestroy() { if (inst == this) inst = null; super.onDestroy(); }
    @Override public boolean onUnbind(android.content.Intent i) { if (inst == this) inst = null; return super.onUnbind(i); }
    @Override public void onInterrupt() { }

    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        try {
            if (e == null || e.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || e.getPackageName() == null) return;
            String p = e.getPackageName().toString();
            if (p.equals(lastPkg) || p.equals(getPackageName()) || p.equals("com.android.systemui") || p.contains("inputmethod") || p.contains("keyboard")) return;
            lastPkg = p;
            String label = p;
            try { PackageManager pm = getPackageManager(); label = String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(p, 0))); } catch (Exception x) { /* keep package */ }
            Events.emit(new JSONObject().put("type", "app").put("pkg", p).put("app", label));
        } catch (Throwable t) { /* never break the service */ }
    }

    static JSONObject ok() throws Exception { return new JSONObject(); }
    static Device.Err off() { return new Device.Err("D070", "Flow’s screen control is switched off.", "Open Settings → Connections and access in Flow, tap Allow next to Screen control, and switch Flow on in Android’s Accessibility page. On Android 13 and newer, first open Flow’s App info → ⋮ → “Allow restricted settings”.", "accessibility"); }

    static JSONObject op(String op, JSONObject r) throws Exception {
        FlowAccess a = inst;
        if (a == null) throw off();
        switch (op) {
            case "global": {
                String w = r.optString("to"); int act;
                switch (w) { case "back": act = 1; break; case "home": act = 2; break; case "recents": act = 3; break; case "notifications": act = 4; break; case "quick_settings": act = 5; break; case "power_menu": act = 6; break; case "lock": act = 8; break; case "screenshot": act = 9; break; default: throw new Device.Err("D011", "Unknown screen action “" + w + "”."); }
                if ((act == 8 || act == 9) && android.os.Build.VERSION.SDK_INT < 28) throw new Device.Err("D040", "That needs Android 9 or newer.");
                return ok().put("done", a.performGlobalAction(act));
            }
            case "read": return a.read();
            case "click": return a.click(r);
            case "type": return a.type(r);
            case "scroll": return a.scroll(r);
            case "wait": return a.waitFor(r);
        }
        throw new Device.Err("D404", "Unknown screen action.");
    }

    private JSONObject read() throws Exception {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) throw new Device.Err("D071", "Nothing readable is on screen right now.", "The screen may be locked, or the app blocks screen readers.");
        JSONArray t = new JSONArray(); int[] budget = {500};
        collect(root, t, budget, 0);
        StringBuilder sb = new StringBuilder(); for (int i = 0; i < t.length(); i++) { if (i > 0) sb.append('\n'); sb.append(t.getString(i)); }
        String pkg = root.getPackageName() == null ? "" : root.getPackageName().toString();
        return new JSONObject().put("package", pkg).put("items", t).put("count", t.length()).put("text", sb.length() > 20000 ? sb.substring(0, 20000) : sb.toString());
    }
    private void collect(AccessibilityNodeInfo n, JSONArray out, int[] budget, int depth) {
        if (n == null || budget[0] <= 0 || depth > 40) return;
        budget[0]--;
        CharSequence tx = n.getText(), d = n.getContentDescription();
        String s = tx != null && tx.length() > 0 ? tx.toString() : d != null && d.length() > 0 ? d.toString() : "";
        if (s.length() > 0 && n.isVisibleToUser()) out.put(s.length() > 500 ? s.substring(0, 500) : s);
        for (int i = 0; i < n.getChildCount(); i++) collect(n.getChild(i), out, budget, depth + 1);
    }
    private AccessibilityNodeInfo find(JSONObject r) {
        AccessibilityNodeInfo root = getRootInActiveWindow(); if (root == null) return null;
        String id = r.optString("id", "").trim(), text = r.optString("text", "").trim(); boolean exact = r.optBoolean("exact", false);
        List<AccessibilityNodeInfo> l = null;
        if (id.length() > 0) l = root.findAccessibilityNodeInfosByViewId(id);
        else if (text.length() > 0) l = root.findAccessibilityNodeInfosByText(text);
        if (l == null || l.isEmpty()) {
            if (text.length() > 0) { AccessibilityNodeInfo hit = byDesc(root, text.toLowerCase(Locale.US), exact, 0); if (hit != null) return hit; }
            return null;
        }
        for (AccessibilityNodeInfo n : l) {
            if (!exact || text.length() == 0) return n;
            CharSequence t = n.getText(); CharSequence d = n.getContentDescription();
            if ((t != null && t.toString().equalsIgnoreCase(text)) || (d != null && d.toString().equalsIgnoreCase(text))) return n;
        }
        return null;
    }
    private AccessibilityNodeInfo byDesc(AccessibilityNodeInfo n, String q, boolean exact, int depth) {
        if (n == null || depth > 40) return null;
        CharSequence d = n.getContentDescription();
        if (d != null) { String s = d.toString().toLowerCase(Locale.US); if (exact ? s.equals(q) : s.contains(q)) return n; }
        for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo h = byDesc(n.getChild(i), q, exact, depth + 1); if (h != null) return h; }
        return null;
    }
    private static AccessibilityNodeInfo clickable(AccessibilityNodeInfo n) { AccessibilityNodeInfo c = n; for (int i = 0; c != null && i < 8; i++) { if (c.isClickable()) return c; c = c.getParent(); } return n; }
    private AccessibilityNodeInfo waitFind(JSONObject r) throws Exception {
        long end = System.currentTimeMillis() + Math.max(0, Math.min(60, r.optInt("timeoutSeconds", 5))) * 1000L;
        while (true) { AccessibilityNodeInfo n = find(r); if (n != null) return n; if (System.currentTimeMillis() >= end) return null; try { Thread.sleep(300); } catch (InterruptedException e) { Thread.currentThread().interrupt(); return null; } }
    }
    private JSONObject click(JSONObject r) throws Exception {
        if (r.optString("text").trim().length() == 0 && r.optString("id").trim().length() == 0) throw new Device.Err("D010", "Say which button: its text or its id.");
        AccessibilityNodeInfo n = waitFind(r);
        if (n == null) throw new Device.Err("D072", "Nothing on screen matches “" + (r.optString("text").length() > 0 ? r.optString("text") : r.optString("id")) + "”.", "Use the “Read the screen” step to see the exact words, or raise the wait time.");
        return new JSONObject().put("clicked", clickable(n).performAction(r.optBoolean("long") ? AccessibilityNodeInfo.ACTION_LONG_CLICK : AccessibilityNodeInfo.ACTION_CLICK));
    }
    private JSONObject type(JSONObject r) throws Exception {
        String tx = r.optString("value", "");
        AccessibilityNodeInfo n;
        if (r.optString("text").trim().length() > 0 || r.optString("id").trim().length() > 0) n = waitFind(r);
        else { AccessibilityNodeInfo root = getRootInActiveWindow(); n = root == null ? null : root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT); }
        if (n == null) throw new Device.Err("D072", "No text box found.", "Tap a text box first (with a click step), or name it by its hint text or id.");
        if (!n.isEditable()) { AccessibilityNodeInfo c = n; for (int i = 0; i < 4 && c != null && !c.isEditable(); i++) c = c.getParent(); if (c != null) n = c; }
        Bundle b = new Bundle(); b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, r.optBoolean("append") && n.getText() != null ? n.getText().toString() + tx : tx);
        return new JSONObject().put("typed", n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b));
    }
    private JSONObject scroll(JSONObject r) throws Exception {
        AccessibilityNodeInfo root = getRootInActiveWindow(); if (root == null) throw new Device.Err("D071", "Nothing is on screen.");
        AccessibilityNodeInfo s = firstScrollable(root, 0);
        if (s == null) throw new Device.Err("D072", "Nothing on this screen scrolls.");
        boolean up = "up".equals(r.optString("direction")) || "back".equals(r.optString("direction"));
        return new JSONObject().put("scrolled", s.performAction(up ? AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD : AccessibilityNodeInfo.ACTION_SCROLL_FORWARD));
    }
    private AccessibilityNodeInfo firstScrollable(AccessibilityNodeInfo n, int d) {
        if (n == null || d > 40) return null; if (n.isScrollable()) return n;
        for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo h = firstScrollable(n.getChild(i), d + 1); if (h != null) return h; }
        return null;
    }
    private JSONObject waitFor(JSONObject r) throws Exception {
        if (r.optString("text").trim().length() == 0 && r.optString("id").trim().length() == 0) throw new Device.Err("D010", "Say what to wait for.");
        AccessibilityNodeInfo n = waitFind(r);
        return new JSONObject().put("found", n != null);
    }
}
