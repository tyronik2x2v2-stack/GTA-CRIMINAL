// Проверка tools/ios/mappack.h на компьютере: mappack папка map1.bin map2.bin…
#include "../ios/mappack.h"
int main(int c, char **v) {
  for (int i = 2; i < c; i++) {
    FILE *f = fopen(v[i], "rb");
    MapPart m;
    const char *e = f ? mp_head(f, &m) : "нет файла";
    if (!e) e = mp_unpack(f, &m, v[1], NULL);
    if (f) fclose(f);
    printf("%s: %s\n", v[i], e ? e : "ок");
    if (e) return 1;
  }
  return 0;
}
