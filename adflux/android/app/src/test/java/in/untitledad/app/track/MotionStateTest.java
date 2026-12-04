package in.untitledad.app.track;

import static org.junit.Assert.*;
import org.junit.Test;

public class MotionStateTest {
    // com.google.android.gms.location.DetectedActivity constants
    private static final int IN_VEHICLE = 0, ON_BICYCLE = 1, ON_FOOT = 2, STILL = 3, UNKNOWN = 4, TILTING = 5, WALKING = 7, RUNNING = 8;

    @Test public void maps_every_type() {
        assertEquals("vehicle", MotionState.fromActivityType(IN_VEHICLE));
        assertEquals("bicycle", MotionState.fromActivityType(ON_BICYCLE));
        assertEquals("walking", MotionState.fromActivityType(ON_FOOT));
        assertEquals("walking", MotionState.fromActivityType(WALKING));
        assertEquals("walking", MotionState.fromActivityType(RUNNING));
        assertEquals("still", MotionState.fromActivityType(STILL));
        assertEquals("unknown", MotionState.fromActivityType(UNKNOWN));
        assertEquals("unknown", MotionState.fromActivityType(TILTING));
        assertEquals("unknown", MotionState.fromActivityType(99));
    }

    @Test public void interval_by_motion() {
        assertEquals(15000L, MotionState.intervalMs("vehicle", null));
        assertEquals(15000L, MotionState.intervalMs("bicycle", 0f));
        assertEquals(30000L, MotionState.intervalMs("walking", 1.2f));
        assertEquals(300000L, MotionState.intervalMs("still", 0f));
    }

    @Test public void interval_fast_speed_overrides_still_label() {
        assertEquals(15000L, MotionState.intervalMs("still", 5f));
        assertEquals(15000L, MotionState.intervalMs("unknown", 2.2f));
    }

    @Test public void interval_unknown_is_30s() {
        assertEquals(30000L, MotionState.intervalMs("unknown", null));
        assertEquals(30000L, MotionState.intervalMs(null, null));
    }

    @Test public void sampling_speed_from_distance_when_phone_gives_none() {
        // 1 km in 150 s with no speed (Vivo in a car): 6.7 m/s -> fast sampling even if labelled still
        Float v = MotionState.samplingSpeed(null, 1000f, 150000L, true);
        assertEquals(6.67f, v, 0.01f);
        assertEquals(15000L, MotionState.intervalMs("still", v));
        // town driving 80 m in 15 s keeps it fast
        assertEquals(15000L, MotionState.intervalMs("still", MotionState.samplingSpeed(null, 80f, 15000L, true)));
    }

    @Test public void sampling_speed_ignores_indoor_jumps_and_bad_fixes() {
        assertNull(MotionState.samplingSpeed(null, 300f, 150000L, false));          // a fix worse than 50 m
        assertEquals(300000L, MotionState.intervalMs("still", MotionState.samplingSpeed(null, 250f, 300000L, true)));  // 250 m in 5 min
        assertNull(MotionState.samplingSpeed(null, 30f, 15000L, true));            // wobble
        assertEquals(3f, MotionState.samplingSpeed(3f, 0f, 0L, false), 0f);       // phone speed wins
    }
}
