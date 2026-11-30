package in.untitledad.app.track;

import static org.junit.Assert.*;
import org.json.JSONObject;
import org.junit.Test;
import java.util.HashMap;
import java.util.Map;

public class HealthJsonTest {
    @Test public void location_perm_three_states() {
        assertEquals("always", HealthJson.locationPerm(true, true));
        assertEquals("while_using", HealthJson.locationPerm(true, false));
        assertEquals("denied", HealthJson.locationPerm(false, false));
        assertEquals("denied", HealthJson.locationPerm(false, true));
    }

    @Test public void all_keys_present_for_full_input() throws Exception {
        Map<String, Object> v = new HashMap<>();
        for (String k : HealthJson.KEYS) v.put(k, "x");
        v.put("battery_unrestricted", true); v.put("queue_len", 4);
        v.put("last_point_at", 1764568740000L);
        JSONObject o = HealthJson.build(v);
        for (String k : HealthJson.KEYS) assertTrue("missing " + k, o.has(k));
        assertEquals(18, HealthJson.KEYS.length);
        assertTrue(o.getBoolean("battery_unrestricted"));
        assertEquals(4, o.getInt("queue_len"));
    }

    @Test public void timestamps_are_iso_or_absent() throws Exception {
        Map<String, Object> v = new HashMap<>();
        v.put("device_id", "d1"); v.put("last_point_at", 1764568740000L); v.put("last_upload_at", null);
        JSONObject o = HealthJson.build(v);
        assertEquals("2025-12-01T05:59:00.000Z", o.getString("last_point_at"));
        assertFalse(o.has("last_upload_at"));
    }

    @Test public void unknown_values_are_dropped() throws Exception {
        Map<String, Object> v = new HashMap<>();
        v.put("device_id", "d1"); v.put("not_a_key", "zzz");
        JSONObject o = HealthJson.build(v);
        assertFalse(o.has("not_a_key"));
        assertEquals("d1", o.getString("device_id"));
    }
}
