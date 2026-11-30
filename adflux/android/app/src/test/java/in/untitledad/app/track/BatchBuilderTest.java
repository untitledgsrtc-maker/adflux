package in.untitledad.app.track;

import static org.junit.Assert.*;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import java.util.ArrayList;
import java.util.List;

public class BatchBuilderTest {
    private static TrackPoint pt(String id) {
        TrackPoint p = new TrackPoint();
        p.id = id; p.tMs = 1764568740000L; p.lat = 22.3; p.lng = 73.16;
        p.acc = 7.5f; p.speed = 8.2f; p.bearing = 90f;
        p.provider = "gps"; p.motion = "vehicle"; p.mock = false; p.batt = 81;
        return p;
    }

    @Test public void iso_is_utc_millis() {
        assertEquals("2025-12-01T05:59:00.000Z", BatchBuilder.iso(1764568740000L));
    }

    @Test public void json_has_v2_and_fields() throws Exception {
        List<TrackPoint> l = new ArrayList<>(); l.add(pt("a"));
        JSONObject o = new JSONObject(BatchBuilder.toJson("tok", 1, l, null));
        assertEquals("tok", o.getString("token"));
        assertEquals(2, o.getInt("v"));
        assertEquals(1, o.getInt("ver"));
        JSONObject p = o.getJSONArray("points").getJSONObject(0);
        for (String k : new String[]{"id","t","lat","lng","acc","speed","bearing","provider","motion","mock","batt"}) {
            assertTrue("missing " + k, p.has(k));
        }
        assertEquals("2025-12-01T05:59:00.000Z", p.getString("t"));
        assertEquals("vehicle", p.getString("motion"));
        assertFalse(p.getBoolean("mock"));
    }

    @Test public void nulls_are_omitted() throws Exception {
        TrackPoint p = pt("a"); p.speed = null; p.motion = null; p.mock = null; p.batt = null;
        List<TrackPoint> l = new ArrayList<>(); l.add(p);
        JSONObject j = new JSONObject(BatchBuilder.toJson("tok", 1, l, null)).getJSONArray("points").getJSONObject(0);
        assertFalse(j.has("speed")); assertFalse(j.has("motion")); assertFalse(j.has("mock")); assertFalse(j.has("batt"));
        assertTrue(j.has("acc"));
    }

    @Test(expected = IllegalArgumentException.class)
    public void caps_at_500() {
        List<TrackPoint> l = new ArrayList<>();
        for (int i = 0; i < 501; i++) l.add(pt("p" + i));
        BatchBuilder.toJson("tok", 1, l, null);
    }

    @Test public void health_attached_only_when_given() throws Exception {
        List<TrackPoint> l = new ArrayList<>();
        assertFalse(new JSONObject(BatchBuilder.toJson("tok", 1, l, null)).has("health"));
        JSONObject h = new JSONObject(); h.put("device_id", "d1");
        JSONObject o = new JSONObject(BatchBuilder.toJson("tok", 1, l, h));
        assertEquals("d1", o.getJSONObject("health").getString("device_id"));
        assertEquals(0, o.getJSONArray("points").length());
    }
}
