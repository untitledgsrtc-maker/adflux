package in.untitledad.app.track;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/** Builds the ingest-gps v2 request body. Pure: no Android classes. */
public final class BatchBuilder {
    public static final int MAX = 500;   // server limit per request
    private BatchBuilder() {}

    public static String iso(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(ms));
    }

    public static String toJson(String token, int collectorVer, List<TrackPoint> pts, JSONObject healthOrNull) {
        if (pts.size() > MAX) throw new IllegalArgumentException("too many points: " + pts.size());
        try {
            JSONArray arr = new JSONArray();
            for (TrackPoint p : pts) {
                JSONObject o = new JSONObject();
                o.put("id", p.id);
                o.put("t", iso(p.tMs));
                o.put("lat", p.lat);
                o.put("lng", p.lng);
                if (p.acc != null) o.put("acc", (double) p.acc);
                if (p.speed != null) o.put("speed", (double) p.speed);
                if (p.bearing != null) o.put("bearing", (double) p.bearing);
                if (p.provider != null) o.put("provider", p.provider);
                if (p.motion != null) o.put("motion", p.motion);
                if (p.mock != null) o.put("mock", p.mock.booleanValue());
                if (p.batt != null) o.put("batt", p.batt.intValue());
                arr.put(o);
            }
            JSONObject body = new JSONObject();
            body.put("token", token);
            body.put("v", 2);
            body.put("ver", collectorVer);
            body.put("points", arr);
            if (healthOrNull != null) body.put("health", healthOrNull);
            return body.toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
