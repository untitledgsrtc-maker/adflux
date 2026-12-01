package in.untitledad.app.track;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Map;

/** The phone's own settings report, in the exact shape record_device_health reads. Pure. */
public final class HealthJson {
    public static final String[] KEYS = {
        "device_id", "app_version_code", "collector_ver", "brand", "model", "android_ver",
        "location_perm", "battery_unrestricted", "gps_on", "call_log_perm", "audio_read_perm",
        "notif_perm", "exact_alarm_perm", "last_point_at", "last_upload_at", "queue_len",
        "last_call_upload_at", "recorder_files_found", "diag"
    };
    private HealthJson() {}

    public static String locationPerm(boolean fine, boolean background) {
        if (!fine) return "denied";
        return background ? "always" : "while_using";
    }

    public static JSONObject build(Map<String, Object> values) {
        JSONObject o = new JSONObject();
        try {
            for (String k : KEYS) {
                Object v = values.get(k);
                if (v == null) continue;
                if (k.endsWith("_at") && v instanceof Long) o.put(k, BatchBuilder.iso((Long) v));
                else o.put(k, v);
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return o;
    }
}
