package in.untitledad.app.calls;

import java.util.List;

/** Where the call upload is up to. Pure. */
public final class CallCursor {
    private CallCursor() {}

    public static long firstRunSinceMs(long nowMs) { return nowMs - 7L * 24 * 3600 * 1000; }

    /** New cursor = the latest call time uploaded; never moves backwards. */
    public static long next(long lastDateMs, List<CallRow> uploaded) {
        long max = lastDateMs;
        for (CallRow r : uploaded) if (r.dateMs > max) max = r.dateMs;
        return max;
    }

    /** A page that fails this many times in a row is skipped so one bad row cannot block later calls. */
    public static boolean shouldSkip(int failCount) { return failCount >= 5; }
}
