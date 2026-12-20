package com.criminalrp.game;

import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

// Обновление игры из самого приложения: скачивает новый APK и открывает системный установщик.
@CapacitorPlugin(name = "VxUpdate")
public class VxUpdatePlugin extends Plugin {
  private volatile boolean busy = false;

  private void js(String code) {
    getActivity().runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(code, null));
  }

  @PluginMethod
  public void install(PluginCall call) {
    String url = call.getString("url");
    if (url == null || !url.startsWith("https://")) { call.reject("bad url"); return; }
    if (busy) { call.resolve(); return; }
    busy = true;
    call.resolve();
    new Thread(() -> {
      try {
        File dir = new File(getContext().getCacheDir(), "update");
        dir.mkdirs();
        File apk = new File(dir, "Vexorium-update.apk");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
        long total = c.getContentLength();
        try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(apk)) {
          byte[] buf = new byte[65536];
          long done = 0, last = 0;
          int n;
          while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            done += n;
            long now = System.currentTimeMillis();
            if (total > 0 && now - last > 200) { last = now; js("window.vxUpdateProgress&&vxUpdateProgress(" + ((double) done / total) + ")"); }
          }
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        js("window.vxUpdateDone&&vxUpdateDone()");
      } catch (Exception e) {
        js("window.vxUpdateError&&vxUpdateError(" + JSONObject.quote(String.valueOf(e.getMessage())) + ")");
      } finally {
        busy = false;
      }
    }).start();
  }
}
