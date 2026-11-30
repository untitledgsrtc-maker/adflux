package in.untitledad.app.calls;

import android.content.Context;
import android.content.SharedPreferences;
import android.telephony.TelephonyManager;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

import in.untitledad.app.track.HttpPost;
import in.untitledad.app.track.Uploader;

/** Uploads new rows of the phone's call list. Runs after every call, every 15 minutes, and after a restart. */
public class CallSyncWorker extends Worker {
    private static final String TAG = "UntitledCalls";
    private static final int PAGE = 200;

    public CallSyncWorker(@NonNull Context ctx, @NonNull WorkerParameters params) { super(ctx, params); }

    @NonNull @Override public Result doWork() {
        Context ctx = getApplicationContext();
        try {
            SharedPreferences p = ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE);
            String gpsUrl = p.getString("ingest_url", null);
            String token = p.getString("ingest_token", null);
            if (gpsUrl == null || token == null || !CallReader.hasPermission(ctx)) return Result.success();
            String url = gpsUrl.replace("/ingest-gps", "/ingest-calls");

            // During a call the phone has already written the row with 0 seconds; wait until it is final.
            try {
                TelephonyManager tm = (TelephonyManager) ctx.getSystemService(Context.TELEPHONY_SERVICE);
                if (tm != null && tm.getCallState() != TelephonyManager.CALL_STATE_IDLE) return Result.retry();
            } catch (Throwable ignored) { }

            long cursor = p.getLong("calls_cursor_ms", 0L);
            if (cursor == 0L) cursor = CallCursor.firstRunSinceMs(System.currentTimeMillis());

            while (true) {
                List<CallRow> rows = CallReader.since(ctx, cursor, PAGE);
                if (rows.isEmpty()) break;
                JSONArray arr = new JSONArray();
                for (CallRow r : rows) arr.put(r.toJson());
                JSONObject body = new JSONObject();
                body.put("token", token);
                body.put("calls", arr);
                HttpPost.Response resp = HttpPost.json(url, body.toString());
                boolean ok = false;
                try { ok = resp.body != null && new JSONObject(resp.body).optBoolean("ok", false); } catch (Throwable ignored) { }
                if (ok) {
                    for (CallRow r : rows) RecordingUploadWorker.remember(ctx, r);
                    in.untitledad.app.track.Jobs.recordingSoon(ctx);
                    cursor = CallCursor.next(cursor, rows);
                    p.edit().putLong("calls_cursor_ms", cursor).putInt("calls_fail", 0)
                            .putLong("last_call_upload_ms", System.currentTimeMillis()).apply();
                } else {
                    int fails = p.getInt("calls_fail", 0) + 1;
                    Log.w(TAG, "call upload not ok (http " + resp.code + "), attempt " + fails);
                    if (!CallCursor.shouldSkip(fails)) {
                        p.edit().putInt("calls_fail", fails).apply();
                        return Result.retry();
                    }
                    // one bad page must not block every later call
                    cursor = CallCursor.next(cursor, rows);
                    p.edit().putLong("calls_cursor_ms", cursor).putInt("calls_fail", 0)
                            .putInt("calls_skipped", p.getInt("calls_skipped", 0) + rows.size()).apply();
                }
                if (rows.size() < PAGE) break;
            }
            return Result.success();
        } catch (Throwable t) {
            Log.w(TAG, "call sync failed: " + t.getMessage());
            return Result.retry();
        }
    }
}
