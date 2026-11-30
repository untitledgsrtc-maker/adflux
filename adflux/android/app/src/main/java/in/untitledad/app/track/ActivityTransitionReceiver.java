package in.untitledad.app.track;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import com.google.android.gms.location.ActivityTransitionEvent;
import com.google.android.gms.location.ActivityTransitionResult;

/** Saves the latest motion state; LocationTrackingService reads it for every point. */
public class ActivityTransitionReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context ctx, Intent intent) {
        try {
            if (!ActivityTransitionResult.hasResult(intent)) return;
            ActivityTransitionResult result = ActivityTransitionResult.extractResult(intent);
            if (result == null) return;
            for (ActivityTransitionEvent e : result.getTransitionEvents()) {
                MotionState.save(ctx, MotionState.fromActivityType(e.getActivityType()));
            }
        } catch (Throwable t) {
            Log.w("UntitledMotion", "onReceive failed: " + t.getMessage());
        }
    }
}
