package in.untitledad.app.calls;

import org.json.JSONException;
import org.json.JSONObject;

/** One row of the phone's own call list. */
public class CallRow {
    public long id;          // CallLog.Calls._ID (restarts on a new or reset phone)
    public String number;
    public int androidType;  // CallLog.Calls.TYPE
    public long dateMs;
    public long durationS;

    public String type() {
        switch (androidType) {
            case 1: return "incoming";
            case 2: return "outgoing";
            case 3: return "missed";
            case 4: return "voicemail";
            case 5: return "rejected";
            case 6: return "blocked";
            default: return "unknown";
        }
    }

    /** Unique per call even after the phone's ids restart: id plus the call time. */
    public String deviceCallId() { return id + "-" + dateMs; }

    public JSONObject toJson() throws JSONException {
        JSONObject o = new JSONObject();
        o.put("number", number == null ? "" : number);
        o.put("type", type());
        o.put("date_ms", dateMs);
        o.put("duration_s", durationS);
        o.put("device_call_id", deviceCallId());
        return o;
    }
}
