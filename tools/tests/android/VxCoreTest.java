package com.criminalrp.game;

import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.util.zip.CRC32;
import java.util.zip.Deflater;

// Установка карты и причины сбоев оболочки Android на обычной Java: tools/tests/android/run.sh
class VxCoreTest {
  static int bad;
  static void ok(String what, boolean c, Object info) { System.out.println((c ? "ОК   " : "СБОЙ ") + what + (c ? "" : " — " + info)); if (!c) bad++; }
  static void le(ByteArrayOutputStream o, long v, int n) { for (int i = 0; i < n; i++) o.write((int) (v >> 8 * i)); }

  static byte[] pack(StringBuilder sums, String... files) throws Exception {
    ByteArrayOutputStream o = new ByteArrayOutputStream();
    o.write("VXMAP01\n".getBytes("UTF-8"));
    for (int v : new int[] { 1, 1, 1, files.length / 2 }) le(o, v, 4);
    for (int i = 0; i < files.length; i += 2) {
      byte[] n = files[i].getBytes("UTF-8"), d = files[i + 1].getBytes("UTF-8"), z = new byte[d.length + 64];
      Deflater f = new Deflater(9, true);
      f.setInput(d); f.finish();
      int len = f.deflate(z);
      CRC32 c = new CRC32(); c.update(d);
      le(o, n.length, 2); le(o, d.length, 4); le(o, len, 4); le(o, c.getValue(), 4);
      o.write(n); o.write(z, 0, len);
      sums.append(VxCore.sum(d)).append(' ').append(files[i]).append('\n');
    }
    return o.toByteArray();
  }
  static String fails(java.util.concurrent.Callable<?> f) { try { f.call(); return ""; } catch (Throwable e) { return VxCore.why(e); } }

  static int hits, mode; // 0 — отдаёт файл, 503 — ошибка, 1 — обрыв на середине без докачки
  public static void main(String[] a) throws Exception {
    // причины
    ok("ENOSPC — место", VxCore.disk(new IOException("write failed: ENOSPC (No space left on device)")).getMessage().contains("места"), "");
    ok("EACCES — доступ", VxCore.disk(new IOException("open failed: EACCES (Permission denied)")).getMessage().contains("нет доступа"), "");
    String s = VxCore.disk(new IOException("rename")).getMessage();
    ok("неизвестный сбой записи — не место и не память", !s.contains("места") && !s.contains("память"), s);
    s = VxCore.why(new OutOfMemoryError());
    ok("OutOfMemoryError — память", s.contains("память"), s);
    s = fails(() -> { VxCore.write(new File("/dev/full"), new byte[10]); return 0; });
    ok("настоящий ENOSPC", s.equals("не хватает места на устройстве"), s);
    ok("таймаут — не «нет сети»", VxCore.net(new java.net.SocketTimeoutException()).contains("вовремя"), "");
    ok("нет DNS — нет сети", VxCore.net(new java.net.UnknownHostException()).equals("нет сети"), "");
    ok("сервер выключен", VxCore.net(new java.net.ConnectException("Connection refused")).contains("недоступен"), "");

    StringBuilder sums = new StringBuilder();
    byte[] b = pack(sums, "hd/1.bin", "ячейка карты", "manifest.json", "M");
    HttpServer h = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    h.createContext("/", (x) -> {
      hits++;
      if (mode == 503) { x.sendResponseHeaders(503, -1); x.close(); return; }
      x.sendResponseHeaders(200, b.length);
      if (mode == 1) { x.getResponseBody().write(b, 0, b.length / 2); x.getResponseBody().flush(); }
      else x.getResponseBody().write(b);
      x.close();
    });
    h.start();
    String url = "http://127.0.0.1:" + h.getAddress().getPort() + "/m";
    String list = "{\"packs\":[{\"id\":\"map1\",\"url\":\"" + url + "\",\"size\":" + b.length + ",\"sha\":\"" + VxCore.sum(b) + "\",\"list\":\"" + VxCore.sum(sums.toString().getBytes("UTF-8")) + "\",\"dir\":\"gtasa\"}]}";
    File root = Files.createTempDirectory("vx").toFile();
    VxCore.Base base = (n) -> { if (n.equals("assets/private.json")) return list.getBytes("UTF-8"); throw new IOException("нет " + n); };
    VxCore c = new VxCore(root, "", base);
    ok("карта нужна", c.need() == b.length, c.need());

    mode = 503;
    s = fails(() -> { c.install((k, t) -> { }); return 0; });
    ok("ошибка сервера названа ошибкой сервера", s.contains("HTTP 503"), s);
    mode = 1; hits = 0;
    s = fails(() -> { c.install((k, t) -> { }); return 0; });
    ok("обрыв без докачки заканчивается", s.contains("прервалось") && hits <= 12, s + " " + hits);

    mode = 0; hits = 0;
    File block = new File(root, "files/gtasa/hd");
    block.getParentFile().mkdirs(); block.createNewFile(); // папку создать нельзя
    s = fails(() -> { c.install((k, t) -> { }); return 0; });
    ok("сбой записи — не место и не повреждённый файл", !s.isEmpty() && !s.contains("места") && !s.contains("повреждён"), s);
    ok("недоставленная карта не отмечена установленной", c.need() > 0, c.need());
    block.delete();
    s = fails(() -> { c.install((k, t) -> { }); return 0; });
    ok("скачанная часть второй раз не качается", s.isEmpty() && hits == 1, s + " " + hits);

    VxCore again = new VxCore(root, "", base); // перезапуск приложения
    ok("после перезапуска карта на месте", again.need() == 0 && again.find("assets/gtasa/manifest.json") != null, again.need());
    s = fails(() -> { again.install((k, t) -> { }); return 0; });
    ok("установленная карта не качается", s.isEmpty() && hits == 1, s + " " + hits);
    VxCore.write(new File(root, "files/gtasa/manifest.json"), new byte[] { 1 });
    ok("порча найдена", again.verifyFiles((k, t) -> { }) == 1 && again.need() == b.length, again.need());
    s = fails(() -> { again.install((k, t) -> { }); return 0; });
    ok("испорченная часть восстановлена", s.isEmpty() && hits == 2 && again.need() == 0 && new FileInputStream(again.find("assets/gtasa/manifest.json")).read() == 'M', s);
    h.stop(0);
    System.out.println(bad == 0 ? "ВСЁ ОК" : "СБОЕВ: " + bad);
    System.exit(bad == 0 ? 0 : 1);
  }
}
