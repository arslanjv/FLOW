package app.flow;

import android.content.Context;
import android.graphics.ImageFormat;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Size;
import android.view.Surface;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Takes a picture with the front or back camera, or records the microphone, without showing any screen.
 *  Android only lets an app use the camera or microphone while it is on screen or running as a foreground service
 *  that was started while the app was visible; failures are reported with what to change. */
final class Capture {
    private Capture() {}
    static volatile boolean stopRecording = false;

    private static boolean has(Context c, String perm) { return c.checkSelfPermission(perm) == android.content.pm.PackageManager.PERMISSION_GRANTED; }

    /* ---------------------------------------------------------------- photo */
    static JSONObject photo(final Context c, JSONObject r) throws Exception {
        if (!has(c, "android.permission.CAMERA")) throw new Device.Err("D080", "Flow does not have the Camera permission.", "Allow Camera for Flow, then run again.", "camera");
        final boolean front = "front".equals(r.optString("camera", "back"));
        final String flash = r.optString("flash", "off"); final int maxSide = r.optInt("maxSize", 2560), quality = Math.max(30, Math.min(100, r.optInt("quality", 90)));
        final long warm = Math.max(300, Math.min(5000, r.optLong("warmupMs", 900)));
        final CameraManager cm = (CameraManager) c.getSystemService(Context.CAMERA_SERVICE);
        String id = null; CameraCharacteristics ch = null;
        for (String i : cm.getCameraIdList()) { CameraCharacteristics cc = cm.getCameraCharacteristics(i); Integer f = cc.get(CameraCharacteristics.LENS_FACING); if (f != null && f == (front ? CameraCharacteristics.LENS_FACING_FRONT : CameraCharacteristics.LENS_FACING_BACK)) { id = i; ch = cc; break; } }
        if (id == null) throw new Device.Err("D081", "This phone has no " + (front ? "front" : "back") + " camera.", "Choose the other camera in the step.");
        StreamConfigurationMap map = ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
        Size[] sizes = map == null ? null : map.getOutputSizes(ImageFormat.JPEG);
        Size pick = null;
        if (sizes != null) for (Size s : sizes) { int m = Math.max(s.getWidth(), s.getHeight()); if (maxSide > 0 && m > maxSide) continue; if (pick == null || s.getWidth() * (long) s.getHeight() > pick.getWidth() * (long) pick.getHeight()) pick = s; }
        if (pick == null && sizes != null && sizes.length > 0) { pick = sizes[0]; for (Size s : sizes) if (s.getWidth() * (long) s.getHeight() < pick.getWidth() * (long) pick.getHeight()) pick = s; }
        if (pick == null) pick = new Size(1280, 720);
        final Integer so = ch.get(CameraCharacteristics.SENSOR_ORIENTATION); final int orient = so == null ? 90 : so;
        final Size size = pick;

        final HandlerThread ht = new HandlerThread("flow-cam"); ht.start(); final Handler h = new Handler(ht.getLooper());
        final CountDownLatch done = new CountDownLatch(1);
        final AtomicReference<byte[]> out = new AtomicReference<byte[]>(); final AtomicReference<String> err = new AtomicReference<String>();
        final AtomicReference<CameraDevice> camRef = new AtomicReference<CameraDevice>(); final AtomicReference<CameraCaptureSession> sesRef = new AtomicReference<CameraCaptureSession>();
        final ImageReader reader = ImageReader.newInstance(size.getWidth(), size.getHeight(), ImageFormat.JPEG, 2);
        final SurfaceTexture tex = new SurfaceTexture(11); tex.setDefaultBufferSize(640, 480); final Surface preview = new Surface(tex);
        reader.setOnImageAvailableListener(new ImageReader.OnImageAvailableListener() {
            @Override public void onImageAvailable(ImageReader rd) {
                Image im = null;
                try { im = rd.acquireLatestImage(); if (im == null) return; ByteBuffer b = im.getPlanes()[0].getBuffer(); byte[] a = new byte[b.remaining()]; b.get(a); out.set(a); }
                catch (Throwable t) { err.set("Could not read the picture: " + t.getMessage()); }
                finally { if (im != null) im.close(); done.countDown(); }
            }
        }, h);
        try {
            cm.openCamera(id, new CameraDevice.StateCallback() {
                @Override public void onOpened(final CameraDevice cam) {
                    camRef.set(cam);
                    try {
                        cam.createCaptureSession(Arrays.asList(preview, reader.getSurface()), new CameraCaptureSession.StateCallback() {
                            @Override public void onConfigured(final CameraCaptureSession s) {
                                sesRef.set(s);
                                try {
                                    CaptureRequest.Builder pb = cam.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW); pb.addTarget(preview);
                                    pb.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
                                    if (flash.equals("on")) pb.set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_TORCH);
                                    s.setRepeatingRequest(pb.build(), null, h);
                                    h.postDelayed(new Runnable() { @Override public void run() {
                                        try {
                                            CaptureRequest.Builder sb = cam.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE); sb.addTarget(reader.getSurface());
                                            sb.set(CaptureRequest.JPEG_ORIENTATION, orient); sb.set(CaptureRequest.JPEG_QUALITY, (byte) quality);
                                            sb.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
                                            if (flash.equals("on")) { sb.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON_ALWAYS_FLASH); sb.set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_SINGLE); }
                                            else if (flash.equals("auto")) sb.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON_AUTO_FLASH);
                                            s.capture(sb.build(), null, h);
                                        } catch (Throwable t) { err.set("The camera would not take the picture: " + t.getMessage()); done.countDown(); }
                                    } }, warm);
                                } catch (Throwable t) { err.set("The camera would not start: " + t.getMessage()); done.countDown(); }
                            }
                            @Override public void onConfigureFailed(CameraCaptureSession s) { err.set("The camera could not be set up."); done.countDown(); }
                        }, h);
                    } catch (Throwable t) { err.set("The camera could not be set up: " + t.getMessage()); done.countDown(); }
                }
                @Override public void onDisconnected(CameraDevice cam) { if (out.get() == null) err.set("Android took the camera away (another app or the screen policy is using it)."); done.countDown(); }
                @Override public void onError(CameraDevice cam, int e) { err.set(camError(e)); done.countDown(); }
            }, h);
            if (!done.await(25, TimeUnit.SECONDS)) throw new Device.Err("D082", "The camera did not answer in time.", "Try again, or check no other app is using the camera.");
        } catch (CameraAccessException e) {
            throw new Device.Err("D083", e.getReason() == CameraAccessException.CAMERA_DISABLED ? "Android blocks the camera while Flow is in the background." : "Could not open the camera: " + e.getMessage(),
                    "Allow “Display over other apps” for Flow (Settings → Connections and access), keep the Flow notification on, and try again. If you use Shizuku, its page can grant this.", "camera");
        } finally {
            try { CameraCaptureSession s = sesRef.get(); if (s != null) s.close(); } catch (Throwable t) { /* ignore */ }
            try { CameraDevice d = camRef.get(); if (d != null) d.close(); } catch (Throwable t) { /* ignore */ }
            try { reader.close(); } catch (Throwable t) { /* ignore */ }
            try { preview.release(); tex.release(); } catch (Throwable t) { /* ignore */ }
            ht.quitSafely();
        }
        if (err.get() != null) throw new Device.Err("D084", err.get(), err.get().contains("background") || err.get().contains("policy") ? "Allow “Display over other apps” for Flow and keep its notification on." : null, "camera");
        byte[] jpg = out.get(); if (jpg == null) throw new Device.Err("D084", "No picture came back from the camera.");
        r.put("mime", "image/jpeg");
        JSONObject o = Storage.write(c, r, jpg, false);
        o.put("width", size.getWidth()).put("height", size.getHeight()).put("camera", front ? "front" : "back").put("bytes", (long) jpg.length);
        return o;
    }
    private static String camError(int e) {
        switch (e) {
            case 1: return "The camera is in use by another app.";
            case 2: return "The phone has too many cameras open already.";
            case 3: return "Android blocks the camera for Flow right now (it is in the background, or the camera is switched off in privacy settings).";
            case 4: return "The camera reported a hardware problem.";
            default: return "The camera service failed (" + e + ").";
        }
    }

    /* ---------------------------------------------------------------- microphone */
    static JSONObject record(Context c, JSONObject r) throws Exception {
        if (!has(c, "android.permission.RECORD_AUDIO")) throw new Device.Err("D085", "Flow does not have the Microphone permission.", "Allow Microphone for Flow, then run again.", "mic");
        int seconds = Math.max(1, Math.min(3600, r.optInt("seconds", 10))); boolean high = "high".equals(r.optString("quality", "standard"));
        File tmp = File.createTempFile("rec", ".m4a", c.getCacheDir()); MediaRecorder mr = new MediaRecorder(); stopRecording = false;
        try {
            mr.setAudioSource(MediaRecorder.AudioSource.MIC); mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4); mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            mr.setAudioSamplingRate(high ? 44100 : 22050); mr.setAudioEncodingBitRate(high ? 128000 : 64000); mr.setAudioChannels(1); mr.setOutputFile(tmp.getAbsolutePath());
            try { mr.prepare(); mr.start(); }
            catch (Exception e) { throw new Device.Err("D086", "Android blocks the microphone while Flow is in the background.", "Allow “Display over other apps” for Flow and keep its notification on. A phone call or another recording app can also hold the microphone.", "mic"); }
            long end = System.currentTimeMillis() + seconds * 1000L; while (System.currentTimeMillis() < end && !stopRecording) Thread.sleep(150);
            try { mr.stop(); } catch (RuntimeException e) { throw new Device.Err("D087", "Nothing was recorded.", "The microphone may have been taken by another app."); }
        } finally { try { mr.release(); } catch (Throwable t) { /* ignore */ } }
        try {
            byte[] data = new byte[(int) tmp.length()]; try (FileInputStream in = new FileInputStream(tmp)) { int off = 0, k; while (off < data.length && (k = in.read(data, off, data.length - off)) > 0) off += k; }
            r.put("mime", "audio/mp4");
            JSONObject o = Storage.write(c, r, data, false); o.put("seconds", seconds).put("bytes", (long) data.length); return o;
        } finally { tmp.delete(); }
    }
}
