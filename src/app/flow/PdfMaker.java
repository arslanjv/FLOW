package app.flow;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;

/** Draws headings, paragraphs, lists, key/value lists, code and tables onto A4 pages with Android's own PdfDocument,
 *  so text in any script the phone's fonts cover comes out correctly. */
final class PdfMaker {
    private PdfMaker() {}
    private static final int W = 595, H = 842, M = 48, CW = W - 2 * M, FOOT = 30;

    private static final class Pager {
        final PdfDocument doc = new PdfDocument(); PdfDocument.Page page; Canvas cv; int n = 0; float y;
        void next() {
            if (page != null) finish();
            n++; page = doc.startPage(new PdfDocument.PageInfo.Builder(W, H, n).create()); cv = page.getCanvas(); y = M;
        }
        void finish() {
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); p.setColor(Color.rgb(130, 130, 140)); p.setTextSize(9); p.setTextAlign(Paint.Align.CENTER);
            cv.drawText(String.valueOf(n), W / 2f, H - 22, p); doc.finishPage(page); page = null;
        }
        float room() { return H - FOOT - y; }
    }

    private static TextPaint paint(float size, boolean bold, boolean mono, int color) {
        TextPaint p = new TextPaint(Paint.ANTI_ALIAS_FLAG); p.setTextSize(size); p.setColor(color);
        p.setTypeface(mono ? Typeface.MONOSPACE : (bold ? Typeface.create(Typeface.DEFAULT, Typeface.BOLD) : Typeface.DEFAULT)); return p;
    }
    @SuppressWarnings("deprecation")
    private static StaticLayout layout(String t, TextPaint p, int w) {
        if (t.length() > 6000) t = t.substring(0, 6000) + "…";
        return new StaticLayout(t, p, Math.max(10, w), Layout.Alignment.ALIGN_NORMAL, 1.18f, 0f, false);
    }

    /** Draws a layout at x, flowing over as many pages as it needs. */
    private static void flow(Pager pg, StaticLayout l, float x, Integer bg) {
        int line = 0, total = l.getLineCount();
        while (line < total) {
            if (pg.room() < l.getLineBottom(line) - l.getLineTop(line) + 2) pg.next();
            int end = line; float top = l.getLineTop(line);
            while (end < total && l.getLineBottom(end) - top <= pg.room()) end++;
            if (end == line) end = line + 1;
            float h = l.getLineBottom(end - 1) - top;
            if (bg != null) { Paint b = new Paint(); b.setColor(bg); pg.cv.drawRect(x - 6, pg.y - 3, x + l.getWidth() + 6, pg.y + h + 3, b); }
            pg.cv.save(); pg.cv.clipRect(x, pg.y, x + l.getWidth() + 2, pg.y + h + 2); pg.cv.translate(x, pg.y - top); l.draw(pg.cv); pg.cv.restore();
            pg.y += h; line = end;
            if (line < total) pg.next();
        }
    }

    static byte[] build(JSONArray blocks) throws Exception {
        Pager pg = new Pager(); pg.next();
        int ink = Color.rgb(28, 27, 31);
        for (int i = 0; i < blocks.length(); i++) {
            JSONObject b = blocks.getJSONObject(i); String t = b.optString("t");
            if (t.equals("h")) {
                int lv = Math.max(1, Math.min(4, b.optInt("l", 1))); float size = lv == 1 ? 22 : lv == 2 ? 16.5f : lv == 3 ? 13.5f : 12;
                StaticLayout l = layout(b.optString("text"), paint(size, true, false, ink), CW);
                if (pg.room() < l.getHeight() + 40 && pg.y > M) pg.next();
                pg.y += pg.y > M ? (lv == 1 ? 10 : 12) : 0; flow(pg, l, M, null);
                if (lv <= 2) { Paint r = new Paint(); r.setColor(Color.rgb(210, 208, 214)); pg.cv.drawRect(M, pg.y + 2, M + CW, pg.y + 3, r); pg.y += 8; } else pg.y += 4;
            } else if (t.equals("p")) { flow(pg, layout(b.optString("text"), paint(11, false, false, ink), CW), M, null); pg.y += 8; }
            else if (t.equals("code")) { flow(pg, layout(b.optString("text"), paint(9.5f, false, true, ink), CW - 12), M + 6, Color.rgb(241, 239, 244)); pg.y += 10; }
            else if (t.equals("ul")) {
                JSONArray it = b.getJSONArray("items");
                for (int k = 0; k < it.length(); k++) {
                    StaticLayout l = layout(it.getString(k), paint(11, false, false, ink), CW - 18);
                    if (pg.room() < 16) pg.next();
                    float y0 = pg.y; pg.cv.drawCircle(M + 5, y0 + 8, 2f, paint(11, false, false, ink)); flow(pg, l, M + 16, null); pg.y += 3;
                }
                pg.y += 6;
            } else if (t.equals("kv")) {
                JSONArray ps = b.getJSONArray("pairs"); float kw = CW * 0.32f;
                for (int k = 0; k < ps.length(); k++) {
                    JSONArray pr = ps.getJSONArray(k);
                    StaticLayout a = layout(pr.getString(0), paint(10.5f, true, false, Color.rgb(80, 78, 88)), (int) kw - 8), v = layout(pr.getString(1), paint(11, false, false, ink), (int) (CW - kw));
                    int hh = Math.max(a.getHeight(), v.getHeight());
                    if (pg.room() < hh + 4) pg.next();
                    pg.cv.save(); pg.cv.translate(M, pg.y); a.draw(pg.cv); pg.cv.restore();
                    pg.cv.save(); pg.cv.translate(M + kw, pg.y); v.draw(pg.cv); pg.cv.restore();
                    pg.y += hh + 4;
                }
                pg.y += 6;
            } else if (t.equals("table")) table(pg, b, ink);
        }
        if (pg.page != null) pg.finish();
        ByteArrayOutputStream o = new ByteArrayOutputStream(); pg.doc.writeTo(o); pg.doc.close(); return o.toByteArray();
    }

    private static void table(Pager pg, JSONObject b, int ink) throws Exception {
        JSONArray cols = b.getJSONArray("cols"), rows = b.getJSONArray("rows"); int nc = cols.length(); if (nc == 0) return;
        float[] w = new float[nc]; float sum = 0;
        for (int c = 0; c < nc; c++) {
            int len = cols.getString(c).length();
            for (int r = 0; r < Math.min(rows.length(), 60); r++) { JSONArray row = rows.getJSONArray(r); if (c < row.length()) len = Math.max(len, Math.min(40, row.getString(c).length())); }
            w[c] = Math.max(6, Math.min(40, len)); sum += w[c];
        }
        float minW = Math.min(64f, CW / (float) nc); float tot = 0;
        for (int c = 0; c < nc; c++) { w[c] = Math.max(minW, CW * w[c] / sum); tot += w[c]; }
        for (int c = 0; c < nc; c++) w[c] = w[c] * CW / tot;
        TextPaint hp = paint(9.5f, true, false, ink), bp = paint(9.5f, false, false, ink);
        Paint line = new Paint(); line.setColor(Color.rgb(205, 203, 210)); line.setStrokeWidth(0.6f);
        Paint hbg = new Paint(); hbg.setColor(Color.rgb(241, 239, 244)); Paint alt = new Paint(); alt.setColor(Color.rgb(250, 249, 252));
        int pad = 4;
        for (int r = -1; r < rows.length(); r++) {
            boolean head = r < 0; JSONArray row = head ? cols : rows.getJSONArray(r);
            StaticLayout[] ls = new StaticLayout[nc]; int hh = 0;
            for (int c = 0; c < nc; c++) { ls[c] = layout(c < row.length() ? row.getString(c) : "", head ? hp : bp, (int) w[c] - 2 * pad); hh = Math.max(hh, ls[c].getHeight()); }
            hh += 2 * pad; hh = Math.min(hh, H - M - FOOT - 40);
            if (pg.room() < hh + (head ? 24 : 0)) { pg.next(); if (!head) { drawRow(pg, cols, hp, w, pad, hbg, line, true, 0); } }
            drawRow(pg, row, head ? hp : bp, w, pad, head ? hbg : (r % 2 == 1 ? alt : null), line, head, hh);
        }
        pg.y += 10;
    }
    private static void drawRow(Pager pg, JSONArray row, TextPaint p, float[] w, int pad, Paint bg, Paint line, boolean head, int fixedH) throws Exception {
        int nc = w.length; StaticLayout[] ls = new StaticLayout[nc]; int hh = 0;
        for (int c = 0; c < nc; c++) { ls[c] = layout(c < row.length() ? row.getString(c) : "", p, (int) w[c] - 2 * pad); hh = Math.max(hh, ls[c].getHeight()); }
        hh += 2 * pad; hh = Math.min(hh, H - M - FOOT - 40);
        if (bg != null) pg.cv.drawRect(M, pg.y, M + CW, pg.y + hh, bg);
        float x = M;
        for (int c = 0; c < nc; c++) {
            pg.cv.save(); pg.cv.clipRect(x, pg.y, x + w[c], pg.y + hh); pg.cv.translate(x + pad, pg.y + pad); ls[c].draw(pg.cv); pg.cv.restore();
            pg.cv.drawLine(x, pg.y, x, pg.y + hh, line); x += w[c];
        }
        pg.cv.drawLine(M + CW, pg.y, M + CW, pg.y + hh, line); pg.cv.drawLine(M, pg.y + hh, M + CW, pg.y + hh, line);
        if (head) pg.cv.drawLine(M, pg.y, M + CW, pg.y, line);
        pg.y += hh;
    }
}
