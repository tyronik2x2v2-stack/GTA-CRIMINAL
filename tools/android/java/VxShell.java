package com.criminalrp.game;

import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

// Оболочка Android: отдаёт странице скачанные файлы вместо встроенных и выполняет команды лаунчера.
// Сообщения те же, что у iPhone и ПК: booted, patch, map, verify, shell.
class VxShell {
  static final String APK_URL = "https://github.com/tyronik2x2v2-stack/Vexorium/releases/latest/download/Vexorium.apk";
  private static volatile VxShell current; // действующий экран: для ответа установщика и загрузок, начатых до сбоя страницы
  private static String gone = ""; // почему закрылась страница игры; отдаётся новой странице один раз
  private static boolean waiting; // страницу закрыли, пока игра была свёрнута
  private static int crashes;
  private static long goneAt;

  private final AppCompatActivity act;
  private final Bridge bridge;
  private final VxCore core;
  private long last;

  VxShell(Bridge bridge) {
    this.bridge = bridge;
    act = bridge.getActivity();
    // noBackup: сотни мегабайт карты не должны попасть в облачную копию
    core = new VxCore(new File(act.getNoBackupFilesDir(), "vx"), asset("vxkey.txt"), (n) -> {
      try (InputStream in = act.getAssets().open("public/" + n)) { return VxCore.all(in, Long.MAX_VALUE); }
    });
    current = this;
  }

  private String asset(String n) {
    try (InputStream in = act.getAssets().open(n)) { return new String(VxCore.all(in, 1000), "UTF-8"); } catch (IOException e) { return ""; }
  }

  // вызывается до загрузки страницы (VxUpdatePlugin.load)
  void attach() {
    bridge.setWebViewClient(new Client(bridge));
    bridge.getWebView().addJavascriptInterface(this, "VxNative");
  }

  private void js(String code) {
    VxShell to = current;
    to.act.runOnUiThread(() -> { if (!to.act.isDestroyed()) to.bridge.getWebView().evaluateJavascript(code, null); });
  }
  private static String q(String s) { return JSONObject.quote(String.valueOf(s)); }
  private boolean often() { long n = System.currentTimeMillis(); if (n - last < 200) return true; last = n; return false; }
  private void reload() {
    act.runOnUiThread(() -> { bridge.getWebView().clearCache(true); bridge.getWebView().loadUrl(bridge.getLocalUrl()); });
  }

  @JavascriptInterface
  public String info() {
    String c;
    synchronized (VxShell.class) { c = gone; gone = ""; }
    return "{\"patch\":" + VxCore.SHELL + ",\"need\":" + core.need() + ",\"open\":" + core.open() + (c.isEmpty() ? "" : ",\"crash\":" + c) + "}";
  }

  // Страница игры закрыта: сама упала (didCrash) или её убрала система, которой не хватило памяти.
  // Без этой обработки Android закрывал всё приложение без объяснений. Мёртвую страницу оживить нельзя — экран создаётся заново.
  private boolean pageGone(boolean crash) {
    long now = System.currentTimeMillis();
    boolean active = act.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED);
    if (now - goneAt > 600000) crashes = 0;
    goneAt = now;
    synchronized (VxShell.class) { gone = active ? "{\"memory\":" + !crash + "}" : "{\"memory\":false,\"away\":true}"; }
    if (!active) { waiting = true; return true; } // откроем, когда игрок вернётся
    if (++crashes <= 3) { act.recreate(); return true; }
    crashes = 0;
    new AlertDialog.Builder(act).setCancelable(false).setTitle("Игра несколько раз закрылась")
      .setMessage(crash ? "Страница игры закрывается из-за сбоя." : "Системе не хватает памяти на игру. Закройте другие приложения.")
      .setPositiveButton("Открыть снова", (d, w) -> act.recreate()).show();
    return true;
  }
  static boolean takeWaiting() { boolean w = waiting; waiting = false; return w; }

  @JavascriptInterface
  public void post(String msg) {
    final JSONObject m;
    try { m = new JSONObject(msg); } catch (Exception e) { return; }
    new Thread(() -> run(m.optString("a"), m.optString("k"))).start();
  }

  private void run(String a, String k0) {
    switch (a) {
      case "booted": core.booted(); break;
      case "key": js("window.vxKeyDone&&vxKeyDone(" + core.setKey(k0) + ")"); break;
      case "patch":
        try {
          core.patch((k, t) -> { if (!often()) js("window.vxUpdateProgress&&vxUpdateProgress(" + k + ")"); });
          js("window.vxPatchDone&&vxPatchDone()");
          try { Thread.sleep(900); } catch (InterruptedException e) { /* сразу */ }
          reload();
        } catch (Throwable e) { js("window.vxUpdateError&&vxUpdateError(" + q(VxCore.why(e)) + ")"); }
        break;
      case "map":
        try {
          core.install((k, t) -> { if (!often()) js("window.vxMapProgress&&vxMapProgress(" + k + "," + q(t) + ")"); });
          js("window.vxMapDone&&vxMapDone()");
        } catch (Throwable e) { js("window.vxMapError&&vxMapError(" + q(VxCore.why(e)) + ")"); }
        break;
      case "verify":
        if (!core.verifyGame()) { reload(); break; }
        int bad = core.verifyFiles((k, t) -> { if (!often()) js("window.vxVerifyProgress&&vxVerifyProgress(" + k + ")"); });
        js("window.vxVerifyDone&&vxVerifyDone({game:0,map:" + bad + "})");
        break;
      case "shell":
        try {
          File apk = new File(act.getCacheDir(), "update/Vexorium.apk");
          apk.delete();
          new File(apk.getPath() + ".part").delete();
          VxCore.fetch(APK_URL, apk, -1, (k, t) -> { if (!often()) js("window.vxUpdateProgress&&vxUpdateProgress(" + k + ")"); });
          install(apk);
        } catch (Throwable e) { js("window.vxUpdateError&&vxUpdateError(" + q(VxCore.why(e)) + ")"); }
        break;
      default:
    }
  }

  // Новая оболочка. Android 12 и новее ставит обновление самого себя без вопросов, если игре разрешена установка приложений;
  // иначе система покажет своё окно. Подпись APK проверяет система.
  private void install(File apk) throws IOException {
    PackageInstaller pi = act.getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    sp.setAppPackageName(act.getPackageName());
    if (Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
    int id = pi.createSession(sp);
    try (PackageInstaller.Session s = pi.openSession(id)) {
      try (InputStream in = new FileInputStream(apk); OutputStream o = s.openWrite("vexorium", 0, apk.length())) {
        byte[] b = new byte[262144];
        for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
        s.fsync(o);
      }
      apk.delete();
      js("window.vxUpdateInstall&&vxUpdateInstall()");
      try { Thread.sleep(1500); } catch (InterruptedException e) { /* сразу */ }
      int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
      s.commit(PendingIntent.getBroadcast(act, id, new Intent(act, Result.class), flags).getIntentSender());
    }
  }

  public static class Result extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent i) {
      int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
      if (st == PackageInstaller.STATUS_SUCCESS) { // уже новая программа: открываем игру снова, если система позволяет
        try { ctx.startActivity(ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName())); } catch (Exception e) { /* откроет игрок */ }
        return;
      }
      if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
        Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
        if (ask != null) ctx.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return;
      }
      if (current != null) current.js("window.vxUpdateError&&vxUpdateError(" + q(st == PackageInstaller.STATUS_FAILURE_ABORTED ? "установка отменена"
        : st == PackageInstaller.STATUS_FAILURE_STORAGE ? "не хватает места на устройстве" : "система не установила обновление (" + st + ")") + ")");
    }
  }

  // Capacitor умеет отдавать либо APK, либо одну папку целиком, поэтому скачанные файлы подставляем сами
  private class Client extends BridgeWebViewClient {
    Client(Bridge b) { super(b); }

    @Override
    public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
      super.onRenderProcessGone(v, d);
      return pageGone(d.didCrash());
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl();
      if (bridge.getHost().equals(u.getHost()) && u.getPath() != null) {
        String n = u.getPath().length() < 2 ? "index.html" : u.getPath().substring(1);
        File f = core.find(n);
        if (f != null) {
          try { return answer(n, f, r.getRequestHeaders().get("Range")); } catch (IOException e) { /* отдаст Capacitor */ }
        } else if (n.startsWith("assets/gtasa/") || n.startsWith("assets/gta/")) {
          return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }
      }
      return super.shouldInterceptRequest(v, r);
    }

    private WebResourceResponse answer(String n, File f, String range) throws IOException {
      String type = mime(n);
      boolean text = type.startsWith("text/") || type.endsWith("json");
      Map<String, String> h = new HashMap<>();
      h.put("Cache-Control", "no-cache");
      h.put("Accept-Ranges", "bytes");
      InputStream in = new FileInputStream(f);
      if (n.endsWith(".html")) return new WebResourceResponse(type, "UTF-8", 200, "OK", h, bridge.getLocalServer().getJavaScriptInjectedStream(in));
      long len = f.length();
      java.util.regex.Matcher m = range == null ? null : java.util.regex.Pattern.compile("bytes=(\\d+)-(\\d*)").matcher(range);
      if (m != null && m.matches()) {
        long a = Long.parseLong(m.group(1)), b = m.group(2).isEmpty() ? len - 1 : Math.min(Long.parseLong(m.group(2)), len - 1);
        if (a <= b) {
          for (long k = a; k > 0; ) { long s = in.skip(k); if (s <= 0) break; k -= s; }
          h.put("Content-Range", "bytes " + a + "-" + b + "/" + len);
          h.put("Content-Length", String.valueOf(b - a + 1));
          return new WebResourceResponse(type, text ? "UTF-8" : null, 206, "Partial Content", h, new Limited(in, b - a + 1));
        }
      }
      h.put("Content-Length", String.valueOf(len));
      return new WebResourceResponse(type, text ? "UTF-8" : null, 200, "OK", h, in);
    }
  }

  private static class Limited extends FilterInputStream {
    private long left;
    Limited(InputStream in, long n) { super(in); left = n; }
    @Override public int read() throws IOException { if (left <= 0) return -1; int c = super.read(); if (c >= 0) left--; return c; }
    @Override public int read(byte[] b, int o, int n) throws IOException {
      if (left <= 0) return -1;
      int k = super.read(b, o, (int) Math.min(n, left));
      if (k > 0) left -= k;
      return k;
    }
    @Override public int available() throws IOException { return (int) Math.min(super.available(), left); }
  }

  private static String mime(String n) {
    switch (n.substring(n.lastIndexOf('.') + 1).toLowerCase()) {
      case "html": return "text/html";
      case "js": case "mjs": return "text/javascript";
      case "css": return "text/css";
      case "json": return "application/json";
      case "webmanifest": return "application/manifest+json";
      case "png": return "image/png";
      case "jpg": case "jpeg": return "image/jpeg";
      case "webp": return "image/webp";
      case "svg": return "image/svg+xml";
      case "glb": return "model/gltf-binary";
      case "wav": return "audio/wav";
      case "mp3": return "audio/mpeg";
      case "m4a": return "audio/mp4";
      case "ogg": return "audio/ogg";
      default: return "application/octet-stream";
    }
  }
}
