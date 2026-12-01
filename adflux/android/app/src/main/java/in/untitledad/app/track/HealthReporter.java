package in.untitledad.app.track;

import android.Manifest;
import android.app.AlarmManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.PowerManager;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/** Reads the phone's own settings so the office can see a wrong setting the same day. */
public final class HealthReporter {
    private HealthReporter() {}

    private static boolean granted(Context ctx, String perm) {
        return ContextCompat.checkSelfPermission(ctx, perm) == PackageManager.PERMISSION_GRANTED;
    }

    public static String deviceId(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE);
        String id = p.getString("device_id", null);
        if (id == null) { id = UUID.randomUUID().toString(); p.edit().putString("device_id", id).apply(); }
        return id;
    }

    public static JSONObject build(Context ctx) {
        Map<String, Object> v = new HashMap<>();
        try {
            SharedPreferences p = ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE);
            v.put("device_id", deviceId(ctx));
            try {
                PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
                v.put("app_version_code", Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode);
            } catch (Throwable ignored) { }
            v.put("collector_ver", Uploader.COLLECTOR_VER);
            v.put("brand", Build.BRAND);
            v.put("model", Build.MODEL);
            v.put("android_ver", Build.VERSION.RELEASE);

            boolean fine = granted(ctx, Manifest.permission.ACCESS_FINE_LOCATION);
            boolean bg = Build.VERSION.SDK_INT < 29 || granted(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION);
            v.put("location_perm", HealthJson.locationPerm(fine, bg));

            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            v.put("battery_unrestricted", Build.VERSION.SDK_INT < 23 || (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName())));

            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            v.put("gps_on", lm != null && lm.isProviderEnabled(LocationManager.GPS_PROVIDER));

            v.put("call_log_perm", granted(ctx, Manifest.permission.READ_CALL_LOG));
            v.put("audio_read_perm", granted(ctx, Build.VERSION.SDK_INT >= 33
                    ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE));
            v.put("notif_perm", NotificationManagerCompat.from(ctx).areNotificationsEnabled());

            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            v.put("exact_alarm_perm", Build.VERSION.SDK_INT < 31 || (am != null && am.canScheduleExactAlarms()));

            long lastPoint = p.getLong("last_point_ms", 0L);
            long lastUpload = p.getLong("last_upload_ms", 0L);
            long lastCalls = p.getLong("last_call_upload_ms", 0L);
            if (lastPoint > 0) v.put("last_point_at", lastPoint);
            if (lastUpload > 0) v.put("last_upload_at", lastUpload);
            if (lastCalls > 0) v.put("last_call_upload_at", lastCalls);
            v.put("queue_len", PointStore.get(ctx).pendingCount());
            v.put("recorder_files_found", p.getString("recorder_files_found", "unknown"));
            String diag = p.getString("rec_diag", "rec never ran") + " | " + p.getString("audio_dirs", "folders not read yet");
            v.put("diag", diag.length() > 1500 ? diag.substring(0, 1500) : diag);
        } catch (Throwable ignored) {
            // a partial report is still useful; never let health break an upload
        }
        return HealthJson.build(v);
    }
}
