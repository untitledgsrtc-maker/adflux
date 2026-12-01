package in.untitledad.app.track;

import org.json.JSONArray;

/** Internet-off periods: the rule and the small list kept on the phone until uploaded. No Android here. */
public final class NetGap {
    public static final long MIN_MS = 2L * 60 * 1000;   // shorter drops are network hand-overs, not outages
    public static final int MAX = 50;
    private NetGap() {}

    /** @return {lostMs, regainedMs} when an outage of 2 minutes or more just ended, else null. */
    public static long[] close(long lostMs, long regainedMs) {
        if (lostMs <= 0 || regainedMs - lostMs < MIN_MS) return null;
        return new long[]{lostMs, regainedMs};
    }

    private static JSONArray parse(String list) {
        try { return list == null ? new JSONArray() : new JSONArray(list); } catch (Throwable t) { return new JSONArray(); }
    }

    public static int count(String list) { return parse(list).length(); }

    public static String add(String list, long[] gap) {
        JSONArray a = parse(list);
        a.put(new JSONArray().put(gap[0]).put(gap[1]));
        return dropFirst(a.toString(), a.length() - MAX);
    }

    public static String dropFirst(String list, int n) {
        JSONArray a = parse(list), out = new JSONArray();
        for (int i = Math.max(n, 0); i < a.length(); i++) out.put(a.opt(i));
        return out.toString();
    }
}
