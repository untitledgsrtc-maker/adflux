package in.untitledad.app.track;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import in.untitledad.app.LocationTrackingService;

/** Drains the point queue to the server. One upload at a time; a failed upload is retried by WorkManager. */
public final class Uploader {
    private static final String TAG = "UntitledUploader";
    public static final String PREF_FILE = "untitled_tracking";
    public static final int COLLECTOR_VER = 3;   // 2: internet-off recorded on the phone; 3: Location-off too
    private static final long KEEP_MS = 14L * 24 * 3600 * 1000;      // server rejects older points
    private static final long HEALTH_EVERY_MS = 6L * 3600 * 1000;
    /** All queue writes and uploads run here, off the main thread, one at a time. */
    public static final ExecutorService EXEC = Executors.newSingleThreadExecutor();
    private Uploader() {}

    public static void maybeUpload(final Context ctx) {
        final Context app = ctx.getApplicationContext();
        EXEC.execute(new Runnable() { @Override public void run() { runBlocking(app, false); } });
    }

    public static void uploadNow(final Context ctx) {
        final Context app = ctx.getApplicationContext();
        EXEC.execute(new Runnable() { @Override public void run() { runBlocking(app, true); } });
    }

    /** @return false when something is still queued because the server could not be reached. */
    public static synchronized boolean runBlocking(Context ctx, boolean force) {
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREF_FILE, Context.MODE_PRIVATE);
            String url = prefs.getString("ingest_url", null);
            String token = prefs.getString("ingest_token", null);
            if (url == null || token == null) return true;       // not signed in yet: keep queueing

            PointStore store = PointStore.get(ctx);
            long now = System.currentTimeMillis();
            store.pruneOlderThan(now - KEEP_MS);

            boolean healthDue = prefs.getBoolean("health_due", false)
                    || now - prefs.getLong("last_health_ms", 0L) >= HEALTH_EVERY_MS;
            int pending = store.pendingCount();
            if (!UploadDecision.shouldUpload(pending, prefs.getLong("last_upload_ms", 0L), now, force) && !healthDue) {
                return true;
            }

            while (true) {
                List<TrackPoint> pts = store.oldestUnsent(BatchBuilder.MAX);
                if (pts.isEmpty() && !healthDue) break;
                JSONObject health = healthDue ? HealthReporter.build(ctx) : null;
                // internet-off periods ride with the report; removed from the phone only once the server has them
                String gaps = healthDue ? prefs.getString("net_gaps", null) : null;
                int gapsSent = NetGap.count(gaps);
                if (gapsSent > 0) health.put("net_gaps", new org.json.JSONArray(gaps));
                String gpsGaps = healthDue ? prefs.getString("gps_gaps", null) : null;
                int gpsGapsSent = NetGap.count(gpsGaps);
                if (gpsGapsSent > 0) health.put("gps_gaps", new org.json.JSONArray(gpsGaps));
                HttpPost.Response resp = HttpPost.json(url, BatchBuilder.toJson(token, COLLECTOR_VER, pts, health));
                UploadDecision.Result r = UploadDecision.parse(resp.body);
                if (!r.ok) {
                    Log.w(TAG, "upload not ok (http " + resp.code + "), " + pts.size() + " points stay queued");
                    Jobs.retryUploadSoon(ctx);
                    return false;
                }
                // ok = the server has ruled on every point in the batch (stored, duplicate or refused)
                List<String> ids = new ArrayList<>();
                for (TrackPoint p : pts) ids.add(p.id);
                store.markSent(ids);
                SharedPreferences.Editor ed = prefs.edit().putLong("last_upload_ms", System.currentTimeMillis());
                if (healthDue) { ed.putLong("last_health_ms", System.currentTimeMillis()).putBoolean("health_due", false); healthDue = false; }
                if (gapsSent > 0) ed.putString("net_gaps", NetGap.dropFirst(prefs.getString("net_gaps", null), gapsSent));
                if (gpsGapsSent > 0) ed.putString("gps_gaps", NetGap.dropFirst(prefs.getString("gps_gaps", null), gpsGapsSent));
                ed.apply();
                if (r.stop) {
                    // checked out for the day: stop collecting (works with the app fully closed)
                    prefs.edit().putBoolean("tracking_on", false).apply();
                    ctx.stopService(new Intent(ctx, LocationTrackingService.class));
                    ActivityTransitions.unregister(ctx);
                }
                if (pts.size() < BatchBuilder.MAX) break;
            }
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "upload failed: " + t.getMessage());
            return false;
        }
    }
}
