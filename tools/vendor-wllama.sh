#!/bin/sh
# Rebuilds assets/www/vendor from the npm package (needs network once). Pinned version.
# Two changes make it work from file://: a classic worker instead of an ES-module blob worker,
# and the wasm shipped as base64 text so it can become a blob: URL without fetch().
set -e
D=$(mktemp -d); cd "$D"; npm init -y >/dev/null; npm i @wllama/wllama@4.0.0 esbuild >/dev/null 2>&1
npx esbuild node_modules/@wllama/wllama/esm/index.js --bundle --format=iife --global-name=WllamaLib --minify --target=chrome100 --outfile=w.js
grep -c 'new Worker(e,{type:"module"})' w.js | grep -q '^1$'
sed -i 's/new Worker(e,{type:"module"})/new Worker(e)/' w.js
OUT="$OLDPWD/assets/www/vendor"; mkdir -p "$OUT"; cp w.js "$OUT/wllama.js"
python3 -c "import base64;open('$OUT/wllama-wasm.js','w').write('window.__WLWASM=\"'+base64.b64encode(open('node_modules/@wllama/wllama/esm/wasm/wllama.wasm','rb').read()).decode()+'\";')"
cp node_modules/@wllama/wllama/LICENCE "$OUT/wllama.LICENCE.txt"
