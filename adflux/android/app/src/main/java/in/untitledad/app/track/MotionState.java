package in.untitledad.app.track;

import android.content.Context;

/** What the phone thinks the person is doing, and how often to sample for it. */
public final class MotionState {
    private static final String PREF_FILE = "untitled_tracking";
    private static final String KEY = "motion_now";
    private MotionState() {}

    /** Maps com.google.android.gms.location.DetectedActivity type numbers. */
    public static String fromActivityType(int t) {
        switch (t) {
            case 0: return "vehicle";    // IN_VEHICLE
            case 1: return "bicycle";    // ON_BICYCLE
            case 2: case 7: case 8: return "walking";   // ON_FOOT, WALKING, RUNNING
            case 3: return "still";      // STILL
            default: return "unknown";
        }
    }

    /** Sampling gap. A fast fix overrides a stale "still" label so a ride is never under-sampled. */
    public static long intervalMs(String motion, Float speedMps) {
        if ("vehicle".equals(motion) || "bicycle".equals(motion)) return 15000L;
        if (speedMps != null && speedMps >= 2.2f) return 15000L;
        if ("still".equals(motion)) return 300000L;
        return 30000L;   // walking or unknown
    }

    /**
     * Phase 771: some phones (Vivo) send fixes with no speed and keep the motion label "still"
     * at 37 km/h, so sampling stayed at 5 min while driving. Speed for SAMPLING ONLY (never stored,
     * never paid): the phone's own speed, or else distance / time between two accurate fixes
     * (both <= 50 m, moved >= 50 m). Indoor jumps of 200-300 m over minutes stay slow.
     */
    public static Float samplingSpeed(Float phoneSpeedMps, float movedM, long dtMs, boolean bothAccurate) {
        if (phoneSpeedMps != null) return phoneSpeedMps;
        if (!bothAccurate || dtMs <= 0 || movedM < 50f) return null;
        return movedM / (dtMs / 1000f);
    }

    public static String current(Context ctx) {
        return ctx.getSharedPreferences(PREF_FILE, Context.MODE_PRIVATE).getString(KEY, "unknown");
    }

    public static void save(Context ctx, String motion) {
        ctx.getSharedPreferences(PREF_FILE, Context.MODE_PRIVATE).edit().putString(KEY, motion).apply();
    }
}
