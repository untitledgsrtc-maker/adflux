package in.untitledad.app.track;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

import androidx.core.content.ContextCompat;

import in.untitledad.app.LocationTrackingService;

/** After a phone restart or an app update: bring the background jobs back, and tracking if the person was checked in. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context ctx, Intent intent) {
        try {
            Jobs.schedulePeriodic(ctx);
            boolean wasOn = ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE).getBoolean("tracking_on", false);
            if (!wasOn) return;                       // checked out (or never started): stay off
            boolean fine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            // Starting a location service from the background needs "Allow all the time".
            boolean bg = Build.VERSION.SDK_INT < 29
                    || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (!fine || !bg) return;                 // health report shows the missing setting
            Intent svc = new Intent(ctx, LocationTrackingService.class);
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(svc); else ctx.startService(svc);
            ActivityTransitions.register(ctx);
        } catch (Throwable t) {
            Log.w("UntitledBoot", "restart handling failed: " + t.getMessage());
        }
    }
}
