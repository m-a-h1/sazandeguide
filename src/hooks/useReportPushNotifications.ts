'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  detectEmbeddedFrame,
  resolvePushUiState,
  shouldAutoOpenPushModal,
  urlBase64ToUint8Array,
  type PushUiState,
} from '../utils/webPush';

const PUSH_STATE_EVENT = 'report-push-state-changed';

function getSessionDismissKey(username: string): string {
  return `report_push_prompt_session_dismissed_${username}`;
}

function getPermanentDismissKey(username: string): string {
  return `report_push_prompt_perm_dismissed_${username}`;
}

function readDismissed(username?: string | null): boolean {
  if (typeof window === 'undefined' || !username) return false;
  try {
    if (window.sessionStorage.getItem(getSessionDismissKey(username)) === '1') {
      return true;
    }
    if (window.localStorage.getItem(getPermanentDismissKey(username)) === '1') {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export interface PushNotice {
  type: 'ok' | 'err' | 'info';
  text: string;
}

export interface ReportPushController {
  uiState: PushUiState;
  supported: boolean;
  isSecure: boolean;
  isEmbedded: boolean;
  configured: boolean | null;
  permission: NotificationPermission;
  isSubscribed: boolean;
  activeDevicesCount: number;
  loading: boolean;
  busy: boolean;
  testing: boolean;
  notice: PushNotice | null;
  shouldAutoOpen: boolean;
  clearNotice: () => void;
  refresh: () => Promise<void>;
  enable: () => Promise<boolean>;
  disable: () => Promise<boolean>;
  sendTest: () => Promise<boolean>;
  dismissForSession: () => void;
  dismissPermanently: () => void;
}

export function useReportPushNotifications(options?: {
  enabled?: boolean;
}): ReportPushController {
  const { user, getAuthHeaders } = useAuth();
  const enabled = options?.enabled ?? true;
  const isBuilderAdmin = Boolean(
    user?.isWorkspaceAdmin && user?.actorType === 'builder_admin'
  );
  const canUsePush =
    user?.actorType === 'builder_admin' || user?.actorType === 'team_user';
  const username = user?.username ?? null;

  const [supported, setSupported] = useState(true);
  const [isSecure, setIsSecure] = useState(true);
  const [isEmbedded, setIsEmbedded] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [activeDevicesCount, setActiveDevicesCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<PushNotice | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(readDismissed(username));
  }, [username]);

  const broadcastSync = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(PUSH_STATE_EVENT));
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!enabled || !canUsePush) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const hasApis =
        typeof window !== 'undefined' &&
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window;
      const secure =
        typeof window !== 'undefined' ? window.isSecureContext : false;
      const embedded = detectEmbeddedFrame();

      setSupported(hasApis);
      setIsSecure(secure);
      setIsEmbedded(embedded);
      if (hasApis) {
        setPermission(Notification.permission);
      }

      const cfgRes = await fetch('/api/push/config', {
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const cfgData = await cfgRes.json().catch(() => ({}));
      if (!cfgRes.ok) {
        setConfigured(false);
        return;
      }
      setConfigured(Boolean(cfgData.configured));
      setPublicKey(
        typeof cfgData.publicKey === 'string' ? cfgData.publicKey : null
      );

      let endpoint = '';
      if (hasApis && secure) {
        const reg = await navigator.serviceWorker
          .getRegistration('/')
          .catch(() => undefined);
        const existingSub = await reg?.pushManager
          .getSubscription()
          .catch(() => null);
        if (existingSub?.endpoint) {
          endpoint = existingSub.endpoint;
        }
      }

      const subQs = endpoint
        ? `?endpoint=${encodeURIComponent(endpoint)}`
        : '';
      const statusRes = await fetch(`/api/push/subscribe${subQs}`, {
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const statusData = await statusRes.json().catch(() => ({}));
      if (statusRes.ok) {
        setActiveDevicesCount(
          typeof statusData.activeDevicesCount === 'number'
            ? statusData.activeDevicesCount
            : 0
        );
        setIsSubscribed(Boolean(endpoint && statusData.isEndpointSubscribed));
      }
    } catch {
      // Keep UI calm on transient status check errors
    } finally {
      setLoading(false);
    }
  }, [enabled, canUsePush, getAuthHeaders]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!enabled || !canUsePush || typeof window === 'undefined') return;
    const handleSyncEvent = () => {
      setDismissed(readDismissed(username));
      void refresh();
    };
    window.addEventListener(PUSH_STATE_EVENT, handleSyncEvent);
    return () => {
      window.removeEventListener(PUSH_STATE_EVENT, handleSyncEvent);
    };
  }, [enabled, canUsePush, username, refresh]);

  const enable = useCallback(async (): Promise<boolean> => {
    if (!supported || !isSecure || !configured || !publicKey) return false;
    setBusy(true);
    setNotice(null);
    try {
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== 'granted') {
        setNotice({
          type: 'err',
          text:
            nextPermission === 'denied'
              ? isEmbedded
                ? 'مرورگر در حالت پیش‌نمایش داخلی اجازه اعلان نمی‌دهد. سامانه را در یک تب جدید باز کنید.'
                : 'مجوز ارسال اعلان در مرورگر مسدود شده است. آن را از تنظیمات سایت در کنار نوار آدرس آزاد کنید.'
              : 'اجازه ارسال اعلان تأیید نشد.',
        });
        return false;
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'فعال‌سازی اعلان انجام نشد.');
      }

      setIsSubscribed(true);
      if (typeof data.activeDevicesCount === 'number') {
        setActiveDevicesCount(data.activeDevicesCount);
      }
      setNotice({
        type: 'ok',
        text: 'اعلان فوری گزارش‌های جدید روی این دستگاه فعال شد.',
      });
      broadcastSync();
      return true;
    } catch (err) {
      setNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'خطا در فعال‌سازی اعلان مرورگر.',
      });
      return false;
    } finally {
      setBusy(false);
    }
  }, [supported, isSecure, configured, publicKey, isEmbedded, getAuthHeaders, broadcastSync]);

  const disable = useCallback(async (): Promise<boolean> => {
    if (!supported) return false;
    setBusy(true);
    setNotice(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      const endpoint = subscription?.endpoint ?? '';

      if (endpoint) {
        const res = await fetch('/api/push/subscribe', {
          method: 'DELETE',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({ endpoint }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && typeof data.activeDevicesCount === 'number') {
          setActiveDevicesCount(data.activeDevicesCount);
        }
      }
      if (subscription) {
        await subscription.unsubscribe().catch(() => {});
      }

      setIsSubscribed(false);
      setNotice({
        type: 'info',
        text: 'دریافت اعلان روی این دستگاه غیرفعال شد.',
      });
      broadcastSync();
      return true;
    } catch {
      setNotice({
        type: 'err',
        text: 'لغو اشتراک اعلان انجام نشد.',
      });
      return false;
    } finally {
      setBusy(false);
    }
  }, [supported, getAuthHeaders, broadcastSync]);

  const sendTest = useCallback(async (): Promise<boolean> => {
    setTesting(true);
    setNotice(null);
    try {
      const res = await fetch('/api/push/test', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'ارسال اعلان آزمایشی انجام نشد.');
      }
      setNotice({
        type: 'ok',
        text: 'اعلان آزمایشی با موفقیت ارسال شد.',
      });
      return true;
    } catch (err) {
      setNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'خطا در ارسال اعلان آزمایشی.',
      });
      return false;
    } finally {
      setTesting(false);
    }
  }, [getAuthHeaders]);

  const dismissForSession = useCallback(() => {
    if (typeof window !== 'undefined' && username) {
      try {
        window.sessionStorage.setItem(getSessionDismissKey(username), '1');
      } catch {}
    }
    setDismissed(true);
    broadcastSync();
  }, [username, broadcastSync]);

  const dismissPermanently = useCallback(() => {
    if (typeof window !== 'undefined' && username) {
      try {
        window.localStorage.setItem(getPermanentDismissKey(username), '1');
      } catch {}
    }
    setDismissed(true);
    broadcastSync();
  }, [username, broadcastSync]);

  const uiState = resolvePushUiState({
    loading,
    configured,
    supported,
    isSecure,
    isSubscribed,
    permission,
    isEmbedded,
  });

  const shouldAutoOpen = shouldAutoOpenPushModal({
    isAdmin: enabled && isBuilderAdmin,
    loading,
    configured,
    supported,
    isSecure,
    isSubscribed,
    permission,
    isEmbedded,
    dismissed,
  });

  return {
    uiState,
    supported,
    isSecure,
    isEmbedded,
    configured,
    permission,
    isSubscribed,
    activeDevicesCount,
    loading,
    busy,
    testing,
    notice,
    shouldAutoOpen,
    clearNotice: () => setNotice(null),
    refresh,
    enable,
    disable,
    sendTest,
    dismissForSession,
    dismissPermanently,
  };
}
