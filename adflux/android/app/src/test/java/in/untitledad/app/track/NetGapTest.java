package in.untitledad.app.track;

import static org.junit.Assert.*;
import org.junit.Test;

public class NetGapTest {
    @Test public void two_minutes_or_more_is_a_gap() {
        assertNull(NetGap.close(1000L, 1000L + 119999L));
        assertArrayEquals(new long[]{1000L, 121000L}, NetGap.close(1000L, 121000L));
    }
    @Test public void no_open_outage_is_no_gap() { assertNull(NetGap.close(0L, 999999L)); }
    @Test public void end_before_start_is_no_gap() { assertNull(NetGap.close(5000L, 4000L)); }

    @Test public void add_appends_and_take_reads_back() {
        String s = NetGap.add(NetGap.add(null, new long[]{1L, 2L}), new long[]{3L, 4L});
        assertEquals("[[1,2],[3,4]]", s);
        assertEquals(2, NetGap.count(s));
    }
    @Test public void list_is_capped_keeping_the_newest() {
        String s = null;
        for (int i = 0; i < NetGap.MAX + 5; i++) s = NetGap.add(s, new long[]{i, i + 1});
        assertEquals(NetGap.MAX, NetGap.count(s));
        assertTrue(s.startsWith("[[5,6]"));
    }
    @Test public void drop_removes_only_what_was_sent() {
        String s = NetGap.add(NetGap.add(NetGap.add(null, new long[]{1L, 2L}), new long[]{3L, 4L}), new long[]{5L, 6L});
        assertEquals("[[5,6]]", NetGap.dropFirst(s, 2));
        assertEquals("[]", NetGap.dropFirst(s, 9));
    }
    @Test public void junk_is_treated_as_empty() {
        assertEquals(0, NetGap.count("not json"));
        assertEquals("[[1,2]]", NetGap.add("not json", new long[]{1L, 2L}));
    }
}
