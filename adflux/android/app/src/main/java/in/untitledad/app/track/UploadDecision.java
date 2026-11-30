package in.untitledad.app.track;

import org.json.JSONObject;

/** When to upload, and how to read the server's reply. Pure. */
public final class UploadDecision {
    private UploadDecision() {}

    public static boolean shouldUpload(int pending, long lastUploadMs, long nowMs, boolean force) {
        if (pending <= 0) return false;
        return force || pending >= 20 || nowMs - lastUploadMs >= 120000L;
    }

    public static final class Result {
        public boolean ok, stop;
        public int accepted, dup, rejected;
    }

    public static Result parse(String body) {
        Result r = new Result();
        if (body == null) return r;
        try {
            JSONObject o = new JSONObject(body);
            r.ok = o.optBoolean("ok", false);
            r.stop = o.optBoolean("stop", false);
            r.accepted = o.optInt("accepted", 0);
            r.dup = o.optInt("dup", 0);
            r.rejected = o.optInt("rejected", 0);
        } catch (Exception ignored) {
            // not JSON (gateway error page etc.) = not ok, keep the points queued
        }
        return r;
    }
}
