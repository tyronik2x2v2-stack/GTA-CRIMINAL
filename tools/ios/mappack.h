// Файлы карты map1.bin, map2.bin… (tools/ios/make-mappack.mjs): каждый самостоятелен, порядок не важен.
// Формат (little-endian): "VXMAP01\n", id набора u32, номер u32, всего u32, файлов u32,
// затем для каждого файла: длина пути u16, размер u32, сжато u32, crc32 u32, путь, данные (raw deflate).
// Чистый C, чтобы проверять на Linux: tools/tests/mappack.c
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <zlib.h>

#ifdef __BLOCKS__
#define MP_PROGRESS void (^progress)(double)
#else
#define MP_PROGRESS void (*progress)(double)
#endif
typedef struct { uint32_t id, part, parts, count; } MapPart;

static uint32_t mp_u32(const unsigned char *b) { return b[0] | b[1] << 8 | b[2] << 16 | (uint32_t)b[3] << 24; }

static const char *mp_head(FILE *f, MapPart *m) {
  unsigned char b[24];
  if (fread(b, 1, 24, f) != 24 || memcmp(b, "VXMAP01\n", 8)) return "это не файл карты";
  m->id = mp_u32(b + 8); m->part = mp_u32(b + 12); m->parts = mp_u32(b + 16); m->count = mp_u32(b + 20);
  if (!m->parts || m->parts > 32 || !m->part || m->part > m->parts) return "файл карты повреждён";
  return NULL;
}

static int mp_safe(const char *p) {
  if (!*p || *p == '/' || strchr(p, '\\')) return 0;
  for (const char *c = p; c; c = strchr(c, '/')) {
    if (*c == '/') c++;
    if (!*c || *c == '/' || *c == '.') return 0; // пустое имя, «.», «..» и скрытые файлы
  }
  return 1;
}

static const char *mp_write(const char *dst, const char *name, const void *data, size_t n) {
  char path[2048];
  if (snprintf(path, sizeof path, "%s/%s", dst, name) >= (int)sizeof path) return "слишком длинный путь";
  for (char *c = path + strlen(dst) + 1; (c = strchr(c, '/')); c++) {
    *c = 0;
    if (mkdir(path, 0755) && errno != EEXIST) return "не удалось сохранить карту";
    *c = '/';
  }
  FILE *o = fopen(path, "wb");
  if (!o) return "не удалось сохранить карту";
  size_t w = fwrite(data, 1, n, o);
  if (fclose(o) || w != n) return "не хватает места на устройстве";
  return NULL;
}

// NULL — готово, иначе текст ошибки
static const char *mp_unpack(FILE *f, const MapPart *m, const char *dst, MP_PROGRESS) {
  const uint32_t MAX = 64u << 20;
  for (uint32_t i = 0; i < m->count; i++) {
    unsigned char h[14];
    char name[512];
    if (fread(h, 1, 14, f) != 14) return "файл карты скачан не полностью";
    uint32_t nl = h[0] | h[1] << 8, raw = mp_u32(h + 2), packed = mp_u32(h + 6), crc = mp_u32(h + 10);
    if (nl >= sizeof name || raw > MAX || packed > MAX) return "файл карты повреждён";
    if (fread(name, 1, nl, f) != nl) return "файл карты скачан не полностью";
    name[nl] = 0;
    if (strlen(name) != nl || !mp_safe(name)) return "файл карты повреждён";
    unsigned char *in = malloc(packed + 1), *out = malloc(raw + 1);
    const char *err = !in || !out ? "не хватает памяти" : fread(in, 1, packed, f) != packed ? "файл карты скачан не полностью" : NULL;
    if (!err) {
      z_stream z;
      memset(&z, 0, sizeof z);
      z.next_in = in; z.avail_in = packed; z.next_out = out; z.avail_out = raw + 1;
      int ok = inflateInit2(&z, -15) == Z_OK && inflate(&z, Z_FINISH) == Z_STREAM_END;
      inflateEnd(&z);
      if (!ok || z.total_out != raw || crc32(0, out, raw) != crc) err = "файл карты повреждён";
      else err = mp_write(dst, name, out, raw);
    }
    free(in); free(out);
    if (err) return err;
    if (progress && (i % 64 == 0 || i + 1 == m->count)) progress((i + 1) / (double)m->count);
  }
  return NULL;
}
