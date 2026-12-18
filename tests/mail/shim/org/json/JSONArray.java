package org.json;
import java.util.ArrayList;
/** Test-only stand-in for Android's org.json (the SDK jar here only has stubs). */
public class JSONArray {
    final ArrayList<Object> l = new ArrayList<Object>();
    public JSONArray() {}
    public JSONArray put(Object o) { l.add(o); return this; }
    public int length() { return l.size(); }
    public Object get(int i) { return l.get(i); }
    public String optString(int i) { Object o = i < l.size() ? l.get(i) : null; return o == null ? "" : String.valueOf(o); }
    public JSONObject getJSONObject(int i) { return (JSONObject) l.get(i); }
    @Override public String toString() { StringBuilder sb = new StringBuilder("["); for (int i = 0; i < l.size(); i++) { if (i > 0) sb.append(','); sb.append(JSONObject.val(l.get(i))); } return sb.append(']').toString(); }
}
