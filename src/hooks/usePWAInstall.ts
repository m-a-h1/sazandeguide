'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  detectAndroidDevice,
  detectIOSDevice,
  isStandaloneDisplayMode,
  resolveEffectiveOnlineState,
  resolveInstallMode,
} from '../utils/pwa';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __pwaDeferredPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);

  useEffect(() => {
    const standaloneMedia = window.matchMedia('(display-mode: standalone)');
    const navStandalone = (window.navigator as unknown as { standalone?: boolean })
      .standalone;
    setIsInstalled(isStandaloneDisplayMode(standaloneMedia.matches, navStandalone));

    const ua = window.navigator.userAgent || '';
    const touchPoints = window.navigator.maxTouchPoints || 0;
    setIsIOS(detectIOSDevice(ua, touchPoints));
    setIsAndroid(detectAndroidDevice(ua));

    if (window.__pwaDeferredPrompt) {
      setDeferredPrompt(window.__pwaDeferredPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__pwaDeferredPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__pwaDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    standaloneMedia.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      standaloneMedia.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  const install = useCallback(async () => {
    const promptEvent = deferredPrompt || window.__pwaDeferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      window.__pwaDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const installMode = resolveInstallMode({
    isInstalled,
    hasDeferredPrompt: Boolean(deferredPrompt),
    isIOS,
    isAndroid,
  });

  return {
    installMode,
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    install,
  };
}

export function useOnlineStatus() {
  // Default optimistic until an active connectivity probe confirms offline
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    let active = true;
    let currentAbort: AbortController | null = null;

    const verifyConnectivity = async (navOnlineHint: boolean) => {
      if (navOnlineHint) {
        if (active) setIsOnline(true);
        return;
      }

      currentAbort?.abort();
      const controller = new AbortController();
      currentAbort = controller;
      const timer = window.setTimeout(() => controller.abort(), 3500);

      try {
        const res = await fetch(`/manifest.webmanifest?ping=${Date.now()}`, {
          method: 'HEAD',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!active) return;
        setIsOnline(
          resolveEffectiveOnlineState({
            navigatorOnline: navOnlineHint,
            probeSucceeded: res.status < 500,
          })
        );
      } catch {
        if (!active) return;
        setIsOnline(
          resolveEffectiveOnlineState({
            navigatorOnline: navOnlineHint,
            probeSucceeded: false,
          })
        );
      } finally {
        window.clearTimeout(timer);
      }
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      void verifyConnectivity(false);
    } else {
      setIsOnline(true);
    }

    const handleOnline = () => {
      currentAbort?.abort();
      setIsOnline(true);
    };
    const handleOffline = () => {
      void verifyConnectivity(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      currentAbort?.abort();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

