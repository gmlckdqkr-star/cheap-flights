#!/usr/bin/env bash
# 시험용 사본을 이 컴퓨터에서 열어 두고 가상 폰 시험을 돌린다. $1 = test 또는 live
set -uo pipefail
if [ "$1" = test ]; then
  rm -rf /tmp/site; mkdir -p /tmp/site/cheap-flights; git archive HEAD | tar -x -C /tmp/site/cheap-flights
  python3 -m http.server 8080 --directory /tmp/site >/dev/null 2>&1 &
  adb reverse tcp:8080 tcp:8080
  adb install -r test1.apk || exit 1
else
  adb install -r live.apk || exit 1
fi
node android/test/emu.mjs "$1"
