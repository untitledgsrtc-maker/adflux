package in.untitledad.app.track;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.core.content.ContextCompat;

/**
 * Records "Location switched off" periods on the phone itself (same idea as NetWatch), so a
 * switch-off is noted with the screen off or the app in the background. Written when Location
 * comes back on, uploaded with the next report. Works while the app's process is alive.
 */
public final class GpsWatch {
    private static final String TAG = "UntitledGpsWatch";
    private static final long TICK_MS = 60 * 1000L;
    private static boolean registered = false;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private GpsWatch() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE);
    }

    private static boolean locationOn(Context ctx) {
        try {
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return true;
            if (Build.VERSION.SDK_INT >= 28) return lm.isLocationEnabled();
            return lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        } catch (Throwable t) {
            return true;   // unknown is never treated as "off"
        }
    }

    /** Safe to call any number of times. */
    public static synchronized void ensure(Context c) {
        if (registered) return;
        final Context ctx = c.getApplicationContext();
        try {
            // An off period left open by a process that has since died and Location is on again:
            // its true end is unknown, so it ends at the last moment this app saw it still off.
            SharedPreferences p = prefs(ctx);
            long open = p.getLong("gps_lost_ms", 0L);
            if (open > 0 && locationOn(ctx)) finish(ctx, open, p.getLong("gps_off_seen_ms", 0L));
            ContextCompat.registerReceiver(ctx, new BroadcastReceiver() {
                @Override public void onReceive(Context context, Intent intent) { check(ctx); }
            }, new IntentFilter(LocationManager.MODE_CHANGED_ACTION), ContextCompat.RECEIVER_EXPORTED);   // system broadcast: NOT_EXPORTED is dropped on some Android 14 phones (Phase 76.2.2)
            registered = true;
            check(ctx);
        } catch (Throwable t) {
            Log.w(TAG, "ensure failed: " + t.getMessage());
        }
    }

    private static synchronized void check(final Context ctx) {
        SharedPreferences p = prefs(ctx);
        long lost = p.getLong("gps_lost_ms", 0L);
        long now = System.currentTimeMillis();
        if (locationOn(ctx)) {
            if (lost <= 0) return;
            MAIN.removeCallbacksAndMessages(null);
            finish(ctx, lost, now);
            return;
        }
        if (lost <= 0) p.edit().putLong("gps_lost_ms", now).putLong("gps_off_seen_ms", now).apply();
        MAIN.removeCallbacksAndMessages(null);
        MAIN.postDelayed(new Runnable() { @Override public void run() {
            if (prefs(ctx).getLong("gps_lost_ms", 0L) <= 0 || locationOn(ctx)) { check(ctx); return; }
            prefs(ctx).edit().putLong("gps_off_seen_ms", System.currentTimeMillis()).apply();
            MAIN.postDelayed(this, TICK_MS);
        } }, TICK_MS);
    }

    private static void finish(Context ctx, long lostMs, long backMs) {
        SharedPreferences p = prefs(ctx);
        SharedPreferences.Editor ed = p.edit().putLong("gps_lost_ms", 0L);
        long[] gap = NetGap.close(lostMs, backMs);
        if (gap != null) ed.putString("gps_gaps", NetGap.add(p.getString("gps_gaps", null), gap)).putBoolean("health_due", true);
        ed.apply();
        if (gap != null) Jobs.retryUploadSoon(ctx);
    }
}
