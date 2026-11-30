package in.untitledad.app.calls;

import static org.junit.Assert.*;
import org.junit.Test;
import java.util.ArrayList;
import java.util.List;

public class RecordingMatcherTest {
    private static final long START = 1764568740000L;   // call start
    private static final long DUR = 95;                  // seconds
    private static final long END = START + DUR * 1000;

    private static RecordingMatcher.Candidate f(String name, long modified) {
        RecordingMatcher.Candidate c = new RecordingMatcher.Candidate();
        c.name = name; c.modifiedMs = modified; c.uri = "content://x/" + name; c.sizeBytes = 1000;
        return c;
    }

    @Test public void picks_by_time() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("rec_001.m4a", END + 3000));
        assertEquals("rec_001.m4a", RecordingMatcher.pick(l, START, DUR, "9876543210").name);
    }

    @Test public void picks_by_number_in_name() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("Call recording +919876543210_251201.mp3", END + 5 * 60000));
        assertEquals("Call recording +919876543210_251201.mp3", RecordingMatcher.pick(l, START, DUR, "9876543210").name);
    }

    @Test public void nearest_wins() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("a.m4a", END + 90000)); l.add(f("b.m4a", END + 2000)); l.add(f("c.m4a", END + 60000));
        assertEquals("b.m4a", RecordingMatcher.pick(l, START, DUR, "9876543210").name);
    }

    @Test public void none_when_too_far() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("a.m4a", END + 121000));
        l.add(f("other 9000000001.m4a", END + 5000 + 20 * 60000));
        assertNull(RecordingMatcher.pick(l, START, DUR, "9876543210"));
        assertNull(RecordingMatcher.pick(new ArrayList<RecordingMatcher.Candidate>(), START, DUR, "9876543210"));
    }

    @Test public void ignores_file_before_call_started() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("earlier 9876543210.m4a", START - 1000));
        assertNull(RecordingMatcher.pick(l, START, DUR, "9876543210"));
    }

    @Test public void short_or_empty_number_does_not_match_by_name() {
        List<RecordingMatcher.Candidate> l = new ArrayList<>();
        l.add(f("recording.m4a", END + 5 * 60000));
        assertNull(RecordingMatcher.pick(l, START, DUR, ""));
    }
}
