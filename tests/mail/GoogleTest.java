package app.flow;
import java.security.*; import java.security.spec.*; import java.util.regex.*;
public class GoogleTest {
    public static void main(String[] a) throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance("RSA"); g.initialize(2048); KeyPair kp = g.generateKeyPair();
        String pem = "-----BEGIN PRIVATE KEY-----\n" + java.util.Base64.getMimeEncoder(64, "\n".getBytes()).encodeToString(kp.getPrivate().getEncoded()) + "\n-----END PRIVATE KEY-----\n";
        String jwt = Google.buildJwt("bot@proj.iam.gserviceaccount.com", pem, Google.scope("sheets"), "https://oauth2.googleapis.com/token", 1000L);
        String[] p = jwt.split("\\.");
        Signature v = Signature.getInstance("SHA256withRSA"); v.initVerify(kp.getPublic()); v.update((p[0] + "." + p[1]).getBytes("UTF-8"));
        boolean sigOk = v.verify(java.util.Base64.getUrlDecoder().decode(p[2]));
        String claim = new String(java.util.Base64.getUrlDecoder().decode(p[1]), "UTF-8");
        String header = new String(java.util.Base64.getUrlDecoder().decode(p[0]), "UTF-8");
        boolean ok = sigOk && header.contains("RS256") && claim.contains("\"iss\":\"bot@proj.iam.gserviceaccount.com\"") && claim.contains("spreadsheets") && claim.contains("\"exp\":4600") && p.length == 3;
        System.out.println((ok ? "PASS" : "FAIL") + " service-account JWT signs and verifies with the matching public key; claim=" + claim);
        for (int n = 0; n < 40; n++) { byte[] r = new byte[n]; new java.util.Random(n).nextBytes(r); if (!Google.b64url(r).equals(java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(r))) { System.out.println("FAIL b64url len " + n); System.exit(1); } }
        System.out.println("PASS base64url encoder matches the JDK for lengths 0-39");
        boolean bad = false; try { Google.scope("mail"); } catch (IllegalStateException e) { bad = true; }
        System.out.println((bad ? "PASS" : "FAIL") + " unknown scope rejected"); System.exit(ok && bad ? 0 : 1);
    }
}
