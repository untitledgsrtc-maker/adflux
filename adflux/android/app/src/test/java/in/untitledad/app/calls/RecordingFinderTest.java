package in.untitledad.app.calls;

import static org.junit.Assert.*;
import org.junit.Test;

public class RecordingFinderTest {
    @Test public void known_brand_folders_match() {
        assertTrue(RecordingFinder.looksLikeCallRecording("Music/Recordings/Call Recordings/"));   // Oppo / Realme
        assertTrue(RecordingFinder.looksLikeCallRecording("Record/Call/"));                        // Vivo
        assertTrue(RecordingFinder.looksLikeCallRecording("MIUI/sound_recorder/call_rec/"));       // Xiaomi
    }
    @Test public void singular_folder_on_ai_plus_phone_matches() {
        assertTrue(RecordingFinder.looksLikeCallRecording("Music/call recording/"));               // missed before Phase 753
    }
    @Test public void ordinary_audio_does_not_match() {
        assertFalse(RecordingFinder.looksLikeCallRecording("Music/"));
        assertFalse(RecordingFinder.looksLikeCallRecording("Recordings/Voice Recorder/"));
        assertFalse(RecordingFinder.looksLikeCallRecording("WhatsApp/Media/WhatsApp Audio/"));
        assertFalse(RecordingFinder.looksLikeCallRecording(null));
    }
}
