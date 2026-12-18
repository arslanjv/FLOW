package app.flow;

import java.io.*;
import java.nio.charset.Charset;
import java.util.*;

/** Files that workflows may read and write, confined to one folder. Paths are relative; ".." and absolute paths are refused. */
public final class FlowFiles {
    public static final long MAX_READ = 2L * 1024 * 1024, MAX_WRITE = 8L * 1024 * 1024;
    private final File root;
    public FlowFiles(File root) { this.root = root; root.mkdirs(); }

    public File resolve(String rel) throws IOException {
        if (rel == null) throw new IOException("Give a file name.");
        String p = rel.replace('\\', '/').trim();
        if (p.length() == 0) throw new IOException("Give a file name.");
        if (p.startsWith("/") || p.indexOf('\0') >= 0) throw new IOException("Use a name relative to the Flow folder, for example notes/today.txt.");
        for (String part : p.split("/")) if (part.equals("..")) throw new IOException("“..” is not allowed in a file name.");
        File f = new File(root, p);
        String base = root.getCanonicalPath(), got = f.getCanonicalPath();
        if (!got.equals(base) && !got.startsWith(base + File.separator)) throw new IOException("That path leaves the Flow folder.");
        return f;
    }
    public File root() { return root; }

    public String read(String rel, long max) throws IOException {
        File f = resolve(rel);
        if (!f.isFile()) throw new FileNotFoundException("There is no file called " + rel + ".");
        long cap = Math.min(max <= 0 ? MAX_READ : max, MAX_READ);
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n;
            while ((n = in.read(b)) > 0 && o.size() < cap) o.write(b, 0, (int) Math.min(n, cap - o.size()));
            return new String(o.toByteArray(), Charset.forName("UTF-8"));
        }
    }
    public long write(String rel, String text, boolean append) throws IOException {
        File f = resolve(rel);
        byte[] data = (text == null ? "" : text).getBytes(Charset.forName("UTF-8"));
        if (data.length > MAX_WRITE || (append && f.length() + data.length > MAX_WRITE * 4)) throw new IOException("That is too much text for one file.");
        File dir = f.getParentFile(); if (dir != null) dir.mkdirs();
        try (OutputStream o = new FileOutputStream(f, append)) { o.write(data); }
        return f.length();
    }
    public boolean delete(String rel) throws IOException {
        File f = resolve(rel);
        if (f.isDirectory()) { File[] k = f.listFiles(); if (k != null && k.length > 0) throw new IOException("That folder is not empty."); }
        return f.delete();
    }
    public List<String> list(String rel) throws IOException {
        File d = (rel == null || rel.trim().length() == 0) ? root : resolve(rel);
        String[] k = d.list(); if (k == null) return new ArrayList<String>();
        Arrays.sort(k); List<String> o = new ArrayList<String>();
        for (String s : k) { if (o.size() >= 500) break; o.add(new File(d, s).isDirectory() ? s + "/" : s); }
        return o;
    }
}
