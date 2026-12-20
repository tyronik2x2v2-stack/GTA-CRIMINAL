// Нативная оболочка Vexorium для iOS: WKWebView + схема app:// для файлов игры из бандла.
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

@interface BundleSchemeHandler : NSObject <WKURLSchemeHandler>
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

- (void)webView:(WKWebView *)webView startURLSchemeTask:(id<WKURLSchemeTask>)task {
  NSURL *url = task.request.URL;
  NSString *path = url.path;
  if (path.length == 0 || [path isEqualToString:@"/"]) path = @"/index.html";
  // На iPhone путь бандла проходит через симлинк (/var → /private/var). Раньше корень брали как есть,
  // а файл нормализовали через stringByStandardizingPath — из-за этого hasPrefix ложно срабатывал,
  // все файлы отдавались 404, и WKWebView оставался пустым (чёрный экран). Теперь оба пути резолвим
  // одинаково, а вместо пустого ответа отдаём видимую страницу ошибки.
  NSString *root = [[[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"www"] stringByResolvingSymlinksInPath];
  NSString *file = [[root stringByAppendingPathComponent:path] stringByResolvingSymlinksInPath];
  BOOL safe = [file hasPrefix:root];
  NSData *data = safe ? [NSData dataWithContentsOfFile:file] : nil;
  NSString *type = [self mimeFor:file.pathExtension];
  NSInteger code = 200;
  if (!data) {
    type = @"text/html";
    code = 404;
    data = [self errorPage:path];
  }
  NSDictionary *headers = @{ @"Content-Type": type, @"Content-Length": [NSString stringWithFormat:@"%lu", (unsigned long)data.length],
                             @"Access-Control-Allow-Origin": @"*", @"Cache-Control": @"no-cache" };
  NSHTTPURLResponse *resp = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:code HTTPVersion:@"HTTP/1.1" headerFields:headers];
  [task didReceiveResponse:resp];
  [task didReceiveData:data];
  [task didFinish];
}
- (void)webView:(WKWebView *)webView stopURLSchemeTask:(id<WKURLSchemeTask>)task {}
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
@property (nonatomic, strong) UILabel *overlay;
@property (nonatomic, assign) NSUInteger webProcessRecoveryCount;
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
  self.web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:cfg];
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
  [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"app://game/index.html"]]];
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

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
  if (self.web != webView) return;
  self.webProcessRecoveryCount += 1;
  if (self.webProcessRecoveryCount > 2) {
    [self showOverlay:@"iOS несколько раз остановила игровой процесс из-за нехватки памяти. Закройте Vexorium полностью и откройте снова. В игре используйте низкую или среднюю графику."];
    return;
  }
  [self showOverlay:@"iOS освободила память и перезапустила игровой экран. Восстанавливаем Vexorium..."];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.6 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
    if (self.web == webView) [webView reload];
  });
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
}

// ===== Обновление: скачать .ipa и сохранить в «Файлы» =====
- (void)js:(NSString *)code {
  dispatch_async(dispatch_get_main_queue(), ^{ [self.web evaluateJavaScript:code completionHandler:nil]; });
}
- (void)userContentController:(WKUserContentController *)c didReceiveScriptMessage:(WKScriptMessage *)msg {
  if (![msg.body isKindOfClass:[NSDictionary class]]) return;
  NSDictionary *b = msg.body;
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
  if (e) [self js:@"window.vxUpdateError&&vxUpdateError('нет сети')"];
}
- (void)documentPicker:(UIDocumentPickerViewController *)c didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  [self js:@"window.vxUpdateDone&&vxUpdateDone('Готово! Файл сохранён в «Файлы». Подпишите его своим сертификатом и установите поверх — прогресс сохранится.')"];
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)c {
  [self js:@"window.vxUpdateError&&vxUpdateError('сохранение отменено')"];
}

- (BOOL)prefersStatusBarHidden { return YES; }
- (BOOL)prefersHomeIndicatorAutoHidden { return YES; }
- (UIRectEdge)preferredScreenEdgesDeferringSystemGestures { return UIRectEdgeAll; }
- (UIInterfaceOrientationMask)supportedInterfaceOrientations { return UIInterfaceOrientationMaskLandscape; }
// alert/confirm/prompt из JS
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
- (UIInterfaceOrientationMask)application:(UIApplication *)app supportedInterfaceOrientationsForWindow:(UIWindow *)w {
  return UIInterfaceOrientationMaskLandscape;
}
@end

int main(int argc, char *argv[]) {
  @autoreleasepool {
    return UIApplicationMain(argc, argv, nil, NSStringFromClass([AppDelegate class]));
  }
}
