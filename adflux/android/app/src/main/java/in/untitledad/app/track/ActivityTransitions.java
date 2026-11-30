package in.untitledad.app.track;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.google.android.gms.location.ActivityRecognition;
import com.google.android.gms.location.ActivityTransition;
import com.google.android.gms.location.ActivityTransitionRequest;
import com.google.android.gms.location.DetectedActivity;

import java.util.ArrayList;
import java.util.List;

/** Asks the phone to tell us when the person starts being still / walking / on a vehicle. */
public final class ActivityTransitions {
    private static final String TAG = "UntitledMotion";
    private ActivityTransitions() {}

    public static boolean hasPermission(Context ctx) {
        if (Build.VERSION.SDK_INT < 29) return true;
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED;
    }

    private static PendingIntent pending(Context ctx) {
        Intent i = new Intent(ctx, ActivityTransitionReceiver.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;   // the system fills in the result
        return PendingIntent.getBroadcast(ctx, 7302, i, flags);
    }

    public static void register(Context ctx) {
        Context app = ctx.getApplicationContext();
        if (!hasPermission(app)) {
            // No permission: keep tracking; the server's speed rule still counts real rides.
            MotionState.save(app, "unknown");
            return;
        }
        try {
            int[] types = { DetectedActivity.IN_VEHICLE, DetectedActivity.ON_BICYCLE, DetectedActivity.WALKING,
                    DetectedActivity.RUNNING, DetectedActivity.STILL };
            List<ActivityTransition> list = new ArrayList<>();
            for (int t : types) {
                list.add(new ActivityTransition.Builder().setActivityType(t)
                        .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER).build());
            }
            ActivityRecognition.getClient(app).requestActivityTransitionUpdates(new ActivityTransitionRequest(list), pending(app));
        } catch (Throwable t) {
            Log.w(TAG, "register failed: " + t.getMessage());
            MotionState.save(app, "unknown");
        }
    }

    public static void unregister(Context ctx) {
        Context app = ctx.getApplicationContext();
        try {
            if (hasPermission(app)) ActivityRecognition.getClient(app).removeActivityTransitionUpdates(pending(app));
        } catch (Throwable t) { Log.w(TAG, "unregister failed: " + t.getMessage()); }
        MotionState.save(app, "unknown");
    }
}
