package in.untitledad.app.track;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

/**
 * Records internet-off periods on the phone itself, so it works with the screen off or the
 * app in the background (the earlier version lived in the web page and missed those).
 * The period is written when the internet returns and uploaded with the next report.
 * Works for as long as the app's process is alive: all day for location-tracked staff
 * (the location service keeps it alive), and while the app is in memory for the others.
 */
public final class NetWatch {
    private static final String TAG = "UntitledNetWatch";
    private static final long TICK_MS = 60 * 1000L;
    private static boolean registered = false;
    private static boolean sawLostThisProcess = false;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private NetWatch() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE);
    }

    /** Safe to call any number of times. */
    public static synchronized void ensure(Context c) {
        if (registered || Build.VERSION.SDK_INT < 24) return;
        final Context ctx = c.getApplicationContext();
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            // An outage left open by a process that has since died: its true end is unknown,
            // so it ends at the last moment this app saw the phone still offline.
            SharedPreferences p = prefs(ctx);
            long open = p.getLong("net_lost_ms", 0L);
            if (open > 0) finish(ctx, open, p.getLong("net_off_seen_ms", 0L));
            cm.registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network n) { online(ctx); }
                @Override public void onLost(Network n) { offline(ctx); }
            });
            registered = true;
            if (cm.getActiveNetwork() == null) offline(ctx);   // no callback fires when there is no network at start
        } catch (Throwable t) {
            Log.w(TAG, "ensure failed: " + t.getMessage());
        }
    }

    private static synchronized void offline(final Context ctx) {
        SharedPreferences p = prefs(ctx);
        if (p.getLong("net_lost_ms", 0L) > 0 && sawLostThisProcess) return;
        long now = System.currentTimeMillis();
        sawLostThisProcess = true;
        p.edit().putLong("net_lost_ms", now).putLong("net_off_seen_ms", now).apply();
        MAIN.removeCallbacksAndMessages(null);
        MAIN.postDelayed(new Runnable() { @Override public void run() {
            if (prefs(ctx).getLong("net_lost_ms", 0L) <= 0) return;
            prefs(ctx).edit().putLong("net_off_seen_ms", System.currentTimeMillis()).apply();
            MAIN.postDelayed(this, TICK_MS);
        } }, TICK_MS);
    }

    private static synchronized void online(Context ctx) {
        long lost = prefs(ctx).getLong("net_lost_ms", 0L);
        if (lost <= 0) return;
        MAIN.removeCallbacksAndMessages(null);
        finish(ctx, lost, System.currentTimeMillis());
    }

    private static void finish(Context ctx, long lostMs, long regainedMs) {
        SharedPreferences p = prefs(ctx);
        SharedPreferences.Editor ed = p.edit().putLong("net_lost_ms", 0L);
        long[] gap = NetGap.close(lostMs, regainedMs);
        if (gap != null) ed.putString("net_gaps", NetGap.add(p.getString("net_gaps", null), gap)).putBoolean("health_due", true);
        ed.apply();
        if (gap != null) Jobs.retryUploadSoon(ctx);   // runs once the internet is really usable
    }
}
