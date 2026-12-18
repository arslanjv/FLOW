package app.flow;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.Charset;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Secrets encrypted with an Android Keystore AES-GCM key. Values never reach the WebView. */
final class Secrets {
    private static final String ALIAS = "flow_secrets_v1";
    private static final Pattern NAME = Pattern.compile("^[A-Za-z0-9_.-]{1,64}$");
    private static final Pattern PLACEHOLDER = Pattern.compile("\u0001(SECRET|GTOKEN|OTOKEN):([A-Za-z0-9_.-]+(?::[a-z]+)?)\u0001");
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private final SharedPreferences prefs;

    Secrets(Context c) { prefs = c.getSharedPreferences("flow_secrets", Context.MODE_PRIVATE); }

    static boolean validName(String n) { return n != null && NAME.matcher(n).matches(); }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(ALIAS)) {
            KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256).build());
            return g.generateKey();
        }
        return (SecretKey) ks.getKey(ALIAS, null);
    }

    synchronized void set(String name, String value) throws Exception {
        if (!validName(name)) throw new IllegalArgumentException("Secret names may use letters, digits, _ . - (max 64).");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = c.getIV();
        byte[] ct = c.doFinal(value.getBytes(UTF8));
        byte[] all = new byte[iv.length + ct.length];
        System.arraycopy(iv, 0, all, 0, iv.length);
        System.arraycopy(ct, 0, all, iv.length, ct.length);
        prefs.edit().putString(name, Base64.encodeToString(all, Base64.NO_WRAP)).apply();
    }

    synchronized String get(String name) throws Exception {
        String s = prefs.getString(name, null);
        if (s == null) return null;
        byte[] all = Base64.decode(s, Base64.NO_WRAP);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, all, 0, 12));
        return new String(c.doFinal(all, 12, all.length - 12), UTF8);
    }

    synchronized void delete(String name) { prefs.edit().remove(name).apply(); }

    synchronized List<String> names() {
        List<String> out = new ArrayList<String>();
        for (Map.Entry<String, ?> e : prefs.getAll().entrySet()) out.add(e.getKey());
        Collections.sort(out);
        return out;
    }

    /** Replaces placeholders with real values. Only called inside the HTTP connector. */
    String substitute(String in) throws Exception {
        if (in == null || in.indexOf('\u0001') < 0) return in;
        Matcher m = PLACEHOLDER.matcher(in);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String v;
            if ("OTOKEN".equals(m.group(1))) {
                v = OAuth.token(this, m.group(2));
            } else if ("GTOKEN".equals(m.group(1))) {
                String[] p = m.group(2).split(":"); v = Google.token(this, p[0], p.length > 1 ? p[1] : "sheets");
            } else {
                String nm = m.group(2); boolean b64 = false;
                if (nm.endsWith(":b64")) { nm = nm.substring(0, nm.length() - 4); b64 = true; }
                v = get(nm);
                if (v != null && b64) v = android.util.Base64.encodeToString(v.getBytes("UTF-8"), android.util.Base64.NO_WRAP);
                if (v == null) throw new IllegalStateException("The secret \"" + nm + "\" is not stored on this phone. Add it in Settings → Secrets.");
            }
            m.appendReplacement(sb, Matcher.quoteReplacement(v));
        }
        m.appendTail(sb);
        return sb.toString();
    }
}
