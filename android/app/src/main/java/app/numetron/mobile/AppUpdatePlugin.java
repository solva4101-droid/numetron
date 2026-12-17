package app.numetron.mobile;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;

import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Plugin native In-App Self-Update (tanpa server/backend):
 * - getInfo: versi terpasang + status flag ENABLE_SELF_UPDATE.
 * - fetchText: GET metadata latest.json lewat HttpURLConnection (bebas CORS, ikuti redirect).
 * - downloadApk: unduh latest.apk ke cacheDir/updates dengan progress, verifikasi SHA-256,
 *   dan pakai ulang cache yang valid tanpa unduh ulang.
 * - installApk: verifikasi ulang checksum, minta izin REQUEST_INSTALL_PACKAGES bila perlu,
 *   lalu buka installer Android via FileProvider.
 * - cleanupCache: hapus APK cache yang versinya sudah terpasang / lebih lama + sisa .part.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private static final String UPDATES_DIR = "updates";
    private static final int CONNECT_TIMEOUT_MS = 20_000;
    private static final int READ_TIMEOUT_MS = 45_000;
    private static final int MAX_REDIRECTS = 5;
    private static final int MAX_METADATA_BYTES = 1_048_576; // 1 MB
    private static final long MAX_APK_BYTES = 30L * 1024L * 1024L; // batas aman > target 20 MB
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    // ------------------------------------------------------------------ info

    private long installedVersionCode() throws PackageManager.NameNotFoundException {
        PackageInfo info = getContext()
            .getPackageManager()
            .getPackageInfo(getContext().getPackageName(), 0);
        return PackageInfoCompat.getLongVersionCode(info);
    }

    @PluginMethod
    public void getInfo(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            String packageName = getContext().getPackageName();
            PackageInfo info = pm.getPackageInfo(packageName, 0);
            JSObject result = new JSObject();
            result.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
            result.put("versionName", info.versionName != null ? info.versionName : "");
            result.put("packageName", packageName);
            result.put("selfUpdateEnabled", BuildConfig.ENABLE_SELF_UPDATE);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Gagal membaca info aplikasi: " + e.getMessage(), "INFO_FAILED", e);
        }
    }

    // ----------------------------------------------------------- fetch metadata

    @PluginMethod
    public void fetchText(PluginCall call) {
        if (!BuildConfig.ENABLE_SELF_UPDATE) {
            call.reject("Fitur pembaruan dinonaktifkan pada build ini.", "SELF_UPDATE_DISABLED");
            return;
        }
        String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("Alamat pembaruan kosong.", "INVALID_URL");
            return;
        }
        final String targetUrl = url.trim();
        EXECUTOR.execute(() -> {
            Exception lastError = null;
            for (int attempt = 0; attempt < 2; attempt++) {
                HttpURLConnection conn = null;
                try {
                    conn = openFollowingRedirects(targetUrl);
                    if (conn == null) {
                        call.reject("Alamat pembaruan tidak valid.", "INVALID_URL");
                        return;
                    }
                    int status = conn.getResponseCode();
                    if (status != 200) {
                        call.reject("Server membalas HTTP " + status + ".", "HTTP_" + status);
                        return;
                    }
                    String body = readStreamLimited(conn.getInputStream(), MAX_METADATA_BYTES);
                    JSObject result = new JSObject();
                    result.put("body", body);
                    result.put("status", status);
                    call.resolve(result);
                    return;
                } catch (IOException e) {
                    lastError = e;
                    if (attempt == 0) {
                        try {
                            Thread.sleep(350);
                        } catch (InterruptedException ignored) {
                            Thread.currentThread().interrupt();
                        }
                    }
                } catch (Exception e) {
                    call.reject("Gagal menghubungi server pembaruan: " + safeMessage(e), "NETWORK_ERROR", e);
                    return;
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
            Exception e = lastError != null ? lastError : new IOException("Koneksi gagal");
            call.reject("Gagal menghubungi server pembaruan: " + safeMessage(e), "NETWORK_ERROR", e);
        });
    }

    // ---------------------------------------------------------- download APK

    @PluginMethod
    public void downloadApk(PluginCall call) {
        if (!BuildConfig.ENABLE_SELF_UPDATE) {
            call.reject("Fitur pembaruan dinonaktifkan pada build ini.", "SELF_UPDATE_DISABLED");
            return;
        }
        String url = call.getString("url");
        Long versionCodeRaw = call.getLong("versionCode", -1L);
        long versionCode = versionCodeRaw != null ? versionCodeRaw : -1L;
        String shaRaw = call.getString("sha256", "");
        Long expectedSizeRaw = call.getLong("expectedSize", -1L);
        long expectedSize = expectedSizeRaw != null ? expectedSizeRaw : -1L;

        if (url == null || url.trim().isEmpty() || versionCode <= 0 || shaRaw == null || shaRaw.length() != 64) {
            call.reject("Parameter unduhan tidak lengkap.", "INVALID_ARGS");
            return;
        }
        final String expectedSha = shaRaw.toLowerCase(Locale.ROOT);
        final String downloadUrl = url.trim();
        if (expectedSize > MAX_APK_BYTES) {
            call.reject("Ukuran APK melebihi batas aman.", "APK_TOO_LARGE");
            return;
        }

        EXECUTOR.execute(() -> {
            File dir = new File(getContext().getCacheDir(), UPDATES_DIR);
            File target = new File(dir, "numetron-" + versionCode + ".apk");
            File tmp = new File(dir, "numetron-" + versionCode + ".apk.part");
            HttpURLConnection conn = null;
            try {
                if (!dir.exists() && !dir.mkdirs()) {
                    call.reject("Tidak dapat membuat folder cache pembaruan.", "STORAGE_ERROR");
                    return;
                }

                // Cache reuse: file untuk versi ini sudah ada dan checksum-nya cocok.
                if (target.exists() && target.isFile() && expectedSha.equals(sha256Of(target))) {
                    emitProgress(versionCode, 100, target.length(), target.length());
                    call.resolve(downloadResult(target, target.length(), expectedSha, true));
                    return;
                }
                if (target.exists()) {
                    // ignore delete failure; akan ditimpa di bawah
                    //noinspection ResultOfMethodCallIgnored
                    target.delete();
                }
                if (tmp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                }

                conn = openFollowingRedirects(downloadUrl);
                if (conn == null) {
                    call.reject("Alamat unduhan tidak valid.", "INVALID_URL");
                    return;
                }
                int status = conn.getResponseCode();
                if (status != 200) {
                    call.reject("Server membalas HTTP " + status + " saat mengunduh APK.", "HTTP_" + status);
                    return;
                }
                long total = conn.getContentLengthLong();
                if (expectedSize > 0 && total > 0 && total != expectedSize) {
                    call.reject("Ukuran APK di server tidak sesuai metadata.", "SIZE_MISMATCH");
                    return;
                }
                long maxAllowed = expectedSize > 0 ? expectedSize : MAX_APK_BYTES;
                if (total > maxAllowed) {
                    call.reject("Ukuran APK melebihi batas aman.", "APK_TOO_LARGE");
                    return;
                }

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long downloaded = 0;
                int lastPct = -1;
                byte[] buffer = new byte[64 * 1024];
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmp)) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        digest.update(buffer, 0, read);
                        downloaded += read;
                        if (downloaded > maxAllowed) {
                            throw new IOException("Ukuran APK melebihi batas aman");
                        }
                        if (total > 0) {
                            int pct = (int) Math.min(99L, (downloaded * 100L) / total);
                            if (pct != lastPct) {
                                lastPct = pct;
                                emitProgress(versionCode, pct, downloaded, total);
                            }
                        }
                    }
                    out.flush();
                }

                String actualSha = toHex(digest.digest());
                if (!expectedSha.equals(actualSha)) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                    call.reject(
                        "Checksum SHA-256 tidak cocok. File unduhan dihapus; coba unduh ulang.",
                        "CHECKSUM_MISMATCH"
                    );
                    return;
                }
                if (expectedSize > 0 && downloaded != expectedSize) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                    call.reject("Ukuran file unduhan tidak sesuai metadata.", "SIZE_MISMATCH");
                    return;
                }
                if (!tmp.renameTo(target)) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                    call.reject("Gagal menyimpan file pembaruan ke cache.", "STORAGE_ERROR");
                    return;
                }

                emitProgress(versionCode, 100, downloaded, total > 0 ? total : downloaded);
                call.resolve(downloadResult(target, downloaded, actualSha, false));
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                if (tmp.exists()) tmp.delete();
                call.reject("Unduhan gagal: " + safeMessage(e), "DOWNLOAD_FAILED", e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private JSObject downloadResult(File file, long size, String sha, boolean fromCache) {
        JSObject result = new JSObject();
        result.put("path", file.getAbsolutePath());
        result.put("sizeBytes", size);
        result.put("sha256", sha);
        result.put("fromCache", fromCache);
        return result;
    }

    private void emitProgress(long versionCode, int progress, long downloaded, long total) {
        JSObject data = new JSObject();
        data.put("versionCode", versionCode);
        data.put("progress", progress);
        data.put("downloadedBytes", downloaded);
        data.put("totalBytes", total);
        notifyListeners("downloadProgress", data);
    }

    // ------------------------------------------------------------ install APK

    @PluginMethod
    public void installApk(PluginCall call) {
        if (!BuildConfig.ENABLE_SELF_UPDATE) {
            call.reject("Fitur pembaruan dinonaktifkan pada build ini.", "SELF_UPDATE_DISABLED");
            return;
        }
        Long versionCodeRaw = call.getLong("versionCode", -1L);
        long versionCode = versionCodeRaw != null ? versionCodeRaw : -1L;
        String shaRaw = call.getString("sha256", "");
        if (versionCode <= 0) {
            call.reject("Versi pembaruan tidak valid.", "INVALID_ARGS");
            return;
        }

        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("Aplikasi tidak sedang aktif.", "NO_ACTIVITY");
            return;
        }

        final String expectedSha = shaRaw != null ? shaRaw.toLowerCase(Locale.ROOT) : "";
        File file = new File(new File(getContext().getCacheDir(), UPDATES_DIR), "numetron-" + versionCode + ".apk");

        if (!file.exists() || !file.isFile()) {
            call.reject("File pembaruan belum diunduh.", "NOT_DOWNLOADED");
            return;
        }

        try {
            if (expectedSha.length() == 64 && !expectedSha.equals(sha256Of(file))) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                call.reject(
                    "File pembaruan di cache rusak (checksum tidak cocok). Silakan unduh ulang.",
                    "CHECKSUM_MISMATCH"
                );
                return;
            }
        } catch (Exception e) {
            call.reject("Gagal memeriksa checksum file pembaruan: " + safeMessage(e), "CHECKSUM_FAILED", e);
            return;
        }

        // Android 8+: perlu izin "Install unknown apps" per aplikasi.
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            activity.runOnUiThread(() -> {
                try {
                    Intent settingsIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())
                    );
                    settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(settingsIntent);
                    JSObject result = new JSObject();
                    result.put("launched", false);
                    result.put("needsPermission", true);
                    call.resolve(result);
                } catch (Exception e) {
                    call.reject(
                        "Tidak dapat membuka pengaturan izin pemasangan: " + safeMessage(e),
                        "PERMISSION_SCREEN_FAILED",
                        e
                    );
                }
            });
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                Uri apkUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    file
                );
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                intent.setClipData(ClipData.newRawUri("numetron-update", apkUri));
                getContext().startActivity(intent);

                JSObject result = new JSObject();
                result.put("launched", true);
                result.put("needsPermission", false);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Gagal membuka installer: " + safeMessage(e), "INSTALL_FAILED", e);
            }
        });
    }

    // ------------------------------------------------------------ cleanup cache

    @PluginMethod
    public void cleanupCache(PluginCall call) {
        try {
            long currentVersionCode = installedVersionCode();
            File dir = new File(getContext().getCacheDir(), UPDATES_DIR);
            int removed = 0;
            long freed = 0;
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (!f.isFile()) continue;
                    String name = f.getName();
                    boolean stale = false;
                    if (name.endsWith(".part")) {
                        stale = true;
                    } else if (name.startsWith("numetron-") && name.endsWith(".apk")) {
                        String versionPart = name.substring("numetron-".length(), name.length() - ".apk".length());
                        try {
                            long fileVersionCode = Long.parseLong(versionPart);
                            // Sudah terpasang (atau lebih lama) tidak perlu disimpan lagi.
                            stale = fileVersionCode <= currentVersionCode;
                        } catch (NumberFormatException ignored) {
                            stale = true;
                        }
                    }
                    if (stale) {
                        long length = f.length();
                        if (f.delete()) {
                            removed++;
                            freed += length;
                        }
                    }
                }
            }
            JSObject result = new JSObject();
            result.put("removed", removed);
            result.put("freedBytes", freed);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Gagal membersihkan cache pembaruan: " + safeMessage(e), "CLEANUP_FAILED", e);
        }
    }

    // ------------------------------------------------------------------ helpers

    /** Membuka koneksi HTTPS sambil mengikuti redirect 301/302/303/307/308 secara manual. */
    private HttpURLConnection openFollowingRedirects(String url) throws IOException {
        String current = url;
        for (int redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
            URL parsed = new URL(current);
            String protocol = parsed.getProtocol();
            if (!"https".equalsIgnoreCase(protocol)) {
                return null;
            }
            HttpURLConnection conn = (HttpURLConnection) parsed.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestProperty("User-Agent", "Numetron-Android");
            conn.setRequestProperty("Connection", "close");
            if (redirect == 0) {
                conn.setRequestProperty("Cache-Control", "no-cache");
            }
            int status = conn.getResponseCode();
            if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IOException("Pengalihan tanpa tujuan");
                }
                current = new URL(parsed, location.trim()).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("Terlalu banyak pengalihan");
    }

    private static String readStreamLimited(InputStream in, int maxBytes) throws IOException {
        try (InputStream stream = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int total = 0;
            int read;
            while ((read = stream.read(buffer)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IOException("Metadata terlalu besar");
                }
                out.write(buffer, 0, read);
            }
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static String sha256Of(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[64 * 1024];
        try (FileInputStream in = new FileInputStream(file)) {
            int read;
            while ((read = in.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        return toHex(digest.digest());
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    private static String safeMessage(Exception e) {
        String msg = e.getMessage();
        return msg != null && !msg.trim().isEmpty() ? msg : e.getClass().getSimpleName();
    }
}
