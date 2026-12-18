package app.flow;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.List;

/** Hands one copied file at a time to the app a workflow shares it with (WhatsApp, Messages…).
 *  Not exported: an app can read a file only when Flow grants it that single address with the share. */
public class ShareProvider extends ContentProvider {
    static final String AUTH = "app.flow.share";

    static File dir(Context c) { File d = new File(c.getCacheDir(), "share"); d.mkdirs(); return d; }

    static Uri uriFor(String id, String name) { return new Uri.Builder().scheme("content").authority(AUTH).appendPath(id).appendPath(name).build(); }

    static String mimeOf(String name) {
        int i = name.lastIndexOf('.');
        String ext = i >= 0 ? name.substring(i + 1).toLowerCase(java.util.Locale.US) : "";
        String m = ext.length() > 0 ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) : null;
        return m == null ? "application/octet-stream" : m;
    }

    /** Removes copies older than a day so the cache never grows. */
    static void sweep(Context c) {
        File[] subs = dir(c).listFiles(); if (subs == null) return;
        long old = System.currentTimeMillis() - 24L * 3600 * 1000;
        for (File d : subs) {
            if (d.lastModified() > old) continue;
            File[] fs = d.listFiles(); if (fs != null) for (File f : fs) f.delete();
            d.delete();
        }
    }

    private File fileFor(Uri u) throws FileNotFoundException {
        List<String> seg = u.getPathSegments();
        if (seg.size() != 2) throw new FileNotFoundException();
        String id = seg.get(0), name = seg.get(1);
        if (id.contains("/") || id.contains("..") || name.contains("/") || name.contains("..")) throw new FileNotFoundException();
        try {
            File base = dir(getContext()); File f = new File(new File(base, id), name);
            if (!f.getCanonicalPath().startsWith(base.getCanonicalPath() + File.separator) || !f.isFile()) throw new FileNotFoundException();
            return f;
        } catch (IOException e) { throw new FileNotFoundException(); }
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { List<String> s = u.getPathSegments(); return s.size() == 2 ? mimeOf(s.get(1)) : null; }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        if (mode != null && mode.indexOf('w') >= 0) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(fileFor(u), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri u, String[] proj, String sel, String[] args, String order) {
        try {
            File f = fileFor(u);
            String[] cols = proj != null ? proj : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
            MatrixCursor c = new MatrixCursor(cols); Object[] row = new Object[cols.length];
            for (int i = 0; i < cols.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(cols[i]) ? f.getName() : OpenableColumns.SIZE.equals(cols[i]) ? (Object) Long.valueOf(f.length()) : null;
            c.addRow(row); return c;
        } catch (FileNotFoundException e) { return null; }
    }
    @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
