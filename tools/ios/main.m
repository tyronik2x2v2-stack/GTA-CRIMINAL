// Нативная оболочка Vexorium для iOS: WKWebView + схема app:// для файлов игры из бандла.
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <CommonCrypto/CommonDigest.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include "mappack.h"
#include <sys/utsname.h>
#if __has_include("vx_sums.h")
#include "vx_sums.h" // пишет build-ipa.sh: SHA-256 списков файлов, с которыми собрано приложение
#endif
#ifndef VX_GAME_SUM
#define VX_GAME_SUM ""
#define VX_MAP_SUM ""
#endif

// ===== Отчёт о вылете =====
// Помним, на каком шаге была игра. Если она закрылась сама (не через сворачивание) — при следующем запуске показываем шаг.
@interface Trace : NSObject
+ (void)step:(NSString *)s;
+ (void)alive:(BOOL)on;
+ (NSString *)begin; // отчёт о прошлом запуске или nil
@end
@implementation Trace
+ (void)step:(NSString *)s { [[NSUserDefaults standardUserDefaults] setObject:s forKey:@"vxStep"]; }
+ (void)alive:(BOOL)on { [[NSUserDefaults standardUserDefaults] setBool:on forKey:@"vxAlive"]; }
+ (NSString *)begin {
  NSUserDefaults *u = [NSUserDefaults standardUserDefaults];
  NSString *why = [u stringForKey:@"vxCrashText"], *step = [u stringForKey:@"vxStep"], *r = nil;
  if (why || [u boolForKey:@"vxAlive"]) {
    struct utsname n;
    uname(&n);
    r = [NSString stringWithFormat:@"Шаг: %@%@\n%s, iOS %@, версия %@%@", step ?: @"запуск", [u boolForKey:@"vxLowMem"] ? @" (мало памяти)" : @"", n.machine,
         UIDevice.currentDevice.systemVersion, [NSBundle mainBundle].infoDictionary[@"CFBundleShortVersionString"], why ? [@"\n" stringByAppendingString:why] : @""];
  }
  for (NSString *k in @[@"vxCrashText", @"vxLowMem"]) [u removeObjectForKey:k];
  [self step:@"запуск"];
  [self alive:YES];
  return r;
}
@end

// ===== Причины сбоев =====
// Нехватку места, обрыв сети, таймаут и ошибку записи называем своими именами: по одному тексту на всё их было не отличить.
@interface Why : NSObject
+ (NSString *)net:(NSError *)e;
+ (NSString *)disk:(NSError *)e;
+ (BOOL)isDisk:(NSError *)e;
+ (double)freeSpace; // байт; 0 — неизвестно
@end
@implementation Why
+ (int)posix:(NSError *)e {
  for (int i = 0; e && i < 6; e = e.userInfo[NSUnderlyingErrorKey], i++) {
    if ([e.domain isEqualToString:NSPOSIXErrorDomain]) return (int)e.code;
    if ([e.domain isEqualToString:NSCocoaErrorDomain] && e.code == NSFileWriteOutOfSpaceError) return ENOSPC;
  }
  return 0;
}
+ (NSString *)disk:(NSError *)e { int c = [self posix:e]; return c ? [NSString stringWithUTF8String:mp_io(c)] : @"не удалось записать файл"; }
+ (BOOL)isDisk:(NSError *)e {
  if (![e.domain isEqualToString:NSURLErrorDomain]) return [self posix:e] == ENOSPC;
  return e.code == NSURLErrorCannotCreateFile || e.code == NSURLErrorCannotOpenFile || e.code == NSURLErrorCannotCloseFile || e.code == NSURLErrorCannotWriteToFile ||
         e.code == NSURLErrorCannotMoveFile || e.code == NSURLErrorCannotRemoveFile || [self posix:e] == ENOSPC;
}
+ (NSString *)net:(NSError *)e {
  if ([self isDisk:e]) return [self disk:e];
  switch (e.code) {
    case NSURLErrorTimedOut: return @"сервер файлов не ответил вовремя";
    case NSURLErrorNotConnectedToInternet: case NSURLErrorDataNotAllowed: case NSURLErrorInternationalRoamingOff: return @"нет сети";
    case NSURLErrorNetworkConnectionLost: return @"соединение прервалось";
    case NSURLErrorCannotFindHost: case NSURLErrorDNSLookupFailed: case NSURLErrorCannotConnectToHost: return @"сервер файлов недоступен";
    case NSURLErrorSecureConnectionFailed: case NSURLErrorServerCertificateHasBadDate: case NSURLErrorServerCertificateUntrusted: case NSURLErrorServerCertificateNotYetValid:
      return @"не удалось установить защищённое соединение, проверьте дату и время";
    default: return [NSString stringWithFormat:@"сбой загрузки (код %ld)", (long)e.code];
  }
}
+ (double)freeSpace {
  NSNumber *n = nil;
  [[NSURL fileURLWithPath:NSHomeDirectory()] getResourceValue:&n forKey:NSURLVolumeAvailableCapacityForImportantUsageKey error:nil];
  return n.doubleValue;
}
@end

// ===== Обновление по частям =====
// Докачиваются только изменившиеся файлы (сверка SHA-256), карта и игра внутри приложения не трогаются.
// Новые файлы лежат в Application Support/update/<версия>/ и имеют приоритет. Не дошло до меню 3 раза — возврат к встроенной игре.
static const NSInteger kPatchShell = 1; // см. SHELL в tools/build-version.mjs
static NSString *const kPatchURL = @"https://raw.githubusercontent.com/tyronik2x2v2-stack/Vexorium/main/www/";

@interface Patch : NSObject
+ (void)launch;
+ (void)booted;
+ (NSString *)root;
+ (NSString *)bundleRoot;
+ (NSString *)sum:(NSData *)d;
+ (NSDictionary *)json:(NSData *)d;
+ (BOOL)goodPath:(NSString *)p;
+ (void)drop; // забыть скачанную версию, вернуться к встроенной
+ (NSString *)run:(void (^)(double))progress; // nil — готово, иначе текст ошибки
@end

@implementation Patch
static NSString *gRoot; // читается только из главного потока
+ (NSString *)dir {
  NSString *a = NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject;
  return [a stringByAppendingPathComponent:@"update"];
}
+ (NSString *)bundleRoot { return [[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"www"]; }
+ (NSString *)root { return gRoot; }
+ (BOOL)match:(NSString *)s re:(NSString *)re {
  return [s isKindOfClass:[NSString class]] && [s rangeOfString:re options:NSRegularExpressionSearch].location != NSNotFound;
}
+ (BOOL)goodVersion:(NSString *)v { return [self match:v re:@"\\A[0-9]+\\.[0-9]+\\.[0-9]+\\z"]; }
+ (BOOL)goodPath:(NSString *)p {
  if (![p isKindOfClass:[NSString class]] || !p.length || [p hasPrefix:@"/"] || [p hasPrefix:@"assets/gtasa/"] || [p isEqualToString:@"version.json"]) return NO;
  if ([p rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"\\:"]].location != NSNotFound) return NO;
  for (NSString *c in [p componentsSeparatedByString:@"/"]) if (!c.length || [c isEqualToString:@"."] || [c isEqualToString:@".."]) return NO;
  return YES;
}
+ (NSString *)sum:(NSData *)d {
  unsigned char h[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(d.bytes, (CC_LONG)d.length, h);
  NSMutableString *s = [NSMutableString string];
  for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) [s appendFormat:@"%02x", h[i]];
  return s;
}
+ (NSDictionary *)json:(NSData *)d {
  id o = d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:nil] : nil;
  return [o isKindOfClass:[NSDictionary class]] ? o : nil;
}
+ (NSString *)bundleVersion {
  NSString *v = [self json:[NSData dataWithContentsOfFile:[[self bundleRoot] stringByAppendingPathComponent:@"version.json"]]][@"version"];
  return [v isKindOfClass:[NSString class]] ? v : @"0.0.0";
}
+ (BOOL)version:(NSString *)a newer:(NSString *)b { return [a compare:b options:NSNumericSearch] == NSOrderedDescending; }

+ (void)launch {
  NSUserDefaults *u = [NSUserDefaults standardUserDefaults];
  NSString *v = [u stringForKey:@"vxPatch"];
  if (!v) return;
  NSString *r = [[self dir] stringByAppendingPathComponent:v];
  NSInteger tries = [u integerForKey:@"vxPatchTries"];
  if (![self goodVersion:v] || tries >= 3 || ![self version:v newer:[self bundleVersion]] ||
      ![[NSFileManager defaultManager] fileExistsAtPath:[r stringByAppendingPathComponent:@"version.json"]]) {
    [u removeObjectForKey:@"vxPatch"];
    [u removeObjectForKey:@"vxPatchTries"];
    [[NSFileManager defaultManager] removeItemAtPath:[self dir] error:nil];
    return;
  }
  [u setInteger:tries + 1 forKey:@"vxPatchTries"];
  gRoot = r;
}
+ (void)drop {
  NSUserDefaults *u = [NSUserDefaults standardUserDefaults];
  for (NSString *k in @[@"vxPatch", @"vxPatchTries", @"vxPatchSum"]) [u removeObjectForKey:k];
  gRoot = nil;
  [[NSFileManager defaultManager] removeItemAtPath:[self dir] error:nil];
}
+ (void)booted { if (gRoot) [[NSUserDefaults standardUserDefaults] setInteger:0 forKey:@"vxPatchTries"]; }

+ (NSData *)get:(NSString *)name error:(NSString **)err {
  NSMutableArray *parts = [NSMutableArray array];
  NSMutableCharacterSet *ok = [NSMutableCharacterSet alphanumericCharacterSet];
  [ok formIntersectionWithCharacterSet:[NSCharacterSet URLPathAllowedCharacterSet]];
  [ok addCharactersInString:@"-_.~"];
  for (NSString *c in [name componentsSeparatedByString:@"/"]) [parts addObject:[c stringByAddingPercentEncodingWithAllowedCharacters:ok]];
  NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"%@%@?t=%.0f", kPatchURL, [parts componentsJoinedByString:@"/"], [NSDate date].timeIntervalSince1970 * 1000]];
  for (int i = 0; i < 3; i++) {
    if (i) [NSThread sleepForTimeInterval:i];
    NSMutableURLRequest *q = [NSMutableURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:60];
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    __block NSData *body = nil;
    __block NSString *e = nil;
    [[[NSURLSession sharedSession] dataTaskWithRequest:q completionHandler:^(NSData *d, NSURLResponse *r, NSError *x) {
      NSInteger code = [r isKindOfClass:[NSHTTPURLResponse class]] ? ((NSHTTPURLResponse *)r).statusCode : 0;
      if (x) e = [Why net:x];
      else if (code != 200) e = [NSString stringWithFormat:@"сервер файлов ответил ошибкой HTTP %ld", (long)code];
      else body = d;
      dispatch_semaphore_signal(sem);
    }] resume];
    dispatch_semaphore_wait(sem, DISPATCH_TIME_FOREVER);
    if (body) return body;
    *err = e;
  }
  return nil;
}
+ (NSString *)put:(NSData *)d to:(NSString *)f { // nil — записано, иначе причина
  NSError *e = nil;
  if ([[NSFileManager defaultManager] createDirectoryAtPath:f.stringByDeletingLastPathComponent withIntermediateDirectories:YES attributes:nil error:&e] &&
      [d writeToFile:f options:0 error:&e]) return nil;
  return [Why disk:e];
}

// вызывается из фонового потока
+ (NSString *)run:(void (^)(double))progress {
  NSFileManager *fm = [NSFileManager defaultManager];
  NSUserDefaults *u = [NSUserDefaults standardUserDefaults];
  NSString *err = nil;
  NSData *raw = [self get:@"version.json" error:&err];
  if (!raw) return err ?: @"нет сети";
  NSDictionary *m = [self json:raw];
  NSString *ver = m[@"version"];
  NSArray *files = m[@"files"];
  if (![self goodVersion:ver] || ![files isKindOfClass:[NSArray class]] || !files.count) return @"неверный список файлов";
  if ([m[@"shell"] isKindOfClass:[NSNumber class]] && [m[@"shell"] integerValue] > kPatchShell) return @"для этой версии нужно установить игру заново";
  __block NSString *cur = nil;
  dispatch_sync(dispatch_get_main_queue(), ^{ cur = gRoot; });
  if (![self version:ver newer:cur ? cur.lastPathComponent : [self bundleVersion]]) return @"новая версия ещё публикуется, повторите через несколько минут";
  NSString *dir = [self dir], *stage = [dir stringByAppendingPathComponent:[ver stringByAppendingString:@".tmp"]];
  [fm removeItemAtPath:stage error:nil];
  if (![fm createDirectoryAtPath:stage withIntermediateDirectories:YES attributes:nil error:nil]) return @"не удалось сохранить обновление";
  [[NSURL fileURLWithPath:dir] setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
  NSMutableArray *jobs = [NSMutableArray array];
  double total = 0, done = 0;
  NSString *fail = nil;
  for (NSDictionary *f in files) {
    @autoreleasepool {
      if (![f isKindOfClass:[NSDictionary class]] || ![self goodPath:f[@"path"]] || ![self match:f[@"hash"] re:@"\\A[0-9a-f]{64}\\z"] || ![f[@"size"] isKindOfClass:[NSNumber class]]) { fail = @"неверный список файлов"; break; }
      NSData *d = [NSData dataWithContentsOfFile:[[self bundleRoot] stringByAppendingPathComponent:f[@"path"]]];
      if (d && [[self sum:d] isEqualToString:f[@"hash"]]) continue;
      d = cur ? [NSData dataWithContentsOfFile:[cur stringByAppendingPathComponent:f[@"path"]]] : nil; // скачано прошлым обновлением
      if (d && [[self sum:d] isEqualToString:f[@"hash"]]) {
        if ((fail = [self put:d to:[stage stringByAppendingPathComponent:f[@"path"]]])) break;
        continue;
      }
      [jobs addObject:f];
      total += [f[@"size"] doubleValue];
    }
  }
  for (NSDictionary *f in jobs) {
    if (fail) break;
    @autoreleasepool {
      NSString *e = nil;
      NSData *d = [self get:f[@"path"] error:&e];
      if (!d) fail = e ?: @"нет сети";
      else if (![[self sum:d] isEqualToString:f[@"hash"]]) fail = @"файл повреждён при загрузке, повторите через несколько минут";
      else fail = [self put:d to:[stage stringByAppendingPathComponent:f[@"path"]]];
      done += [f[@"size"] doubleValue];
      if (!fail) progress(done / MAX(total, 1));
    }
  }
  if (!fail) fail = [self put:raw to:[stage stringByAppendingPathComponent:@"version.json"]];
  NSString *dst = [dir stringByAppendingPathComponent:ver];
  if (!fail) {
    [fm removeItemAtPath:dst error:nil];
    NSError *e = nil;
    if (![fm moveItemAtPath:stage toPath:dst error:&e]) fail = [Why disk:e];
  }
  if (fail) { [fm removeItemAtPath:stage error:nil]; return fail; }
  [u setObject:ver forKey:@"vxPatch"];
  [u setObject:[self sum:raw] forKey:@"vxPatchSum"];
  [u setInteger:1 forKey:@"vxPatchTries"];
  dispatch_sync(dispatch_get_main_queue(), ^{ gRoot = dst; });
  if (cur) [fm removeItemAtPath:cur error:nil];
  return nil;
}
@end

// ===== Карта отдельными файлами =====
// Приложение весит ~50 МБ; карту (map1.bin…map4.bin) скачивает кнопка «Обновить» в лаунчере, адреса лежат в Info.plist
// (VXMapParts, сборка с MAPURLS). Запасной путь — выбрать файлы вручную. Карта распаковывается в
// Application Support/gtasa и переживает обновления и установку новой версии поверх.
@interface MapFiles : NSObject
+ (NSString *)dir;
+ (NSString *)dirFor:(NSString *)name;
+ (BOOL)installed;
+ (void)finalizeIfComplete;
+ (BOOL)hasPart:(NSUInteger)n; // часть уже распакована
+ (void)reset; // забыть недокачанное
+ (NSString *)repair:(NSURL *)url part:(NSUInteger)n; // распаковать часть поверх установленной карты
+ (NSString *)missing; // «map2.bin, map4.bin»; nil — ещё ничего не добавлено
+ (NSString *)add:(NSURL *)url progress:(void (^)(double))progress; // nil — готово, иначе текст ошибки
+ (NSURL *)kept:(NSUInteger)n; // скачанная и проверенная, но ещё не распакованная часть
+ (void)dropKept;
@end

@implementation MapFiles
+ (NSString *)dirFor:(NSString *)name {
  if (![name isEqualToString:@"gtasa"] && ![name isEqualToString:@"gta"]) return nil;
  NSString *a = NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject;
  return [a stringByAppendingPathComponent:name];
}
+ (NSString *)dir { return [self dirFor:@"gtasa"]; }
+ (NSString *)stage { return [[self dir] stringByAppendingString:@".tmp"]; }
+ (BOOL)has:(NSString *)f { return [[NSFileManager defaultManager] fileExistsAtPath:f]; }
+ (NSString *)sumFile:(NSString *)path {
  FILE *f = fopen(path.fileSystemRepresentation, "rb");
  if (!f) return @"";
  CC_SHA256_CTX ctx;
  CC_SHA256_Init(&ctx);
  const size_t size = 65536;
  unsigned char *buffer = malloc(size); // стек фонового потока мал для большого буфера
  if (!buffer) { fclose(f); return @""; }
  size_t n;
  while ((n = fread(buffer, 1, size, f)) > 0) CC_SHA256_Update(&ctx, buffer, (CC_LONG)n);
  BOOL ok = !ferror(f);
  free(buffer);
  fclose(f);
  if (!ok) return @"";
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256_Final(digest, &ctx);
  NSMutableString *sum = [NSMutableString string];
  for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) [sum appendFormat:@"%02x", digest[i]];
  return sum;
}
+ (BOOL)installed {
  return [self has:[[self dir] stringByAppendingPathComponent:@"manifest.json"]] ||
         [self has:[[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"www/assets/gtasa/manifest.json"]];
}
// отметка о распакованной части: .part-<набор>-<номер>-<всего>
+ (NSString *)mark:(MapPart)m n:(uint32_t)n { return [[self stage] stringByAppendingPathComponent:[NSString stringWithFormat:@".part-%u-%u-%u", m.id, n, m.parts]]; }
+ (void)reset { [[NSFileManager defaultManager] removeItemAtPath:[self stage] error:nil]; }
// Часть, которая скачалась, но не распаковалась (нет места, память), остаётся на диске: второй раз её не качаем
+ (NSString *)keepDir { return [[self dir] stringByAppendingString:@".packs"]; }
+ (NSURL *)kept:(NSUInteger)n { return [NSURL fileURLWithPath:[[self keepDir] stringByAppendingPathComponent:[NSString stringWithFormat:@"map%lu.bin", (unsigned long)n]]]; }
+ (NSString *)keep:(NSURL *)loc part:(NSUInteger)n {
  NSFileManager *fm = [NSFileManager defaultManager];
  NSError *e = nil;
  NSURL *to = [self kept:n];
  [fm createDirectoryAtPath:[self keepDir] withIntermediateDirectories:YES attributes:nil error:&e];
  [[NSURL fileURLWithPath:[self keepDir]] setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
  [fm removeItemAtURL:to error:nil];
  return [fm moveItemAtURL:loc toURL:to error:&e] ? nil : [Why disk:e];
}
+ (void)dropKept { [[NSFileManager defaultManager] removeItemAtPath:[self keepDir] error:nil]; }
+ (NSString *)repair:(NSURL *)url part:(NSUInteger)n {
  FILE *f = fopen(url.path.fileSystemRepresentation, "rb");
  if (!f) return [NSString stringWithUTF8String:mp_io(errno)];
  MapPart m;
  const char *err = mp_head(f, &m);
  if (!err && m.part != n) err = "файл карты повреждён";
  if (!err) {
    [[NSFileManager defaultManager] createDirectoryAtPath:[self dir] withIntermediateDirectories:YES attributes:nil error:nil];
    err = mp_unpack(f, &m, [self dir].fileSystemRepresentation, ^(double k) {});
  }
  fclose(f);
  return err ? [NSString stringWithUTF8String:err] : nil;
}
+ (BOOL)hasPart:(NSUInteger)n {
  for (NSString *f in [[NSFileManager defaultManager] contentsOfDirectoryAtPath:[self stage] error:nil]) {
    MapPart m = {0};
    if (sscanf(f.UTF8String, ".part-%u-%u-%u", &m.id, &m.part, &m.parts) == 3 && m.part == n) return YES;
  }
  return NO;
}
+ (void)finalizeIfComplete { @synchronized(self) { [self swap]; } } // страница и загрузчик карты спрашивают из разных потоков
+ (void)swap {
  NSFileManager *fm = [NSFileManager defaultManager];
  NSArray *files = [fm contentsOfDirectoryAtPath:[self stage] error:nil];
  MapPart set = {0};
  BOOL found = NO;
  for (NSString *name in files) {
    MapPart candidate = {0};
    if (sscanf(name.UTF8String, ".part-%u-%u-%u", &candidate.id, &candidate.part, &candidate.parts) == 3 &&
        candidate.parts > 0 && candidate.parts <= 32 && candidate.part > 0 && candidate.part <= candidate.parts) {
      set = candidate; found = YES; break;
    }
  }
  if (!found) return;
  for (uint32_t n = 1; n <= set.parts; n++) if (![self has:[self mark:set n:n]]) return;
  // прежняя карта удаляется, только когда новая уже на месте; не получилось — возвращаем прежнюю
  NSString *old = [[self dir] stringByAppendingString:@".old"];
  [fm removeItemAtPath:old error:nil];
  BOOL had = [fm fileExistsAtPath:[self dir]];
  if (had && ![fm moveItemAtPath:[self dir] toPath:old error:nil]) return;
  if ([fm moveItemAtPath:[self stage] toPath:[self dir] error:nil]) { [fm removeItemAtPath:old error:nil]; [self dropKept]; }
  else if (had) [fm moveItemAtPath:old toPath:[self dir] error:nil];
}
+ (NSString *)missing {
  for (NSString *f in [[NSFileManager defaultManager] contentsOfDirectoryAtPath:[self stage] error:nil]) {
    MapPart m = {0};
    if (sscanf(f.UTF8String, ".part-%u-%u-%u", &m.id, &m.part, &m.parts) != 3 || m.parts > 32) continue;
    NSMutableArray *no = [NSMutableArray array];
    for (uint32_t i = 1; i <= m.parts; i++) if (![self has:[self mark:m n:i]]) [no addObject:[NSString stringWithFormat:@"map%u.bin", i]];
    return [no componentsJoinedByString:@", "];
  }
  return nil;
}
// вызывается из фонового потока
+ (NSString *)add:(NSURL *)url progress:(void (^)(double))progress {
  NSFileManager *fm = [NSFileManager defaultManager];
  FILE *f = fopen(url.path.fileSystemRepresentation, "rb");
  if (!f) return [NSString stringWithUTF8String:mp_io(errno)];
  MapPart m;
  const char *err = mp_head(f, &m);
  if (!err && ![self has:[self mark:m n:m.part]]) {
    // части от другой версии карты вместе не смешиваем
    NSString *prefix = [NSString stringWithFormat:@".part-%u-", m.id];
    for (NSString *x in [fm contentsOfDirectoryAtPath:[self stage] error:nil])
      if ([x hasPrefix:@".part-"] && ![x hasPrefix:prefix]) { [fm removeItemAtPath:[self stage] error:nil]; break; }
    [fm createDirectoryAtPath:[self stage] withIntermediateDirectories:YES attributes:nil error:nil];
    [[NSURL fileURLWithPath:[self stage]] setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
    err = mp_unpack(f, &m, [self stage].fileSystemRepresentation, progress);
    if (!err) err = mp_write([self stage].fileSystemRepresentation, [self mark:m n:m.part].lastPathComponent.UTF8String, "", 0);
  }
  fclose(f);
  if (err) return [NSString stringWithUTF8String:err];
  for (uint32_t i = 1; i <= m.parts; i++) if (![self has:[self mark:m n:i]]) return nil;
  [self finalizeIfComplete];
  return [self installed] ? nil : @"не удалось собрать карту из всех частей";
}
@end

// ===== Проверка файлов =====
// SHA-256 каждого файла игры и карты сверяется со списком. Сам список защищён суммой, вшитой в исполняемый файл,
// поэтому подменить файл без пересборки приложения нельзя. Полная защита от читов — только проверки на сервере.
@interface Verify : NSObject
// { game: сколько файлов не совпало, map: сколько, parts: номера частей карты }
// full — сверить суммы всех 16 тысяч файлов карты (кнопка проверки или карта не открылась); обычно хватает того, что все они на месте
+ (NSDictionary *)full:(BOOL)full run:(void (^)(double))progress;
@end
@implementation Verify
+ (NSDictionary *)full:(BOOL)full run:(void (^)(double))progress {
  NSString *bundle = [Patch bundleRoot];
  __block NSString *over = nil;
  dispatch_sync(dispatch_get_main_queue(), ^{ over = [Patch root]; });
  NSData *raw = [NSData dataWithContentsOfFile:[bundle stringByAppendingPathComponent:@"version.json"]];
  int game = strlen(VX_GAME_SUM) && ![[Patch sum:raw ?: [NSData data]] isEqualToString:@VX_GAME_SUM];
  NSArray *files = [Patch json:raw][@"files"];
  if (over) {
    NSData *p = [NSData dataWithContentsOfFile:[over stringByAppendingPathComponent:@"version.json"]];
    NSString *want = [[NSUserDefaults standardUserDefaults] stringForKey:@"vxPatchSum"];
    if (p && (!want || [[Patch sum:p] isEqualToString:want])) files = [Patch json:p][@"files"];
  }
  // карта
  NSString *list = [[NSBundle mainBundle] pathForResource:@"map" ofType:@"sum"];
  NSData *ld = list && [MapFiles installed] ? [NSData dataWithContentsOfFile:list] : nil;
  if (ld && strlen(VX_MAP_SUM) && ![[Patch sum:ld] isEqualToString:@VX_MAP_SUM]) game++;
  NSArray *map = ld ? [[[NSString alloc] initWithData:ld encoding:NSUTF8StringEncoding] componentsSeparatedByString:@"\n"] : @[];
  double all = MAX(files.count + map.count, 1), done = 0;
  int patched = 0, bad = 0;
  if (![files isKindOfClass:[NSArray class]] || !files.count) { files = @[]; game++; }
  for (NSDictionary *f in files) {
    @autoreleasepool {
      if (![f isKindOfClass:[NSDictionary class]] || ![Patch goodPath:f[@"path"]]) { game++; continue; }
      NSString *o = over ? [over stringByAppendingPathComponent:f[@"path"]] : nil;
      BOOL dl = o && [[NSFileManager defaultManager] fileExistsAtPath:o];
      NSData *d = [NSData dataWithContentsOfFile:dl ? o : [bundle stringByAppendingPathComponent:f[@"path"]]];
      if (!d || ![[Patch sum:d] isEqualToString:f[@"hash"]]) { if (over) patched++; else game++; }
      if (fmod(++done, 32) == 0) progress(done / all);
    }
  }
  NSMutableIndexSet *parts = [NSMutableIndexSet indexSet];
  NSString *dir = [MapFiles dir], *inner = [bundle stringByAppendingPathComponent:@"assets/gtasa"];
  for (NSString *line in map) {
    @autoreleasepool {
      done++;
      NSArray *c = [line componentsSeparatedByString:@" "]; // часть, сумма, путь
      if (c.count != 3) continue;
      NSString *f = [dir stringByAppendingPathComponent:c[2]];
      struct stat st;
      BOOL ok = !stat(f.fileSystemRepresentation, &st) && st.st_size > 0;
      if (!ok) { f = [inner stringByAppendingPathComponent:c[2]]; ok = !stat(f.fileSystemRepresentation, &st) && st.st_size > 0; }
      if (ok && full) ok = [[MapFiles sumFile:f] isEqualToString:c[1]];
      if (!ok) { bad++; [parts addIndex:[c[0] integerValue]]; }
      if (fmod(done, 64) == 0) progress(done / all);
    }
  }
  return @{ @"game": @(game), @"patch": @(patched), @"map": @(bad), @"parts": parts };
}
@end

// Скачивание карты: части по очереди, после обрыва продолжает с того же места, готовые части второй раз не качает.
@interface MapLoader : NSObject <NSURLSessionDownloadDelegate>
@property (nonatomic, copy) void (^progress)(double k, NSString *text);
@property (nonatomic, copy) void (^finish)(NSString *err); // nil — карта установлена
@property (nonatomic, strong) NSURLSession *session;
@property (nonatomic, strong) NSData *resume;
@property (nonatomic, assign) NSUInteger part;
@property (nonatomic, strong) NSMutableIndexSet *repair; // номера повреждённых частей (с 1); nil — обычная установка
@property (nonatomic, assign) int tries;
@property (nonatomic, assign) BOOL busy;
@property (nonatomic, assign) CFAbsoluteTime last;
@property (nonatomic, copy) NSString *fail;
@property (nonatomic, assign) BOOL stop; // повторное скачивание не поможет: место, доступ, память
@end

@implementation MapLoader
+ (NSArray *)parts { NSArray *a = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"VXMapParts"]; return [a isKindOfClass:[NSArray class]] ? a : @[]; }
- (double)size:(NSUInteger)i { return [[MapLoader parts][i][@"size"] doubleValue]; }
// доля всей карты: k — готовая часть текущего файла
- (void)say:(NSString *)what k:(double)k {
  double all = 0, done = 0;
  for (NSUInteger i = 0; i < [MapLoader parts].count; i++) {
    if (self.repair && i != self.part && ![self.repair containsIndex:i + 1]) continue;
    all += [self size:i];
    if (i < self.part) done += [self size:i];
  }
  done += k * [self size:self.part];
  self.progress(done / MAX(all, 1), [NSString stringWithFormat:@"%@: %.0f из %.0f МБ", what, done / 1e6, all / 1e6]);
}
- (void)start {
  if (self.busy) return;
  self.busy = YES;
  self.tries = 0;
  self.part = 0;
  self.resume = nil;
  if (!self.session) self.session = [NSURLSession sessionWithConfiguration:[NSURLSessionConfiguration defaultSessionConfiguration] delegate:self delegateQueue:nil];
  [self.session.delegateQueue addOperationWithBlock:^{ [self next]; }];
}
- (void)end:(NSString *)err { self.busy = NO; self.resume = nil; self.finish(err); }
- (BOOL)needs:(NSUInteger)i { return self.repair ? [self.repair containsIndex:i + 1] : ![MapFiles hasPart:i + 1]; }
// распаковать проверенную часть; NO — не вышло, причина в self.fail, файл остаётся для следующей попытки
- (BOOL)install:(NSURL *)file {
  void (^say)(double) = ^(double k) { [self say:@"Устанавливаю карту" k:k]; };
  self.fail = self.repair ? [MapFiles repair:file part:self.part + 1] : [MapFiles add:file progress:say];
  if (self.fail) { self.stop = YES; return NO; }
  [[NSFileManager defaultManager] removeItemAtURL:file error:nil];
  [self.repair removeIndex:self.part + 1];
  self.tries = 0;
  return YES;
}
- (void)next {
  NSArray *parts = [MapLoader parts];
  if (!self.repair) {
    [MapFiles finalizeIfComplete];
    if ([MapFiles installed]) { [self end:nil]; return; }
  }
  // Пропускаем уже распакованные части общего набора, включая те, что пережили перезапуск приложения.
  while (self.part < parts.count && ![self needs:self.part]) { self.part++; self.resume = nil; }
  if (self.part >= parts.count) { if (self.repair) [MapFiles dropKept]; [self end:self.repair ? nil : @"не удалось собрать карту из всех частей"]; return; }
  NSDictionary *part = parts[self.part];
  NSURL *url = [NSURL URLWithString:[part[@"url"] isKindOfClass:[NSString class]] ? part[@"url"] : @""];
  if (!url || ![url.scheme isEqualToString:@"https"] || [self size:self.part] <= 0) { [self end:@"неверный список файлов карты"]; return; }
  self.fail = nil;
  self.stop = NO;
  // часть уже скачана раньше, но не распаковалась: сверяем сумму и пробуем снова, не обращаясь к сети
  NSURL *kept = [MapFiles kept:self.part + 1];
  if ([[NSFileManager defaultManager] fileExistsAtPath:kept.path]) {
    if ([[MapFiles sumFile:kept.path] isEqualToString:[part[@"sha"] isKindOfClass:[NSString class]] ? part[@"sha"] : @""]) {
      if (![self install:kept]) { [self end:self.fail]; return; }
      [self.session.delegateQueue addOperationWithBlock:^{ [self next]; }];
      return;
    }
    [[NSFileManager defaultManager] removeItemAtURL:kept error:nil];
  }
  // архив и распакованные файлы части вместе занимают не меньше 2,5 её размера
  double space = [Why freeSpace], want = (self.repair ? 1 : 2.5) * [self size:self.part];
  if (space > 0 && space < want) { [self end:[NSString stringWithFormat:@"не хватает места: свободно %.0f МБ, для этой части карты нужно %.0f МБ", space / 1e6, want / 1e6]]; return; }
  [self say:@"Скачиваю карту" k:0];
  NSURLSessionDownloadTask *t = self.resume ? [self.session downloadTaskWithResumeData:self.resume] : [self.session downloadTaskWithURL:url];
  self.resume = nil;
  [t resume];
}
- (void)URLSession:(NSURLSession *)s downloadTask:(NSURLSessionDownloadTask *)t didWriteData:(int64_t)w totalBytesWritten:(int64_t)done totalBytesExpectedToWrite:(int64_t)total {
  CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
  if (now - self.last < 0.25) return;
  self.last = now;
  [self say:@"Скачиваю карту" k:MIN(done / MAX([self size:self.part], 1), 1)];
}
- (void)URLSession:(NSURLSession *)s downloadTask:(NSURLSessionDownloadTask *)t didFinishDownloadingToURL:(NSURL *)loc {
  NSInteger code = [t.response isKindOfClass:[NSHTTPURLResponse class]] ? ((NSHTTPURLResponse *)t.response).statusCode : 200;
  if (code != 200 && code != 206) { self.fail = [NSString stringWithFormat:@"сервер файлов не отдал карту (HTTP %ld)", (long)code]; return; }
  [self say:@"Проверяю архив карты" k:1];
  NSDictionary *pack = [MapLoader parts][self.part];
  NSString *want = [pack[@"sha"] isKindOfClass:[NSString class]] ? pack[@"sha"] : @"";
  NSString *actual = [MapFiles sumFile:loc.path];
  if (want.length != 64 || ![actual isEqualToString:want]) {
    self.fail = @"файл карты повреждён при загрузке, повторите";
    return;
  }
  NSString *e = [MapFiles keep:loc part:self.part + 1]; // временный файл система удалит сразу после этого метода
  if (e) { self.fail = e; self.stop = YES; return; }
  [self install:[MapFiles kept:self.part + 1]];
}
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t didCompleteWithError:(NSError *)e {
  if (!e && !self.fail) { [self next]; return; }
  if (e) self.resume = e.userInfo[NSURLSessionDownloadTaskResumeData];
  NSString *why = self.fail ?: [Why net:e];
  if (++self.tries >= 5 || self.stop || (e && [Why isDisk:e])) { [self end:why]; return; }
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, self.tries * 2 * NSEC_PER_SEC), dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0), ^{
    [self.session.delegateQueue addOperationWithBlock:^{ [self next]; }];
  });
}
@end

@interface BundleSchemeHandler : NSObject <WKURLSchemeHandler, NSURLSessionDataDelegate>
@property (nonatomic, strong) NSHashTable *active;
@property (nonatomic, strong) NSURLSession *net;
@property (nonatomic, strong) NSMapTable *packs; // загрузка → запрос страницы
- (NSString *)mimeFor:(NSString *)ext;
@end

@implementation BundleSchemeHandler
- (NSString *)mimeFor:(NSString *)ext {
  NSDictionary *m = @{ @"html": @"text/html", @"js": @"text/javascript", @"mjs": @"text/javascript", @"css": @"text/css",
                       @"json": @"application/json", @"webmanifest": @"application/manifest+json", @"png": @"image/png",
                       @"jpg": @"image/jpeg", @"jpeg": @"image/jpeg", @"webp": @"image/webp", @"svg": @"image/svg+xml",
                       @"glb": @"model/gltf-binary", @"hdr": @"application/octet-stream", @"wav": @"audio/wav", @"mp3": @"audio/mpeg",
                       @"m4a": @"audio/mp4", @"aac": @"audio/aac", @"ogg": @"audio/ogg", @"md": @"text/markdown" };
  return m[ext.lowercaseString] ?: @"application/octet-stream";
}

- (NSData *)errorPage:(NSString *)path {
  NSString *html = [NSString stringWithFormat:
    @"<html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
    @"<style>body{background:#0b0f17;color:#fff;font:15px -apple-system,sans-serif;padding:24px;line-height:1.5}"
    @"h2{color:#ff6b6b;margin:0 0 12px;font-size:20px}code{color:#ffb84d;word-break:break-all}</style></head>"
    @"<body><h2>Игра не загрузилась</h2><p>Файл не найден внутри приложения:</p><code>%@</code>"
    @"<p style=\"color:#8a93a6\">Обновите приложение до новой сборки. Если ошибка повторяется — пришлите этот текст разработчику.</p></body></html>", path];
  return [html dataUsingEncoding:NSUTF8StringEncoding];
}

// Машины, жителей и движения GTA (www/js/gtafiles.js) страница сама скачать не может: Google Диск не отвечает страницам.
// Приложение качает пакет из списка assets/private.json и сразу передаёт странице. Все вызовы — в главном потоке.
- (void)pack:(NSString *)name to:(id<WKURLSchemeTask>)task {
  NSString *file = @"assets/private.json";
  NSData *raw = [Patch root] ? [NSData dataWithContentsOfFile:[[Patch root] stringByAppendingPathComponent:file]] : nil;
  NSArray *list = [Patch json:raw ?: [NSData dataWithContentsOfFile:[[Patch bundleRoot] stringByAppendingPathComponent:file]]][@"packs"];
  NSURL *src = nil;
  for (NSDictionary *p in [list isKindOfClass:[NSArray class]] ? list : @[])
    if ([p isKindOfClass:[NSDictionary class]] && [p[@"dir"] isEqual:@"gta"] && [p[@"id"] isEqual:name] && [p[@"url"] isKindOfClass:[NSString class]]) src = [NSURL URLWithString:p[@"url"]];
  if (![src.scheme isEqualToString:@"https"]) {
    [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:task.request.URL statusCode:404 HTTPVersion:@"HTTP/1.1" headerFields:@{ @"Content-Length": @"0" }]];
    [task didFinish];
    return;
  }
  if (!self.packs) self.packs = [NSMapTable strongToStrongObjectsMapTable];
  if (!self.net) self.net = [NSURLSession sessionWithConfiguration:[NSURLSessionConfiguration ephemeralSessionConfiguration] delegate:self delegateQueue:[NSOperationQueue mainQueue]];
  NSURLSessionDataTask *t = [self.net dataTaskWithURL:src];
  [self.packs setObject:task forKey:t];
  [t resume];
}
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)t didReceiveResponse:(NSURLResponse *)r completionHandler:(void (^)(NSURLSessionResponseDisposition))go {
  id<WKURLSchemeTask> task = [self.packs objectForKey:t];
  if (!task) { go(NSURLSessionResponseCancel); return; }
  NSInteger code = [r isKindOfClass:[NSHTTPURLResponse class]] ? ((NSHTTPURLResponse *)r).statusCode : 200;
  NSMutableDictionary *h = [@{ @"Content-Type": @"application/octet-stream", @"Access-Control-Allow-Origin": @"*", @"Cache-Control": @"no-store" } mutableCopy];
  if (r.expectedContentLength > 0) h[@"Content-Length"] = [NSString stringWithFormat:@"%lld", r.expectedContentLength];
  // «нет файла» страница понимает как прежнюю сборку приложения, поэтому 404 Диска передаём как сбой сервера
  [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:task.request.URL statusCode:code == 404 ? 502 : code HTTPVersion:@"HTTP/1.1" headerFields:h]];
  go(NSURLSessionResponseAllow);
}
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)t didReceiveData:(NSData *)d { [[self.packs objectForKey:t] didReceiveData:d]; }
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t didCompleteWithError:(NSError *)e {
  id<WKURLSchemeTask> task = [self.packs objectForKey:t];
  if (!task) return; // страница уже закрыла запрос
  [self.packs removeObjectForKey:t];
  if (e) [task didFailWithError:e]; else [task didFinish];
}

- (void)webView:(WKWebView *)webView startURLSchemeTask:(id<WKURLSchemeTask>)task {
  NSURL *url = task.request.URL;
  NSString *path = url.path;
  if ([path hasPrefix:@"/gtapack/"]) { [self pack:path.lastPathComponent to:task]; return; }
  if (path.length == 0 || [path isEqualToString:@"/"]) path = @"/index.html";
  // На iPhone путь бандла проходит через симлинк (/var → /private/var). Раньше корень брали как есть,
  // а файл нормализовали через stringByStandardizingPath — из-за этого hasPrefix ложно срабатывал,
  // все файлы отдавались 404, и WKWebView оставался пустым (чёрный экран). Теперь оба пути резолвим
  // одинаково, а вместо пустого ответа отдаём видимую страницу ошибки.
  NSString *root = [[[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"www"] stringByResolvingSymlinksInPath];
  NSString *file = [[root stringByAppendingPathComponent:path] stringByResolvingSymlinksInPath];
  BOOL safe = [file hasPrefix:root];
  // файл из докачанного обновления важнее встроенного
  BOOL clean = ![path.pathComponents containsObject:@".."];
  if (clean && [Patch root]) {
    NSString *over = [[Patch root] stringByAppendingPathComponent:path];
    if ([[NSFileManager defaultManager] fileExistsAtPath:over]) { file = over; safe = YES; }
  }
  // карта, добавленная отдельными файлами
  if (clean && [path hasPrefix:@"/assets/gtasa/"]) {
    NSString *over = [[MapFiles dir] stringByAppendingPathComponent:[path substringFromIndex:14]];
    if ([[NSFileManager defaultManager] fileExistsAtPath:over]) { file = over; safe = YES; }
  }
  // Ячейки карты подгружаются на ходу: читаем в фоне, отвечаем в главном потоке.
  // Остановленной задаче отвечать нельзя — WebKit бросает исключение, поэтому помним активные.
  if (!self.active) self.active = [NSHashTable hashTableWithOptions:NSPointerFunctionsObjectPointerPersonality];
  [self.active addObject:task];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSData *data = safe ? [NSData dataWithContentsOfFile:file] : nil;
    dispatch_async(dispatch_get_main_queue(), ^{
      if (![self.active containsObject:task]) return;
      [self.active removeObject:task];
      NSData *body = data ?: [self errorPage:path];
      NSString *type = data ? [self mimeFor:file.pathExtension] : @"text/html";
      NSDictionary *headers = @{ @"Content-Type": type, @"Content-Length": [NSString stringWithFormat:@"%lu", (unsigned long)body.length],
                                 @"Access-Control-Allow-Origin": @"*", @"Cache-Control": @"no-cache" };
      NSHTTPURLResponse *resp = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:(data ? 200 : 404) HTTPVersion:@"HTTP/1.1" headerFields:headers];
      [task didReceiveResponse:resp];
      [task didReceiveData:body];
      [task didFinish];
    });
  });
}
- (void)webView:(WKWebView *)webView stopURLSchemeTask:(id<WKURLSchemeTask>)task {
  [self.active removeObject:task];
  for (NSURLSessionTask *t in self.packs.keyEnumerator.allObjects) if ([self.packs objectForKey:t] == task) { [self.packs removeObjectForKey:t]; [t cancel]; }
}
@end

// Слабая обёртка, чтобы WKUserContentController не удерживал контроллер навсегда
@interface WeakMsg : NSObject <WKScriptMessageHandler>
@property (nonatomic, weak) id<WKScriptMessageHandler> target;
@end
@implementation WeakMsg
- (void)userContentController:(WKUserContentController *)c didReceiveScriptMessage:(WKScriptMessage *)m { [self.target userContentController:c didReceiveScriptMessage:m]; }
@end

@interface GameViewController : UIViewController <WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, NSURLSessionDownloadDelegate, UIDocumentPickerDelegate>
@property (nonatomic, strong) WKWebView *web;
@property (nonatomic, strong) NSURLSession *session;
@property (nonatomic, copy) NSString *fileName;
@property (nonatomic, assign) CFAbsoluteTime lastProgress;
@property (nonatomic, assign) BOOL patching;
@property (nonatomic, strong) MapLoader *map;
@property (nonatomic, assign) int crashes;
@property (nonatomic, assign) CFAbsoluteTime goneAt, lowMemAt;
@property (nonatomic, assign) BOOL away; // страницу выгрузили, пока игра была свёрнута
@property (nonatomic, copy) NSString *report;
@property (nonatomic, assign) BOOL verifying;
@property (nonatomic, strong) NSIndexSet *badParts;
@property (nonatomic, strong) UIDocumentPickerViewController *mapPicker;
@property (nonatomic, strong) UILabel *overlay;
- (void)showOverlay:(NSString *)text;
- (void)hideOverlay;
@end

@implementation GameViewController
- (void)loadView {
  WKWebViewConfiguration *cfg = [WKWebViewConfiguration new];
  [cfg setURLSchemeHandler:[BundleSchemeHandler new] forURLScheme:@"app"];
  cfg.allowsInlineMediaPlayback = YES;
  cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
  cfg.preferences.javaScriptCanOpenWindowsAutomatically = NO;
  WeakMsg *wm = [WeakMsg new];
  wm.target = self;
  [cfg.userContentController addScriptMessageHandler:wm name:@"vx"];
  self.report = [Trace begin];
  [Patch launch];
  self.web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:cfg];
  [self baseScripts:nil];
  self.web.UIDelegate = self;
  self.web.navigationDelegate = self;
  self.web.scrollView.scrollEnabled = NO;
  self.web.scrollView.bounces = NO;
  self.web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
  self.web.opaque = NO;
  self.web.backgroundColor = [UIColor colorWithRed:0.043 green:0.059 blue:0.09 alpha:1];
  if ([self.web respondsToSelector:NSSelectorFromString(@"setInspectable:")]) [self.web setValue:@YES forKey:@"inspectable"];
  self.view = self.web;
  [self showOverlay:@"Vexorium\nЗапуск..."];
  [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(returned:) name:UIApplicationDidBecomeActiveNotification object:nil];
  [self openGame];
}

// что приложение умеет — видно странице до запуска её скриптов
- (void)baseScripts:(NSString *)extra {
  [MapFiles finalizeIfComplete];
  double size = 0;
  NSArray *packs = [MapLoader parts];
  // Если карта уже собрана, повторная установка не нужна. При незавершённой загрузке
  // учитываем только отсутствующие части общего архива.
  if (![MapFiles installed]) {
    for (NSUInteger i = 0; i < packs.count; i++) if (![MapFiles hasPart:i + 1]) size += [packs[i][@"size"] doubleValue];
  }
  NSString *js = [NSString stringWithFormat:@"window.vxPatch=%ld;window.vxVerify=1;window.vxMic=1;window.vxMapSize=%.0f;%@", (long)kPatchShell, size, extra ?: @""];
  WKUserContentController *c = self.web.configuration.userContentController;
  [c removeAllUserScripts];
  [c addUserScript:[[WKUserScript alloc] initWithSource:js injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
}
// Страница игры закрыта. Причины разные: свёрнутую игру iOS выгружает всегда, страница может упасть сама или превысить свой предел
// памяти (он меньше памяти устройства). Нехваткой памяти называем только то, что подтверждено.
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)w { [self pageGone:-1]; }
// WebKit передаёт причину: 0 — предел памяти страницы, 1 — предел процессора, 2 — закрыта приложением, 3 — сбой
- (void)_webView:(WKWebView *)w webContentProcessDidTerminateWithReason:(NSInteger)reason { [self pageGone:reason]; }
- (void)pageGone:(NSInteger)reason {
  CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
  if (now - self.goneAt < 0.5) return; // оба метода об одном и том же событии
  if (now - self.goneAt > 600) self.crashes = 0; // счётчик — о сбоях подряд, а не за всё время работы
  self.goneAt = now;
  BOOL active = UIApplication.sharedApplication.applicationState == UIApplicationStateActive;
  BOOL memory = active && (reason == 0 || now - self.lowMemAt < 20);
  NSString *was = [[NSUserDefaults standardUserDefaults] stringForKey:@"vxStep"] ?: @"";
  [Trace step:[NSString stringWithFormat:@"%@ — страница закрыта (причина %ld%@%@)", was, (long)reason, memory ? @", память" : @"", active ? @"" : @", игра была свёрнута"]];
  if (!active) { self.away = YES; [self showOverlay:@"Vexorium\nЗапуск..."]; return; } // откроем, когда игрок вернётся
  if (++self.crashes > 3) {
    [self showOverlay:memory ? @"Системе не хватает памяти на игру.\nЗакройте другие приложения и нажмите сюда, чтобы открыть игру снова." : @"Игра несколько раз закрылась из-за сбоя.\nНажмите сюда, чтобы открыть её снова."];
    self.overlay.userInteractionEnabled = YES;
    [self.overlay addGestureRecognizer:[[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(again)]];
    return;
  }
  [self showOverlay:memory ? @"Системе не хватило памяти на игру.\nПерезапускаю…" : @"Игра закрылась из-за сбоя.\nПерезапускаю…"];
  [self baseScripts:[NSString stringWithFormat:@"window.vxCrash={memory:%@,reason:%ld};", memory ? @"true" : @"false", (long)reason]];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{ [self openGame]; });
}
- (void)again { self.crashes = 0; [self showOverlay:@"Vexorium\nЗапуск..."]; [self openGame]; }
- (void)openGame { [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"app://game/index.html"]]]; }
- (void)returned:(NSNotification *)n {
  if (!self.away) return;
  self.away = NO;
  [self baseScripts:@"window.vxCrash={memory:false,away:true};"];
  [self openGame];
}

- (void)showOverlay:(NSString *)text {
  [self hideOverlay];
  UILabel *l = [UILabel new];
  l.text = text;
  l.textColor = UIColor.whiteColor;
  l.backgroundColor = [UIColor colorWithRed:0.043 green:0.059 blue:0.09 alpha:1];
  l.font = [UIFont systemFontOfSize:15];
  l.numberOfLines = 0;
  l.textAlignment = NSTextAlignmentCenter;
  l.translatesAutoresizingMaskIntoConstraints = NO;
  [self.view addSubview:l];
  [NSLayoutConstraint activateConstraints:@[
    [l.topAnchor constraintEqualToAnchor:self.view.topAnchor],
    [l.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor],
    [l.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
    [l.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
  ]];
  self.overlay = l;
}

- (void)hideOverlay {
  [self.overlay removeFromSuperview];
  self.overlay = nil;
}

- (void)webView:(WKWebView *)w didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
  [self showOverlay:[NSString stringWithFormat:@"Не удалось открыть игру:\n%@",
                     error.userInfo[NSURLErrorFailingURLStringErrorKey] ?: error.localizedDescription]];
}
- (void)webView:(WKWebView *)w didFailNavigation:(WKNavigation *)nav withError:(NSError *)error {
  if (error.code == NSURLErrorCancelled) return;
  [self showOverlay:[NSString stringWithFormat:@"Не удалось открыть игру:\n%@",
                     error.userInfo[NSURLErrorFailingURLStringErrorKey] ?: error.localizedDescription]];
}
- (void)webView:(WKWebView *)w didFinishNavigation:(WKNavigation *)nav {
  [self hideOverlay];
  if (self.report) {
    UIAlertController *a = [UIAlertController alertControllerWithTitle:@"В прошлый раз игра закрылась сама" message:[self.report stringByAppendingString:@"\n\nПришлите снимок этого окна разработчику."] preferredStyle:UIAlertControllerStyleAlert];
    self.report = nil;
    [a addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:nil]];
    [self presentViewController:a animated:YES completion:nil];
  }
  [self baseScripts:nil];
}

- (void)didReceiveMemoryWarning {
  [super didReceiveMemoryWarning];
  self.lowMemAt = CFAbsoluteTimeGetCurrent();
  [[NSUserDefaults standardUserDefaults] setBool:YES forKey:@"vxLowMem"];
}

// ===== Проверка файлов из лаунчера =====
- (void)verify:(BOOL)full {
  if (self.verifying) return;
  self.verifying = YES;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSDictionary *r = [Verify full:full run:^(double k) { [self js:[NSString stringWithFormat:@"window.vxVerifyProgress&&vxVerifyProgress(%f)", k]]; }];
    dispatch_async(dispatch_get_main_queue(), ^{
      self.verifying = NO;
      self.badParts = r[@"parts"];
      if ([r[@"patch"] intValue]) { // испорчена скачанная версия: возвращаемся к встроенной, «Обновить» скачает заново
        [Patch drop];
        [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"app://game/index.html"] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:60]];
        return;
      }
      [self js:[NSString stringWithFormat:@"window.vxVerifyDone&&vxVerifyDone({game:%@,map:%@})", r[@"game"], r[@"map"]]];
    });
  });
}

// ===== Карта: скачать из лаунчера =====
- (void)loadMap:(BOOL)repair {
  if (self.map.busy) return;
  if (![MapLoader parts].count) { [self askMap:nil]; return; }
  UIApplication *app = [UIApplication sharedApplication];
  app.idleTimerDisabled = YES;
  if (!self.map) {
    self.map = [MapLoader new];
    __weak GameViewController *me = self;
    self.map.progress = ^(double k, NSString *text) { [me js:[NSString stringWithFormat:@"window.vxMapProgress&&vxMapProgress(%f,'%@')", k, text]]; };
    self.map.finish = ^(NSString *err) {
      dispatch_async(dispatch_get_main_queue(), ^{ [UIApplication sharedApplication].idleTimerDisabled = NO; });
      [me js:err ? [NSString stringWithFormat:@"window.vxMapError&&vxMapError('%@')", err] : @"window.vxMapSize=0;window.vxMapDone&&vxMapDone()"];
    };
  }
  // исправление: качаются только части, в которых проверка нашла повреждённые файлы; обычная установка — только отсутствующие
  self.map.repair = repair && [MapFiles installed] && self.badParts.count ? [self.badParts mutableCopy] : nil;
  [self.map start];
}

// ===== Карта: выбрать файлы и распаковать =====
- (void)askMap:(NSString *)err {
  NSString *left = [MapFiles missing];
  NSMutableString *t = [NSMutableString string];
  if (err) [t appendFormat:@"%@.\n\n", err];
  if (left) [t appendFormat:@"Осталось добавить: %@.", left];
  else [t appendString:@"Выберите файлы map1.bin, map2.bin, map3.bin и map4.bin: сразу все или по одному. Это нужно сделать один раз."];
  UIAlertController *a = [UIAlertController alertControllerWithTitle:left || err ? @"Карта добавлена не полностью" : @"Добавьте карту GTA San Andreas" message:t preferredStyle:UIAlertControllerStyleAlert];
  [a addAction:[UIAlertAction actionWithTitle:@"Позже" style:UIAlertActionStyleCancel handler:nil]];
  [a addAction:[UIAlertAction actionWithTitle:@"Выбрать файлы" style:UIAlertActionStyleDefault handler:^(UIAlertAction *x) {
    UIDocumentPickerViewController *p = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeItem] asCopy:YES];
    p.allowsMultipleSelection = YES;
    p.delegate = self;
    self.mapPicker = p;
    [self presentViewController:p animated:YES completion:nil];
  }]];
  [self presentViewController:a animated:YES completion:nil];
}
- (void)addMap:(NSArray<NSURL *> *)urls {
  UIApplication *app = [UIApplication sharedApplication];
  app.idleTimerDisabled = YES;
  __block UIBackgroundTaskIdentifier bg = [app beginBackgroundTaskWithExpirationHandler:^{ [app endBackgroundTask:bg]; bg = UIBackgroundTaskInvalid; }];
  [self showOverlay:@"Устанавливаю карту…"];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSString *err = nil;
    NSUInteger i = 0;
    for (NSURL *u in urls) {
      @autoreleasepool {
        NSUInteger n = ++i;
        NSString *e = [MapFiles add:u progress:^(double k) {
          dispatch_async(dispatch_get_main_queue(), ^{
            self.overlay.text = [NSString stringWithFormat:@"Устанавливаю карту… %d%%\nФайл %lu из %lu. Не закрывайте игру.", (int)((n - 1 + k) * 100 / urls.count), (unsigned long)n, (unsigned long)urls.count];
          });
        }];
        if (e && !err) err = [NSString stringWithFormat:@"%@: %@", u.lastPathComponent, e];
        [[NSFileManager defaultManager] removeItemAtURL:u error:nil]; // временная копия, исходный файл остаётся
      }
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      app.idleTimerDisabled = NO;
      if (bg != UIBackgroundTaskInvalid) { [app endBackgroundTask:bg]; bg = UIBackgroundTaskInvalid; }
      if ([MapFiles installed]) {
        [self showOverlay:@"Карта установлена. Запускаю игру…"];
        [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"app://game/index.html"] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:60]];
      } else {
        [self hideOverlay];
        [self askMap:err];
      }
    });
  });
}

// ===== Обновление: скачать .ipa и сохранить в «Файлы» =====
- (void)js:(NSString *)code {
  dispatch_async(dispatch_get_main_queue(), ^{ [self.web evaluateJavaScript:code completionHandler:nil]; });
}
- (void)patch {
  if (self.patching) return;
  self.patching = YES;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSString *err = [Patch run:^(double k) { [self js:[NSString stringWithFormat:@"window.vxUpdateProgress&&vxUpdateProgress(%f)", k]]; }];
    dispatch_async(dispatch_get_main_queue(), ^{
      self.patching = NO;
      if (err) { [self js:[NSString stringWithFormat:@"window.vxUpdateError&&vxUpdateError('%@')", err]]; return; }
      [self js:@"window.vxPatchDone&&vxPatchDone()"];
      // старые скрипты не должны остаться в кэше; сохранения (localStorage) не трогаем
      NSSet *types = [NSSet setWithObjects:WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache, nil];
      [[WKWebsiteDataStore defaultDataStore] removeDataOfTypes:types modifiedSince:[NSDate dateWithTimeIntervalSince1970:0] completionHandler:^{
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
          [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"app://game/index.html"] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:60]];
        });
      }];
    });
  });
}
- (void)userContentController:(WKUserContentController *)c didReceiveScriptMessage:(WKScriptMessage *)msg {
  if (![msg.body isKindOfClass:[NSDictionary class]]) return;
  NSDictionary *b = msg.body;
  if ([b[@"a"] isEqual:@"booted"]) { [Patch booted]; return; }
  if ([b[@"a"] isEqual:@"patch"]) { [self patch]; return; }
  if ([b[@"a"] isEqual:@"map"]) { [self loadMap:[b[@"repair"] isEqual:@1]]; return; }
  if ([b[@"a"] isEqual:@"verify"]) { [self verify:[b[@"full"] isEqual:@1]]; return; }
  if ([b[@"a"] isEqual:@"step"]) { if ([b[@"text"] isKindOfClass:[NSString class]]) [Trace step:b[@"text"]]; return; }
  if ([b[@"a"] isEqual:@"mapfiles"]) { if (!self.map.busy) [self askMap:nil]; return; }
  NSURL *url = [NSURL URLWithString:b[@"url"] ?: @""];
  if (!url || ![url.scheme isEqualToString:@"https"]) return;
  if ([b[@"a"] isEqualToString:@"open"]) { [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:nil]; return; }
  if (![b[@"a"] isEqualToString:@"download"]) return;
  self.fileName = [b[@"name"] isKindOfClass:[NSString class]] ? [b[@"name"] lastPathComponent] : @"Vexorium.ipa";
  if (!self.session) self.session = [NSURLSession sessionWithConfiguration:[NSURLSessionConfiguration defaultSessionConfiguration] delegate:self delegateQueue:nil];
  [[self.session downloadTaskWithURL:url] resume];
}
- (void)URLSession:(NSURLSession *)s downloadTask:(NSURLSessionDownloadTask *)t didWriteData:(int64_t)w totalBytesWritten:(int64_t)done totalBytesExpectedToWrite:(int64_t)total {
  CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
  if (total <= 0 || now - self.lastProgress < 0.2) return;
  self.lastProgress = now;
  [self js:[NSString stringWithFormat:@"window.vxUpdateProgress&&vxUpdateProgress(%f)", (double)done / total]];
}
- (void)URLSession:(NSURLSession *)s downloadTask:(NSURLSessionDownloadTask *)t didFinishDownloadingToURL:(NSURL *)loc {
  NSInteger code = [t.response isKindOfClass:[NSHTTPURLResponse class]] ? ((NSHTTPURLResponse *)t.response).statusCode : 200;
  if (code != 200) { [self js:[NSString stringWithFormat:@"window.vxUpdateError&&vxUpdateError('HTTP %ld')", (long)code]]; return; }
  NSURL *dst = [[NSURL fileURLWithPath:NSTemporaryDirectory()] URLByAppendingPathComponent:self.fileName];
  [[NSFileManager defaultManager] removeItemAtURL:dst error:nil];
  NSError *err = nil;
  if (![[NSFileManager defaultManager] moveItemAtURL:loc toURL:dst error:&err]) {
    [self js:@"window.vxUpdateError&&vxUpdateError('не удалось сохранить файл')"];
    return;
  }
  [self js:@"window.vxUpdateProgress&&vxUpdateProgress(1);document.getElementById('upd-status').textContent='Выберите папку в «Файлах» для сохранения...'"];
  dispatch_async(dispatch_get_main_queue(), ^{
    UIDocumentPickerViewController *p = [[UIDocumentPickerViewController alloc] initForExportingURLs:@[dst] asCopy:YES];
    p.delegate = self;
    [self presentViewController:p animated:YES completion:nil];
  });
}
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t didCompleteWithError:(NSError *)e {
  if (e) [self js:[NSString stringWithFormat:@"window.vxUpdateError&&vxUpdateError('%@')", [Why net:e]]];
}
- (void)documentPicker:(UIDocumentPickerViewController *)c didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  if (c == self.mapPicker) { self.mapPicker = nil; [self addMap:urls]; return; }
  [self js:@"window.vxUpdateDone&&vxUpdateDone('Готово! Файл сохранён в «Файлы». Подпишите его своим сертификатом и установите поверх — прогресс сохранится.')"];
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)c {
  if (c == self.mapPicker) { self.mapPicker = nil; [self askMap:nil]; return; }
  [self js:@"window.vxUpdateError&&vxUpdateError('сохранение отменено')"];
}

- (BOOL)prefersStatusBarHidden { return YES; }
- (BOOL)prefersHomeIndicatorAutoHidden { return YES; }
- (UIRectEdge)preferredScreenEdgesDeferringSystemGestures { return UIRectEdgeAll; }
- (UIInterfaceOrientationMask)supportedInterfaceOrientations { return UIInterfaceOrientationMaskLandscape; }
// alert/confirm/prompt из JS
// голосовой чат: разрешение у игрока спрашивает сама iOS, второй вопрос от страницы не нужен. Камеру игра не использует.
- (void)webView:(WKWebView *)w requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin initiatedByFrame:(WKFrameInfo *)f type:(WKMediaCaptureType)type decisionHandler:(void (^)(WKPermissionDecision))done API_AVAILABLE(ios(15.0)) {
  done(type == WKMediaCaptureTypeMicrophone && [origin.protocol isEqualToString:@"app"] ? WKPermissionDecisionGrant : WKPermissionDecisionDeny);
}
- (void)webView:(WKWebView *)w runJavaScriptAlertPanelWithMessage:(NSString *)msg initiatedByFrame:(WKFrameInfo *)f completionHandler:(void (^)(void))done {
  UIAlertController *a = [UIAlertController alertControllerWithTitle:nil message:msg preferredStyle:UIAlertControllerStyleAlert];
  [a addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:^(UIAlertAction *x) { done(); }]];
  [self presentViewController:a animated:YES completion:nil];
}
- (void)webView:(WKWebView *)w runJavaScriptConfirmPanelWithMessage:(NSString *)msg initiatedByFrame:(WKFrameInfo *)f completionHandler:(void (^)(BOOL))done {
  UIAlertController *a = [UIAlertController alertControllerWithTitle:nil message:msg preferredStyle:UIAlertControllerStyleAlert];
  [a addAction:[UIAlertAction actionWithTitle:@"Отмена" style:UIAlertActionStyleCancel handler:^(UIAlertAction *x) { done(NO); }]];
  [a addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:^(UIAlertAction *x) { done(YES); }]];
  [self presentViewController:a animated:YES completion:nil];
}
@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation AppDelegate
- (BOOL)application:(UIApplication *)app didFinishLaunchingWithOptions:(NSDictionary *)opts {
  self.window = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds];
  self.window.backgroundColor = UIColor.blackColor;
  self.window.rootViewController = [GameViewController new];
  [self.window makeKeyAndVisible];
  return YES;
}
- (void)applicationDidEnterBackground:(UIApplication *)app { [Trace alive:NO]; }
- (void)applicationWillEnterForeground:(UIApplication *)app { [Trace alive:YES]; }
- (void)applicationWillTerminate:(UIApplication *)app { [Trace alive:NO]; }
- (UIInterfaceOrientationMask)application:(UIApplication *)app supportedInterfaceOrientationsForWindow:(UIWindow *)w {
  return UIInterfaceOrientationMaskLandscape;
}
@end

// Причина вылета сохраняется и показывается при следующем запуске, чтобы её можно было прислать разработчику
static void onCrash(NSException *e) {
  NSUserDefaults *u = [NSUserDefaults standardUserDefaults];
  [u setObject:[NSString stringWithFormat:@"%@: %@\n%@", e.name, e.reason, [[e.callStackSymbols subarrayWithRange:NSMakeRange(0, MIN(6, e.callStackSymbols.count))] componentsJoinedByString:@"\n"]] forKey:@"vxCrashText"];
  [u synchronize];
}

int main(int argc, char *argv[]) {
  @autoreleasepool {
    NSSetUncaughtExceptionHandler(onCrash);
    return UIApplicationMain(argc, argv, nil, NSStringFromClass([AppDelegate class]));
  }
}
