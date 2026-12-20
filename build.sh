#!/bin/sh
# Gradle-free build: javac -> dalvik-exchange -> aapt -> zipalign -> apksigner
set -e
cd "$(dirname "$0")"
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
# aapt needs a newer platform file only to know manifest attributes such as foregroundServiceType (Java still compiles against API 23).
# Download once: https://raw.githubusercontent.com/Sable/android-platforms/master/android-33/android.jar
RJAR=${ANDROID_RES_JAR:-/home/claude/sdk/android-33.jar}; [ -f "$RJAR" ] || RJAR="$JAR"
# Signing password: env FLOW_KS_PASS, or the first line of release.keystore.pass (never committed).
KSPASS=${FLOW_KS_PASS:-$(head -n1 release.keystore.pass 2>/dev/null)}
[ -n "$KSPASS" ] || { echo "Set FLOW_KS_PASS or create release.keystore.pass"; exit 1; }
VERSION_CODE=${VERSION_CODE:-1}
VERSION_NAME=${VERSION_NAME:-1.0.0}
OUT=Flow-$VERSION_NAME.apk
rm -rf build && mkdir -p build/classes build/pkg build/gen
aapt package -f -m -J build/gen -M AndroidManifest.xml -S res -I "$RJAR" --min-sdk-version 23 --target-sdk-version 33
# javac's own exit status decides: any source that fails to compile stops the build. Only the harmless "Note:" lines are hidden.
if ! javac -nowarn --release 8 -cp "$JAR" -d build/classes build/gen/app/flow/R.java src/app/flow/*.java src/moe/shizuku/api/*.java > build/javac.log 2>&1; then
  cat build/javac.log; echo "javac failed"; exit 1
fi
grep -v "^Note:" build/javac.log || true
[ -f build/classes/app/flow/MainActivity.class ] || { echo "javac produced no MainActivity.class"; exit 1; }
dalvik-exchange --dex --min-sdk-version=23 --output=build/pkg/classes.dex build/classes
aapt package -f -M AndroidManifest.xml -S res -A assets -I "$RJAR" --min-sdk-version 23 --target-sdk-version 33 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" -F build/u.apk
(cd build/pkg && zip -q -r ../u.apk classes.dex)
zipalign -f -p 4 build/u.apk build/a.apk
[ -f release.keystore ] || keytool -genkeypair -keystore release.keystore -storepass "$KSPASS" -keypass "$KSPASS" \
  -alias flow -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Flow" 2>/dev/null
apksigner sign --ks release.keystore --ks-pass "pass:$KSPASS" --key-pass "pass:$KSPASS" --out "$OUT" build/a.apk
apksigner verify --print-certs "$OUT" | head -3
ls -la "$OUT"
