package in.untitledad.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

import java.util.UUID;

import in.untitledad.app.track.MotionState;
import in.untitledad.app.track.PointMapper;
import in.untitledad.app.track.PointStore;
import in.untitledad.app.track.TrackPoint;
import in.untitledad.app.track.Uploader;

/**
 * The ONE location collector (tracking rebuild, Phase 716 - replaces the old
 * LocationManager service and the website's own tracker).
 *
 * Runs as a foreground service from check-in to check-out. Every fix from
 * Google's combined location service is labelled (speed, still / walking /
 * vehicle, fake-GPS flag, battery) and written to an on-phone queue first;
 * Uploader sends the queue in batches, so nothing is lost without signal or
 * when the app is closed. The server alone turns points into km.
 *
 * Started / stopped by TrackingPlugin (check-in / check-out), BootReceiver
 * (phone restart) and the server's stop signal (checked out while app closed).
 */
public class LocationTrackingService extends Service {

    private static final String TAG        = "UntitledLocSvc";
    private static final String CHANNEL_ID = "untitled_tracking_fg";
    private static final int    NOTIF_ID   = 7301;

    private FusedLocationProviderClient fused;
    private LocationCallback callback;
    private BroadcastReceiver providerReceiver;
    private long currentIntervalMs = -1L;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // CRITICAL (Android 12+): startForeground() must be called within ~5 s of
        // startForegroundService() or the OS kills the process (owner crash
        // 2026-05-31). Promote FIRST, before anything else.
        boolean promoted = startInForeground();
        if (!promoted || !hasLocationPermission()) {
            Log.e(TAG, "cannot run (promoted=" + promoted + ") - stopping");
            stopSelf();
            return START_NOT_STICKY;
        }
        setTrackingFlag(true);
        requestUpdates(MotionState.intervalMs(MotionState.current(this), null));
        registerProviderReceiver();
        return START_STICKY;
    }

    private void setTrackingFlag(boolean on) {
        getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE).edit().putBoolean("tracking_on", on).apply();
    }

    private boolean hasLocationPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID, "Location tracking", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Keeps your field location updating for the team map.");
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(String text) {
        Intent open = new Intent(this, MainActivity.class);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, piFlags);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("Untitled OS")
                .setContentText(text)
                .setSmallIcon(getApplicationInfo().icon)
                .setOngoing(true)
                .setContentIntent(pi)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private boolean startInForeground() {
        createChannel();
        Notification notif = buildNotification("Sharing your location with the office");
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIF_ID, notif);
            }
            return true;
        } catch (Throwable t) {
            Log.e(TAG, "startForeground failed: " + t.getMessage());
            return false;
        }
    }

    /** (Re)subscribes at the given sampling gap. Safe to call repeatedly. */
    private void requestUpdates(long intervalMs) {
        try {
            if (fused == null) fused = LocationServices.getFusedLocationProviderClient(this);
            if (callback == null) {
                callback = new LocationCallback() {
                    @Override public void onLocationResult(LocationResult result) {
                        if (result == null) return;
                        for (Location loc : result.getLocations()) onFix(loc);
                    }
                };
            } else {
                fused.removeLocationUpdates(callback);
            }
            LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, intervalMs)
                    .setMinUpdateIntervalMillis(Math.max(5000L, intervalMs / 2))
                    .setMinUpdateDistanceMeters(0f)
                    .setWaitForAccurateLocation(false)
                    .build();
            fused.requestLocationUpdates(req, callback, Looper.getMainLooper());
            currentIntervalMs = intervalMs;
            Log.d(TAG, "location updates every " + intervalMs + " ms");
        } catch (SecurityException se) {
            // permission taken away while running: stop cleanly; the health report shows why
            Log.e(TAG, "location permission lost - stopping");
            stopSelf();
        } catch (Throwable t) {
            Log.e(TAG, "requestUpdates failed: " + t.getMessage());
        }
    }

    private Location lastFix;   // Phase 771: previous fix, for speed-from-distance sampling

    private void onFix(final Location loc) {
        try {
            final String motion = MotionState.current(this);
            boolean mock = Build.VERSION.SDK_INT >= 31 ? loc.isMock() : loc.isFromMockProvider();
            int batt = -1;
            try {
                BatteryManager bm = (BatteryManager) getSystemService(Context.BATTERY_SERVICE);
                if (bm != null) batt = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            } catch (Throwable ignored) { }
            final TrackPoint p = PointMapper.build(UUID.randomUUID().toString(), loc.getTime(),
                    loc.getLatitude(), loc.getLongitude(),
                    loc.hasAccuracy(), loc.getAccuracy(), loc.hasSpeed(), loc.getSpeed(),
                    loc.hasBearing(), loc.getBearing(),
                    PointMapper.provider(loc.getProvider()), motion, mock, batt);
            final Context app = getApplicationContext();
            Uploader.EXEC.execute(new Runnable() {
                @Override public void run() {
                    try {
                        PointStore.get(app).insert(p);
                        app.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE)
                                .edit().putLong("last_point_ms", p.tMs).apply();
                        Uploader.runBlocking(app, false);
                    } catch (Throwable t) { Log.w(TAG, "queue write failed: " + t.getMessage()); }
                }
            });
            // sample faster while moving, slower while still (Phase 771: speed from distance when the phone gives none)
            Location prev = lastFix;
            lastFix = loc;
            boolean bothAccurate = prev != null && loc.hasAccuracy() && prev.hasAccuracy()
                    && loc.getAccuracy() <= 50f && prev.getAccuracy() <= 50f;
            Float speed = MotionState.samplingSpeed(loc.hasSpeed() ? loc.getSpeed() : null,
                    prev == null ? 0f : loc.distanceTo(prev), prev == null ? 0L : loc.getTime() - prev.getTime(), bothAccurate);
            long wanted = MotionState.intervalMs(motion, speed);
            if (wanted != currentIntervalMs) requestUpdates(wanted);
        } catch (Throwable t) {
            Log.w(TAG, "onFix failed: " + t.getMessage());
        }
    }

    /** When Location is switched back on, subscribe again (the old service only logged it). */
    private void registerProviderReceiver() {
        if (providerReceiver != null) return;
        providerReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                try {
                    LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
                    if (lm != null && lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                        requestUpdates(MotionState.intervalMs(MotionState.current(LocationTrackingService.this), null));
                    }
                } catch (Throwable t) { Log.w(TAG, "provider change handling failed: " + t.getMessage()); }
            }
        };
        try {
            ContextCompat.registerReceiver(this, providerReceiver,
                    new IntentFilter(LocationManager.PROVIDERS_CHANGED_ACTION), ContextCompat.RECEIVER_NOT_EXPORTED);
        } catch (Throwable t) {
            Log.w(TAG, "provider receiver not registered: " + t.getMessage());
            providerReceiver = null;
        }
    }

    @Override
    public void onDestroy() {
        try { if (fused != null && callback != null) fused.removeLocationUpdates(callback); }
        catch (Throwable t) { Log.w(TAG, "removeLocationUpdates failed: " + t.getMessage()); }
        try { if (providerReceiver != null) unregisterReceiver(providerReceiver); }
        catch (Throwable ignored) { }
        providerReceiver = null;
        Uploader.uploadNow(getApplicationContext());     // send what is left
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
