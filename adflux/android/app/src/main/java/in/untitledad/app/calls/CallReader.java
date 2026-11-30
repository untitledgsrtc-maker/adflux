package in.untitledad.app.calls;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.provider.CallLog;

import androidx.core.content.ContextCompat;

import java.util.ArrayList;
import java.util.List;

/** Reads the phone's own call list, oldest first, so paging forward never skips a call. */
public final class CallReader {
    private CallReader() {}

    public static boolean hasPermission(Context ctx) {
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED;
    }

    public static List<CallRow> since(Context ctx, long dateMs, int limit) {
        List<CallRow> out = new ArrayList<>();
        if (!hasPermission(ctx)) return out;
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(CallLog.Calls.CONTENT_URI,
                    new String[]{CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE, CallLog.Calls.DURATION},
                    CallLog.Calls.DATE + " > ?", new String[]{String.valueOf(dateMs)}, CallLog.Calls.DATE + " ASC");
            if (c == null) return out;
            while (c.moveToNext() && out.size() < limit) {
                CallRow r = new CallRow();
                r.id = c.getLong(0); r.number = c.getString(1); r.androidType = c.getInt(2);
                r.dateMs = c.getLong(3); r.durationS = c.getLong(4);
                out.add(r);
            }
        } catch (Throwable ignored) {
            // permission revoked mid-read or an OEM provider quirk: try again next run
        } finally {
            if (c != null) c.close();
        }
        return out;
    }
}
