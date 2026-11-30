package in.untitledad.app.calls;

import java.util.List;

/** Picks the phone-recorder file that belongs to a call. Pure. */
public final class RecordingMatcher {
    private RecordingMatcher() {}

    public static class Candidate {
        public String name;
        public String uri;
        public long modifiedMs;   // recorders finish writing the file when the call ends
        public long sizeBytes;
    }

    public static Candidate pick(List<Candidate> files, long callStartMs, long durationS, String numberLast10) {
        long end = callStartMs + durationS * 1000L;
        boolean numberUsable = numberLast10 != null && numberLast10.length() >= 10;
        Candidate best = null;
        long bestGap = Long.MAX_VALUE;
        for (Candidate c : files) {
            if (c.modifiedMs < callStartMs) continue;              // written before this call began
            long gap = Math.abs(c.modifiedMs - end);
            boolean byTime = c.modifiedMs >= end - 5000L && c.modifiedMs <= end + 120000L;
            boolean byName = numberUsable && c.name != null && c.name.contains(numberLast10)
                    && gap <= 10L * 60000L;
            if ((byTime || byName) && gap < bestGap) { best = c; bestGap = gap; }
        }
        return best;
    }
}
