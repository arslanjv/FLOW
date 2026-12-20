package org.json;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/** Test stand-in for the part of android's org.json.JSONObject that Http.java uses. Not shipped in the app. */
public class JSONObject {
    private final Map<String, Object> m = new LinkedHashMap<String, Object>();
    public JSONObject put(String k, Object v) throws JSONException { m.put(k, v); return this; }
    public JSONObject put(String k, boolean v) throws JSONException { m.put(k, Boolean.valueOf(v)); return this; }
    public JSONObject put(String k, int v) throws JSONException { m.put(k, Integer.valueOf(v)); return this; }
    public JSONObject put(String k, long v) throws JSONException { m.put(k, Long.valueOf(v)); return this; }
    public boolean isNull(String k) { return !m.containsKey(k) || m.get(k) == null; }
    public String getString(String k) throws JSONException { Object o = m.get(k); if (o == null) throw new JSONException("missing " + k); return String.valueOf(o); }
    public String optString(String k) { return optString(k, ""); }
    public String optString(String k, String d) { Object o = m.get(k); return o == null ? d : String.valueOf(o); }
    public boolean optBoolean(String k, boolean d) { Object o = m.get(k); return o instanceof Boolean ? ((Boolean) o).booleanValue() : d; }
    public long optLong(String k, long d) { Object o = m.get(k); return o instanceof Number ? ((Number) o).longValue() : d; }
    public JSONObject optJSONObject(String k) { Object o = m.get(k); return o instanceof JSONObject ? (JSONObject) o : null; }
    public Iterator<String> keys() { return new java.util.ArrayList<String>(m.keySet()).iterator(); }
    public int length() { return m.size(); }
    @Override public String toString() {
        StringBuilder b = new StringBuilder("{"); boolean first = true;
        for (Map.Entry<String, Object> e : m.entrySet()) {
            if (!first) b.append(','); first = false;
            b.append(q(e.getKey())).append(':');
            Object v = e.getValue();
            if (v == null) b.append("null"); else if (v instanceof Number || v instanceof Boolean || v instanceof JSONObject) b.append(v); else b.append(q(String.valueOf(v)));
        }
        return b.append('}').toString();
    }
    private static String q(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) { if (c == '"' || c == '\\') b.append('\\').append(c); else if (c == '\n') b.append("\\n"); else if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c); }
        return b.append('"').toString();
    }
}
