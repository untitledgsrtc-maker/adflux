package in.untitledad.app.track;

/** One location fix as it sits in the on-phone queue. Null = the phone did not report it. */
public class TrackPoint {
    public String id;        // uuid, made on the phone; makes re-uploads harmless
    public long tMs;         // capture time, epoch ms
    public double lat, lng;
    public Float acc, speed, bearing;
    public String provider;  // gps | fused | network
    public String motion;    // still | walking | bicycle | vehicle | unknown
    public Boolean mock;     // true = a fake-GPS app produced it
    public Integer batt;     // battery percent
}
