package in.untitledad.app.track;

import static org.junit.Assert.*;
import org.junit.Test;

public class UploadDecisionTest {
    @Test public void twenty_pending_uploads() { assertTrue(UploadDecision.shouldUpload(20, 1000L, 2000L, false)); }
    @Test public void few_pending_waits_two_minutes() {
        assertFalse(UploadDecision.shouldUpload(3, 0L, 119999L, false));
        assertTrue(UploadDecision.shouldUpload(3, 0L, 120000L, false));
    }
    @Test public void force_uploads_even_one() { assertTrue(UploadDecision.shouldUpload(1, 1000L, 1001L, true)); }
    @Test public void nothing_pending_never_uploads() {
        assertFalse(UploadDecision.shouldUpload(0, 0L, 999999999L, false));
        assertFalse(UploadDecision.shouldUpload(0, 0L, 999999999L, true));
    }
    @Test public void parse_ok_with_stop() {
        UploadDecision.Result r = UploadDecision.parse("{\"ok\":true,\"accepted\":3,\"dup\":1,\"rejected\":2,\"stop\":true,\"reason\":\"checked-out\"}");
        assertTrue(r.ok); assertTrue(r.stop);
        assertEquals(3, r.accepted); assertEquals(1, r.dup); assertEquals(2, r.rejected);
    }
    @Test public void parse_ok_without_stop() {
        UploadDecision.Result r = UploadDecision.parse("{\"ok\":true,\"accepted\":0,\"dup\":0,\"rejected\":0}");
        assertTrue(r.ok); assertFalse(r.stop);
    }
    @Test public void parse_error_body_is_not_ok() { assertFalse(UploadDecision.parse("{\"ok\":false,\"error\":\"unknown device\"}").ok); }
    @Test public void parse_null_or_junk_is_not_ok() {
        assertFalse(UploadDecision.parse(null).ok);
        assertFalse(UploadDecision.parse("<html>502</html>").ok);
    }
}
