package in.untitledad.app.track;

/** Turns the raw parts of an Android Location into a TrackPoint. Pure. */
public final class PointMapper {
    private PointMapper() {}

    public static String provider(String androidProvider) {
        if ("gps".equals(androidProvider)) return "gps";
        if ("network".equals(androidProvider)) return "network";
        return "fused";
    }

    public static TrackPoint build(String id, long tMs, double lat, double lng,
                                   boolean hasAcc, float acc, boolean hasSpeed, float speed,
                                   boolean hasBearing, float bearing,
                                   String provider, String motion, boolean mock, int battPct) {
        TrackPoint p = new TrackPoint();
        p.id = id; p.tMs = tMs; p.lat = lat; p.lng = lng;
        p.acc = hasAcc ? acc : null;
        p.speed = hasSpeed ? speed : null;
        p.bearing = hasBearing ? bearing : null;
        p.provider = provider; p.motion = motion; p.mock = mock;
        p.batt = battPct < 0 ? null : battPct;
        return p;
    }
}
