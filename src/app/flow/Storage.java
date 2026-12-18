package app.flow;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Where workflow files live: Flow's own folder, Downloads, Documents, or any folder the person picked (Android's folder picker).
 *  One place decides how to find, create, read, list and delete, so every file step behaves the same everywhere. */
final class Storage {
    private Storage() {}
    private static final Charset UTF8 = Charset.forName("UTF-8");
    static final long MAX_READ = 2L * 1024 * 1024, MAX_WRITE = 64L * 1024 * 1024;

    static final class Err extends Exception { final String code, hint; Err(String code, String m, String hint) { super(m); this.code = code; this.hint = hint; } }

    private static String where(JSONObject r) { String w = r.optString("where", "flow"); return w.length() == 0 ? "flow" : w; }
    private static boolean isUri(String p) { return p != null && p.startsWith("content://"); }
    private static String cleanPath(String p) throws Err {
        if (p == null || p.trim().length() == 0) throw new Err("D001", "Give a file name.", null);
        String s = p.replace('\\', '/').trim();
        while (s.startsWith("/")) s = s.substring(1);
        if (s.indexOf('\0') >= 0) throw new Err("D001", "That file name is not valid.", null);
        for (String part : s.split("/")) if (part.equals("..")) throw new Err("D001", "“..” is not allowed in a file name.", null);
        return s;
    }
    private static Uri tree(JSONObject r) throws Err {
        String f = r.optString("folder", "");
        if (f.length() == 0) throw new Err("D060", "No folder was chosen.", "Open the step and tap Choose folder.");
        return Uri.parse(f);
    }
    private static String ext(String n) { int i = n.lastIndexOf('.'); return i > 0 ? n.substring(i) : ""; }
    private static String stem(String n) { int i = n.lastIndexOf('.'); return i > 0 ? n.substring(0, i) : n; }

    /* ---------------------------------------------------------------- write */
    static JSONObject write(Context c, JSONObject r, byte[] data, boolean append) throws Exception {
        if (data.length > MAX_WRITE) throw new Err("D061", "That is too much data for one file.", null);
        String path = cleanPath(r.optString("path")), w = where(r), policy = r.optString("exists", "replace"); if (append) policy = "append";
        JSONObject out = new JSONObject(); out.put("where", w);
        if (w.equals("flow")) {
            FlowFiles ff = Device.files(); File f = ff.resolve(path);
            if (policy.equals("number") && f.exists()) f = numbered(f);
            File dir = f.getParentFile(); if (dir != null) dir.mkdirs();
            try (FileOutputStream o = new FileOutputStream(f, policy.equals("append"))) { o.write(data); }
            String rel = f.getAbsolutePath().substring(ff.root().getAbsolutePath().length()).replaceFirst("^/", "");
            return out.put("path", rel).put("name", f.getName()).put("bytes", f.length()).put("location", f.getAbsolutePath());
        }
        if (w.equals("custom")) return writeTree(c, tree(r), path, data, policy, r.optString("mime", "application/octet-stream"), out);
        return writePublic(c, w, path, data, policy, r.optString("mime", "application/octet-stream"), out);
    }
    private static File numbered(File f) {
        File d = f.getParentFile(); String st = stem(f.getName()), ex = ext(f.getName());
        for (int i = 2; i < 1000; i++) { File n = new File(d, st + " (" + i + ")" + ex); if (!n.exists()) return n; }
        return f;
    }

    /* Downloads and Documents. Android 10+ lets an app add files there without any permission (and see only its own). */
    private static String publicBase(String w) { return w.equals("documents") ? "Documents" : w.equals("pictures") ? "Pictures" : "Download"; }
    private static JSONObject writePublic(Context c, String w, String path, byte[] data, String policy, String mime, JSONObject out) throws Exception {
        int slash = path.lastIndexOf('/'); String dir = slash > 0 ? path.substring(0, slash) : "", name = slash >= 0 ? path.substring(slash + 1) : path;
        String rel = publicBase(w) + (dir.length() > 0 ? "/" + dir : "");
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = c.getContentResolver(); Uri files = android.provider.MediaStore.Files.getContentUri("external");
            Uri existing = findPublic(cr, files, rel, name);
            if (existing != null && policy.equals("append")) {
                try (OutputStream o = cr.openOutputStream(existing, "wa")) { o.write(data); }
                return out.put("path", rel + "/" + name).put("name", name).put("bytes", data.length).put("location", rel + "/" + name).put("uri", existing.toString());
            }
            if (existing != null && policy.equals("replace")) { try { cr.delete(existing, null, null); } catch (Exception e) { /* a new copy gets a number */ } }
            if (existing != null && policy.equals("number")) name = freeName(cr, files, rel, name);
            ContentValues v = new ContentValues();
            v.put("_display_name", name); v.put("mime_type", mime); v.put("relative_path", rel + "/"); v.put("is_pending", 1);
            Uri u = cr.insert(files, v); if (u == null) throw new Err("D062", "Android would not create the file in " + publicBase(w) + ".", "Choose “A folder I pick” instead.");
            try (OutputStream o = cr.openOutputStream(u)) { o.write(data); }
            ContentValues done = new ContentValues(); done.put("is_pending", 0); cr.update(u, done, null, null);
            String shown = displayName(cr, u, name);
            return out.put("path", rel + "/" + shown).put("name", shown).put("bytes", data.length).put("location", rel + "/" + shown).put("uri", u.toString());
        }
        if (c.checkSelfPermission("android.permission.WRITE_EXTERNAL_STORAGE") != android.content.pm.PackageManager.PERMISSION_GRANTED)
            throw new Err("D063", "This Android version needs storage permission to save into " + publicBase(w) + ".", "Choose “A folder I pick” in the step, or allow Storage for Flow in Android settings.");
        File base = Environment.getExternalStoragePublicDirectory(w.equals("documents") ? Environment.DIRECTORY_DOCUMENTS : w.equals("pictures") ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS);
        File f = new File(base, (dir.length() > 0 ? dir + "/" : "") + name); if (policy.equals("number") && f.exists()) f = numbered(f);
        File d = f.getParentFile(); if (d != null) d.mkdirs();
        try (FileOutputStream o = new FileOutputStream(f, policy.equals("append"))) { o.write(data); }
        return out.put("path", rel + "/" + f.getName()).put("name", f.getName()).put("bytes", f.length()).put("location", f.getAbsolutePath());
    }
    private static Uri findPublic(ContentResolver cr, Uri files, String rel, String name) {
        Cursor q = null;
        try {
            q = cr.query(files, new String[]{"_id"}, "relative_path=? AND _display_name=?", new String[]{rel + "/", name}, null);
            if (q != null && q.moveToFirst()) return android.content.ContentUris.withAppendedId(files, q.getLong(0));
        } catch (Exception e) { /* none */ } finally { if (q != null) q.close(); }
        return null;
    }
    private static String freeName(ContentResolver cr, Uri files, String rel, String name) {
        for (int i = 2; i < 1000; i++) { String n = stem(name) + " (" + i + ")" + ext(name); if (findPublic(cr, files, rel, n) == null) return n; }
        return name;
    }
    private static String displayName(ContentResolver cr, Uri u, String fallback) {
        Cursor q = null;
        try { q = cr.query(u, new String[]{"_display_name"}, null, null, null); if (q != null && q.moveToFirst()) return q.getString(0); } catch (Exception e) { /* keep */ } finally { if (q != null) q.close(); }
        return fallback;
    }

    /* ---------------------------------------------------------------- picked folder (Storage Access Framework) */
    private static String rootDoc(Uri tree) { return DocumentsContract.getTreeDocumentId(tree); }
    private static Uri docUri(Uri tree, String id) { return DocumentsContract.buildDocumentUriUsingTree(tree, id); }
    private static final class Child { String id, name, mime; long size; boolean dir() { return DocumentsContract.Document.MIME_TYPE_DIR.equals(mime); } }
    private static List<Child> children(ContentResolver cr, Uri tree, String parentId) {
        List<Child> out = new ArrayList<Child>(); Cursor q = null;
        try {
            q = cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId), new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE}, null, null, null);
            while (q != null && q.moveToNext()) { Child c = new Child(); c.id = q.getString(0); c.name = q.getString(1); c.mime = q.getString(2); c.size = q.isNull(3) ? 0 : q.getLong(3); out.add(c); }
        } catch (Exception e) { /* empty */ } finally { if (q != null) q.close(); }
        return out;
    }
    private static Child child(ContentResolver cr, Uri tree, String parentId, String name) { for (Child c : children(cr, tree, parentId)) if (name.equals(c.name)) return c; return null; }
    /** Walks (and, when asked, creates) the folders in a relative path; returns the document id of the last one. */
    private static String walk(ContentResolver cr, Uri tree, String dirPath, boolean create) throws Exception {
        String id = rootDoc(tree);
        if (dirPath.length() == 0) return id;
        for (String part : dirPath.split("/")) {
            if (part.length() == 0) continue;
            Child c = child(cr, tree, id, part);
            if (c == null) {
                if (!create) return null;
                Uri made = DocumentsContract.createDocument(cr, docUri(tree, id), DocumentsContract.Document.MIME_TYPE_DIR, part);
                if (made == null) throw new Err("D064", "Could not create the folder “" + part + "”.", "Check that the chosen folder still allows Flow to write.");
                id = DocumentsContract.getDocumentId(made);
            } else id = c.id;
        }
        return id;
    }
    private static JSONObject writeTree(Context c, Uri tree, String path, byte[] data, String policy, String mime, JSONObject out) throws Exception {
        ContentResolver cr = c.getContentResolver();
        int slash = path.lastIndexOf('/'); String dir = slash > 0 ? path.substring(0, slash) : "", name = slash >= 0 ? path.substring(slash + 1) : path;
        String parent; try { parent = walk(cr, tree, dir, true); } catch (SecurityException e) { throw lostAccess(); }
        Child ex = child(cr, tree, parent, name);
        if (ex != null && policy.equals("number")) { for (int i = 2; i < 1000 && ex != null; i++) { name = stem(path.substring(slash + 1)) + " (" + i + ")" + ext(path.substring(slash + 1)); ex = child(cr, tree, parent, name); } }
        Uri target;
        try {
            if (ex == null) { target = DocumentsContract.createDocument(cr, docUri(tree, parent), mime, name); if (target == null) throw new Err("D064", "Could not create the file in that folder.", "Choose the folder again in the step."); }
            else target = docUri(tree, ex.id);
            if (ex != null && policy.equals("append")) {
                byte[] old = readAll(cr.openInputStream(target), MAX_WRITE); ByteArrayOutputStream all = new ByteArrayOutputStream(); all.write(old); all.write(data); data = all.toByteArray();
            }
            try (OutputStream o = cr.openOutputStream(target, "wt")) { o.write(data); }
        } catch (SecurityException e) { throw lostAccess(); }
        return out.put("path", (dir.length() > 0 ? dir + "/" : "") + name).put("name", name).put("bytes", data.length).put("location", label(tree) + "/" + (dir.length() > 0 ? dir + "/" : "") + name).put("uri", target.toString());
    }
    private static Err lostAccess() { return new Err("D065", "Flow no longer has access to that folder.", "Open the step and choose the folder again."); }
    static String label(Uri tree) { try { String id = rootDoc(tree); int i = id.indexOf(':'); return i >= 0 ? id.substring(i + 1) : id; } catch (Exception e) { return tree.getLastPathSegment(); } }

    /* ---------------------------------------------------------------- read */
    static byte[] readAll(InputStream in, long max) throws IOException {
        try { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) { if (o.size() + n > max) { o.write(b, 0, (int) (max - o.size())); break; } o.write(b, 0, n); } return o.toByteArray(); } finally { in.close(); }
    }
    /** Opens what a step points at: a picked file (content://), or a name inside the chosen place. */
    static InputStream open(Context c, JSONObject r) throws Exception {
        String path = r.optString("path"); ContentResolver cr = c.getContentResolver();
        if (isUri(path)) { try { return cr.openInputStream(Uri.parse(path)); } catch (SecurityException e) { throw new Err("D065", "Flow no longer has access to that file.", "Choose the file again in the step."); } catch (FileNotFoundException e) { throw new Err("D057", "That file is gone.", "Choose the file again in the step."); } }
        path = cleanPath(path); String w = where(r);
        if (w.equals("flow")) { File f = Device.files().resolve(path); if (!f.isFile()) throw new Err("D057", "There is no file called " + path + ".", null); return new java.io.FileInputStream(f); }
        if (w.equals("custom")) {
            Uri tree = tree(r); int s = path.lastIndexOf('/'); String parent;
            try { parent = walk(cr, tree, s > 0 ? path.substring(0, s) : "", false); if (parent == null) throw new Err("D057", "There is no file called " + path + " in that folder.", null);
                Child ch = child(cr, tree, parent, s >= 0 ? path.substring(s + 1) : path); if (ch == null || ch.dir()) throw new Err("D057", "There is no file called " + path + " in that folder.", null);
                return cr.openInputStream(docUri(tree, ch.id)); } catch (SecurityException e) { throw lostAccess(); }
        }
        if (Build.VERSION.SDK_INT >= 29) {
            Uri files = android.provider.MediaStore.Files.getContentUri("external"); int s = path.lastIndexOf('/');
            Uri u = findPublic(cr, files, publicBase(w) + (s > 0 ? "/" + path.substring(0, s) : ""), s >= 0 ? path.substring(s + 1) : path);
            if (u == null) throw new Err("D057", "Flow can only read files it saved itself in " + publicBase(w) + ".", "To read a file another app made, choose “A folder I pick”.");
            return cr.openInputStream(u);
        }
        File f = new File(Environment.getExternalStoragePublicDirectory(w.equals("documents") ? Environment.DIRECTORY_DOCUMENTS : Environment.DIRECTORY_DOWNLOADS), path);
        if (!f.isFile()) throw new Err("D057", "There is no file called " + path + ".", null); return new java.io.FileInputStream(f);
    }
    static String readText(Context c, JSONObject r, long max) throws Exception {
        long cap = Math.min(max <= 0 ? MAX_READ : max, MAX_READ); return new String(readAll(open(c, r), cap), UTF8);
    }

    /* ---------------------------------------------------------------- exists, list, delete */
    static JSONObject exists(Context c, JSONObject r) throws Exception {
        try (InputStream in = open(c, r)) { long n = 0; byte[] b = new byte[16384]; int k; while ((k = in.read(b)) > 0) n += k; return new JSONObject().put("exists", true).put("bytes", n); }
        catch (Err e) { if (e.code.equals("D057")) return new JSONObject().put("exists", false).put("bytes", 0); throw e; }
        catch (FileNotFoundException e) { return new JSONObject().put("exists", false).put("bytes", 0); }
    }
    static JSONObject list(Context c, JSONObject r) throws Exception {
        String w = where(r), sub = r.optString("path", "").replace('\\', '/').replaceAll("^/+|/+$", ""); JSONArray o = new JSONArray(); String loc;
        if (sub.contains("..")) throw new Err("D001", "“..” is not allowed here.", null);
        if (w.equals("flow")) { for (String n : Device.files().list(sub)) o.put(n); loc = Device.files().root().getAbsolutePath(); }
        else if (w.equals("custom")) {
            Uri tree = tree(r); ContentResolver cr = c.getContentResolver(); List<String> names = new ArrayList<String>();
            try { String id = walk(cr, tree, sub, false); if (id != null) for (Child ch : children(cr, tree, id)) names.add(ch.dir() ? ch.name + "/" : ch.name); } catch (SecurityException e) { throw lostAccess(); }
            Collections.sort(names); for (String n : names) { if (o.length() >= 500) break; o.put(n); } loc = label(tree);
        } else if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = c.getContentResolver(); Cursor q = null; String rel = publicBase(w) + (sub.length() > 0 ? "/" + sub : "") + "/";
            try { q = cr.query(android.provider.MediaStore.Files.getContentUri("external"), new String[]{"_display_name"}, "relative_path=?", new String[]{rel}, "_display_name"); while (q != null && q.moveToNext() && o.length() < 500) o.put(q.getString(0)); } finally { if (q != null) q.close(); }
            loc = publicBase(w);
        } else {
            File d = new File(Environment.getExternalStoragePublicDirectory(w.equals("documents") ? Environment.DIRECTORY_DOCUMENTS : Environment.DIRECTORY_DOWNLOADS), sub); String[] k = d.list(); if (k != null) { java.util.Arrays.sort(k); for (String s : k) { if (o.length() >= 500) break; o.put(new File(d, s).isDirectory() ? s + "/" : s); } } loc = d.getAbsolutePath();
        }
        return new JSONObject().put("items", o).put("count", o.length()).put("folder", loc).put("where", w);
    }
    static JSONObject delete(Context c, JSONObject r) throws Exception {
        String path = r.optString("path"); ContentResolver cr = c.getContentResolver(); String w = where(r);
        if (isUri(path)) { try { return new JSONObject().put("deleted", DocumentsContract.deleteDocument(cr, Uri.parse(path))); } catch (Exception e) { throw new Err("D066", "Could not delete that file: " + e.getMessage(), null); } }
        path = cleanPath(path);
        if (w.equals("flow")) return new JSONObject().put("deleted", Device.files().delete(path));
        if (w.equals("custom")) {
            Uri tree = tree(r); int s = path.lastIndexOf('/');
            try { String parent = walk(cr, tree, s > 0 ? path.substring(0, s) : "", false); Child ch = parent == null ? null : child(cr, tree, parent, s >= 0 ? path.substring(s + 1) : path);
                if (ch == null) return new JSONObject().put("deleted", false);
                return new JSONObject().put("deleted", DocumentsContract.deleteDocument(cr, docUri(tree, ch.id))); } catch (SecurityException e) { throw lostAccess(); }
        }
        if (Build.VERSION.SDK_INT >= 29) { int s = path.lastIndexOf('/'); Uri files = android.provider.MediaStore.Files.getContentUri("external");
            Uri u = findPublic(cr, files, publicBase(w) + (s > 0 ? "/" + path.substring(0, s) : ""), s >= 0 ? path.substring(s + 1) : path); return new JSONObject().put("deleted", u != null && cr.delete(u, null, null) > 0); }
        return new JSONObject().put("deleted", new File(Environment.getExternalStoragePublicDirectory(w.equals("documents") ? Environment.DIRECTORY_DOCUMENTS : Environment.DIRECTORY_DOWNLOADS), path).delete());
    }
}
