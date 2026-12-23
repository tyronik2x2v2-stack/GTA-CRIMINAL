package com.criminalrp.game;

import android.os.Build;
import android.os.Bundle;
import android.view.DisplayCutout;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.IOException;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(VxUpdatePlugin.class);
    dropOldCache();
    super.onCreate(savedInstanceState);
    // игра: экран не гаснет
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    // рисуем и в области выреза (чёлки) — интерфейс сам отступает по safe-area
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      WindowManager.LayoutParams lp = getWindow().getAttributes();
      lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
      getWindow().setAttributes(lp);
    }
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    hideSystemBars();
  }

  // Прежние версии хранили копию игры в кэше страницы (service worker), и он отдавал старые файлы вместо обновлённых.
  // Удаляем один раз, до запуска WebView; сохранения (localStorage) лежат отдельно.
  private void dropOldCache() {
    File mark = new File(getNoBackupFilesDir(), "sw-cleared");
    if (mark.exists()) return;
    VxCore.wipe(new File(getApplicationInfo().dataDir, "app_webview/Default/Service Worker"));
    try { mark.createNewFile(); } catch (IOException e) { /* повторим при следующем запуске */ }
  }

  @Override
  public void onResume() {
    super.onResume();
    if (VxShell.takeWaiting()) { recreate(); return; } // пока игра была свёрнута, система выгрузила её страницу
    hideSystemBars();
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) {
      hideSystemBars();
      sendCutout();
    }
  }

  // полноэкранный режим: без строки состояния (батарея, часы) и без панели навигации;
  // свайп от края показывает их ненадолго
  private void hideSystemBars() {
    WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    c.hide(WindowInsetsCompat.Type.systemBars());
  }

  // размеры выреза → CSS-переменные --cut-* (если WebView не отдаёт env(safe-area-inset-*))
  private void sendCutout() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P || bridge == null) return;
    final View decor = getWindow().getDecorView();
    decor.postDelayed(() -> {
      WindowInsets wi = decor.getRootWindowInsets();
      DisplayCutout dc = wi != null ? wi.getDisplayCutout() : null;
      float d = getResources().getDisplayMetrics().density;
      int l = 0, r = 0, t = 0, b = 0;
      if (dc != null) {
        l = Math.round(dc.getSafeInsetLeft() / d);
        r = Math.round(dc.getSafeInsetRight() / d);
        t = Math.round(dc.getSafeInsetTop() / d);
        b = Math.round(dc.getSafeInsetBottom() / d);
      }
      WebView wv = bridge.getWebView();
      if (wv == null) return;
      String js = "(function(){var c={l:" + l + ",r:" + r + ",t:" + t + ",b:" + b + "};"
        + "try{localStorage.setItem('vx_cut',JSON.stringify(c));}catch(e){}"
        + "if(window.vxSetCutout)window.vxSetCutout(c);else{var s=document.documentElement.style;"
        + "for(var k in c)s.setProperty('--cut-'+k,c[k]+'px');}})()";
      wv.evaluateJavascript(js, null);
    }, 400);
  }
}
