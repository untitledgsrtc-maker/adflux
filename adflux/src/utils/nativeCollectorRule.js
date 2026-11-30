// Pure rule, kept apart from Capacitor imports so it runs under `node --test`.
// The new Android app (collectorVer >= 1) collects location and the call list
// itself, with the app closed. The website must then NOT run its own tracker,
// call-list scan, duration heal or internet-off logger.
export function shouldRunWebTracker(info) {
  return !(info && typeof info === 'object' && Number(info.collectorVer) >= 1)
}
