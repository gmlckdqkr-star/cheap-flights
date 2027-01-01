#!/usr/bin/env bash
# 시험용 사본을 이 컴퓨터에서 열어 두고 가상 폰 시험을 돌린다. $1 = test(기능) · wait(저절로 오는 알림) · live(진짜 주소)
set -uo pipefail
if [ "$1" != live ]; then
  rm -rf /tmp/site; mkdir -p /tmp/site/cheap-flights; git archive HEAD | tar -x -C /tmp/site/cheap-flights
  python3 -m http.server 8080 --directory /tmp/site >/dev/null 2>&1 &
  adb reverse tcp:8080 tcp:8080
  adb install -r test1.apk || exit 1
else
  adb install -r live.apk || exit 1
fi
node android/test/emu.mjs "$1"; R=$?
# 화면 그림을 작게 줄여 기록에도 남긴다(내려받기가 막힌 곳에서도 볼 수 있게)
for f in $(ls emu_out/*.png 2>/dev/null); do echo "IMG $(basename "$f") $(python3 -c "
import sys,io,base64
from PIL import Image
i=Image.open(sys.argv[1]).convert('RGB'); i.thumbnail((420,900)); b=io.BytesIO(); i.save(b,'JPEG',quality=62); print(base64.b64encode(b.getvalue()).decode())" "$f")"; done
exit $R
