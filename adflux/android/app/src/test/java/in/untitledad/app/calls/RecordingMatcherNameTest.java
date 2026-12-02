package in.untitledad.app.calls;

import static org.junit.Assert.*;
import org.junit.Test;
import java.util.*;

public class RecordingMatcherNameTest {
    private static final TimeZone IST = TimeZone.getTimeZone("Asia/Kolkata");
    private static long ist(int h, int m, int s) {
        Calendar c = Calendar.getInstance(IST); c.clear(); c.set(2026, 11, 2, h, m, s); return c.getTimeInMillis();
    }
    private static RecordingMatcher.Candidate f(String name, long modified) {
        RecordingMatcher.Candidate c = new RecordingMatcher.Candidate();
        c.name = name; c.modifiedMs = modified; c.uri = "content://x/" + name; c.sizeBytes = 1000;
        return c;
    }

    @Test public void reads_start_time_from_common_names() {
        assertEquals(ist(15, 15, 4), RecordingMatcher.nameTimeMs("2026-12-02_15.15.04.118.aac", IST));
        assertEquals(ist(15, 15, 4), RecordingMatcher.nameTimeMs("Call@9876543210_20261202151504.m4a", IST));
        assertEquals(ist(15, 15, 4), RecordingMatcher.nameTimeMs("20261202_151504.mp3", IST));
        assertEquals(-1, RecordingMatcher.nameTimeMs("rec_001.m4a", IST));
    }

    // Rima, 2 Dec 2026: calls at 15:13:08 (25 s) and 15:15:01 (34 s); one file 15.15.04, saved 15:15:44.
    // Before Phase 763 both calls were given that one file.
    @Test public void one_file_goes_to_the_right_call_only() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("2026-12-02_15.15.04.118.aac", ist(15, 15, 44)));
        assertNull(RecordingMatcher.pick(l, ist(15, 13, 8), 25, null, new HashSet<>(), IST));
        assertEquals("2026-12-02_15.15.04.118.aac", RecordingMatcher.pick(l, ist(15, 15, 1), 34, null, new HashSet<>(), IST).name);
    }

    @Test public void a_used_file_is_never_given_again() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("2026-12-02_14.18.12.280.aac", ist(14, 18, 38)));
        Set<String> used = new HashSet<>(Collections.singleton("2026-12-02_14.18.12.280.aac"));
        assertNull(RecordingMatcher.pick(l, ist(14, 17, 45), 41, null, used, IST));
    }

    // recording started after ~27 s of ringing (Rima 14:17:45 call, file 14.18.12)
    @Test public void ringing_before_the_recording_starts_is_allowed() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("2026-12-02_14.18.12.280.aac", ist(14, 18, 38)));
        assertNotNull(RecordingMatcher.pick(l, ist(14, 17, 45), 41, null, new HashSet<>(), IST));
    }

    @Test public void a_file_started_before_the_call_is_not_taken() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("2026-12-02_10.49.56.280.aac", ist(10, 50, 14)));
        assertNull(RecordingMatcher.pick(l, ist(10, 50, 52), 51, null, new HashSet<>(), IST));
    }
}
