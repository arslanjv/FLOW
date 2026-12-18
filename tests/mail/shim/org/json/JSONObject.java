package org.json;
import java.util.*;
/** Test-only stand-in for Android's org.json (the SDK jar here only has stubs). */
public class JSONObject {
    final LinkedHashMap<String, Object> m = new LinkedHashMap<String, Object>();
    public JSONObject() {}
    public JSONObject(String s) throws JSONException { P p = new P(s); Object o = p.value(); if (!(o instanceof JSONObject)) throw new JSONException("not an object"); m.putAll(((JSONObject) o).m); }
    public JSONObject put(String k, Object v) { if (v == null) m.remove(k); else m.put(k, v); return this; }
    public JSONObject put(String k, long v) { m.put(k, v); return this; }
    public JSONObject put(String k, int v) { m.put(k, (long) v); return this; }
    public JSONObject put(String k, boolean v) { m.put(k, v); return this; }
    public JSONObject put(String k, double v) { m.put(k, v); return this; }
    public Object remove(String k) { return m.remove(k); }
    public boolean has(String k) { return m.containsKey(k); }
    public boolean isNull(String k) { return !m.containsKey(k) || m.get(k) == null; }
    public Iterator<String> keys() { return new ArrayList<String>(m.keySet()).iterator(); }
    public Object get(String k) throws JSONException { if (!m.containsKey(k)) throw new JSONException("no " + k); return m.get(k); }
    public String getString(String k) throws JSONException { return String.valueOf(get(k)); }
    public int getInt(String k) throws JSONException { return ((Number) get(k)).intValue(); }
    public boolean getBoolean(String k) throws JSONException { return (Boolean) get(k); }
    public JSONObject getJSONObject(String k) throws JSONException { return (JSONObject) get(k); }
    public String optString(String k) { Object o = m.get(k); return o == null ? "" : String.valueOf(o); }
    public String optString(String k, String d) { Object o = m.get(k); return o == null ? d : String.valueOf(o); }
    public int optInt(String k, int d) { Object o = m.get(k); return o instanceof Number ? ((Number) o).intValue() : d; }
    public long optLong(String k, long d) { Object o = m.get(k); return o instanceof Number ? ((Number) o).longValue() : d; }
    public boolean optBoolean(String k, boolean d) { Object o = m.get(k); return o instanceof Boolean ? (Boolean) o : d; }
    public boolean optBoolean(String k) { return optBoolean(k, false); }
    public JSONObject optJSONObject(String k) { Object o = m.get(k); return o instanceof JSONObject ? (JSONObject) o : null; }
    public JSONArray optJSONArray(String k) { Object o = m.get(k); return o instanceof JSONArray ? (JSONArray) o : null; }
    public static String quote(String s) { StringBuilder b = new StringBuilder("\""); for (char c : s.toCharArray()) { switch (c) { case '"': b.append("\\\""); break; case '\\': b.append("\\\\"); break; case '\n': b.append("\\n"); break; case '\r': b.append("\\r"); break; case '\t': b.append("\\t"); break; default: if (c < 32) b.append(String.format("\\u%04x", (int) c)); else b.append(c); } } return b.append('"').toString(); }
    static String val(Object o) { return o == null ? "null" : o instanceof String ? quote((String) o) : String.valueOf(o); }
    @Override public String toString() { StringBuilder sb = new StringBuilder("{"); boolean f = true; for (Map.Entry<String, Object> e : m.entrySet()) { if (!f) sb.append(','); f = false; sb.append(quote(e.getKey())).append(':').append(val(e.getValue())); } return sb.append('}').toString(); }
    static final class P {
        final String s; int i = 0; P(String s) { this.s = s; }
        void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }
        Object value() throws JSONException {
            ws(); char c = s.charAt(i);
            if (c == '{') { i++; JSONObject o = new JSONObject(); ws(); if (s.charAt(i) == '}') { i++; return o; } while (true) { ws(); String k = str(); ws(); i++; o.m.put(k, value()); ws(); char d = s.charAt(i++); if (d == '}') return o; } }
            if (c == '[') { i++; JSONArray a = new JSONArray(); ws(); if (s.charAt(i) == ']') { i++; return a; } while (true) { a.put(value()); ws(); char d = s.charAt(i++); if (d == ']') return a; } }
            if (c == '"') return str();
            if (s.startsWith("true", i)) { i += 4; return true; } if (s.startsWith("false", i)) { i += 5; return false; } if (s.startsWith("null", i)) { i += 4; return null; }
            int st = i; while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
            String n = s.substring(st, i); return n.contains(".") || n.contains("e") || n.contains("E") ? (Object) Double.valueOf(n) : (Object) Long.valueOf(n);
        }
        String str() throws JSONException { StringBuilder b = new StringBuilder(); i++; while (true) { char c = s.charAt(i++); if (c == '"') return b.toString(); if (c == '\\') { char d = s.charAt(i++); switch (d) { case 'n': b.append('\n'); break; case 'r': b.append('\r'); break; case 't': b.append('\t'); break; case 'u': b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break; default: b.append(d); } } else b.append(c); } }
    }
}
