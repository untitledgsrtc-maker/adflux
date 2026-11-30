package in.untitledad.app.track;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Small JSON POST. Never throws: code -1 means the request did not get through. */
public final class HttpPost {
    private HttpPost() {}

    public static final class Response { public int code = -1; public String body; }

    public static Response json(String url, String body) {
        Response r = new Response();
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("content-type", "application/json");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setDoOutput(true);
            OutputStream os = conn.getOutputStream();
            os.write(body.getBytes("UTF-8"));
            os.flush(); os.close();
            r.code = conn.getResponseCode();
            InputStream is = (r.code >= 200 && r.code < 400) ? conn.getInputStream() : conn.getErrorStream();
            if (is != null) {
                BufferedReader br = new BufferedReader(new InputStreamReader(is, "UTF-8"));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                br.close();
                r.body = sb.toString();
            }
        } catch (Throwable t) {
            r.code = -1;
        } finally {
            if (conn != null) conn.disconnect();
        }
        return r;
    }
}
