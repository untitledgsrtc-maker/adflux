package in.untitledad.app.calls;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;

import in.untitledad.app.track.HttpPost;
import in.untitledad.app.track.Uploader;

/**
 * For each recently uploaded call, finds the phone recorder's file and sends it - but only
 * when the server says the call belongs to a lead or client. Personal calls never leave the phone.
 */
public class RecordingUploadWorker extends Worker {
    private static final String TAG = "UntitledRec";
    private static final long MAX_BYTES = 25L * 1024 * 1024;
    private static final long GIVE_UP_MS = 12L * 3600 * 1000;    // recorder file never appeared (Phase 763: 2 h -> 12 h)

    public RecordingUploadWorker(@NonNull Context ctx, @NonNull WorkerParameters params) { super(ctx, params); }

    /** Called by CallSyncWorker for every uploaded call worth checking. */
    public static void remember(Context ctx, CallRow r) {
        if (r.durationS < 5 || r.number == null) return;
        try {
            SharedPreferences p = ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(p.getString("rec_pending", "[]"));
            JSONObject o = new JSONObject();
            o.put("id", r.deviceCallId()); o.put("date_ms", r.dateMs); o.put("dur", r.durationS); o.put("number", r.number);
            arr.put(o);
            while (arr.length() > 200) arr.remove(0);
            p.edit().putString("rec_pending", arr.toString()).apply();
        } catch (Throwable ignored) { }
    }

    @NonNull @Override public Result doWork() {
        Context ctx = getApplicationContext();
        try {
            SharedPreferences p = ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE);
            String gpsUrl = p.getString("ingest_url", null);
            String token = p.getString("ingest_token", null);
            if (gpsUrl == null || token == null) return Result.success();
            String url = gpsUrl.replace("/ingest-gps", "/ingest-recording");

            JSONArray pending = new JSONArray(p.getString("rec_pending", "[]"));
            if (pending.length() == 0) return Result.success();
            long now = System.currentTimeMillis();
            List<RecordingMatcher.Candidate> files = RecordingFinder.candidates(ctx, now - 24L * 3600 * 1000);
            JSONArray keep = new JSONArray();
            boolean retry = false;
            int nNoFile = 0, nNotWanted = 0, nAskFail = 0, nPutFail = 0, nOk = 0, nTooBig = 0;

            // Phase 763: a recording file is given to one call only, ever (kept across runs), and calls are
            // matched oldest first so an earlier call cannot lose its file to a later one.
            java.util.Set<String> used = new java.util.LinkedHashSet<>();
            JSONArray usedArr = new JSONArray(p.getString("rec_used", "[]"));
            for (int k = 0; k < usedArr.length(); k++) used.add(usedArr.getString(k));
            List<JSONObject> calls = new java.util.ArrayList<>();
            for (int i = 0; i < pending.length(); i++) calls.add(pending.getJSONObject(i));
            java.util.Collections.sort(calls, (x, y) -> Long.compare(x.optLong("date_ms"), y.optLong("date_ms")));

            for (JSONObject c : calls) {
                long dateMs = c.getLong("date_ms");
                String digits = c.optString("number", "").replaceAll("[^0-9]", "");
                String last10 = digits.length() >= 10 ? digits.substring(digits.length() - 10) : digits;
                RecordingMatcher.Candidate f = RecordingMatcher.pick(files, dateMs, c.getLong("dur"), last10, used, java.util.TimeZone.getDefault());
                if (f == null) {
                    nNoFile++;
                    if (now - dateMs < GIVE_UP_MS) keep.put(c);     // the recorder may still be saving
                    continue;
                }
                if (f.sizeBytes > MAX_BYTES) { nTooBig++; continue; }
                int dot = f.name == null ? -1 : f.name.lastIndexOf('.');
                String ext = dot >= 0 ? f.name.substring(dot + 1).toLowerCase() : "";

                JSONObject ask = new JSONObject();
                ask.put("token", token); ask.put("device_call_id", c.getString("id")); ask.put("date_ms", dateMs); ask.put("ext", ext);
                HttpPost.Response r1 = HttpPost.json(url, ask.toString());
                JSONObject a1 = r1.body == null ? null : safe(r1.body);
                if (a1 == null || !a1.optBoolean("ok", false)) { nAskFail++; keep.put(c); retry = true; continue; }
                if (f.name != null) used.add(f.name);   // claimed by this call, wanted or not
                if (!a1.optBoolean("wanted", false)) { nNotWanted++; continue; }       // personal call, or already stored

                String uploadUrl = a1.isNull("upload_url") ? null : a1.optString("upload_url", null);
                if (uploadUrl != null && !put(ctx, uploadUrl, Uri.parse(f.uri), ext)) { nPutFail++; keep.put(c); retry = true; continue; }

                JSONObject done = new JSONObject();
                done.put("token", token); done.put("done", true);
                done.put("call_id", a1.getString("call_id")); done.put("path", a1.getString("path"));
                JSONObject a2 = safe(HttpPost.json(url, done.toString()).body);
                if (a2 == null || !a2.optBoolean("ok", false)) { nPutFail++; keep.put(c); retry = true; } else nOk++;
            }
            JSONArray usedOut = new JSONArray();
            List<String> usedList = new java.util.ArrayList<>(used);
            for (int k = Math.max(0, usedList.size() - 300); k < usedList.size(); k++) usedOut.put(usedList.get(k));
            p.edit().putString("rec_pending", keep.toString()).putString("rec_used", usedOut.toString())
                    .putString("rec_diag", "rec run " + (now / 1000L) + " pending " + pending.length() + " files " + files.size()
                            + " nofile " + nNoFile + " notwanted " + nNotWanted + " askfail " + nAskFail
                            + " putfail " + nPutFail + " toobig " + nTooBig + " ok " + nOk + " kept " + keep.length())
                    .putBoolean("health_due", true).apply();
            // anything kept is tried again (a recorder that saves late, or a failed send); kept calls expire after 2 hours
            return (retry || keep.length() > 0) ? Result.retry() : Result.success();
        } catch (Throwable t) {
            Log.w(TAG, "recording upload failed: " + t.getMessage());
            return Result.retry();
        }
    }

    private static JSONObject safe(String body) {
        try { return body == null ? null : new JSONObject(body); } catch (Throwable t) { return null; }
    }

    private static boolean put(Context ctx, String uploadUrl, Uri file, String ext) {
        HttpURLConnection conn = null;
        try (InputStream in = ctx.getContentResolver().openInputStream(file)) {
            if (in == null) return false;
            conn = (HttpURLConnection) new URL(uploadUrl).openConnection();
            conn.setRequestMethod("PUT");
            conn.setRequestProperty("content-type", "audio/" + ("m4a".equals(ext) ? "mp4" : ext));
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(120000);
            conn.setDoOutput(true);
            conn.setChunkedStreamingMode(64 * 1024);
            OutputStream os = conn.getOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            os.flush(); os.close();
            int code = conn.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Throwable t) {
            Log.w(TAG, "PUT failed: " + t.getMessage());
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
