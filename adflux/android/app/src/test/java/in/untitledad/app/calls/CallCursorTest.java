package in.untitledad.app.calls;

import static org.junit.Assert.*;
import org.junit.Test;
import java.util.ArrayList;
import java.util.List;

public class CallCursorTest {
    private static CallRow row(long id, int type, long date) {
        CallRow r = new CallRow(); r.id = id; r.number = "9000000001"; r.androidType = type; r.dateMs = date; r.durationS = 10;
        return r;
    }

    @Test public void type_mapping() {
        assertEquals("incoming", row(1, 1, 0).type());
        assertEquals("outgoing", row(1, 2, 0).type());
        assertEquals("missed", row(1, 3, 0).type());
        assertEquals("voicemail", row(1, 4, 0).type());
        assertEquals("rejected", row(1, 5, 0).type());
        assertEquals("blocked", row(1, 6, 0).type());
        assertEquals("unknown", row(1, 99, 0).type());
    }

    @Test public void device_call_id_has_date() { assertEquals("17-1764568740000", row(17, 2, 1764568740000L).deviceCallId()); }

    @Test public void first_run_is_7_days() {
        assertEquals(1764568740000L - 7L * 24 * 3600 * 1000, CallCursor.firstRunSinceMs(1764568740000L));
    }

    @Test public void next_is_max_date() {
        List<CallRow> l = new ArrayList<>();
        l.add(row(1, 2, 500L)); l.add(row(2, 2, 900L)); l.add(row(3, 2, 700L));
        assertEquals(900L, CallCursor.next(100L, l));
        assertEquals(100L, CallCursor.next(100L, new ArrayList<CallRow>()));
        assertEquals(1000L, CallCursor.next(1000L, l));
    }

    @Test public void skip_at_five() {
        assertFalse(CallCursor.shouldSkip(4));
        assertTrue(CallCursor.shouldSkip(5));
        assertTrue(CallCursor.shouldSkip(9));
    }

    @Test public void json_row_shape() throws Exception {
        org.json.JSONObject o = row(17, 2, 1764568740000L).toJson();
        assertEquals("9000000001", o.getString("number"));
        assertEquals("outgoing", o.getString("type"));
        assertEquals(1764568740000L, o.getLong("date_ms"));
        assertEquals(10, o.getInt("duration_s"));
        assertEquals("17-1764568740000", o.getString("device_call_id"));
    }

    @Test public void empty_number_is_sent_as_empty() throws Exception {
        CallRow r = row(1, 3, 5L); r.number = null;
        assertEquals("", r.toJson().getString("number"));
    }
}
