export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface ReportPushNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  reportId: number;
  senderName: string;
}

const PRIVATE_OR_LOCAL_HOSTS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^fe80:/i,
  /^fc00:/i,
  /^fd[0-9a-f]{2}:/i,
];

const BASE64URL_RE = /^[A-Za-z0-9\-_+=]+$/;

export function isValidPushEndpoint(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host) return false;
  if (PRIVATE_OR_LOCAL_HOSTS.some((re) => re.test(host))) return false;
  return true;
}

export function validatePushSubscriptionInput(raw: unknown): {
  valid: boolean;
  data?: PushSubscriptionPayload;
  error?: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'اطلاعات اشتراک اعلان معتبر نیست.' };
  }
  const obj = raw as Record<string, unknown>;
  const endpoint = typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  if (!isValidPushEndpoint(endpoint)) {
    return {
      valid: false,
      error: 'آدرس سرویس اعلان (endpoint) باید یک نشانی HTTPS معتبر باشد.',
    };
  }

  const keysRaw =
    obj.keys && typeof obj.keys === 'object' && !Array.isArray(obj.keys)
      ? (obj.keys as Record<string, unknown>)
      : null;

  const p256dh = typeof keysRaw?.p256dh === 'string' ? keysRaw.p256dh.trim() : '';
  const auth = typeof keysRaw?.auth === 'string' ? keysRaw.auth.trim() : '';

  if (
    p256dh.length < 16 ||
    p256dh.length > 256 ||
    !BASE64URL_RE.test(p256dh) ||
    auth.length < 8 ||
    auth.length > 128 ||
    !BASE64URL_RE.test(auth)
  ) {
    return {
      valid: false,
      error: 'کلیدهای رمزنگاری اشتراک اعلان نامعتبر هستند.',
    };
  }

  return {
    valid: true,
    data: {
      endpoint,
      keys: { p256dh, auth },
    },
  };
}

export function buildNewReportPushPayload(params: {
  reportId: number;
  senderName: string;
  reportTitle: string;
  reportDateJalali?: string;
}): ReportPushNotificationPayload {
  const safeSender = params.senderName.trim().slice(0, 80) || 'کاربر تیم';
  const safeTitle = params.reportTitle.trim().slice(0, 100) || 'گزارش جدید';
  const dateSuffix = params.reportDateJalali
    ? ` (${params.reportDateJalali})`
    : '';
  return {
    title: `گزارش جدید از ${safeSender}`,
    body: `${safeTitle}${dateSuffix}`,
    url: '/dashboard?section=admin_reports',
    tag: `daily-report-${params.reportId}`,
    reportId: params.reportId,
    senderName: safeSender,
  };
}

export function buildTestPushPayload(): ReportPushNotificationPayload {
  return {
    title: 'اعلان آزمایشی گزارش‌ها فعال است',
    body: 'از این پس هنگام ثبت گزارش جدید توسط کاربران، اعلان آن با نام فرستنده ارسال می‌شود.',
    url: '/dashboard?section=admin_reports',
    tag: 'daily-report-test',
    reportId: 0,
    senderName: 'سامانه برآورد ساخت',
  };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export type PushUiState =
  | 'loading'
  | 'unconfigured'
  | 'unsupported'
  | 'embedded'
  | 'denied'
  | 'subscribed'
  | 'ready';

export function detectEmbeddedFrame(
  win?: { self: unknown; top: unknown } | null
): boolean {
  const target =
    win === undefined
      ? typeof window !== 'undefined'
        ? window
        : null
      : win;
  if (!target) return false;
  try {
    return target.self !== target.top;
  } catch {
    return true;
  }
}

export function resolvePushUiState(params: {
  loading: boolean;
  configured: boolean | null;
  supported: boolean;
  isSecure: boolean;
  isSubscribed: boolean;
  permission: NotificationPermission;
  isEmbedded: boolean;
}): PushUiState {
  if (params.loading) return 'loading';
  if (!params.configured) return 'unconfigured';
  if (!params.supported || !params.isSecure) return 'unsupported';
  if (params.isSubscribed) return 'subscribed';
  if (params.isEmbedded && params.permission !== 'granted') return 'embedded';
  if (params.permission === 'denied') return 'denied';
  return 'ready';
}

export function shouldAutoOpenPushModal(params: {
  isAdmin: boolean;
  loading: boolean;
  configured: boolean | null;
  supported: boolean;
  isSecure: boolean;
  isSubscribed: boolean;
  permission: NotificationPermission;
  isEmbedded: boolean;
  dismissed: boolean;
}): boolean {
  if (
    !params.isAdmin ||
    params.loading ||
    !params.configured ||
    !params.supported ||
    !params.isSecure ||
    params.isSubscribed ||
    params.dismissed
  ) {
    return false;
  }
  return params.permission === 'default' || params.isEmbedded;
}

