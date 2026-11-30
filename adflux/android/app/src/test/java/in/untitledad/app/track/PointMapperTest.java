package in.untitledad.app.track;

import static org.junit.Assert.*;
import org.junit.Test;

public class PointMapperTest {
    @Test public void provider_mapping() {
        assertEquals("gps", PointMapper.provider("gps"));
        assertEquals("fused", PointMapper.provider("fused"));
        assertEquals("network", PointMapper.provider("network"));
        assertEquals("fused", PointMapper.provider("passive"));
        assertEquals("fused", PointMapper.provider(null));
    }

    @Test public void full_point() {
        TrackPoint p = PointMapper.build("id1", 1000L, 22.3, 73.1, true, 6f, true, 9f, true, 180f, "gps", "vehicle", true, 55);
        assertEquals("id1", p.id); assertEquals(1000L, p.tMs);
        assertEquals(22.3, p.lat, 0); assertEquals(73.1, p.lng, 0);
        assertEquals(6f, p.acc, 0); assertEquals(9f, p.speed, 0); assertEquals(180f, p.bearing, 0);
        assertEquals("gps", p.provider); assertEquals("vehicle", p.motion);
        assertEquals(Boolean.TRUE, p.mock); assertEquals(Integer.valueOf(55), p.batt);
    }

    @Test public void missing_parts_are_null() {
        TrackPoint p = PointMapper.build("id1", 1000L, 22.3, 73.1, false, 0f, false, 0f, false, 0f, "fused", "unknown", false, -1);
        assertNull(p.acc); assertNull(p.speed); assertNull(p.bearing); assertNull(p.batt);
        assertEquals(Boolean.FALSE, p.mock);
    }
}
