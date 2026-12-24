# Info.plist и иконки для iOS-бандла. Аргументы: путь_к_.app версия иконка_512.png
import json, os, plistlib, sys
from PIL import Image
app, ver, icon = sys.argv[1], sys.argv[2], sys.argv[3]
src = Image.open(icon).convert('RGB')
for name, sz in [('AppIcon60x60@2x.png', 120), ('AppIcon60x60@3x.png', 180), ('AppIcon76x76@2x~ipad.png', 152), ('AppIcon83.5x83.5@2x~ipad.png', 167)]:
    src.resize((sz, sz), Image.LANCZOS).save(f'{app}/{name}')
land = ['UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight']
pl = {
    'CFBundleDevelopmentRegion': 'ru', 'CFBundleDisplayName': 'Vexorium', 'CFBundleExecutable': 'Vexorium',
    'CFBundleIdentifier': 'com.criminalrp.game', 'CFBundleInfoDictionaryVersion': '6.0', 'CFBundleName': 'Vexorium',
    'CFBundlePackageType': 'APPL', 'CFBundleShortVersionString': ver, 'CFBundleVersion': ver.replace('.', ''),
    'CFBundleSupportedPlatforms': ['iPhoneOS'], 'DTPlatformName': 'iphoneos', 'DTSDKName': 'iphoneos16.5', 'DTPlatformVersion': '16.5',
    'MinimumOSVersion': '14.0', 'UIDeviceFamily': [1, 2], 'UIRequiredDeviceCapabilities': ['arm64'], 'LSRequiresIPhoneOS': True,
    'UILaunchScreen': {}, 'UIStatusBarHidden': True, 'UIViewControllerBasedStatusBarAppearance': True, 'UIRequiresFullScreen': True,
    'UISupportedInterfaceOrientations': land, 'UISupportedInterfaceOrientations~ipad': land,
    'CFBundleIcons': {'CFBundlePrimaryIcon': {'CFBundleIconFiles': ['AppIcon60x60'], 'CFBundleIconName': 'AppIcon'}},
    'CFBundleIcons~ipad': {'CFBundlePrimaryIcon': {'CFBundleIconFiles': ['AppIcon60x60', 'AppIcon76x76', 'AppIcon83.5x83.5'], 'CFBundleIconName': 'AppIcon'}},
    'NSMicrophoneUsageDescription': 'Микрофон нужен для голосового чата: вас слышат игроки, которые стоят рядом.',
    'NSAppTransportSecurity': {'NSAllowsArbitraryLoads': True}, 'ITSAppUsesNonExemptEncryption': False,
}
if os.environ.get('MAPURLS'):  # общедоступный список пакетов карты; байты карты скачиваются отдельно
    parts = json.load(open(os.environ['MAPURLS']))
    for p in parts:
        if not p.get('url', '').startswith('https://') or p.get('dir') not in ('gtasa', 'gta') or len(p.get('sha', '')) != 64:
            raise SystemExit('Неверный список пакетов карты')
    pl['VXMapParts'] = [{'id': p['id'], 'url': p['url'], 'size': int(p['size']), 'sha': p['sha'], 'dir': p['dir']} for p in parts]
with open(f'{app}/Info.plist', 'wb') as f:
    plistlib.dump(pl, f, fmt=plistlib.FMT_BINARY)
open(f'{app}/PkgInfo', 'w').write('APPL????')
