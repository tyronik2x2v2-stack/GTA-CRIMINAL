package com.criminalrp.game;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.CRC32;
import java.util.zip.Inflater;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONObject;

// Обновление игры по частям, как на ПК (tools/pc/patch.go и packs.go).
// update/<версия>/ — изменившиеся файлы игры, они важнее встроенных в APK; не дошло до меню 3 раза — возврат к встроенной версии.
// files/gtasa, files/gta — пакеты карты и ресурсов GTA SA из assets/private.json (совместимость с private.enc сохранена).
class VxCore {
  static final int SHELL = 4; // растёт, когда обновлению нужна новая оболочка (см. SHELLS в tools/build-version.mjs)
  static final String PATCH_URL = "https://raw.githubusercontent.com/tyronik2x2v2-stack/Vexorium/main/www/";
  static final String SECURE = "https://";
  static final int STALL = 45000;

  interface Base { byte[] read(String name) throws IOException; } // файл, встроенный в APK
  interface Progress { void at(double k, String text); }
  static class Fail extends Exception { Fail(String m) { super(m); } }

  // ===== причины сбоев =====
  // «Не хватает места» и «нет сети» пишем, только если об этом сказала система: раньше так назывался любой сбой записи и связи
  static String why(Throwable e) {
    if (e instanceof Fail) return e.getMessage();
    if (e instanceof OutOfMemoryError) return "система не выделила игре память, закройте другие приложения и повторите";
    if (e instanceof IOException) return disk((IOException) e).getMessage();
    return "сбой оболочки (" + e + ")";
  }
  private static boolean says(Throwable e, String... words) {
    for (int i = 0; e != null && i < 6; e = e.getCause(), i++) {
      String m = String.valueOf(e.getMessage());
      for (String w : words) if (m.contains(w)) return true;
    }
    return false;
  }
  static Fail disk(IOException e) {
    return new Fail(says(e, "ENOSPC", "EDQUOT", "No space left", "quota exceeded") ? "не хватает места на устройстве"
      : says(e, "ENOMEM", "Cannot allocate memory") ? "система не выделила память"
      : says(e, "EACCES", "EPERM", "EROFS", "Permission denied", "Read-only") ? "нет доступа к папке игры"
      : says(e, "EMFILE", "Too many open files") ? "открыто слишком много файлов"
      : says(e, "EIO", "Input/output error") ? "накопитель сообщил об ошибке чтения или записи"
      : "не удалось записать или прочитать файл на устройстве");
  }
  static String net(IOException e) {
    if (e instanceof java.net.SocketTimeoutException) return "сервер файлов не ответил вовремя";
    if (e instanceof java.net.UnknownHostException || says(e, "ENETUNREACH", "Network is unreachable")) return "нет сети";
    if (e instanceof javax.net.ssl.SSLHandshakeException || e instanceof javax.net.ssl.SSLPeerUnverifiedException) return "не удалось установить защищённое соединение, проверьте дату и время";
    if (e instanceof java.net.ConnectException || e instanceof java.net.NoRouteToHostException) return "сервер файлов недоступен";
    return "соединение прервалось";
  }

  static class Pack { String id, url, sha, list, dir; long size; boolean over; }

  private final File root;
  private final Base base;
  private volatile byte[] key;
  private volatile String dir = ""; // действующая скачанная версия
  private JSONObject state = new JSONObject();
  // общие на всё приложение: после сбоя страницы экран создаётся заново, а прежняя загрузка может ещё идти
  private static final AtomicBoolean patching = new AtomicBoolean(), loading = new AtomicBoolean();

  VxCore(File root, String key, Base base) {
    this.root = root;
    this.base = base;
    root.mkdirs();
    File kf = new File(root, "key");
    try {
      key = key.trim();
      if (!key.isEmpty()) write(kf, key.getBytes("UTF-8")); // публичная оболочка потом возьмёт ключ отсюда
      else if (kf.exists()) key = new String(read(kf), "UTF-8").trim();
      this.key = hex(key);
    } catch (Exception e) { /* без ключа — публичная игра */ }
    try { state = new JSONObject(new String(read(new File(root, "state.json")), "UTF-8")); } catch (Exception e) { /* обновлений не было */ }
    String d = state.optString("dir");
    if (d.isEmpty()) return;
    int tries = state.optInt("tries");
    if (!goodVersion(d) || !new File(update(d), "version.json").exists() || tries >= 3 || cmp(baseVersion(), d) >= 0) { drop(); return; }
    save(d, tries + 1, state.optString("sum"));
    dir = d;
  }

  private static byte[] hex(String s) {
    if (!s.matches("[0-9a-f]{64}")) return null;
    byte[] b = new byte[32];
    for (int i = 0; i < 32; i++) b[i] = (byte) Integer.parseInt(s.substring(i * 2, i * 2 + 2), 16);
    return b;
  }
  boolean open() { return key != null || !list().isEmpty(); }
  // код доступа, введённый игроком: подходит, если открывает список личных файлов
  synchronized boolean setKey(String s) {
    byte[] was = key, k = hex(s);
    if (k == null) return false;
    key = k;
    if (list().isEmpty()) { key = was; return false; }
    try { write(new File(root, "key"), s.getBytes("UTF-8")); } catch (Exception e) { /* спросим в следующий раз */ }
    return true;
  }

  // ===== файлы =====
  static byte[] read(File f) throws IOException { try (InputStream in = new FileInputStream(f)) { return all(in, Long.MAX_VALUE); } }
  static byte[] all(InputStream in, long max) throws IOException {
    ByteArrayOutputStream o = new ByteArrayOutputStream();
    byte[] b = new byte[65536];
    for (int n; (n = in.read(b)) > 0; ) { o.write(b, 0, n); if (o.size() > max) throw new IOException("большой файл"); }
    return o.toByteArray();
  }
  static void write(File f, byte[] b) throws IOException {
    f.getParentFile().mkdirs();
    try (FileOutputStream o = new FileOutputStream(f)) { o.write(b); }
  }
  // сразу целиком или никак: обрыв питания не оставит половину файла
  static void swap(File f, byte[] b) throws IOException {
    File t = new File(f.getPath() + ".tmp");
    f.getParentFile().mkdirs();
    try (FileOutputStream o = new FileOutputStream(t)) { o.write(b); o.getFD().sync(); }
    if (!t.renameTo(f)) throw new IOException("rename");
  }
  static void wipe(File f) {
    File[] l = f.listFiles();
    if (l != null) for (File x : l) wipe(x);
    f.delete();
  }
  static String hex(byte[] h) {
    StringBuilder s = new StringBuilder();
    for (byte x : h) s.append(Character.forDigit(x >> 4 & 15, 16)).append(Character.forDigit(x & 15, 16));
    return s.toString();
  }
  static MessageDigest sha() { try { return MessageDigest.getInstance("SHA-256"); } catch (Exception e) { throw new RuntimeException(e); } }
  static String sum(byte[] b) { return hex(sha().digest(b)); }
  static String sum(File f) {
    try (DigestInputStream in = new DigestInputStream(new FileInputStream(f), sha())) {
      byte[] b = new byte[65536];
      while (in.read(b) > 0) { /* считаем */ }
      return hex(in.getMessageDigest().digest());
    } catch (IOException e) { return ""; }
  }
  static boolean safe(String n) {
    if (n.isEmpty() || n.indexOf('\\') >= 0 || n.indexOf(':') >= 0) return false;
    for (String c : n.split("/", -1)) if (c.isEmpty() || c.charAt(0) == '.') return false;
    return true;
  }
  static boolean goodPath(String n) { return safe(n) && !n.startsWith("assets/gtasa/") && !n.startsWith("assets/gta/") && !n.equals("version.json"); }
  static boolean goodVersion(String v) { return v.matches("\\d{1,6}\\.\\d{1,6}\\.\\d{1,6}"); }
  static boolean goodHash(String h) { return h.matches("[0-9a-f]{64}"); }
  static int cmp(String a, String b) {
    String[] x = a.split("\\."), y = b.split("\\.");
    for (int i = 0; i < 3; i++) {
      int d = (i < x.length ? Integer.parseInt(x[i]) : 0) - (i < y.length ? Integer.parseInt(y[i]) : 0);
      if (d != 0) return d;
    }
    return 0;
  }

  private File update(String v) { return new File(new File(root, "update"), v); }
  private File files() { return new File(root, "files"); }
  String baseVersion() {
    try { String v = new JSONObject(new String(base.read("version.json"), "UTF-8")).getString("version"); return goodVersion(v) ? v : "0.0.0"; } catch (Exception e) { return "0.0.0"; }
  }
  private synchronized void save(String d, int tries, String sum) {
    try {
      JSONObject s = new JSONObject().put("dir", d).put("tries", tries).put("sum", sum);
      swap(new File(root, "state.json"), s.toString().getBytes("UTF-8"));
      state = s;
    } catch (Exception e) { /* останется прежнее состояние */ }
  }
  private void drop() {
    dir = "";
    save("", 0, "");
    wipe(new File(root, "update"));
  }
  void booted() { if (!dir.isEmpty() && state.optInt("tries") != 0) save(dir, 0, state.optString("sum")); }

  // файл вместо встроенного: скачанное обновление или личные файлы; null — брать из APK
  File find(String name) {
    if (!safe(name)) return null;
    String d = dir;
    if (!d.isEmpty()) {
      File f = new File(update(d), name);
      if (f.isFile()) return f;
    }
    if (name.startsWith("assets/gtasa/") || name.startsWith("assets/gta/")) {
      File f = new File(files(), name.substring(7));
      if (f.isFile()) return f;
    }
    return null;
  }
  private byte[] game(String name) throws IOException {
    String d = dir;
    File f = new File(update(d), name);
    return !d.isEmpty() && f.isFile() ? read(f) : base.read(name);
  }

  // ===== обновление файлов игры =====
  private byte[] get(String name, long limit, Progress p) throws Fail {
    StringBuilder u = new StringBuilder(PATCH_URL);
    String last = "нет сети";
    try {
      String[] c = name.split("/");
      for (int i = 0; i < c.length; i++) u.append(i > 0 ? "/" : "").append(java.net.URLEncoder.encode(c[i], "UTF-8").replace("+", "%20"));
    } catch (Exception e) { throw new Fail("неверный список файлов"); }
    for (int t = 0; t < 4; t++) {
      pause(t);
      HttpURLConnection c = null;
      try {
        c = open(u + "?t=" + System.currentTimeMillis(), 0);
        if (c.getResponseCode() != 200) { last = "сервер файлов ответил ошибкой HTTP " + c.getResponseCode(); continue; }
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
          byte[] b = new byte[65536];
          for (int n; (n = in.read(b)) > 0; ) {
            o.write(b, 0, n);
            if (o.size() > limit) throw new Fail("файл больше ожидаемого");
            p.at(o.size(), "");
          }
        }
        return o.toByteArray();
      } catch (IOException e) { last = net(e); } finally { if (c != null) c.disconnect(); }
    }
    throw new Fail(last);
  }
  private static HttpURLConnection open(String url, long from) throws IOException {
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    c.setUseCaches(false);
    c.setConnectTimeout(20000);
    c.setReadTimeout(STALL);
    c.setRequestProperty("Accept-Encoding", "identity"); // нужен точный размер
    if (from > 0) c.setRequestProperty("Range", "bytes=" + from + "-");
    return c;
  }
  private static void pause(int t) { if (t > 0) try { Thread.sleep(t * 1000L); } catch (InterruptedException e) { /* сразу */ } }

  void patch(Progress p) throws Fail {
    if (!patching.compareAndSet(false, true)) throw new Fail("обновление уже идёт");
    try { patchNow(p); } finally { patching.set(false); }
  }
  private void patchNow(Progress p) throws Fail {
    Fail list = new Fail("неверный список файлов");
    byte[] raw = get("version.json", 4 << 20, (k, t) -> { });
    String ver;
    JSONArray fs;
    try {
      JSONObject m = new JSONObject(new String(raw, "UTF-8"));
      ver = m.getString("version");
      fs = m.getJSONArray("files");
      JSONObject sh = m.optJSONObject("shells");
      if (Math.max(m.optInt("shell"), sh == null ? 0 : sh.optInt("android")) > SHELL) throw new Fail("для этой версии нужна новая программа");
    } catch (org.json.JSONException | java.io.UnsupportedEncodingException e) { throw list; }
    if (!goodVersion(ver) || fs.length() == 0) throw list;
    String cur = dir;
    if (cmp(ver, cur.isEmpty() ? baseVersion() : cur) <= 0) throw new Fail("новая версия ещё публикуется, повторите через несколько минут");
    File stage = update(ver + ".tmp");
    // скачанное до обрыва остаётся в stage; остатки других версий удаляем
    File[] old = new File(root, "update").listFiles();
    if (old != null) for (File f : old) if (!f.getName().equals(cur) && !f.equals(stage)) wipe(f);
    List<JSONObject> jobs = new ArrayList<>();
    long total = 0, done = 0;
    for (int i = 0; i < fs.length(); i++) {
      JSONObject f = fs.optJSONObject(i);
      String path = f == null ? "" : f.optString("path"), hash = f == null ? "" : f.optString("hash");
      long size = f == null ? -1 : f.optLong("size", -1);
      if (!goodPath(path) || !goodHash(hash) || size < 0) throw list;
      try { if (sum(base.read(path)).equals(hash)) continue; } catch (IOException e) { /* нового файла в APK нет */ }
      File to = new File(stage, path), was = cur.isEmpty() ? null : new File(update(cur), path);
      if (was != null && was.isFile() && sum(was).equals(hash)) { // скачано прошлым обновлением
        try { write(to, read(was)); } catch (IOException e) { throw disk(e); }
        continue;
      }
      total += size;
      if (to.isFile() && sum(to).equals(hash)) { done += size; continue; }
      jobs.add(f);
    }
    final long all = Math.max(total, 1);
    for (JSONObject f : jobs) {
      final long at = done, size = f.optLong("size");
      byte[] b = get(f.optString("path"), size, (k, t) -> p.at((at + Math.min(k, size)) / all, ""));
      if (!sum(b).equals(f.optString("hash"))) throw new Fail("файл повреждён при загрузке, повторите через несколько минут");
      try { write(new File(stage, f.optString("path")), b); } catch (IOException e) { throw disk(e); }
      done += size;
      p.at((double) done / all, "");
    }
    try { write(new File(stage, "version.json"), raw); } catch (IOException e) { throw disk(e); }
    File dst = update(ver);
    wipe(dst);
    if (!stage.renameTo(dst)) throw new Fail("не удалось сохранить обновление");
    save(ver, 1, sum(raw));
    if (!state.optString("dir").equals(ver)) throw new Fail("не удалось сохранить обновление");
    dir = ver;
    if (!cur.isEmpty()) wipe(update(cur));
  }

  // false — скачанная версия испорчена и удалена, страницу нужно открыть заново
  boolean verifyGame() {
    String d = dir;
    if (d.isEmpty()) return true;
    try {
      byte[] raw = read(new File(update(d), "version.json"));
      String want = state.optString("sum");
      if (want.isEmpty() || want.equals(sum(raw))) {
        JSONArray fs = new JSONObject(new String(raw, "UTF-8")).getJSONArray("files");
        boolean ok = fs.length() > 0;
        for (int i = 0; ok && i < fs.length(); i++) {
          String n = fs.getJSONObject(i).getString("path");
          ok = goodPath(n) && sum(game(n)).equals(fs.getJSONObject(i).getString("hash"));
        }
        if (ok) return true;
      }
    } catch (Exception e) { /* испорчена */ }
    drop();
    return false;
  }

  // ===== личные файлы =====
  private List<Pack> parsePacks(JSONArray a) throws Exception {
    List<Pack> r = new ArrayList<>();
    for (int i = 0; i < a.length(); i++) {
      JSONObject o = a.getJSONObject(i);
      Pack p = new Pack();
      p.id = o.getString("id"); p.url = o.getString("url"); p.sha = o.getString("sha"); p.list = o.getString("list"); p.dir = o.getString("dir");
      p.size = o.getLong("size"); p.over = o.optBoolean("over");
      if (!p.id.matches("[a-z0-9]{1,24}") || !p.url.startsWith(SECURE) || !goodHash(p.sha) || !goodHash(p.list) || !(p.dir.equals("gtasa") || p.dir.equals("gta")) || p.size <= 0) throw new IOException("неверный список файлов");
      r.add(p);
    }
    return r;
  }

  private List<Pack> list() {
    // Новый публичный список: игроку больше не нужен ручной код доступа.
    try {
      JSONArray a = new JSONObject(new String(game("assets/private.json"), "UTF-8")).getJSONArray("packs");
      List<Pack> r = parsePacks(a);
      if (!r.isEmpty()) return r;
    } catch (Exception e) { /* совместимость со старой зашифрованной сборкой */ }
    if (key == null) return new ArrayList<>();
    try {
      byte[] b = game("assets/private.enc");
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, b, 0, 12));
      JSONArray a = new JSONObject(new String(c.doFinal(b, 12, b.length - 12), "UTF-8")).getJSONArray("packs");
      return parsePacks(a);
    } catch (Exception e) { return new ArrayList<>(); }
  }
  private Map<String, String> marks() {
    Map<String, String> m = new HashMap<>();
    try {
      JSONObject o = new JSONObject(new String(read(new File(root, "packs.json")), "UTF-8"));
      for (java.util.Iterator<String> i = o.keys(); i.hasNext(); ) { String k = i.next(); m.put(k, o.getString(k)); }
    } catch (Exception e) { /* ничего не установлено */ }
    return m;
  }
  private void setMarks(Map<String, String> m) throws Fail {
    try { swap(new File(root, "packs.json"), new JSONObject(m).toString().getBytes("UTF-8")); } catch (IOException e) { throw disk(e); }
  }
  private List<Pack> needed() {
    List<Pack> r = new ArrayList<>();
    Map<String, String> m = marks();
    for (Pack p : list()) if (!p.sha.equals(m.get(p.id))) r.add(p);
    return r;
  }
  long need() { long n = 0; for (Pack p : needed()) n += p.size; return n; }

  void install(Progress p) throws Fail {
    if (!loading.compareAndSet(false, true)) throw new Fail("файлы уже скачиваются");
    try { installNeeded(p); installNeeded(p); /* дополнения, снятые заменой основы */ } finally { loading.set(false); }
  }
  private static String mb(double n) { return String.valueOf(Math.round(n / 1e6)); }
  private void installNeeded(Progress p) throws Fail {
    List<Pack> todo = needed();
    long sum = 0, done = 0;
    Set<String> keep = new HashSet<>();
    for (Pack k : todo) { sum += k.size; keep.add(k.sha); }
    final long all = Math.max(sum, 1);
    File tmp = new File(root, "load");
    File[] old = tmp.listFiles();
    if (old != null) for (File f : old) if (!keep.contains(f.getName().replace(".part", ""))) f.delete();
    for (Pack k : todo) {
      File f = new File(tmp, k.sha);
      final long at = done;
      if (!f.exists()) { // архив и его распакованные файлы вместе занимают не меньше 2,5 размера архива
        long free = root.getUsableSpace(), want = k.size * 5 / 2 - new File(f.getPath() + ".part").length();
        if (free > 0 && free < want) throw new Fail("не хватает места: свободно " + mb(free) + " МБ, для этой части нужно " + mb(want) + " МБ");
      }
      if (!f.exists()) fetch(k.url, f, k.size, (n, t) -> p.at((at + n) / all, "Скачиваю: " + mb(at + n) + " из " + mb(all) + " МБ"));
      p.at((double) (at + k.size) / all, "Устанавливаю: " + mb(at + k.size) + " из " + mb(all) + " МБ");
      String got = sum(f);
      if (got.isEmpty()) throw new Fail("не удалось прочитать скачанный файл");
      if (!got.equals(k.sha)) { f.delete(); throw new Fail("файл повреждён при загрузке, повторите"); }
      Map<String, String> m = marks();
      m.remove(k.id);
      if (!k.over) for (Pack q : list()) if (q.over && q.dir.equals(k.dir)) m.remove(q.id);
      setMarks(m);
      unpack(f, k);
      m.put(k.id, k.sha);
      setMarks(m);
      f.delete();
      done += k.size;
    }
  }

  // докачка: dst.part остаётся после обрыва; size < 0 — размер неизвестен
  static void fetch(String url, File dst, long size, Progress p) throws Fail {
    File part = new File(dst.getPath() + ".part");
    dst.getParentFile().mkdirs();
    String last = "нет сети";
    long best = 0; // сколько байт уже было на диске: без продвижения вперёд повторы не бесконечны
    for (int t = 0; t < 6; t++) {
      pause(t);
      long at = part.length();
      if (size >= 0 && at > size) { part.delete(); at = 0; }
      if (at != size) {
        HttpURLConnection c = null;
        boolean writing = false; // сбой записи или сбой связи
        long got = 0;
        try {
          c = open(url, at);
          int code = c.getResponseCode();
          if (code == 416) { part.delete(); last = "загрузка начата заново"; continue; }
          if (code != 200 && code != 206 || size >= 0 && String.valueOf(c.getContentType()).startsWith("text/html")) { last = "сервер файлов не отдал файл (HTTP " + code + ")"; continue; }
          if (code == 200) at = 0;
          else if (!String.valueOf(c.getHeaderField("Content-Range")).startsWith("bytes " + at + "-")) { part.delete(); last = "сервер отдал не ту часть файла"; continue; }
          long len = c.getHeaderField("Content-Length") == null ? -1 : Long.parseLong(c.getHeaderField("Content-Length").trim());
          long total = size >= 0 ? size : len >= 0 ? at + len : -1;
          try (InputStream in = c.getInputStream()) {
            writing = true;
            try (FileOutputStream o = new FileOutputStream(part, at > 0)) {
              writing = false;
              byte[] b = new byte[262144];
              for (int n; (n = in.read(b)) > 0; ) {
                writing = true;
                o.write(b, 0, n);
                writing = false;
                got += n;
                if (size >= 0 && at + got > size) throw new Fail("файл больше ожидаемого");
                p.at(size >= 0 ? at + got : total > 0 ? (double) (at + got) / total : 0, "");
              }
            }
          }
          if (total >= 0 && at + got != total) throw new IOException("обрыв");
        } catch (Fail e) {
          part.delete();
          throw e;
        } catch (IOException e) {
          if (writing) throw disk(e);
          last = net(e);
          if (at + got > best) { best = at + got; t = 0; } // связь есть, просто рвётся
          continue;
        } finally { if (c != null) c.disconnect(); }
      }
      if (!part.renameTo(dst)) throw new Fail("не удалось сохранить скачанный файл");
      return;
    }
    throw new Fail(last);
  }

  private static int u16(byte[] b, int o) { return b[o] & 255 | (b[o + 1] & 255) << 8; }
  private static int i32(byte[] b, int o) { return u16(b, o) | u16(b, o + 2) << 16; }
  private static byte[] take(InputStream in, int n) throws IOException {
    byte[] b = new byte[n];
    for (int o = 0; o < n; ) { int k = in.read(b, o, n - o); if (k <= 0) throw new EOFException(); o += k; }
    return b;
  }
  // формат описан в tools/ios/mappack.h
  private void unpack(File f, Pack p) throws Fail {
    Fail bad = new Fail("файл игры повреждён");
    File dst = new File(files(), p.dir);
    StringBuilder sums = new StringBuilder();
    Inflater z = new Inflater(true);
    try (InputStream in = new BufferedInputStream(new FileInputStream(f), 1 << 20)) {
      byte[] h = take(in, 24);
      if (!new String(h, 0, 8, "ISO-8859-1").equals("VXMAP01\n")) throw new Fail("это не файл игры");
      for (int i = i32(h, 20); i > 0; i--) {
        byte[] e = take(in, 14);
        int raw = i32(e, 2), packed = i32(e, 6);
        if (raw < 0 || packed < 0 || raw > 64 << 20 || packed > 64 << 20) throw bad;
        String name = new String(take(in, u16(e, 0)), "UTF-8");
        if (!safe(name)) throw bad;
        byte[] d = new byte[raw];
        z.reset();
        z.setInput(take(in, packed));
        int o = 0;
        while (o < raw) { int n = z.inflate(d, o, raw - o); if (n <= 0) throw bad; o += n; }
        CRC32 c = new CRC32();
        c.update(d);
        if ((int) c.getValue() != i32(e, 10)) throw bad;
        write(new File(dst, name), d);
        sums.append(sum(d)).append(' ').append(name).append('\n');
      }
      byte[] s = sums.toString().getBytes("UTF-8");
      if (!sum(s).equals(p.list)) throw bad;
      write(new File(root, p.id + ".sum"), s);
    } catch (EOFException | java.util.zip.DataFormatException e) { throw bad; } catch (IOException e) { throw disk(e); } finally { z.end(); }
  }

  // сколько установленных личных файлов испорчено; испорченные части скачаются заново
  int verifyFiles(Progress p) {
    Map<String, String[]> last = new LinkedHashMap<>(); // дополнение заменяет файл основы — сверяем с последним
    Map<String, String> m = marks();
    Set<String> drop = new HashSet<>();
    int bad = 0, i = 0;
    List<Pack> l = list();
    for (int o = 0; o < 2; o++) for (Pack k : l) {
      if (k.over != (o == 1) || !k.sha.equals(m.get(k.id))) continue;
      try {
        byte[] b = read(new File(root, k.id + ".sum"));
        if (!sum(b).equals(k.list)) throw new IOException("список");
        for (String s : new String(b, "UTF-8").split("\n")) if (s.length() > 65) last.put(k.dir + "/" + s.substring(65), new String[] { s.substring(0, 64), k.id });
      } catch (IOException e) { bad++; drop.add(k.id); }
    }
    for (Map.Entry<String, String[]> e : last.entrySet()) {
      if (!sum(new File(files(), e.getKey())).equals(e.getValue()[0])) { bad++; drop.add(e.getValue()[1]); }
      if (i++ % 64 == 0) p.at((double) i / last.size(), "");
    }
    if (!drop.isEmpty()) {
      m.keySet().removeAll(drop);
      try { setMarks(m); } catch (Fail e) { /* проверим в следующий раз */ }
    }
    return bad;
  }
}
