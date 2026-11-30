package in.untitledad.app.track;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.util.ArrayList;
import java.util.List;

/** On-phone queue of location points. Survives app kill and reboot; drained by Uploader. */
public class PointStore extends SQLiteOpenHelper {
    private static PointStore instance;

    public static synchronized PointStore get(Context ctx) {
        if (instance == null) instance = new PointStore(ctx.getApplicationContext());
        return instance;
    }

    private PointStore(Context ctx) { super(ctx, "track.db", null, 1); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE points (id TEXT PRIMARY KEY, t_ms INTEGER NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,"
                + " acc REAL, speed REAL, bearing REAL, provider TEXT, motion TEXT, mock INTEGER, batt INTEGER,"
                + " sent INTEGER NOT NULL DEFAULT 0)");
        db.execSQL("CREATE INDEX points_sent_t ON points (sent, t_ms)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldV, int newV) { }

    public synchronized void insert(TrackPoint p) {
        ContentValues v = new ContentValues();
        v.put("id", p.id); v.put("t_ms", p.tMs); v.put("lat", p.lat); v.put("lng", p.lng);
        if (p.acc != null) v.put("acc", p.acc);
        if (p.speed != null) v.put("speed", p.speed);
        if (p.bearing != null) v.put("bearing", p.bearing);
        v.put("provider", p.provider); v.put("motion", p.motion);
        if (p.mock != null) v.put("mock", p.mock ? 1 : 0);
        if (p.batt != null) v.put("batt", p.batt);
        getWritableDatabase().insertWithOnConflict("points", null, v, SQLiteDatabase.CONFLICT_IGNORE);
    }

    public synchronized List<TrackPoint> oldestUnsent(int limit) {
        List<TrackPoint> out = new ArrayList<>();
        Cursor c = getReadableDatabase().rawQuery(
                "SELECT id,t_ms,lat,lng,acc,speed,bearing,provider,motion,mock,batt FROM points WHERE sent=0 ORDER BY t_ms ASC LIMIT " + limit, null);
        try {
            while (c.moveToNext()) {
                TrackPoint p = new TrackPoint();
                p.id = c.getString(0); p.tMs = c.getLong(1); p.lat = c.getDouble(2); p.lng = c.getDouble(3);
                p.acc = c.isNull(4) ? null : c.getFloat(4);
                p.speed = c.isNull(5) ? null : c.getFloat(5);
                p.bearing = c.isNull(6) ? null : c.getFloat(6);
                p.provider = c.getString(7); p.motion = c.getString(8);
                p.mock = c.isNull(9) ? null : c.getInt(9) == 1;
                p.batt = c.isNull(10) ? null : c.getInt(10);
                out.add(p);
            }
        } finally { c.close(); }
        return out;
    }

    /** Sent points are deleted outright: the server has them, the phone does not need a copy. */
    public synchronized void markSent(List<String> ids) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (String id : ids) db.delete("points", "id=?", new String[]{id});
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    public synchronized int pendingCount() {
        Cursor c = getReadableDatabase().rawQuery("SELECT count(*) FROM points WHERE sent=0", null);
        try { return c.moveToFirst() ? c.getInt(0) : 0; } finally { c.close(); }
    }

    public synchronized void pruneOlderThan(long cutoffMs) {
        getWritableDatabase().delete("points", "t_ms < ?", new String[]{String.valueOf(cutoffMs)});
    }
}
