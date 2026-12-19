// Нативная оболочка Criminal RP для iOS: WKWebView + схема app:// для файлов игры из бандла.
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

@interface BundleSchemeHandler : NSObject <WKURLSchemeHandler>
@end

@implementation BundleSchemeHandler
- (NSString *)mimeFor:(NSString *)ext {
  NSDictionary *m = @{ @"html": @"text/html", @"js": @"text/javascript", @"mjs": @"text/javascript", @"css": @"text/css",
                       @"json": @"application/json", @"webmanifest": @"application/manifest+json", @"png": @"image/png",
                       @"jpg": @"image/jpeg", @"jpeg": @"image/jpeg", @"webp": @"image/webp", @"svg": @"image/svg+xml",
                       @"glb": @"model/gltf-binary", @"hdr": @"application/octet-stream", @"wav": @"audio/wav", @"mp3": @"audio/mpeg" };
  return m[ext.lowercaseString] ?: @"application/octet-stream";
}
- (void)webView:(WKWebView *)webView startURLSchemeTask:(id<WKURLSchemeTask>)task {
  NSURL *url = task.request.URL;
  NSString *path = url.path;
  if (path.length == 0 || [path isEqualToString:@"/"]) path = @"/index.html";
  path = [path stringByRemovingPercentEncoding] ?: path;
  NSString *root = [[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"www"];
  NSString *file = [root stringByAppendingPathComponent:path];
  // не выпускаем запросы за пределы папки www
  BOOL bad = [path containsString:@".."];
  NSData *data = bad ? nil : [NSData dataWithContentsOfFile:file];
  if (!data) NSLog(@"[CriminalRP] 404 %@", path);
  NSInteger code = data ? 200 : 404;
  if (!data) data = [NSData data];
  NSDictionary *headers = @{ @"Content-Type": [self mimeFor:file.pathExtension], @"Content-Length": [NSString stringWithFormat:@"%lu", (unsigned long)data.length],
                             @"Access-Control-Allow-Origin": @"*", @"Cache-Control": @"no-cache" };
  NSHTTPURLResponse *resp = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:code HTTPVersion:@"HTTP/1.1" headerFields:headers];
  [task didReceiveResponse:resp];
  [task didReceiveData:data];
  [task didFinish];
}
- (void)webView:(WKWebView *)webView stopURLSchemeTask:(id<WKURLSchemeTask>)task {}
@end

@interface GameViewController : UIViewController <WKUIDelegate>
@property (nonatomic, strong) WKWebView *web;
@end

@implementation GameViewController
- (void)loadView {
  WKWebViewConfiguration *cfg = [WKWebViewConfiguration new];
  [cfg setURLSchemeHandler:[BundleSchemeHandler new] forURLScheme:@"app"];
  cfg.allowsInlineMediaPlayback = YES;
  cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
  cfg.preferences.javaScriptCanOpenWindowsAutomatically = NO;
  self.web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:cfg];
  self.web.UIDelegate = self;
  self.web.scrollView.scrollEnabled = NO;
  self.web.scrollView.bounces = NO;
  self.web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
  self.web.opaque = NO;
  self.web.backgroundColor = [UIColor colorWithRed:0.043 green:0.059 blue:0.09 alpha:1];
  if ([self.web respondsToSelector:NSSelectorFromString(@"setInspectable:")]) [self.web setValue:@YES forKey:@"inspectable"];
  self.view = self.web;
  [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"app://game/index.html"]]];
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
