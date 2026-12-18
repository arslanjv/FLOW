package app.flow;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.RemoteViews;
import android.widget.ScrollView;
import android.widget.TextView;

/** Shown when any Flow widget is placed: a live preview, a colour look, and (for the one-button widget) which button it runs. */
public class WidgetConfig extends Activity {
    private int id = AppWidgetManager.INVALID_APPWIDGET_ID;
    private String kind = "one", theme = "midnight", button = "";
    private FrameLayout previewBox; private LinearLayout swatches, buttons; private float d;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setResult(RESULT_CANCELED);
        Intent in = getIntent(); if (in.getExtras() != null) id = in.getExtras().getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        try { String cn = AppWidgetManager.getInstance(this).getAppWidgetInfo(id).provider.getClassName(); kind = cn.endsWith("FlowWidgetList") ? "list" : cn.endsWith("FlowWidget") ? "row" : "one"; } catch (Throwable t) { kind = "one"; }
        d = getResources().getDisplayMetrics().density;
        String[][] items = FlowWidget.items(this); if (items.length > 0) button = items[0][0];
        getWindow().setStatusBarColor(0xFF0E1116); getWindow().setNavigationBarColor(0xFF0E1116);

        LinearLayout page = new LinearLayout(this); page.setOrientation(LinearLayout.VERTICAL); page.setBackgroundColor(0xFF0E1116); page.setPadding(px(20), px(28), px(20), px(20));
        page.addView(text("Make it yours", 24, 0xFFFFFFFF, true));
        page.addView(text(kind.equals("one") ? "Pick the button and the colours for this widget." : "Pick the colours for this widget.", 14, 0xFFB8BEC9, false));

        previewBox = new FrameLayout(this); previewBox.setPadding(px(14), px(14), px(14), px(14));
        GradientDrawable pbg = new GradientDrawable(); pbg.setColor(0xFF1B212B); pbg.setCornerRadius(px(24)); previewBox.setBackground(pbg);
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); plp.topMargin = px(18); page.addView(previewBox, plp);

        page.addView(section("Colours"));
        swatches = new LinearLayout(this); swatches.setOrientation(LinearLayout.VERTICAL); page.addView(swatches);

        if (kind.equals("one")) {
            page.addView(section("Which button should it run?"));
            buttons = new LinearLayout(this); buttons.setOrientation(LinearLayout.VERTICAL); page.addView(buttons);
        }
        TextView add = text("Add widget", 16, 0xFF1B1405, true); add.setGravity(Gravity.CENTER); add.setPadding(0, px(15), 0, px(15));
        GradientDrawable abg = new GradientDrawable(); abg.setColor(0xFFFFB347); abg.setCornerRadius(px(28)); add.setBackground(abg);
        add.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { done(); } });
        LinearLayout.LayoutParams alp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); alp.topMargin = px(24); page.addView(add, alp);

        ScrollView sv = new ScrollView(this); sv.setFillViewport(true); sv.addView(page); setContentView(sv);
        drawAll();
    }

    private int px(int dp) { return (int) (dp * d + 0.5f); }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(color); if (bold) t.setTypeface(null, android.graphics.Typeface.BOLD); t.setPadding(0, px(3), 0, px(3)); return t;
    }
    private TextView section(String s) { TextView t = text(s, 12, 0xFF8A93A3, true); t.setAllCaps(true); t.setLetterSpacing(0.08f); t.setPadding(0, px(26), 0, px(8)); return t; }

    private void drawAll() { drawPreview(); drawSwatches(); if (buttons != null) drawButtons(); }

    private void drawPreview() {
        previewBox.removeAllViews();
        FlowWidgetOne.cfg(this).edit().putString("t" + id, theme).putString("b" + id, button).apply();
        RemoteViews rv = kind.equals("list") ? FlowWidgetList.build(this, id) : kind.equals("row") ? FlowWidget.build(this, id) : FlowWidgetOne.build(this, id);
        View v = rv.apply(getApplicationContext(), previewBox);
        int h = kind.equals("list") ? px(190) : px(64);
        previewBox.addView(v, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, h));
    }

    private void drawSwatches() {
        swatches.removeAllViews(); LinearLayout row = null;
        for (int i = 0; i < WTheme.ALL.length; i++) {
            if (i % 4 == 0) { row = new LinearLayout(this); row.setOrientation(LinearLayout.HORIZONTAL); swatches.addView(row, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)); }
            final WTheme t = WTheme.ALL[i]; boolean on = t.key.equals(theme);
            LinearLayout cell = new LinearLayout(this); cell.setOrientation(LinearLayout.VERTICAL); cell.setGravity(Gravity.CENTER_HORIZONTAL); cell.setPadding(px(4), px(6), px(4), px(6));
            FrameLayout chip = new FrameLayout(this);
            GradientDrawable g = new GradientDrawable(); g.setShape(GradientDrawable.OVAL); g.setColor(t.bg); g.setStroke(px(on ? 3 : 1), on ? 0xFFFFFFFF : 0x55FFFFFF); chip.setBackground(g);
            View dot = new View(this); GradientDrawable dg = new GradientDrawable(); dg.setShape(GradientDrawable.OVAL); dg.setColor(t.accent); dot.setBackground(dg);
            FrameLayout.LayoutParams dlp = new FrameLayout.LayoutParams(px(20), px(20)); dlp.gravity = Gravity.CENTER; chip.addView(dot, dlp);
            cell.addView(chip, new LinearLayout.LayoutParams(px(52), px(52)));
            TextView lab = text(t.label, 12, on ? 0xFFFFFFFF : 0xFF8A93A3, on); lab.setGravity(Gravity.CENTER); cell.addView(lab);
            cell.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { theme = t.key; drawAll(); } });
            row.addView(cell, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        }
    }

    private void drawButtons() {
        buttons.removeAllViews(); String[][] items = FlowWidget.items(this);
        if (items.length == 0) { buttons.addView(text("No buttons yet. In Flow, add and turn on a workflow that starts from “Home-screen button”, then add this widget again.", 14, 0xFFB8BEC9, false)); return; }
        for (final String[] it : items) {
            boolean on = it[0].equals(button);
            LinearLayout card = new LinearLayout(this); card.setOrientation(LinearLayout.VERTICAL); card.setPadding(px(16), px(12), px(16), px(12));
            GradientDrawable g = new GradientDrawable(); g.setColor(on ? 0xFF262E3B : 0xFF1B212B); g.setCornerRadius(px(16)); g.setStroke(px(on ? 2 : 1), on ? 0xFFFFB347 : 0x22FFFFFF); card.setBackground(g);
            card.addView(text(it[0], 16, 0xFFFFFFFF, true)); card.addView(text(it[1].length() > 0 ? it[1] : "Home-screen button", 12, 0xFFB8BEC9, false));
            card.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { button = it[0]; drawAll(); } });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); lp.bottomMargin = px(8); buttons.addView(card, lp);
        }
    }

    private void done() {
        FlowWidgetOne.cfg(this).edit().putString("t" + id, theme).putString("b" + id, button).apply();
        AppWidgetManager m = AppWidgetManager.getInstance(this);
        m.updateAppWidget(id, kind.equals("list") ? FlowWidgetList.build(this, id) : kind.equals("row") ? FlowWidget.build(this, id) : FlowWidgetOne.build(this, id));
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); finish();
    }
}
