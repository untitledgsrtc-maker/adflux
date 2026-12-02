package in.untitledad.app.calls;

import java.util.Calendar;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Picks the phone-recorder file that belongs to a call. Pure. */
public final class RecordingMatcher {
    private RecordingMatcher() {}

    public static class Candidate {
        public String name;
        public String uri;
        public long modifiedMs;   // recorders finish writing the file when the call ends
        public long sizeBytes;
    }

    // Phase 763: many recorders put the START time in the file name, e.g. "2026-12-02_15.15.04.118.aac"
    // (AI+), "Call@9876543210_20261202151504", "20261202_151504". The file's saved time is less exact.
    private static final Pattern NAME_TIME = Pattern.compile(
            "(20\\d\\d)[-_.]?([01]\\d)[-_.]?([0-3]\\d)[ _T-]?([0-2]\\d)[.:_-]?([0-5]\\d)[.:_-]?([0-5]\\d)");

    /** Start time written in the file name, in the phone's time zone; -1 when the name has none. */
    public static long nameTimeMs(String name, TimeZone tz) {
        if (name == null) return -1;
        Matcher m = NAME_TIME.matcher(name);
        if (!m.find()) return -1;
        Calendar c = Calendar.getInstance(tz);
        c.clear();
        c.set(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)) - 1, Integer.parseInt(m.group(3)),
              Integer.parseInt(m.group(4)), Integer.parseInt(m.group(5)), Integer.parseInt(m.group(6)));
        return c.getTimeInMillis();
    }

    public static Candidate pick(List<Candidate> files, long callStartMs, long durationS, String numberLast10) {
        return pick(files, callStartMs, durationS, numberLast10, null, TimeZone.getDefault());
    }

    /**
     * @param used file names already given to another call; never handed out twice.
     */
    public static Candidate pick(List<Candidate> files, long callStartMs, long durationS, String numberLast10,
                                 Set<String> used, TimeZone tz) {
        long end = callStartMs + durationS * 1000L;
        boolean numberUsable = numberLast10 != null && numberLast10.length() >= 10;
        Candidate best = null;
        long bestGap = Long.MAX_VALUE;
        for (Candidate c : files) {
            if (used != null && c.name != null && used.contains(c.name)) continue;
            long named = nameTimeMs(c.name, tz);
            boolean ok;
            long gap;
            if (named > 0) {
                // the recording starts at dialling or at answer: from 15 s before the call's start
                // to 90 s after it (ringing), and never after the call has ended
                ok = named >= callStartMs - 15000L && named <= Math.min(callStartMs + 90000L, end + 5000L);
                gap = Math.abs(named - callStartMs);
            } else {
                if (c.modifiedMs < callStartMs) continue;              // written before this call began
                gap = Math.abs(c.modifiedMs - end);
                ok = c.modifiedMs >= end - 5000L && c.modifiedMs <= end + 120000L;
            }
            boolean byName = numberUsable && c.name != null && c.name.contains(numberLast10)
                    && Math.abs(c.modifiedMs - end) <= 10L * 60000L;
            if ((ok || byName) && gap < bestGap) { best = c; bestGap = gap; }
        }
        return best;
    }
}
