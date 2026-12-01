package in.untitledad.app.track;

import android.content.Context;
import android.util.Log;

import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import java.util.concurrent.TimeUnit;

import in.untitledad.app.calls.CallSyncWorker;
import in.untitledad.app.calls.RecordingUploadWorker;

/** All background job scheduling in one place. Every call is safe to repeat. */
public final class Jobs {
    private static final String TAG = "UntitledJobs";
    private Jobs() {}

    private static Constraints online() {
        return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
    }

    /** 15-minute safety nets (the shortest Android allows): queue drain and call list. */
    public static void schedulePeriodic(Context ctx) {
        NetWatch.ensure(ctx);
        GpsWatch.ensure(ctx);
        try {
            WorkManager wm = WorkManager.getInstance(ctx.getApplicationContext());
            wm.enqueueUniquePeriodicWork("upload-periodic", ExistingPeriodicWorkPolicy.UPDATE,
                    new PeriodicWorkRequest.Builder(UploadWorker.class, 15, TimeUnit.MINUTES).setConstraints(online()).build());
            wm.enqueueUniquePeriodicWork("call-sync-periodic", ExistingPeriodicWorkPolicy.UPDATE,
                    new PeriodicWorkRequest.Builder(CallSyncWorker.class, 15, TimeUnit.MINUTES).setConstraints(online()).build());
        } catch (Throwable t) { Log.w(TAG, "schedulePeriodic failed: " + t.getMessage()); }
    }

    public static void retryUploadSoon(Context ctx) {
        try {
            WorkManager.getInstance(ctx.getApplicationContext()).enqueueUniqueWork("upload-retry", ExistingWorkPolicy.KEEP,
                    new OneTimeWorkRequest.Builder(UploadWorker.class).setConstraints(online())
                            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build());
        } catch (Throwable t) { Log.w(TAG, "retryUploadSoon failed: " + t.getMessage()); }
    }

    /** Right after a call ends: a short delay lets the phone finish writing the call row. */
    public static void callSyncSoon(Context ctx) {
        try {
            WorkManager.getInstance(ctx.getApplicationContext()).enqueueUniqueWork("call-sync-now", ExistingWorkPolicy.REPLACE,
                    new OneTimeWorkRequest.Builder(CallSyncWorker.class).setConstraints(online())
                            .setInitialDelay(5, TimeUnit.SECONDS)
                            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build());
        } catch (Throwable t) { Log.w(TAG, "callSyncSoon failed: " + t.getMessage()); }
    }

    /** After the call list is uploaded: give the phone's recorder a moment to finish saving the file. */
    public static void recordingSoon(Context ctx) {
        try {
            WorkManager.getInstance(ctx.getApplicationContext()).enqueueUniqueWork("recording-upload", ExistingWorkPolicy.REPLACE,
                    new OneTimeWorkRequest.Builder(RecordingUploadWorker.class).setConstraints(online())
                            .setInitialDelay(20, TimeUnit.SECONDS)
                            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 60, TimeUnit.SECONDS).build());
        } catch (Throwable t) { Log.w(TAG, "recordingSoon failed: " + t.getMessage()); }
    }
}
