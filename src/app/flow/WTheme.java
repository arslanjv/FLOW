package app.flow;

/** Colour looks for the widgets. Every widget remembers its own look (prefs flow_widget_cfg, key t<id>). */
final class WTheme {
    final String key, label; final int bg, text, sub, accent, onAccent;
    private WTheme(String k, String l, int bg, int text, int sub, int accent, int onAccent) { key = k; label = l; this.bg = bg; this.text = text; this.sub = sub; this.accent = accent; this.onAccent = onAccent; }
    static final WTheme[] ALL = {
        new WTheme("midnight", "Midnight", 0xFF141820, 0xFFFFFFFF, 0xFFB8BEC9, 0xFFFFB347, 0xFF1B1405),
        new WTheme("amber", "Amber", 0xFFFFB347, 0xFF1B1405, 0xB31B1405, 0xFF1B1405, 0xFFFFB347),
        new WTheme("cream", "Cream", 0xFFF5F1E8, 0xFF1B1405, 0xFF6B6558, 0xFFFFB347, 0xFF1B1405),
        new WTheme("ocean", "Ocean", 0xFF0F2A3F, 0xFFFFFFFF, 0xFF9FC3DC, 0xFF4FC3F7, 0xFF05212F),
        new WTheme("forest", "Forest", 0xFF12281C, 0xFFFFFFFF, 0xFFA5CDB4, 0xFF6FD08C, 0xFF06200F),
        new WTheme("rose", "Rose", 0xFF3A1722, 0xFFFFFFFF, 0xFFE3B3C0, 0xFFFF7A9A, 0xFF2B0612),
        new WTheme("violet", "Violet", 0xFF241A3D, 0xFFFFFFFF, 0xFFC1B5E6, 0xFFA78BFA, 0xFF160C33),
        new WTheme("paper", "Paper", 0xFFFFFFFF, 0xFF111111, 0xFF666666, 0xFF111111, 0xFFFFFFFF)
    };
    static WTheme of(String key) { for (WTheme t : ALL) if (t.key.equals(key)) return t; return ALL[0]; }
    static WTheme of(android.content.Context c, int widgetId) { return of(FlowWidgetOne.cfg(c).getString("t" + widgetId, "midnight")); }
    /** A tint of the text colour over the background, as an opaque colour (a translucent colour cannot be used as an image tint). */
    int soft(float amount) {
        int r = (int) (((bg >> 16) & 255) * (1 - amount) + ((text >> 16) & 255) * amount), g = (int) (((bg >> 8) & 255) * (1 - amount) + ((text >> 8) & 255) * amount), b = (int) ((bg & 255) * (1 - amount) + (text & 255) * amount);
        return 0xFF000000 | (r << 16) | (g << 8) | b;
    }
    int subOpaque() { return (sub >>> 24) == 255 ? sub : soft(0.7f); }
}
