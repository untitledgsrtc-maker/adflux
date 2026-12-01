#!/usr/bin/env bash
# Phase 752 - end-to-end check of the app's background collector on an Android emulator.
# No login is possible here, so the app is pointed at the test endpoint (smoke-capture) and
# this script checks what the app actually SENT:
#   1. location points collected by the background service
#   2. a Location-off period (off 150 s) reported as gps_gaps
#   3. an internet-off period (off 150 s) reported as net_gaps
#   4. an incoming phone call reported in the call upload
#   5. the settings report with the recorder diagnostics
# Usage: e2e.sh <apk> <base-url of the test endpoint>
set -u
APK="$1"; BASE="$2"
PKG=in.untitledad.app
RUN="smoke-$(date +%s)-$RANDOM$RANDOM"
URL="$BASE/$RUN/ingest-gps"
say() { echo; echo "=== $* ==="; }

adb install -r "$APK"
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION ACCESS_BACKGROUND_LOCATION READ_CALL_LOG READ_PHONE_STATE ACTIVITY_RECOGNITION POST_NOTIFICATIONS READ_MEDIA_AUDIO; do
  adb shell pm grant $PKG android.permission.$p || true
done
adb shell settings put secure location_mode 3
adb logcat -c

say "first open (creates the app's folders)"
adb shell am start -W -n $PKG/.MainActivity; sleep 25
adb exec-out screencap -p > screen-open.png

say "point the app at the test endpoint"
adb root; sleep 4
adb shell am force-stop $PKG
cat > prefs.xml <<XML
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <string name="ingest_url">$URL</string>
    <string name="ingest_token">smoke-test</string>
    <boolean name="tracking_on" value="true" />
    <boolean name="health_due" value="true" />
</map>
XML
adb push prefs.xml /data/local/tmp/prefs.xml
APPUID=$(adb shell stat -c %u /data/data/$PKG | tr -d '\r')
adb shell "mkdir -p /data/data/$PKG/shared_prefs && cp /data/local/tmp/prefs.xml /data/data/$PKG/shared_prefs/untitled_tracking.xml && chown -R $APPUID:$APPUID /data/data/$PKG/shared_prefs && chmod 660 /data/data/$PKG/shared_prefs/untitled_tracking.xml && restorecon -R /data/data/$PKG/shared_prefs"
# Start the collector the way a phone restart does. A test broadcast is only allowed to start
# the location service while the app is on screen (a real restart has no such limit), and the
# emulator sometimes kills the app while it settles, so: open, send, confirm, repeat if needed.
SERVICE_UP=0
for try in 1 2 3 4; do
  adb shell am start -W -n $PKG/.MainActivity; sleep 12
  adb shell am broadcast -a android.intent.action.BOOT_COMPLETED -n $PKG/.track.BootReceiver; sleep 8
  if adb shell dumpsys activity services $PKG | grep -q LocationTrackingService; then SERVICE_UP=1; break; fi
  echo "location service not up yet (try $try)"
done
echo "SERVICE_UP=$SERVICE_UP"

say "1. drive a short route"
LAT=22.3000
# alt 30 m, 10 satellites, 20 knots (about 37 km/h): a moving phone is sampled every 15 s
for i in $(seq 1 36); do
  LAT=$(awk -v l="$LAT" 'BEGIN{printf "%.4f", l+0.0005}')
  adb emu geo fix 73.1800 "$LAT" 30 10 20 >/dev/null; sleep 5
done

say "2. Location off for 150 s"
adb shell settings put secure location_mode 0; sleep 150
adb shell settings put secure location_mode 3; sleep 20

say "3. internet off for 150 s"
adb shell svc wifi disable; adb shell svc data disable; sleep 150
adb shell svc wifi enable; adb shell svc data enable; sleep 45

say "4. an incoming call, answered for 12 s"
adb emu gsm call 9876543210; sleep 4
adb emu gsm accept 9876543210; sleep 12
adb emu gsm cancel 9876543210; sleep 30

say "5. let the uploads go out"
adb shell cmd jobscheduler run -f $PKG 999 >/dev/null 2>&1 || true
sleep 150
adb exec-out screencap -p > screen-end.png
adb logcat -d > logcat.txt
adb logcat -d -s UntitledLocSvc:* UntitledTracking:* UntitledJobs:* UntitledBoot:* UntitledCalls:* UntitledUploader:* UntitledMotion:* UntitledNetWatch:* UntitledGpsWatch:* UntitledRec:* | tail -80

say "what the app sent"
curl -s "$BASE/$RUN" > captures.json
SERVICE_UP=$SERVICE_UP python3 - <<'PY' | tee result.txt
import json
d = json.load(open('captures.json'))
rows = d.get('rows') or []
gps = [r['body'] for r in rows if r['kind'] == 'ingest-gps' and isinstance(r['body'], dict)]
calls = [r['body'] for r in rows if r['kind'] == 'ingest-calls' and isinstance(r['body'], dict)]
points = sum(len(b.get('points') or []) for b in gps)
lats = {p.get('lat') for b in gps for p in (b.get('points') or [])}
health = [b['health'] for b in gps if isinstance(b.get('health'), dict)]
gps_gaps = [g for h in health for g in (h.get('gps_gaps') or [])]
net_gaps = [g for h in health for g in (h.get('net_gaps') or [])]
call_rows = [c for b in calls for c in (b.get('calls') or [])]
secs = lambda g: round((g[1] - g[0]) / 1000)
import os
checks = [
  ('background location service started', os.environ.get('SERVICE_UP') == '1', 'service ' + ('running' if os.environ.get('SERVICE_UP') == '1' else 'NOT running')),
  ('uploads reached the test endpoint', len(rows) > 0, f'{len(rows)} uploads'),
  # the emulator's own location feed is slow and says "still", so the bar is low on purpose:
  # this proves the background service collects, queues and uploads; real phones send far more
  ('1. location points collected in the background', points >= 3 and len(lats) >= 2, f'{points} points at {len(lats)} places'),
  ('2. Location-off period reported', any(120 <= secs(g) <= 240 for g in gps_gaps), f'{[secs(g) for g in gps_gaps]} s'),
  ('3. internet-off period reported', any(120 <= secs(g) <= 300 for g in net_gaps), f'{[secs(g) for g in net_gaps]} s'),
  ('4. phone call reported', len(call_rows) >= 1, f'{[(c.get("type"), c.get("duration_s")) for c in call_rows]}'),
  ('5. settings report sent', len(health) >= 1, f'{len(health)} reports'),
  ('5. recorder diagnostics in the report', any(h.get('diag') for h in health), next((h.get('diag') for h in health if h.get('diag')), None)),
  ('5. report says collector 3', any(h.get('collector_ver') == 3 for h in health), f'{[h.get("collector_ver") for h in health][:3]}'),
]
bad = 0
for name, ok, detail in checks:
    print(('PASS  ' if ok else 'FAIL  ') + name + '  ->  ' + str(detail))
    bad += 0 if ok else 1
print('E2E ' + ('OK' if bad == 0 else f'FAILED ({bad})'))
PY
if grep -A3 "FATAL EXCEPTION" logcat.txt | grep -q "$PKG"; then echo "APP CRASHED"; grep -A25 "FATAL EXCEPTION" logcat.txt | head -60; exit 1; fi
grep -q "^E2E OK" result.txt
