'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bot,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  GitBranch,
  History,
  Inbox,
  Layers,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { Project } from '../types/app';
import { getTodayJalali, toPersianDigits } from '../utils/jalali';
import type {
  ProjectWorkflowContext,
  TemplateActivityDefinition,
  WorkflowActivity,
  WorkflowActivityStatus,
} from '../utils/executiveAssistant';
import {
  ASSISTANT_SYNC_EVENT,
  OPEN_ASSISTANT_CHAT_EVENT,
  emitAssistantSync,
} from './BuildProcessAssistantView';
import {
  getResolutionLabelFa,
  isMessageAwaitingResponse,
  normalizeResolutionStatus,
  type InboxResolutionSource,
  type InboxResolutionStatus,
} from '../utils/assistantInboxResolution';

type AssistantTab = 'inbox' | 'chat' | 'workflow' | 'library';

interface InboxMessage {
  id: number;
  projectId: number | null;
  projectName: string;
  kind:
    | 'daily_brief'
    | 'reminder'
    | 'stale_status'
    | 'activity_added'
    | 'conflict'
    | 'approval_request'
    | 'question'
    | 'template_suggestion'
    | 'lesson_learned'
    | 'chat_reply';
  title: string;
  body: string;
  basisSummary: string;
  dueDateJalali: string;
  activityKey: string;
  approvalStatus: 'none' | 'pending' | 'approved' | 'rejected';
  approvalPayload?: Record<string, unknown> | null;
  resolutionStatus?: InboxResolutionStatus;
  resolutionNote?: string;
  resolvedAt?: string | null;
  resolvedByName?: string;
  resolvedBySource?: InboxResolutionSource;
  isRead: boolean;
  deliveryChannel: 'in_app_badge' | 'web_push' | 'inbox_pending';
  pushSentCount: number;
  createdAt?: string;
}

interface WorkflowAuditEntry {
  id: string;
  action: string;
  actorName: string;
  reason: string;
  activityKey: string;
  sourceReportId: number | null;
  createdAt: string;
  revertedAt: string;
  revertedByName: string;
}

interface ProjectWorkflowData {
  id: number;
  projectId: number;
  sourceTemplateId: number | null;
  sourceTemplateVersion: number;
  sourceTemplateScope: 'base' | 'learned';
  workWeekdays: number[];
  holidayDatesJalali: string[];
  context: ProjectWorkflowContext;
  activities: WorkflowActivity[];
  auditLog: WorkflowAuditEntry[];
  lastReviewedDateJalali: string;
  lastReviewSummary: string;
}

interface WorkflowTemplateData {
  id: number;
  scope: 'base' | 'learned';
  key: string;
  version: number;
  title: string;
  description: string;
  activities: TemplateActivityDefinition[];
  sanitizedLessons: string[];
  createdByName: string;
}

interface ToolCatalogItem {
  name: string;
  label: string;
  domain: 'executive_assistant' | 'property_decision';
  description: string;
  outputSummary: string;
  dataAccess: string;
  mode: 'read' | 'write';
  allowedActors: Array<'builder_admin' | 'team_user'>;
  approvalRequired: boolean;
  riskLevel: 'low' | 'medium' | 'high';
  reusedFrom: string;
}

interface ChatMessageItem {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  toolsUsed?: Array<{ name: string; label: string; mode: 'read' | 'write' }>;
  createdAt?: string;
}

const STATUS_LABEL: Record<WorkflowActivityStatus, string> = {
  pending: 'در انتظار',
  awaiting_approval: 'نیازمند تأیید',
  in_progress: 'در حال اجرا',
  blocked: 'مسدود',
  completed: 'تکمیل‌شده',
  skipped: 'غیرمشمول',
};

const STATUS_STYLE: Record<WorkflowActivityStatus, string> = {
  pending: 'bg-slate-100 text-slate-700 border-slate-200',
  awaiting_approval: 'bg-amber-50 text-amber-800 border-amber-200',
  in_progress: 'bg-sky-50 text-sky-800 border-sky-200',
  blocked: 'bg-red-50 text-red-800 border-red-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  skipped: 'bg-slate-50 text-slate-400 border-slate-200',
};

const KIND_LABEL: Record<InboxMessage['kind'], string> = {
  daily_brief: 'گزارش روزانه',
  reminder: 'یادآوری',
  stale_status: 'گزارش قدیمی',
  activity_added: 'فعالیت جدید',
  conflict: 'تعارض زمانی',
  approval_request: 'درخواست تأیید',
  question: 'نیاز به پاسخ',
  template_suggestion: 'پیشنهاد الگو',
  lesson_learned: 'درس آموخته',
  chat_reply: 'پاسخ دستیار',
};

const CONFIDENCE_LABEL: Record<string, string> = {
  high: 'مطمئن',
  medium: 'متوسط',
  low: 'اولیه / نامطمئن',
  unknown: 'نامشخص',
};

const DELIVERY_LABEL: Record<InboxMessage['deliveryChannel'], string> = {
  in_app_badge: 'نشانگر داخل برنامه',
  web_push: 'اعلان Push',
  inbox_pending: 'در صندوق پیام',
};

const STARTER_PROMPTS = [
  'وضعیت فعلی شروع تا گودبرداری پروژه چیست؟',
  'آیا خرید مصالح ثبت‌شده تحویل به کارگاه را ثابت می‌کند؟',
  'چه کارهایی الان منتظر تأیید یا پاسخ من هستند؟',
];

function getOrCreateDeviceTabId(): string {
  if (typeof window === 'undefined') return 'ssr';
  const key = 'sazandeguide_presence_tab_id';
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(key, generated);
    return generated;
  } catch {
    return `tab_${Date.now()}`;
  }
}

export function ExecutiveAssistantWidget({
  activeProjectId,
  projects,
  onOpenBuildProcessPage,
}: {
  activeProjectId: number | null;
  projects: Project[];
  onOpenBuildProcessPage?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<AssistantTab>('inbox');
  const [selectedProjectId, setSelectedProjectId] = useState<
    number | 'general' | null
  >(activeProjectId);
  const [highlightedMessageId, setHighlightedMessageId] = useState<number | null>(
    null
  );

  const [unreadCount, setUnreadCount] = useState(0);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [workflow, setWorkflow] = useState<ProjectWorkflowData | null>(null);
  const [baseTemplates, setBaseTemplates] = useState<WorkflowTemplateData[]>([]);
  const [learnedTemplates, setLearnedTemplates] = useState<WorkflowTemplateData[]>(
    []
  );
  const [toolLibrary, setToolLibrary] = useState<ToolCatalogItem[]>([]);
  const [statusLoading, setStatusLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Starter 3-question workflow setup
  const [initDemolition, setInitDemolition] = useState<'yes' | 'no' | 'unknown'>(
    'unknown'
  );
  const [initStartDate, setInitStartDate] = useState(() => getTodayJalali());
  const [initReliable, setInitReliable] = useState<'yes' | 'no' | 'unknown'>(
    'unknown'
  );
  const [initReserveDate, setInitReserveDate] = useState('');
  const [initContractor, setInitContractor] = useState('');
  const [initTemplateId, setInitTemplateId] = useState<string>('');
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  // Activity forecast edit state
  const [editingForecastKey, setEditingForecastKey] = useState<string | null>(null);
  const [editingForecastDate, setEditingForecastDate] = useState('');
  const [lessonNote, setLessonNote] = useState('');
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [approvalNotes, setApprovalNotes] = useState<Record<number, string>>({});
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [pendingShiftConfirm, setPendingShiftConfirm] = useState<{
    activityKey: string;
    forecastDate: string;
    shifts: Array<{ activityKey: string; title: string; oldDateJalali: string; newDateJalali: string }>;
  } | null>(null);

  // Sync selected project when active project changes (only if not manually locked by deep link or general thread)
  useEffect(() => {
    if (
      activeProjectId &&
      !highlightedMessageId &&
      selectedProjectId !== 'general'
    ) {
      setSelectedProjectId(activeProjectId);
    }
  }, [activeProjectId, highlightedMessageId, selectedProjectId]);

  const isGeneralThread = selectedProjectId === 'general';

  const effectiveProjectId = useMemo<number | null>(
    () =>
      selectedProjectId === 'general'
        ? null
        : (selectedProjectId ?? activeProjectId ?? projects[0]?.id ?? null),
    [selectedProjectId, activeProjectId, projects]
  );

  const chatThreadKey = isGeneralThread ? 'general' : effectiveProjectId;

  const fetchStatus = useCallback(
    async (projectIdOverride?: number | null) => {
      const targetProj =
        projectIdOverride !== undefined ? projectIdOverride : effectiveProjectId;
      setStatusLoading(true);
      try {
        const qs = targetProj ? `?projectId=${targetProj}` : '';
        const res = await fetch(`/api/assistant/status${qs}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        setUnreadCount(Number(data.unreadCount ?? 0));
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setWorkflow(data.workflow ?? null);
        setBaseTemplates(
          Array.isArray(data.baseTemplates) ? data.baseTemplates : []
        );
        setLearnedTemplates(
          Array.isArray(data.learnedTemplates) ? data.learnedTemplates : []
        );
        setToolLibrary(Array.isArray(data.toolLibrary) ? data.toolLibrary : []);
      } catch {
        // Keep silent during background polling
      } finally {
        setStatusLoading(false);
      }
    },
    [effectiveProjectId]
  );

  const fetchChat = useCallback(async (threadKey: number | 'general' | null) => {
    if (!threadKey) {
      setChatMessages([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/assistant/chat?projectId=${encodeURIComponent(String(threadKey))}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();
      setChatMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch {}
  }, []);

  // Initial load + light cross-device unread sync (NEVER auto-opens the widget)
  useEffect(() => {
    void fetchStatus();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchStatus();
      }
    }, 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchStatus();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    const onExternalSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: number | null }>).detail;
      if (!detail?.projectId || detail.projectId === effectiveProjectId) {
        void fetchStatus(detail?.projectId ?? effectiveProjectId);
      }
    };
    const onOpenChat = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          projectId?: number | 'general' | null;
          tab?: AssistantTab;
        }>
      ).detail;
      if (detail?.projectId === 'general') {
        setSelectedProjectId('general');
      } else if (typeof detail?.projectId === 'number') {
        setSelectedProjectId(detail.projectId);
      }
      setTab(detail?.tab ?? 'chat');
      setOpen(true);
      void fetchStatus(
        typeof detail?.projectId === 'number'
          ? detail.projectId
          : effectiveProjectId
      );
    };
    window.addEventListener(ASSISTANT_SYNC_EVENT, onExternalSync);
    window.addEventListener(OPEN_ASSISTANT_CHAT_EVENT, onOpenChat);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(ASSISTANT_SYNC_EVENT, onExternalSync);
      window.removeEventListener(OPEN_ASSISTANT_CHAT_EVENT, onOpenChat);
    };
  }, [fetchStatus, effectiveProjectId]);

  // Load chat when chat tab is opened or project/general thread changes
  useEffect(() => {
    if (open && tab === 'chat') {
      void fetchChat(chatThreadKey);
    }
  }, [open, tab, chatThreadKey, fetchChat]);

  // Scroll only the chat container when messages update
  useEffect(() => {
    if (!open || tab !== 'chat') return;
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [chatMessages, open, tab]);

  // Track active chat state for instant presence heartbeat updates
  const isChatViewOpenRef = useRef(false);
  isChatViewOpenRef.current = open && tab === 'chat';

  // Visibility & chat-open presence heartbeat (suppresses Web Push ONLY when user is actively on chat)
  useEffect(() => {
    const tabId = getOrCreateDeviceTabId();

    const sendHeartbeat = (isVisible: boolean, useBeacon = false) => {
      const isChatOpen = isVisible && isChatViewOpenRef.current;
      const payload = JSON.stringify({
        deviceTabId: tabId,
        isVisible,
        isChatOpen,
        path: window.location.pathname,
      });
      if (useBeacon && typeof navigator.sendBeacon === 'function') {
        try {
          const blob = new Blob([payload], { type: 'application/json' });
          navigator.sendBeacon('/api/assistant/heartbeat', blob);
          return;
        } catch {}
      }
      void fetch('/api/assistant/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: !isVisible,
      }).catch(() => {});
    };

    const syncVisibility = () => {
      sendHeartbeat(document.visibilityState === 'visible');
    };

    syncVisibility();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat(true);
      }
    }, 20_000);

    const onHide = () => sendHeartbeat(false, true);
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('pagehide', onHide);
      sendHeartbeat(false, true);
    };
  }, [open, tab]);

  // Deep-link handling: ?assistant=1&tab=chat|inbox&messageId=...&projectId=... or SW OPEN_ASSISTANT
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const openFromParams = (
      msgId: number | null,
      projId: number | 'general' | null,
      nextTab: AssistantTab
    ) => {
      if (projId === 'general') {
        setSelectedProjectId('general');
      } else if (typeof projId === 'number') {
        setSelectedProjectId(projId);
      }
      if (msgId) setHighlightedMessageId(msgId);
      setTab(nextTab);
      setOpen(true);
      void fetchStatus(typeof projId === 'number' ? projId : effectiveProjectId);
      if (nextTab === 'chat') {
        void fetchChat(projId ?? chatThreadKey);
      }
    };

    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('assistant') === '1') {
        const msgIdRaw = params.get('messageId');
        const projIdRaw = params.get('projectId');
        const tabRaw = params.get('tab');
        const msgId = msgIdRaw ? Number(msgIdRaw) || null : null;
        const projId: number | 'general' | null =
          projIdRaw === 'general'
            ? 'general'
            : projIdRaw
              ? Number(projIdRaw) || null
              : null;
        const nextTab: AssistantTab =
          tabRaw === 'chat' || tabRaw === 'workflow' || tabRaw === 'library'
            ? tabRaw
            : 'inbox';
        openFromParams(msgId, projId, nextTab);
        params.delete('assistant');
        params.delete('messageId');
        params.delete('projectId');
        params.delete('tab');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {}

    if (!('serviceWorker' in navigator)) return;
    const handleSw = (event: MessageEvent) => {
      const data = event.data;
      if (data && typeof data === 'object' && data.type === 'OPEN_ASSISTANT') {
        const msgId = typeof data.messageId === 'number' ? data.messageId : null;
        const projId: number | 'general' | null =
          data.projectId === 'general'
            ? 'general'
            : typeof data.projectId === 'number'
              ? data.projectId
              : null;
        const nextTab: AssistantTab =
          data.tab === 'chat' || data.tab === 'workflow' || data.tab === 'library'
            ? data.tab
            : 'inbox';
        openFromParams(msgId, projId, nextTab);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSw);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSw);
    };
  }, [effectiveProjectId, chatThreadKey, fetchStatus, fetchChat]);

  const flash = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  };

  const handleMarkRead = async (messageId?: number, markAll = false) => {
    try {
      const res = await fetch('/api/assistant/inbox/read', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(markAll ? { markAll: true } : { messageId }),
      });
      if (!res.ok) return;
      const data = await res.json();
      setUnreadCount(Number(data.unreadCount ?? 0));
      setMessages((prev) =>
        prev.map((m) =>
          markAll || m.id === messageId ? { ...m, isRead: true } : m
        )
      );
    } catch {}
  };

  const handleApprovalDecision = async (
    msg: InboxMessage,
    decision: 'approved' | 'rejected'
  ) => {
    setActionBusy(`approve_${msg.id}`);
    try {
      const res = await fetch('/api/assistant/inbox/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageId: msg.id,
          decision,
          evidenceNote: approvalNotes[msg.id] ?? '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'ثبت تصمیم ناموفق بود.');
        return;
      }
      const isCheckClear =
        (msg.approvalPayload as Record<string, unknown> | null | undefined)
          ?.actionType === 'treasury_check_clear';
      flash(
        'ok',
        isCheckClear
          ? decision === 'approved'
            ? 'چک تأیید و پاس شد؛ موجودی کل خزانه به‌روزرسانی گردید.'
            : 'درخواست رد شد و تغییری در موجودی اعمال نگردید.'
          : decision === 'approved'
            ? 'تأیید صریح ثبت شد.'
            : 'درخواست رد و فعالیت در وضعیت مسدود قرار گرفت.'
      );
      await fetchStatus();
      emitAssistantSync(msg.projectId ?? effectiveProjectId);
      if (isCheckClear) {
        window.dispatchEvent(new CustomEvent('treasury:sync'));
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleInlineInboxAction = async (
    msg: InboxMessage,
    action: 'reply' | 'cancel'
  ) => {
    const draft = (replyDrafts[msg.id] ?? '').trim();
    if (action === 'reply' && !draft) {
      flash('err', 'لطفاً متن پاسخ را وارد کنید.');
      return;
    }
    setActionBusy(`reply_${msg.id}`);
    try {
      const res = await fetch('/api/assistant/inbox/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageId: msg.id,
          action,
          answer: draft,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'ثبت پاسخ انجام نشد.');
        return;
      }
      setReplyDrafts((prev) => {
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
      setUnreadCount(Number(data.unreadCount ?? 0));
      if (data.message) {
        setMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, ...data.message } : m))
        );
      }
      const resolvedId =
        typeof data.resolvedProjectId === 'number'
          ? data.resolvedProjectId
          : msg.projectId ?? effectiveProjectId;
      if (action === 'cancel') {
        flash('ok', 'پیام لغو و بسته شد.');
      } else if (data.progressUpdated) {
        flash('ok', data.assistantNote || 'پاسخ ثبت شد و نقشه ساخت به‌روزرسانی گردید.');
      } else {
        flash('ok', 'پاسخ شما ثبت و پیام بسته شد.');
      }
      await fetchStatus(resolvedId);
      if (action === 'reply') {
        void fetchChat(chatThreadKey);
      }
      if (data.progressUpdated) {
        emitAssistantSync(resolvedId);
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleInitWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveProjectId) {
      flash('err', 'ابتدا یک پروژه انتخاب کنید.');
      return;
    }
    setActionBusy('init_wf');
    try {
      const res = await fetch('/api/assistant/workflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          templateId:
            initTemplateId && initTemplateId !== 'plain_empty'
              ? Number(initTemplateId)
              : null,
          templateKey:
            initTemplateId === 'plain_empty'
              ? 'plain_empty'
              : 'base_full_residential_0_to_100',
          demolitionRequired:
            initDemolition === 'unknown' ? null : initDemolition === 'yes',
          plannedStartDateJalali: initStartDate.trim(),
          durationEstimateReliable:
            initReliable === 'unknown' ? null : initReliable === 'yes',
          excavationContractorReservedDateJalali: initReserveDate.trim(),
          excavationContractorName: initContractor.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'ساخت روند اولیه انجام نشد.');
        return;
      }
      setWorkflow(data.workflow ?? null);
      flash('ok', 'روند اولیه پروژه با موفقیت ایجاد شد.');
      await fetchStatus();
      emitAssistantSync(effectiveProjectId);
    } finally {
      setActionBusy(null);
    }
  };

  const handleRunDailyReview = async () => {
    if (!effectiveProjectId) return;
    setActionBusy('run_review');
    try {
      const res = await fetch('/api/assistant/review/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: effectiveProjectId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'اجرای بررسی روزانه ناموفق بود.');
        return;
      }
      const createdCount = data.result?.messagesCreated ?? 0;
      flash(
        'ok',
        createdCount > 0
          ? `بررسی انجام شد و ${toPersianDigits(createdCount)} پیام جدید در صندوق ثبت شد.`
          : 'بررسی انجام شد؛ تغییر جدیدی برای ارسال هشدار وجود نداشت.'
      );
      await fetchStatus();
      emitAssistantSync(effectiveProjectId);
    } finally {
      setActionBusy(null);
    }
  };

  const handleRevertActivity = async (activityKey: string, projId?: number) => {
    const targetProj = projId ?? effectiveProjectId;
    if (!targetProj) return;
    setActionBusy(`revert_${activityKey}`);
    try {
      const res = await fetch('/api/assistant/workflow', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: targetProj,
          action: 'revert_activity',
          activityKey,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'بازگردانی فعالیت ممکن نشد.');
        return;
      }
      if (data.requiresConfirmation) {
        flash(
          'ok',
          'این تغییر باعث جابه‌جایی موعد یادآوری‌ها می‌شود؛ لطفاً از صفحه «نقشه فرایند ساخت» تأیید کنید.'
        );
        return;
      }
      flash('ok', 'فعالیت بازگردانی شد و در تاریخچه تغییرات ثبت گردید.');
      await fetchStatus();
      emitAssistantSync(targetProj);
    } finally {
      setActionBusy(null);
    }
  };

  const handleSaveForecast = async (activityKey: string) => {
    if (!effectiveProjectId || !editingForecastDate.trim()) return;
    setActionBusy(`forecast_${activityKey}`);
    try {
      const res = await fetch('/api/assistant/workflow', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          action: 'update_activity',
          activityKey,
          forecastEndDateJalali: editingForecastDate.trim(),
          reason: 'به‌روزرسانی تاریخ پیش‌بینی پایان توسط مدیر',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'به‌روزرسانی تاریخ پیش‌بینی ناموفق بود.');
        return;
      }
      if (data.requiresConfirmation) {
        setPendingShiftConfirm({
          activityKey,
          forecastDate: editingForecastDate.trim(),
          shifts: Array.isArray(data.shiftedReminders)
            ? data.shiftedReminders
            : [],
        });
        return;
      }
      setEditingForecastKey(null);
      setEditingForecastDate('');
      setPendingShiftConfirm(null);
      const supCount = Array.isArray(data.supersededReminders)
        ? data.supersededReminders.length
        : 0;
      const conflictCount = Array.isArray(data.conflicts)
        ? data.conflicts.length
        : 0;
      flash(
        'ok',
        `زمان‌بندی دوباره محاسبه شد (${toPersianDigits(supCount)} یادآوری به‌روزرسانی، ${toPersianDigits(conflictCount)} تعارض رزرو).`
      );
      await fetchStatus();
      emitAssistantSync(effectiveProjectId);
    } finally {
      setActionBusy(null);
    }
  };

  const handleConfirmPendingShift = async () => {
    if (!effectiveProjectId || !pendingShiftConfirm) return;
    setActionBusy('confirm_shift');
    try {
      const res = await fetch('/api/assistant/workflow', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          action: 'update_activity',
          activityKey: pendingShiftConfirm.activityKey,
          forecastEndDateJalali: pendingShiftConfirm.forecastDate,
          confirmReminderShifts: true,
          reason: 'به‌روزرسانی و تأیید تاریخ پیش‌بینی پایان از پنجره دستیار',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'ثبت تغییر ناموفق بود.');
        return;
      }
      setPendingShiftConfirm(null);
      setEditingForecastKey(null);
      setEditingForecastDate('');
      flash('ok', 'تاریخ جدید و جابه‌جایی یادآوری‌ها با تأیید شما اعمال و همگام شد.');
      await fetchStatus();
      emitAssistantSync(effectiveProjectId);
    } finally {
      setActionBusy(null);
    }
  };

  const handleSaveLearnedTemplate = async () => {
    if (!effectiveProjectId) return;
    setActionBusy('save_template');
    try {
      const res = await fetch('/api/assistant/workflow', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          action: 'save_learned_template',
          lessonNote: lessonNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'ذخیره الگوی آموخته‌شده ناموفق بود.');
        return;
      }
      setLessonNote('');
      flash(
        'ok',
        `الگوی آموخته‌شده نسخه ${toPersianDigits(data.learnedTemplate?.version ?? 1)} بدون اطلاعات اختصاصی پروژه ذخیره شد.`
      );
      await fetchStatus();
    } finally {
      setActionBusy(null);
    }
  };

  const handleSendChat = async (textOverride?: string) => {
    const content = (textOverride ?? chatInput).trim();
    if (!content || !chatThreadKey || chatLoading) return;
    setChatInput('');
    setChatLoading(true);
    const tempId = -Date.now();
    setChatMessages((prev) => [
      ...prev,
      { id: tempId, role: 'user', content },
    ]);
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: chatThreadKey,
          message: content,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChatMessages((prev) =>
          prev.filter((m) => m.id !== tempId).concat({
            id: -Date.now() - 1,
            role: 'assistant',
            content: data.error || 'ارسال پیام انجام نشد.',
          })
        );
        return;
      }
      setChatMessages((prev) =>
        prev
          .filter((m) => m.id !== tempId)
          .concat(data.userMessage, data.assistantMessage)
      );
      const resolvedId =
        typeof data.resolvedProjectId === 'number'
          ? data.resolvedProjectId
          : effectiveProjectId;
      void fetchStatus(resolvedId);
      if (typeof data.closedInboxCount === 'number' && data.closedInboxCount > 0) {
        flash(
          'ok',
          `${toPersianDigits(data.closedInboxCount)} پیام مرتبط در صندوق به‌صورت خودکار بسته شد.`
        );
      }
      if (
        data.progressUpdated ||
        (Array.isArray(data.assistantMessage?.toolsUsed) &&
          data.assistantMessage.toolsUsed.some(
            (t: { mode?: string }) => t.mode === 'write'
          ))
      ) {
        emitAssistantSync(resolvedId);
      }
    } finally {
      setChatLoading(false);
    }
  };

  const visibleActivities = useMemo(
    () => (workflow?.activities ?? []).filter((a) => !a.reverted),
    [workflow]
  );

  const selectedProjectName = isGeneralThread
    ? 'عمومی / گزارش‌های بدون پروژه'
    : (projects.find((p) => p.id === effectiveProjectId)?.name ??
      'پروژه انتخاب‌نشده');

  return (
    <div dir="rtl" className="fixed bottom-4 left-4 z-40 flex flex-col items-start gap-2">
      {open && (
        <div
          role="dialog"
          aria-label="دستیار مدیر اجرایی"
          className="flex h-[min(640px,calc(100dvh-5.5rem))] w-[min(430px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 bg-slate-900 px-3.5 py-2.5 text-white">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-600">
                <Bot className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-extrabold">
                  دستیار مدیر اجرایی
                </div>
                <div className="truncate text-[11px] text-slate-300">
                  {selectedProjectName}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void fetchStatus()}
                title="به‌روزرسانی"
                aria-label="به‌روزرسانی وضعیت دستیار"
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${statusLoading ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="بستن"
                aria-label="بستن پنجره دستیار"
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Project selector bar */}
          <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5">
            <label
              htmlFor="assistant-project-select"
              className="shrink-0 text-[11px] font-semibold text-slate-600"
            >
              پروژه:
            </label>
            <select
              id="assistant-project-select"
              value={isGeneralThread ? 'general' : (effectiveProjectId ?? 'general')}
              onChange={(e) => {
                const raw = e.target.value;
                setHighlightedMessageId(null);
                if (raw === 'general') {
                  setSelectedProjectId('general');
                } else {
                  setSelectedProjectId(raw ? Number(raw) : null);
                }
              }}
              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 focus:border-sky-700 focus:outline-none"
            >
              <option value="general">عمومی / گزارش‌های بدون پروژه</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!effectiveProjectId || actionBusy === 'run_review'}
              onClick={handleRunDailyReview}
              className="shrink-0 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
            >
              {actionBusy === 'run_review' ? 'در حال بررسی...' : 'بررسی روزانه'}
            </button>
          </div>

          {/* Tabs */}
          <div className="grid shrink-0 grid-cols-4 border-b border-slate-200 bg-white text-[11px] font-bold">
            {(
              [
                { id: 'inbox', label: 'صندوق پیام', icon: Inbox, badge: unreadCount },
                { id: 'chat', label: 'گفت‌وگو', icon: MessageSquare, badge: 0 },
                { id: 'workflow', label: 'روند پروژه', icon: GitBranch, badge: 0 },
                { id: 'library', label: 'الگو و ابزار', icon: Layers, badge: 0 },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center justify-center gap-1 border-b-2 px-1 py-2 transition-colors ${
                    active
                      ? 'border-sky-700 bg-sky-50/50 text-sky-900'
                      : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                  {item.badge > 0 && (
                    <span className="inline-flex min-w-4 items-center justify-center rounded bg-red-600 px-1 text-[10px] font-bold text-white tabular-nums">
                      {toPersianDigits(item.badge)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {notice && (
            <div
              className={`flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] font-medium ${
                notice.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="بستن پیام"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {pendingShiftConfirm && (
            <div className="shrink-0 space-y-1.5 border-b border-amber-200 bg-amber-50 px-3 py-2 text-[11px]">
              <div className="font-bold text-amber-950">
                تأیید جابه‌جایی {toPersianDigits(pendingShiftConfirm.shifts.length)} یادآوری:
              </div>
              <div className="max-h-20 space-y-0.5 overflow-y-auto text-[10px] text-amber-900 tabular-nums">
                {pendingShiftConfirm.shifts.map((s) => (
                  <div key={s.activityKey}>
                    {s.title}: {s.oldDateJalali} ← {s.newDateJalali}
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={actionBusy === 'confirm_shift'}
                  onClick={() => void handleConfirmPendingShift()}
                  className="flex-1 rounded-md bg-slate-900 py-1 text-[10px] font-bold text-white hover:bg-slate-800"
                >
                  تأیید جابه‌جایی
                </button>
                <button
                  type="button"
                  onClick={() => setPendingShiftConfirm(null)}
                  className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[10px] font-semibold text-amber-900"
                >
                  لغو
                </button>
              </div>
            </div>
          )}

          {/* Body */}
          <div className="min-h-0 flex-1 overflow-hidden">
            {/* TAB: INBOX */}
            {tab === 'inbox' && (
              <div className="h-full overflow-y-auto overscroll-contain p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    {unreadCount > 0
                      ? `${toPersianDigits(unreadCount)} پیام خوانده‌نشده (همگام در همه دستگاه‌ها)`
                      : 'همه پیام‌ها خوانده شده‌اند'}
                  </span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(undefined, true)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <CheckCheck className="h-3 w-3" />
                      خواندن همه
                    </button>
                  )}
                </div>

                {messages.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center">
                    <Bell className="mx-auto h-7 w-7 text-slate-400" />
                    <p className="mt-2 text-xs font-bold text-slate-700">
                      هنوز پیام یا یادآوری فعالی ثبت نشده است
                    </p>
                    <p className="mt-1 text-[11px] leading-5 text-slate-500">
                      از تب «روند پروژه» روند اولیه را بسازید یا دکمه «بررسی روزانه» را بزنید.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isHighlighted = highlightedMessageId === msg.id;
                    const isApproval =
                      msg.kind === 'approval_request' &&
                      msg.approvalStatus === 'pending';
                    const resolutionStatus = normalizeResolutionStatus(
                      msg.resolutionStatus
                    );
                    const isClosed = resolutionStatus !== 'open';
                    const awaitsInlineReply = isMessageAwaitingResponse(msg);
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl border p-2.5 text-xs transition-colors ${
                          isHighlighted
                            ? 'border-sky-500 bg-sky-50/70'
                            : isClosed
                              ? 'border-slate-200 bg-slate-50/70 opacity-90'
                              : !msg.isRead
                                ? 'border-amber-200 bg-amber-50/40'
                                : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                {KIND_LABEL[msg.kind] ?? msg.kind}
                              </span>
                              <span className="text-[10px] font-semibold text-slate-500">
                                {DELIVERY_LABEL[msg.deliveryChannel]}
                              </span>
                              {!msg.isRead && (
                                <span className="h-2 w-2 rounded-full bg-red-600" />
                              )}
                            </div>
                            <div className="mt-1 font-bold text-slate-900">
                              {msg.title}
                            </div>
                          </div>
                          {!msg.isRead && (
                            <button
                              type="button"
                              onClick={() => void handleMarkRead(msg.id)}
                              className="shrink-0 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              خوانده شد
                            </button>
                          )}
                        </div>

                        <p className="mt-1 whitespace-pre-line text-[11px] leading-5 text-slate-700">
                          {msg.body}
                        </p>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
                          {msg.projectName && <span>پروژه: {msg.projectName}</span>}
                          {msg.dueDateJalali && (
                            <span className="tabular-nums">
                              سررسید: {msg.dueDateJalali}
                            </span>
                          )}
                          {msg.basisSummary && <span>مبنا: {msg.basisSummary}</span>}
                        </div>

                        {msg.kind === 'activity_added' &&
                          msg.projectId &&
                          msg.activityKey && (
                            <div className="mt-2">
                              <button
                                type="button"
                                disabled={actionBusy === `revert_${msg.activityKey}`}
                                onClick={() =>
                                  void handleRevertActivity(
                                    msg.activityKey,
                                    msg.projectId ?? undefined
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" />
                                بازگردانی فعالیت افزوده‌شده
                              </button>
                            </div>
                          )}

                        {isApproval && (
                          <div className="mt-2 space-y-1.5 border-t border-amber-200/80 pt-2">
                            <input
                              type="text"
                              value={approvalNotes[msg.id] ?? ''}
                              onChange={(e) =>
                                setApprovalNotes((prev) => ({
                                  ...prev,
                                  [msg.id]: e.target.value,
                                }))
                              }
                              placeholder="یادداشت یا مستند تصمیم (اختیاری)"
                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] focus:border-sky-700 focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={actionBusy === `approve_${msg.id}`}
                                onClick={() =>
                                  void handleApprovalDecision(msg, 'approved')
                                }
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-emerald-700 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                {(
                                  msg.approvalPayload as
                                    | Record<string, unknown>
                                    | null
                                    | undefined
                                )?.actionType === 'treasury_check_clear'
                                  ? 'تأیید و اعمال در موجودی'
                                  : 'تأیید صریح'}
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy === `approve_${msg.id}`}
                                onClick={() =>
                                  void handleApprovalDecision(msg, 'rejected')
                                }
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-red-300 bg-red-50 px-2 py-1.5 text-[11px] font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                {(
                                  msg.approvalPayload as
                                    | Record<string, unknown>
                                    | null
                                    | undefined
                                )?.actionType === 'treasury_check_clear'
                                  ? 'رد (بدون تغییر موجودی)'
                                  : 'رد درخواست'}
                              </button>
                            </div>
                          </div>
                        )}

                        {msg.approvalStatus === 'approved' && (
                          <div className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {(
                              msg.approvalPayload as
                                | Record<string, unknown>
                                | null
                                | undefined
                            )?.actionType === 'treasury_check_clear'
                              ? 'تأیید‌شده و اعمال در موجودی خزانه'
                              : 'تأیید‌شده توسط مدیر'}
                          </div>
                        )}
                        {msg.approvalStatus === 'rejected' && (
                          <div className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-red-800">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {(
                              msg.approvalPayload as
                                | Record<string, unknown>
                                | null
                                | undefined
                            )?.actionType === 'treasury_check_clear'
                              ? 'رد‌شده (بدون تغییر در موجودی)'
                              : 'رد‌شده توسط مدیر'}
                          </div>
                        )}

                        {awaitsInlineReply && (
                          <div className="mt-2 space-y-1.5 border-t border-slate-200/80 pt-2">
                            <textarea
                              rows={2}
                              value={replyDrafts[msg.id] ?? ''}
                              onChange={(e) =>
                                setReplyDrafts((prev) => ({
                                  ...prev,
                                  [msg.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  void handleInlineInboxAction(msg, 'reply');
                                }
                              }}
                              placeholder="پاسخ یا اطلاعات درخواستی را اینجا بنویسید..."
                              className="w-full resize-none rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] leading-5 text-slate-900 placeholder:text-slate-400 focus:border-sky-700 focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={
                                  actionBusy === `reply_${msg.id}` ||
                                  !(replyDrafts[msg.id] ?? '').trim()
                                }
                                onClick={() =>
                                  void handleInlineInboxAction(msg, 'reply')
                                }
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                              >
                                <Send className="h-3 w-3" />
                                ثبت پاسخ
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy === `reply_${msg.id}`}
                                onClick={() =>
                                  void handleInlineInboxAction(msg, 'cancel')
                                }
                                className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-red-50 hover:border-red-200 hover:text-red-700 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                انصراف / رد
                              </button>
                            </div>
                          </div>
                        )}

                        {isClosed && (
                          <div className="mt-2 flex flex-wrap items-start gap-1.5 border-t border-slate-200/70 pt-1.5 text-[10px]">
                            <span
                              className={`inline-flex items-center gap-1 font-bold ${
                                resolutionStatus === 'dismissed'
                                  ? 'text-slate-600'
                                  : resolutionStatus === 'answered'
                                    ? 'text-emerald-800'
                                    : 'text-sky-800'
                              }`}
                            >
                              {resolutionStatus === 'dismissed' ? (
                                <X className="h-3 w-3" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                              {getResolutionLabelFa(resolutionStatus)}
                            </span>
                            {msg.resolutionNote && (
                              <span className="text-slate-600 break-words">
                                — {msg.resolutionNote}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB: CHAT */}
            {tab === 'chat' && (
              <div className="flex h-full flex-col">
                <div
                  ref={chatScrollRef}
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-2.5 bg-slate-50/70"
                >
                  {chatMessages.length === 0 ? (
                    <div className="space-y-2.5 py-2">
                      <div className="rounded-xl border border-slate-200 bg-white p-3 text-[11px] leading-5 text-slate-600">
                        دستیار فقط از داده‌ها و ابزارهای ثبت‌شده استفاده می‌کند،
                        متن گزارش‌ها را صرفاً داده می‌داند و برای تغییرات حساس
                        درخواست تأیید صریح ثبت می‌کند.
                      </div>
                      <div className="space-y-1.5">
                        {STARTER_PROMPTS.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => void handleSendChat(prompt)}
                            className="block w-full rounded-lg border border-sky-200 bg-white px-3 py-2 text-right text-[11px] font-semibold text-sky-900 hover:bg-sky-50"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    chatMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex ${
                          m.role === 'user' ? 'justify-start' : 'justify-end'
                        }`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-3 py-2 text-[11px] leading-5 shadow-xs ${
                            m.role === 'user'
                              ? 'rounded-br-sm bg-slate-900 text-white'
                              : 'rounded-bl-sm border border-slate-200 bg-white text-slate-800'
                          }`}
                        >
                          <div className="whitespace-pre-line">{m.content}</div>
                          {m.role === 'assistant' &&
                            m.toolsUsed &&
                            m.toolsUsed.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1 border-t border-slate-100 pt-1.5">
                                {m.toolsUsed.map((t, idx) => (
                                  <span
                                    key={`${t.name}_${idx}`}
                                    className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600"
                                  >
                                    {t.label}
                                  </span>
                                ))}
                              </div>
                            )}
                        </div>
                      </div>
                    ))
                  )}
                  {chatLoading && (
                    <div className="flex justify-end">
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-500">
                        در حال بررسی با ابزارهای پروژه...
                      </div>
                    </div>
                  )}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendChat();
                  }}
                  className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white p-2.5"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="سؤال یا دستور اجرایی خود را بنویسید..."
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:border-sky-700 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={chatLoading || !chatInput.trim() || !chatThreadKey}
                    aria-label="ارسال پیام"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            )}

            {/* TAB: WORKFLOW */}
            {tab === 'workflow' && (
              <div className="h-full overflow-y-auto overscroll-contain p-3 space-y-3">
                {!workflow ? (
                  <form
                    onSubmit={handleInitWorkflow}
                    className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        راه‌اندازی روند اولیه (شروع تا هماهنگی گودبرداری)
                      </div>
                      <p className="mt-0.5 text-[11px] leading-5 text-slate-600">
                        فقط همین چند سؤال کلیدی لازم است؛ بقیه اطلاعات را از خود سایت می‌خوانیم و مدت/هزینه نامشخص را با حدس پر نمی‌کنیم.
                      </p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        انتخاب الگو
                      </label>
                      <select
                        value={initTemplateId}
                        onChange={(e) => setInitTemplateId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">الگوی کامل ۰ تا ۱۰۰ (پیشنهادی)</option>
                        <option value="plain_empty">نقشه خالی (شروع از صفر)</option>
                        {learnedTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        ۱. آیا پروژه نیاز به تخریب دارد؟
                      </label>
                      <select
                        value={initDemolition}
                        onChange={(e) =>
                          setInitDemolition(
                            e.target.value as 'yes' | 'no' | 'unknown'
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="yes">بله، تخریب لازم است</option>
                        <option value="no">خیر، زمین خالی است</option>
                        <option value="unknown">فعلاً مشخص نیست</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        ۲. تاریخ برنامه‌ای شروع (شمسی)
                      </label>
                      <input
                        type="text"
                        value={initStartDate}
                        onChange={(e) => setInitStartDate(e.target.value)}
                        placeholder="مثلاً ۱۴۰۵/۰۲/۱۰"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        ۳. آیا برآورد مدت فعلی قابل اتکاست؟
                      </label>
                      <select
                        value={initReliable}
                        onChange={(e) =>
                          setInitReliable(
                            e.target.value as 'yes' | 'no' | 'unknown'
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="yes">بله</option>
                        <option value="no">خیر، باید تخمینی و منعطف بماند</option>
                        <option value="unknown">نامشخص</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600">
                          تاریخ رزرو پیمانکار گودبرداری (اختیاری)
                        </label>
                        <input
                          type="text"
                          value={initReserveDate}
                          onChange={(e) => setInitReserveDate(e.target.value)}
                          placeholder="۱۴۰۵/۰۲/۲۵"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600">
                          نام پیمانکار (اختیاری)
                        </label>
                        <input
                          type="text"
                          value={initContractor}
                          onChange={(e) => setInitContractor(e.target.value)}
                          placeholder="در الگو کپی نمی‌شود"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={actionBusy === 'init_wf' || !effectiveProjectId}
                      className="w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {actionBusy === 'init_wf'
                        ? 'در حال ساخت روند...'
                        : 'ساخت روند اولیه پروژه'}
                    </button>
                  </form>
                ) : (
                  <>
                    {onOpenBuildProcessPage && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onOpenBuildProcessPage();
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-700 bg-sky-50 py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        باز کردن نقشه درختی ۰ تا ۱۰۰
                      </button>
                    )}
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          منشأ:{' '}
                          {workflow.sourceTemplateScope === 'learned'
                            ? 'الگوی آموخته‌شده'
                            : 'الگوی پایه'}{' '}
                          (نسخه {toPersianDigits(workflow.sourceTemplateVersion)})
                        </span>
                        <span className="text-[10px] text-slate-500 tabular-nums">
                          آخرین بررسی: {workflow.lastReviewedDateJalali || 'انجام‌نشده'}
                        </span>
                      </div>
                      {workflow.context.excavationContractorReservedDateJalali && (
                        <div className="text-sky-900 tabular-nums">
                          رزرو پیمانکار گودبرداری:{' '}
                          {workflow.context.excavationContractorReservedDateJalali}
                          {workflow.context.excavationContractorName
                            ? ` (${workflow.context.excavationContractorName})`
                            : ''}
                        </div>
                      )}
                      {workflow.lastReviewSummary && (
                        <p className="text-[10px] text-slate-600">
                          {workflow.lastReviewSummary}
                        </p>
                      )}
                    </div>

                    {/* Activities */}
                    <div className="space-y-2">
                      {visibleActivities.map((act) => (
                        <div
                          key={act.key}
                          className="rounded-xl border border-slate-200 bg-white p-2.5 text-[11px] space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900">
                                {act.title}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                {act.origin === 'assistant_added' && (
                                  <span className="rounded bg-sky-50 px-1 py-0.5 font-semibold text-sky-800 border border-sky-200">
                                    افزوده‌شده از گزارش
                                  </span>
                                )}
                                {act.sensitiveGate.required && (
                                  <span
                                    className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 font-semibold ${
                                      act.sensitiveGate.approved
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                        : 'border-amber-200 bg-amber-50 text-amber-800'
                                    }`}
                                  >
                                    <ShieldCheck className="h-2.5 w-2.5" />
                                    {act.sensitiveGate.approved
                                      ? 'تأیید‌شده'
                                      : 'نیازمند تأیید صریح'}
                                  </span>
                                )}
                                {act.isSafetyMandatory && (
                                  <span className="rounded border border-red-200 bg-red-50 px-1 py-0.5 font-semibold text-red-800">
                                    الزام ایمنی
                                  </span>
                                )}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${STATUS_STYLE[act.status]}`}
                            >
                              {STATUS_LABEL[act.status]}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] text-slate-600 tabular-nums">
                            <div>
                              مدت:{' '}
                              {act.estimatedDurationDays
                                ? `${toPersianDigits(act.estimatedDurationDays)} روز کاری`
                                : act.defaultDurationDays
                                  ? `${toPersianDigits(act.defaultDurationDays)} روز (پیش‌فرض)`
                                  : 'نامشخص'}
                            </div>
                            <div>
                              اطمینان: {CONFIDENCE_LABEL[act.durationConfidence] ?? 'نامشخص'}
                            </div>
                            <div>
                              شروع: {act.plannedStartDateJalali || '—'}
                            </div>
                            <div>
                              پیش‌بینی پایان:{' '}
                              {act.forecastEndDateJalali ||
                                act.plannedEndDateJalali ||
                                '—'}
                            </div>
                          </div>

                          {act.dependencies.length > 0 && (
                            <div className="text-[10px] text-slate-500">
                              وابسته به: {act.dependencies.join('، ')}
                            </div>
                          )}

                          {act.reminderRule.enabled &&
                            act.reminderRule.reminderDateJalali && (
                              <div className="flex items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-[10px] text-sky-900 tabular-nums">
                                <Clock className="h-3 w-3 shrink-0" />
                                <span>
                                  {act.reminderRule.label || 'یادآوری'}:{' '}
                                  {act.reminderRule.reminderDateJalali}
                                </span>
                              </div>
                            )}

                          {act.reminderRule.previousReminderDates.length > 0 && (
                            <div className="text-[10px] text-amber-800 tabular-nums">
                              یادآوری‌های پیشین باطل‌شده:{' '}
                              {act.reminderRule.previousReminderDates.join(' → ')}
                            </div>
                          )}

                          {act.addedReason && (
                            <div className="text-[10px] text-slate-500">
                              دلیل: {act.addedReason}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {editingForecastKey === act.key ? (
                              <>
                                <input
                                  type="text"
                                  value={editingForecastDate}
                                  onChange={(e) =>
                                    setEditingForecastDate(e.target.value)
                                  }
                                  placeholder="۱۴۰۵/۰۲/۲۰"
                                  className="w-28 rounded border border-slate-300 px-2 py-1 text-[10px] tabular-nums"
                                />
                                <button
                                  type="button"
                                  disabled={actionBusy === `forecast_${act.key}`}
                                  onClick={() => void handleSaveForecast(act.key)}
                                  className="rounded bg-slate-900 px-2 py-1 text-[10px] font-bold text-white"
                                >
                                  ثبت و محاسبه
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingForecastKey(null)}
                                  className="rounded border border-slate-200 px-2 py-1 text-[10px]"
                                >
                                  لغو
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingForecastKey(act.key);
                                    setEditingForecastDate(
                                      act.forecastEndDateJalali ||
                                        act.plannedEndDateJalali ||
                                        getTodayJalali()
                                    );
                                  }}
                                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  تغییر پیش‌بینی پایان
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy === `revert_${act.key}`}
                                  onClick={() =>
                                    void handleRevertActivity(act.key)
                                  }
                                  className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                                >
                                  <RotateCcw className="h-2.5 w-2.5" />
                                  حذف / بازگردانی
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Save learned template */}
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
                      <div className="font-bold text-slate-800">
                        ذخیره تجربه برای پروژه‌های بعدی (بدون نام و قیمت و تاریخ)
                      </div>
                      <input
                        type="text"
                        value={lessonNote}
                        onChange={(e) => setLessonNote(e.target.value)}
                        placeholder="نکته قابل انتقال (اختیاری)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px]"
                      />
                      <button
                        type="button"
                        disabled={actionBusy === 'save_template'}
                        onClick={handleSaveLearnedTemplate}
                        className="w-full rounded-lg border border-sky-700 bg-white py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-50 disabled:opacity-50"
                      >
                        ذخیره نسخه جدید الگوی آموخته‌شده
                      </button>
                    </div>

                    {/* Audit Log toggle */}
                    <div className="rounded-xl border border-slate-200 bg-white">
                      <button
                        type="button"
                        onClick={() => setShowAuditLog((v) => !v)}
                        className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-bold text-slate-700"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <History className="h-3.5 w-3.5" />
                          تاریخچه تغییرات ({toPersianDigits(workflow.auditLog.length)})
                        </span>
                        <span>{showAuditLog ? 'بستن' : 'نمایش'}</span>
                      </button>
                      {showAuditLog && (
                        <div className="max-h-40 space-y-1.5 overflow-y-auto border-t border-slate-100 p-2.5 text-[10px]">
                          {workflow.auditLog
                            .slice()
                            .reverse()
                            .map((entry) => (
                              <div
                                key={entry.id}
                                className="rounded border border-slate-100 bg-slate-50 p-1.5"
                              >
                                <div className="font-semibold text-slate-800">
                                  {entry.reason}
                                </div>
                                <div className="text-slate-500">
                                  توسط: {entry.actorName}
                                </div>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB: TEMPLATES & CENTRAL AI TOOL LIBRARY */}
            {tab === 'library' && (
              <div className="h-full overflow-y-auto overscroll-contain p-3 space-y-3 text-[11px]">
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-900">
                    الگوی پایه (مجزا از روند پروژه و الگوهای آموخته‌شده)
                  </div>
                  {baseTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-1"
                    >
                      <div className="font-bold text-slate-900">
                        {tpl.title} (نسخه {toPersianDigits(tpl.version)})
                      </div>
                      <p className="text-[10px] leading-4 text-slate-600">
                        {tpl.description}
                      </p>
                      <div className="text-[10px] text-slate-500">
                        تعداد فعالیت: {toPersianDigits(tpl.activities.length)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <div className="font-bold text-slate-900">
                    الگوهای آموخته‌شده (پاک‌سازی‌شده)
                  </div>
                  {learnedTemplates.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3 text-[10px] text-slate-500">
                      هنوز الگوی آموخته‌شده‌ای ذخیره نشده است.
                    </div>
                  ) : (
                    learnedTemplates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="rounded-xl border border-sky-200 bg-sky-50/40 p-2.5 space-y-1"
                      >
                        <div className="font-bold text-sky-950">{tpl.title}</div>
                        <p className="text-[10px] leading-4 text-slate-600">
                          {tpl.description}
                        </p>
                        {tpl.sanitizedLessons.length > 0 && (
                          <ul className="list-disc pr-4 text-[10px] text-slate-700 space-y-0.5">
                            {tpl.sanitizedLessons.map((l, i) => (
                              <li key={i}>{l}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                    <Wrench className="h-3.5 w-3.5 text-slate-600" />
                    کتابخانه مرکزی ابزارهای هوش مصنوعی (
                    {toPersianDigits(toolLibrary.length)})
                  </div>
                  <div className="space-y-1.5">
                    {toolLibrary.map((tool) => (
                      <div
                        key={tool.name}
                        className="rounded-xl border border-slate-200 bg-white p-2 space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold text-slate-900">
                            {tool.label}
                          </div>
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold ${
                              tool.mode === 'read'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-amber-200 bg-amber-50 text-amber-800'
                            }`}
                          >
                            {tool.mode === 'read' ? 'خواندنی' : 'نوشتنی'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-600">
                          {tool.description}
                        </div>
                        <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[9px] text-slate-500">
                          <span>دسترسی: {tool.dataAccess}</span>
                          <span>
                            تأیید مدیر:{' '}
                            {tool.approvalRequired ? 'الزامی' : 'غیرالزامی'}
                          </span>
                          <span>
                            حوزه:{' '}
                            {tool.domain === 'executive_assistant'
                              ? 'دستیار اجرایی'
                              : 'تصمیم فروش/نگهداری'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Launcher Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="باز کردن دستیار مدیر اجرایی"
        className="relative inline-flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-slate-800"
      >
        <Bot className="h-4.5 w-4.5 text-sky-400" />
        <span>دستیار مدیر اجرایی</span>
        {unreadCount > 0 && (
          <span
            aria-label={`${toPersianDigits(unreadCount)} پیام خوانده‌نشده`}
            className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums"
          >
            {toPersianDigits(unreadCount)}
          </span>
        )}
      </button>
    </div>
  );
}
