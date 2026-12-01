package in.untitledad.app.calls;

import android.Manifest;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;

import androidx.core.content.ContextCompat;

import java.util.ArrayList;
import java.util.List;

import in.untitledad.app.track.Uploader;

/**
 * Finds call-recording files made by the phone's own recorder. Works only on phones whose
 * recorder saves normal audio files; a dialer that keeps recordings private gives nothing here.
 */
public final class RecordingFinder {
    // folder-name fragments used by Vivo, Samsung, Xiaomi, Oppo/Realme and generic recorders
    private static final String[] HINTS = {
        "recordings/call", "call recordings", "record/call", "sound_recorder/call_rec",
        "callrecordings", "phonerecord", "call_rec", "recorder/call", "sounds/callrecord"
    };
    private RecordingFinder() {}

    public static boolean hasPermission(Context ctx) {
        String perm = Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE;
        return ContextCompat.checkSelfPermission(ctx, perm) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean looksLikeCallRecording(String path) {
        if (path == null) return false;
        String p = path.toLowerCase();
        for (String h : HINTS) if (p.contains(h)) return true;
        // Phase 753: every brand spells its folder differently ("Music/call recording/" on an
        // AI+ phone was missed by the list above). Any path that mentions both a call and a
        // recording is the phone recorder's; the upload is still limited to lead and client calls.
        return p.contains("call") && (p.contains("record") || p.contains("rec/") || p.contains("_rec"));
    }

    /** Recorder files changed within the last sinceMs, newest first. Also notes for the health report whether any exist. */
    public static List<RecordingMatcher.Candidate> candidates(Context ctx, long sinceMs) {
        List<RecordingMatcher.Candidate> out = new ArrayList<>();
        if (!hasPermission(ctx)) { note(ctx, "unknown"); return out; }
        String pathCol = Build.VERSION.SDK_INT >= 29 ? MediaStore.Audio.Media.RELATIVE_PATH : MediaStore.Audio.Media.DATA;
        long weekAgoS = (System.currentTimeMillis() - 7L * 24 * 3600 * 1000) / 1000;
        boolean anyInWeek = false;
        Cursor c = null;
        try {
            Uri base = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
            c = ctx.getContentResolver().query(base,
                    new String[]{MediaStore.Audio.Media._ID, MediaStore.Audio.Media.DISPLAY_NAME,
                            MediaStore.Audio.Media.DATE_MODIFIED, MediaStore.Audio.Media.SIZE, pathCol},
                    MediaStore.Audio.Media.DATE_MODIFIED + " > ?", new String[]{String.valueOf(weekAgoS)},
                    MediaStore.Audio.Media.DATE_MODIFIED + " DESC");
            // Phase 749: what the phone really holds, for the office (which folders have audio
            // from the last week, and the newest recorder files), so a missed folder is visible.
            java.util.LinkedHashMap<String, Integer> dirs = new java.util.LinkedHashMap<>();
            StringBuilder newest = new StringBuilder();
            int shown = 0;
            if (c != null) {
                while (c.moveToNext()) {
                    String name = c.getString(1);
                    String path = c.getString(4);
                    String dir = path == null ? "?" : path;
                    if (Build.VERSION.SDK_INT < 29 && dir.lastIndexOf('/') > 0) dir = dir.substring(0, dir.lastIndexOf('/'));
                    if (dirs.containsKey(dir)) dirs.put(dir, dirs.get(dir) + 1); else if (dirs.size() < 12) dirs.put(dir, 1);
                    if (!looksLikeCallRecording(path) && !looksLikeCallRecording(name)) continue;
                    anyInWeek = true;
                    long modifiedMs = c.getLong(2) * 1000L;
                    if (shown < 3) { newest.append(name).append('@').append(modifiedMs / 1000L).append("; "); shown++; }
                    if (modifiedMs < sinceMs) continue;
                    RecordingMatcher.Candidate cand = new RecordingMatcher.Candidate();
                    cand.name = name;
                    cand.modifiedMs = modifiedMs;
                    cand.sizeBytes = c.getLong(3);
                    cand.uri = ContentUris.withAppendedId(base, c.getLong(0)).toString();
                    out.add(cand);
                }
            }
            note(ctx, anyInWeek ? "yes" : "no");
            ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE).edit()
                    .putString("audio_dirs", "dirs " + dirs + " newest " + newest).apply();
        } catch (Throwable t) {
            note(ctx, "unknown");
        } finally {
            if (c != null) c.close();
        }
        return out;
    }

    private static void note(Context ctx, String v) {
        ctx.getSharedPreferences(Uploader.PREF_FILE, Context.MODE_PRIVATE).edit().putString("recorder_files_found", v).apply();
    }
}
