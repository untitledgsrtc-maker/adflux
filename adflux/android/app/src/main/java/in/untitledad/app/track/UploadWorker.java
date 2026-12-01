package in.untitledad.app.track;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/** Background safety net: drains the queue even if the tracking service is not running. */
public class UploadWorker extends Worker {
    public UploadWorker(@NonNull Context ctx, @NonNull WorkerParameters params) { super(ctx, params); }

    @NonNull @Override public Result doWork() {
        NetWatch.ensure(getApplicationContext());
        GpsWatch.ensure(getApplicationContext());
        return Uploader.runBlocking(getApplicationContext(), true) ? Result.success() : Result.retry();
    }
}
