export type PWAInstallMode = 'hidden' | 'prompt' | 'ios_guide' | 'android_guide';

export function detectIOSDevice(
  userAgent: string,
  maxTouchPoints: number = 0
): boolean {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return true;
  // iPadOS 13+ reports Macintosh / MacIntel with multi-touch support
  if (ua.includes('macintosh') && maxTouchPoints > 1) return true;
  return false;
}

export function detectAndroidDevice(userAgent: string): boolean {
  return /android/i.test(userAgent);
}

export function isStandaloneDisplayMode(
  matchMediaStandalone: boolean,
  navigatorStandalone?: boolean
): boolean {
  return Boolean(matchMediaStandalone || navigatorStandalone === true);
}

export function resolveInstallMode(params: {
  isInstalled: boolean;
  hasDeferredPrompt: boolean;
  isIOS: boolean;
  isAndroid: boolean;
}): PWAInstallMode {
  if (params.isInstalled) return 'hidden';
  if (params.hasDeferredPrompt) return 'prompt';
  if (params.isIOS) return 'ios_guide';
  if (params.isAndroid) return 'android_guide';
  return 'hidden';
}

export function shouldSwBypassPath(pathname: string): boolean {
  return pathname.startsWith('/api/');
}
