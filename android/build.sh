#!/usr/bin/env bash
# 갤럭시(안드로이드) 설치용 앱 파일을 만든다. 서명 전 단계까지. 바깥 라이브러리 없음(aapt2, javac, d8, zipalign).
#   VERSION_CODE=3 bash android/build.sh                     → android/build/aligned.apk
#   TEST=1 VERSION_CODE=3 bash android/build.sh              → 시험용: 컴퓨터 안의 주소(localhost:8080)를 보고, 15분마다 확인
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:?안드로이드 SDK 위치가 필요합니다}"
BT="$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)"
JAR="$SDK/platforms/android-34/android.jar"
[ -f "$JAR" ] || JAR="$(ls -d "$SDK"/platforms/android-*/android.jar | sort -V | tail -1)"
VC="${VERSION_CODE:-1}"; VN="1.$VC"; MIN=26
OUT=build; rm -rf "$OUT"; mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/res/values"
cp -r res/. "$OUT/res/"; cp AndroidManifest.xml "$OUT/AndroidManifest.xml"
HOME_URL="https://gmlckdqkr-star.github.io/cheap-flights/"; PERIOD=180; DEBUG=false
if [ "${TEST:-0}" = 1 ]; then
  HOME_URL="http://localhost:8080/cheap-flights/"; PERIOD=15; DEBUG=true
  sed -i 's/usesCleartextTraffic="false"/usesCleartextTraffic="true"/' "$OUT/AndroidManifest.xml"
fi
[ "${INSPECT:-0}" = 1 ] && DEBUG=true   # 진짜 주소를 보면서 시험 도구로 안을 들여다볼 때
cat > "$OUT/res/values/build.xml" <<X
<?xml version="1.0" encoding="utf-8"?>
<resources><string name="home">$HOME_URL</string><integer name="period_min">$PERIOD</integer><bool name="inspect">$DEBUG</bool></resources>
X
"$BT/aapt2" compile --dir "$OUT/res" -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$JAR" --manifest "$OUT/AndroidManifest.xml" --java "$OUT/gen" \
  --min-sdk-version $MIN --target-sdk-version 34 --version-code "$VC" --version-name "$VN" "$OUT/res.zip"
find src "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$JAR" -classpath "$JAR" -d "$OUT/classes" @"$OUT/sources.txt"
find "$OUT/classes" -name '*.class' > "$OUT/classes.txt"
"$BT/d8" --release --min-api $MIN --lib "$JAR" --output "$OUT/dex" @"$OUT/classes.txt"
( cd "$OUT/dex" && zip -q -j ../base.apk classes.dex )
"$BT/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"
ls -l "$OUT/aligned.apk"
