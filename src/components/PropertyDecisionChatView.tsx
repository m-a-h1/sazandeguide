'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  Check,
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  MessageSquarePlus,
  RefreshCw,
  Scale,
  Send,
  Settings2,
  ShieldAlert,
  Trash2,
  User,
  Warehouse,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { StrategicPortfolioBundle } from '../lib/strategicAdviserTools';
import type {
  AdviserStrategySettings,
  AlternativeOpportunityInput,
  DecisionChatMessage,
  DecisionChatThread,
  DecisionTargetType,
  ProjectCurrency,
} from '../types/app';
import { formatJalaliDisplay, toPersianDigits } from '../utils/jalali';
import { formatCurrencyValue, formatNumberFa } from '../utils/pricing';
import { normalizeDigits } from '../utils/jalali';

interface TargetProjectItem {
  id: number;
  name: string;
  status: string;
  currency: ProjectCurrency;
}

interface TargetAssetItem {
  id: number;
  title: string;
  type: string;
}

interface StrategyFormState {
  currency: ProjectCurrency;
  planningHorizonMonths: string;
  cashSafetyBufferAmount: string;
  maxIdleCashAmount: string;
  annualInflationAssumptionPercent: string;
  hedgingNotes: string;
}

const DEFAULT_FORM: StrategyFormState = {
  currency: 'تومان',
  planningHorizonMonths: '6',
  cashSafetyBufferAmount: '0',
  maxIdleCashAmount: '0',
  annualInflationAssumptionPercent: '40',
  hedgingNotes:
    'اولویت اول تبدیل نقدینگی مازاد: خرید مصالح ضروری مراحل پیش‌رو از انبارداری؛ اولویت دوم: زمین و دارایی‌های واقعی ضدتورم.',
};

const STRATEGY_FIELD_LABELS: Record<string, string> = {
  currency: 'واحد پول',
  planningHorizonMonths: 'افق برنامه‌ریزی (ماه)',
  cashSafetyBufferAmount: 'ذخیره احتیاطی نقدینگی',
  maxIdleCashAmount: 'سقف نگهداری نقد راکد',
  annualInflationAssumptionPercent: 'فرض نرخ تورم سالانه (٪)',
  hedgingNotes: 'یادداشت اولویت تبدیل دارایی',
};

const STARTER_PROMPTS = [
  'آیا نقدینگی فعلی برای هزینه‌ها و پروژه‌های در دست ساخت کافی است؟',
  'با توجه به نیاز نقدی چند ماه آینده و آمار فعلی فروش، الان باید بفروشیم یا صبر کنیم؟',
  'چقدر نقدینگی مازاد داریم و اول کدام مصالح انبارداری را برای جلوگیری از افت ارزش بخریم؟',
  'اگر خریداران یا چک‌های دریافتی ۳۰ تا ۶۰ روز دیرتر برسند، کجا دچار کسری می‌شویم؟',
];

type WorkspaceTab = 'chat' | 'analysis' | 'settings';

function parseInputNum(raw: string): number | null {
  const cleaned = normalizeDigits(raw).replace(/,/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function formatMoneyHint(raw: string, currency: ProjectCurrency): string | null {
  const n = parseInputNum(raw);
  if (n === null || n <= 0) return null;
  return formatCurrencyValue(n, currency);
}

function settingsToForm(s: AdviserStrategySettings | null): StrategyFormState {
  if (!s) return { ...DEFAULT_FORM };
  return {
    currency: s.currency || 'تومان',
    planningHorizonMonths: String(s.planningHorizonMonths ?? 6),
    cashSafetyBufferAmount: String(s.cashSafetyBufferAmount ?? 0),
    maxIdleCashAmount: String(s.maxIdleCashAmount ?? 0),
    annualInflationAssumptionPercent: String(s.annualInflationAssumptionPercent ?? 40),
    hedgingNotes: s.hedgingNotes || DEFAULT_FORM.hedgingNotes,
  };
}

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-slate-950">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function SafeFormattedText({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="space-y-1.5 text-[13px] leading-6 text-slate-800">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (
          trimmed.startsWith('### ') ||
          trimmed.startsWith('## ') ||
          trimmed.startsWith('# ')
        ) {
          const headingText = trimmed.replace(/^#{1,3}\s+/, '');
          return (
            <div key={i} className="pt-1.5 text-xs font-bold text-slate-950">
              {renderInlineBold(headingText)}
            </div>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pr-1">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
              <span>{renderInlineBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(trimmed)}</p>;
      })}
    </div>
  );
}

function formatProposedChangeValue(
  key: string,
  val: string | number | null | AlternativeOpportunityInput,
  currency: ProjectCurrency
): string {
  if (val === null || val === undefined || val === '') return 'خالی';
  if (typeof val === 'object') return val.title || '—';
  if (typeof val === 'number') {
    if (key === 'annualInflationAssumptionPercent') return `${toPersianDigits(val)}٪`;
    if (key === 'planningHorizonMonths') return `${toPersianDigits(val)} ماه`;
    return formatCurrencyValue(val, currency);
  }
  return String(val);
}

const SEVERITY_LABELS: Record<string, { label: string; cls: string }> = {
  overdue: { label: 'عقب‌افتاده', cls: 'text-rose-700' },
  urgent: { label: 'بسیار نزدیک', cls: 'text-amber-700' },
  soon: { label: 'در آستانه موعد', cls: 'text-sky-700' },
  ok: { label: 'برنامه‌ریزی‌شده', cls: 'text-slate-600' },
};

const SECTION_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  connected: { label: 'متصل', cls: 'text-emerald-700' },
  empty: { label: 'بدون داده', cls: 'text-slate-500' },
  locked: { label: 'قفل‌شده', cls: 'text-amber-700' },
  future: { label: 'بخش آینده', cls: 'text-slate-500' },
};

export interface PropertyDecisionChatViewProps {
  onOpenPropertiesVault?: () => void;
}

export function PropertyDecisionChatView({
  onOpenPropertiesVault,
}: PropertyDecisionChatViewProps) {
  const { user } = useAuth();
  const isAdmin = user?.isWorkspaceAdmin === true;

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('chat');
  const [scopeKey, setScopeKey] = useState<string>('portfolio:0');
  const [projects, setProjects] = useState<TargetProjectItem[]>([]);
  const [assets, setAssets] = useState<TargetAssetItem[]>([]);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);

  const [snapshot, setSnapshot] = useState<StrategicPortfolioBundle | null>(null);
  const [settings, setSettings] = useState<AdviserStrategySettings | null>(null);
  const [settingsForm, setSettingsForm] = useState<StrategyFormState>(DEFAULT_FORM);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [threads, setThreads] = useState<DecisionChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [showMobileThreads, setShowMobileThreads] = useState(false);

  const [loadingContext, setLoadingContext] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingUserMessage, setPendingUserMessage] = useState<DecisionChatMessage | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [resolvingUpdateKey, setResolvingUpdateKey] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const parsedScope = useMemo<{
    targetType: DecisionTargetType;
    targetId: number;
  }>(() => {
    const [rawType, rawId] = scopeKey.split(':');
    const id = Number(rawId);
    if (rawType === 'project' && Number.isInteger(id) && id > 0) {
      return { targetType: 'project', targetId: id };
    }
    if (rawType === 'property_asset' && Number.isInteger(id) && id > 0) {
      return { targetType: 'property_asset', targetId: id };
    }
    return { targetType: 'portfolio', targetId: 0 };
  }, [scopeKey]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  const loadTargets = useCallback(async () => {
    try {
      const res = await fetch('/api/decision-chat/targets', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      setProjects(Array.isArray(data.projects) ? data.projects : []);
      setAssets(Array.isArray(data.assets) ? data.assets : []);
      setVaultUnlocked(Boolean(data.vaultUnlocked));
    } catch {
      // Non-fatal fallback
    }
  }, []);

  const loadStrategyAndThreads = useCallback(
    async (targetType: DecisionTargetType, targetId: number) => {
      setLoadingContext(true);
      setLoadError(null);
      try {
        const qs = `targetType=${encodeURIComponent(targetType)}&targetId=${encodeURIComponent(
          String(targetId)
        )}`;
        const [stratRes, threadsRes] = await Promise.all([
          fetch(`/api/decision-chat/strategy?${qs}`, {
            credentials: 'include',
            cache: 'no-store',
          }),
          fetch(`/api/decision-chat/threads?${qs}`, {
            credentials: 'include',
            cache: 'no-store',
          }),
        ]);

        const stratData = await stratRes.json().catch(() => null);
        if (!stratRes.ok) {
          throw new Error(stratData?.error || 'دریافت داده‌های تحلیلی ناموفق بود.');
        }

        setSnapshot(stratData.snapshot ?? null);
        setSettings(stratData.settings ?? null);
        setSettingsForm(settingsToForm(stratData.settings ?? null));
        setVaultUnlocked(Boolean(stratData.vaultUnlocked));

        if (threadsRes.ok) {
          const tData = await threadsRes.json().catch(() => null);
          const list: DecisionChatThread[] = Array.isArray(tData?.threads)
            ? tData.threads
            : [];
          setThreads(list);
          setActiveThreadId((prev) =>
            prev && list.some((t) => t.id === prev) ? prev : list[0]?.id ?? null
          );
        }
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'خطا در بارگذاری اطلاعات مشاور.'
        );
      } finally {
        setLoadingContext(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!isAdmin) return;
    loadTargets();
  }, [isAdmin, loadTargets]);

  useEffect(() => {
    if (!isAdmin) return;
    loadStrategyAndThreads(parsedScope.targetType, parsedScope.targetId);
  }, [isAdmin, parsedScope.targetType, parsedScope.targetId, loadStrategyAndThreads]);

  const displayedMessages = useMemo(() => {
    const base = activeThread?.messages ?? [];
    if (!pendingUserMessage) return base;
    if (base.some((m) => m.id === pendingUserMessage.id)) return base;
    return [...base, pendingUserMessage];
  }, [activeThread?.messages, pendingUserMessage]);

  useEffect(() => {
    if (activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [displayedMessages.length, sending, activeTab]);

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || sending) return;
    const optimisticMsg: DecisionChatMessage = {
      id: `pending_${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    setSending(true);
    setPendingUserMessage(optimisticMsg);
    setChatError(null);
    if (!overrideText) setChatInput('');
    setActiveTab('chat');

    try {
      const res = await fetch('/api/decision-chat/message', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: parsedScope.targetType,
          targetId: parsedScope.targetId,
          threadId: activeThreadId ?? undefined,
          message: text,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'دریافت پاسخ از مشاور ناموفق بود.');
      }
      const updatedThread: DecisionChatThread | undefined = data?.thread;
      if (updatedThread) {
        setThreads((prev) => {
          const rest = prev.filter((t) => t.id !== updatedThread.id);
          return [updatedThread, ...rest];
        });
        setActiveThreadId(updatedThread.id);
      }
      setPendingUserMessage(null);
      setActiveTab('chat');
    } catch (err) {
      setPendingUserMessage(null);
      setChatError(err instanceof Error ? err.message : 'خطا در ارسال پیام.');
      if (!overrideText) setChatInput(text);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteThread = async (threadId: number) => {
    try {
      const res = await fetch(`/api/decision-chat/threads/${threadId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) return;
      setThreads((prev) => {
        const next = prev.filter((t) => t.id !== threadId);
        if (activeThreadId === threadId) {
          setActiveThreadId(next[0]?.id ?? null);
        }
        return next;
      });
    } catch {
      // Ignore silently
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsFeedback(null);
    try {
      const res = await fetch('/api/decision-chat/strategy', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: parsedScope.targetType,
          targetId: parsedScope.targetId,
          currency: settingsForm.currency,
          planningHorizonMonths: parseInputNum(settingsForm.planningHorizonMonths) ?? 6,
          cashSafetyBufferAmount: parseInputNum(settingsForm.cashSafetyBufferAmount) ?? 0,
          maxIdleCashAmount: parseInputNum(settingsForm.maxIdleCashAmount) ?? 0,
          annualInflationAssumptionPercent:
            parseInputNum(settingsForm.annualInflationAssumptionPercent) ?? 0,
          hedgingNotes: settingsForm.hedgingNotes,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'ذخیره تنظیمات انجام نشد.');
      }
      setSettings(data.settings ?? null);
      setSettingsForm(settingsToForm(data.settings ?? null));
      if (data.snapshot) setSnapshot(data.snapshot);
      setSettingsFeedback({
        type: 'ok',
        text: 'تنظیمات راهبردی ذخیره شد و شاخص‌های نقدینگی و تورم به‌روز شدند.',
      });
    } catch (err) {
      setSettingsFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleResolvePendingUpdate = async (
    threadId: number,
    message: DecisionChatMessage,
    decision: 'confirm' | 'reject'
  ) => {
    if (!message.pendingUpdate) return;
    const key = `${threadId}:${message.id}:${decision}`;
    setResolvingUpdateKey(key);
    try {
      const body =
        decision === 'reject'
          ? { action: 'reject_chat_update', threadId, messageId: message.id }
          : {
              targetType: parsedScope.targetType,
              targetId: parsedScope.targetId,
              threadId,
              messageId: message.id,
              patch: message.pendingUpdate.proposedChanges,
            };
      const res = await fetch('/api/decision-chat/strategy', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'اعمال تغییر ناموفق بود.');
      if (data.thread) {
        setThreads((prev) =>
          prev.map((t) => (t.id === data.thread.id ? data.thread : t))
        );
      }
      if (data.settings) {
        setSettings(data.settings);
        setSettingsForm(settingsToForm(data.settings));
      }
      if (data.snapshot) setSnapshot(data.snapshot);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'خطا در ثبت تصمیم.');
    } finally {
      setResolvingUpdateKey(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-amber-600" />
        <p className="text-sm font-semibold text-slate-900">
          دسترسی محدود به مدیر مجموعه
        </p>
        <p className="mt-1 text-xs text-slate-600">
          بخش مشاوره نقدینگی، زمان فروش و تورم فقط برای مدیر اصلی مجموعه قابل مشاهده است.
        </p>
      </div>
    );
  }

  const currency: ProjectCurrency = snapshot?.currency ?? settings?.currency ?? 'تومان';
  const liq = snapshot?.liquidity;
  const sales = snapshot?.sales;
  const hedge = snapshot?.hedgePlan;

  const liquidityBadge =
    liq?.liquidityStatus === 'shortfall'
      ? { text: 'کسری نقدینگی', cls: 'text-rose-700' }
      : liq?.liquidityStatus === 'tight'
        ? { text: 'حاشیه محدود', cls: 'text-amber-700' }
        : { text: 'وضعیت پایدار', cls: 'text-emerald-700' };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Top Toolbar: Scope Switcher + Tabs + Strategy Shortcut */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Scale className="h-5 w-5 shrink-0 text-slate-800" />
              <h2 className="text-base font-bold text-slate-900">
                مشاوره نقدینگی، زمان فروش و مهار تورم
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              تحلیل نیاز نقدی پروژه‌ها، سرعت واقعی فروش و اولویت تبدیل نقدینگی مازاد به مصالح انبارداری و دارایی واقعی (بدون مقایسه یا قضاوت روی قیمت ملک).
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
            <select
              value={scopeKey}
              onChange={(e) => {
                setScopeKey(e.target.value);
                setActiveThreadId(null);
              }}
              aria-label="دامنه تحلیل"
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-slate-400 sm:w-56 sm:flex-none"
            >
              <option value="portfolio:0">کل مجموعه (تحلیل یکپارچه)</option>
              {projects.length > 0 && (
                <optgroup label="تمرکز روی پروژه">
                  {projects.map((p) => (
                    <option key={p.id} value={`project:${p.id}`}>
                      پروژه: {p.name} ({p.status})
                    </option>
                  ))}
                </optgroup>
              )}
              {vaultUnlocked && assets.length > 0 && (
                <optgroup label="تمرکز روی دارایی خزانه">
                  {assets.map((a) => (
                    <option key={a.id} value={`property_asset:${a.id}`}>
                      دارایی: {a.title}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <button
              type="button"
              onClick={() =>
                loadStrategyAndThreads(parsedScope.targetType, parsedScope.targetId)
              }
              disabled={loadingContext}
              aria-label="به‌روزرسانی داده‌ها"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingContext ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* Vault locked gentle notice */}
        {!vaultUnlocked && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              خزانه املاک قفل است؛ تحلیل روی پروژه‌ها، خزانه‌داری، انبارداری، فروش و گزارش‌ها انجام می‌شود.
            </span>
            {onOpenPropertiesVault && (
              <button
                type="button"
                onClick={onOpenPropertiesVault}
                className="inline-flex items-center gap-1 font-medium text-slate-900 underline underline-offset-4 hover:text-slate-700 whitespace-nowrap shrink-0"
              >
                باز کردن بخش املاک
                <ArrowUpLeft className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Segmented Workspace Tabs */}
        <div
          role="tablist"
          aria-label="نماهای مشاور"
          className="flex items-center gap-1 overflow-x-auto border-t border-slate-100 pt-2.5"
        >
          {[
            { id: 'chat' as const, label: 'گفت‌وگو و مشاوره', icon: MessageSquarePlus },
            { id: 'analysis' as const, label: 'بخش‌های متصل و تحلیل', icon: Layers },
            { id: 'settings' as const, label: 'تنظیمات راهبردی', icon: Settings2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Error Banner */}
      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {loadError}
          </span>
          <button
            type="button"
            onClick={() =>
              loadStrategyAndThreads(parsedScope.targetType, parsedScope.targetId)
            }
            className="font-semibold underline whitespace-nowrap"
          >
            تلاش مجدد
          </button>
        </div>
      )}

      {/* 4-Metric Decision Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-medium text-slate-500">
            موجودی نقد / قابل‌خرج
          </div>
          <div className="mt-1.5 text-sm font-bold text-slate-900 tabular-nums sm:text-base">
            {loadingContext && !liq
              ? '—'
              : formatCurrencyValue(liq?.availableCash ?? 0, currency)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            پس از ذخیره احتیاطی: {formatCurrencyValue(liq?.spendableOpeningCash ?? 0, currency)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-500">
            <span>تراز افق {toPersianDigits(liq?.horizonMonths ?? settings?.planningHorizonMonths ?? 6)} ماهه</span>
            {liq && <span className={`font-semibold ${liquidityBadge.cls}`}>{liquidityBadge.text}</span>}
          </div>
          <div className="mt-1.5 text-sm font-bold text-slate-900 tabular-nums sm:text-base">
            {loadingContext && !liq
              ? '—'
              : formatCurrencyValue(liq?.netHorizonBalanceAfterBuffer ?? 0, currency)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {liq?.earliestShortfall
              ? `اولین کسری: ${formatJalaliDisplay(liq.earliestShortfall.dateJalali)}`
              : hedge && hedge.excessCashToConvert > 0
                ? `مازاد قابل تبدیل: ${formatCurrencyValue(hedge.excessCashToConvert, currency)}`
                : 'بدون کسری ثبت‌شده در افق'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-500">
            <span>کمبود مصالح انبارداری</span>
            <Warehouse className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="mt-1.5 text-sm font-bold text-slate-900 tabular-nums sm:text-base">
            {loadingContext && !snapshot
              ? '—'
              : `${toPersianDigits(snapshot?.rankedShortages.length ?? 0)} قلم`}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            اولویت اول مهار تورم · {toPersianDigits(hedge?.urgentShortagesCount ?? 0)} قلم فوری
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-500">
            <span>آمار فروش و تقاضا</span>
            <Clock className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="mt-1.5 text-sm font-bold text-slate-900 tabular-nums sm:text-base">
            {loadingContext && !sales
              ? '—'
              : `${toPersianDigits(sales?.activeOrdersCount ?? 0)} قرارداد · ${toPersianDigits(sales?.waitlist.activeCount ?? 0)} انتظار`}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            الگوی فصلی: بخش آینده (هنوز متصل نیست)
          </div>
        </div>
      </div>

      {/* TAB 1: CHAT & ADVICE */}
      {activeTab === 'chat' && (
        <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Thread List Sidebar (Desktop visible, Mobile toggleable) */}
          <aside
            className={`${
              showMobileThreads ? 'block' : 'hidden'
            } rounded-xl border border-slate-200 bg-white p-3 lg:col-span-3 lg:block`}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">گفت‌وگوها</span>
              <button
                type="button"
                onClick={() => {
                  setActiveThreadId(null);
                  setShowMobileThreads(false);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                جدید
              </button>
            </div>

            {threads.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                هنوز گفت‌وگویی برای این دامنه ثبت نشده است.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
                {threads.map((t) => {
                  const selected = t.id === activeThreadId;
                  return (
                    <div
                      key={t.id}
                      className={`group flex items-center justify-between gap-1 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                        selected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveThreadId(t.id);
                          setShowMobileThreads(false);
                        }}
                        className="min-w-0 flex-1 text-right"
                      >
                        <div className="truncate font-medium">{t.title}</div>
                        <div
                          className={`mt-0.5 text-[10px] ${
                            selected ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          {toPersianDigits(t.messages.length)} پیام
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteThread(t.id)}
                        aria-label="حذف گفت‌وگو"
                        className={`shrink-0 rounded p-1 ${
                          selected
                            ? 'text-slate-300 hover:text-white'
                            : 'text-slate-400 hover:text-rose-600'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Main Chat Column */}
          <section className="flex min-h-[520px] min-w-0 flex-col rounded-xl border border-slate-200 bg-white lg:col-span-9">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
              <div className="min-w-0 text-xs text-slate-600">
                <span className="font-bold text-slate-900">
                  {snapshot?.scopeTitle ?? 'کل مجموعه (تحلیل یکپارچه)'}
                </span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span>واحد: {currency}</span>
                {snapshot?.mixedCurrenciesWarning && (
                  <span className="mr-2 font-semibold text-amber-700">
                    هشدار: واحد پول پروژه‌ها یکسان نیست
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowMobileThreads((v) => !v)}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 lg:hidden whitespace-nowrap"
              >
                {showMobileThreads ? 'بستن فهرست' : `گفت‌وگوها (${toPersianDigits(threads.length)})`}
              </button>
            </div>

            {/* Messages Area */}
            <div className="flex-1 space-y-4 overflow-y-auto p-3.5 sm:p-5">
              {displayedMessages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-6 text-center">
                  <Scale className="mb-3 h-8 w-8 text-slate-400" />
                  <h3 className="text-sm font-bold text-slate-900">
                    مشاوره بر اساس نیاز نقدی، نه مقایسه قیمت
                  </h3>
                  <p className="mt-1.5 max-w-md text-xs leading-6 text-slate-600">
                    یکی از پرسش‌های زیر را انتخاب کنید یا سؤال خود را بنویسید. مشاور به‌صورت خودکار خزانه‌داری، انبارداری، فروش، فرایند ساخت، پروژه‌ها و گزارش‌های روزانه را بررسی می‌کند.
                  </p>
                  <div className="mt-5 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
                    {STARTER_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={sending}
                        onClick={() => handleSendMessage(q)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-right text-xs leading-5 text-slate-800 transition-colors hover:border-slate-400 hover:bg-white disabled:opacity-50"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                displayedMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col gap-1.5 ${
                        isUser ? 'items-start' : 'items-end'
                      }`}
                    >
                      <div
                        className={`max-w-[94%] rounded-xl border px-3.5 py-2.5 sm:max-w-[85%] ${
                          isUser
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50/70 text-slate-900'
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-1.5 text-[10px] opacity-75">
                          {isUser ? (
                            <>
                              <User className="h-3 w-3" />
                              <span>شما</span>
                            </>
                          ) : (
                            <>
                              <Scale className="h-3 w-3" />
                              <span>مشاور راهبردی</span>
                            </>
                          )}
                        </div>
                        {isUser ? (
                          <p className="whitespace-pre-wrap text-[13px] leading-6">
                            {msg.content}
                          </p>
                        ) : (
                          <SafeFormattedText content={msg.content} />
                        )}
                      </div>

                      {/* Source citations */}
                      {!isUser && msg.citations && msg.citations.length > 0 && (
                        <div className="flex max-w-[94%] flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                          <span className="font-medium text-slate-600">منابع:</span>
                          {msg.citations.map((c, idx) => (
                            <span key={c.toolName}>
                              {c.label}
                              {idx < (msg.citations?.length ?? 0) - 1 && (
                                <span className="mr-2 text-slate-300">·</span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Pending Strategy Update Confirmation Card */}
                      {!isUser && msg.pendingUpdate && (
                        <div className="mt-1 w-full max-w-[94%] rounded-xl border border-amber-200 bg-amber-50/70 p-3 sm:max-w-[85%]">
                          <div className="flex items-center justify-between gap-2 text-xs font-bold text-amber-950">
                            <span>پیشنهاد تغییر تنظیمات راهبردی</span>
                            <span className="text-[11px] font-medium">
                              {msg.pendingUpdate.status === 'confirmed'
                                ? 'تأیید و ذخیره شد'
                                : msg.pendingUpdate.status === 'rejected'
                                  ? 'رد شد'
                                  : 'در انتظار تأیید شما'}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-amber-900">
                            {msg.pendingUpdate.summary}
                          </p>
                          <div className="mt-2 space-y-1 border-t border-amber-200/70 pt-2 text-xs text-slate-800">
                            {Object.entries(msg.pendingUpdate.proposedChanges).map(
                              ([k, v]) => (
                                <div key={k} className="flex items-center justify-between gap-2">
                                  <span className="text-slate-600">
                                    {STRATEGY_FIELD_LABELS[k] ?? k}
                                  </span>
                                  <span className="font-semibold tabular-nums">
                                    {formatProposedChangeValue(k, v, currency)}
                                  </span>
                                </div>
                              )
                            )}
                          </div>
                          {activeThread && msg.pendingUpdate.status === 'pending' && (
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={resolvingUpdateKey !== null}
                                onClick={() =>
                                  handleResolvePendingUpdate(
                                    activeThread.id,
                                    msg,
                                    'confirm'
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                تأیید و ذخیره
                              </button>
                              <button
                                type="button"
                                disabled={resolvingUpdateKey !== null}
                                onClick={() =>
                                  handleResolvePendingUpdate(
                                    activeThread.id,
                                    msg,
                                    'reject'
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                رد پیشنهاد
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {sending && (
                <div className="flex items-center justify-end gap-2 text-xs text-slate-500">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  در حال بررسی بخش‌های متصل و تدوین پاسخ...
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {chatError && (
              <div className="mx-3.5 mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {chatError}
              </div>
            )}

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-end gap-2 border-t border-slate-100 p-3"
            >
              <textarea
                rows={2}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="سؤال درباره نقدینگی، زمان‌بندی فروش یا تبدیل نقد مازاد به مصالح و دارایی..."
                className="min-w-0 flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
              />
              <button
                type="submit"
                disabled={sending || !chatInput.trim()}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                ارسال
              </button>
            </form>
          </section>
        </div>
      )}

      {/* TAB 2: CONNECTED SECTIONS & DETERMINISTIC ANALYSIS */}
      {activeTab === 'analysis' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Section Coverage Matrix */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-900">
              وضعیت اتصال بخش‌های مختلف برنامه به مشاور
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              مشاور هر بار از آخرین داده‌های واقعی این بخش‌ها استفاده می‌کند.
            </p>
            <div className="mt-3 divide-y divide-slate-100">
              {(snapshot?.sectionCoverage ?? []).map((item) => {
                const st = SECTION_STATUS_LABELS[item.status] ?? {
                  label: item.status,
                  cls: 'text-slate-600',
                };
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{item.label}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {item.detail}
                      </div>
                    </div>
                    <span className={`font-semibold whitespace-nowrap ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Inflation Hedge & Priority Plan */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-900">
              برنامه مهار تورم و تبدیل نقدینگی مازاد
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-3 border-b border-slate-100 pb-3 text-xs">
              <div>
                <div className="text-slate-500">مازاد قابل تبدیل</div>
                <div className="mt-1 font-bold text-slate-900 tabular-nums">
                  {formatCurrencyValue(hedge?.excessCashToConvert ?? 0, currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">
                  افت قدرت خرید در افق ({toPersianDigits(hedge?.annualInflationAssumptionPercent ?? 40)}٪ سالانه)
                </div>
                <div className="mt-1 font-bold text-rose-700 tabular-nums">
                  {formatCurrencyValue(
                    hedge?.estimatedPurchasingPowerLossIfHeld ?? 0,
                    currency
                  )}
                </div>
              </div>
            </div>
            <div className="mt-3 space-y-2.5">
              {(hedge?.priorities ?? []).map((p) => (
                <div
                  key={p.rank}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs"
                >
                  <div className="font-bold text-slate-900">{p.title}</div>
                  <p className="mt-1 leading-5 text-slate-600">{p.description}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Ranked Priority 1 Warehouse Shortages */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  اولویت اول خرید: کمبودهای انبارداری مرتبط با مراحل پیشرفت
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  مرتب‌شده بر اساس فوریت هشدار و تاریخ نیاز پروژه.
                </p>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {toPersianDigits(snapshot?.rankedShortages.length ?? 0)} قلم
              </span>
            </div>

            {!snapshot || snapshot.rankedShortages.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                در حال حاضر کمبود تخصیص‌نیافته‌ای در انبارداری ثبت نشده است.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[600px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 font-medium">مصالح</th>
                      <th className="py-2 font-medium">پروژه</th>
                      <th className="py-2 font-medium">مرحله پیشرفت</th>
                      <th className="py-2 font-medium">مقدار کسری</th>
                      <th className="py-2 font-medium">موعد نیاز</th>
                      <th className="py-2 font-medium">وضعیت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshot.rankedShortages.slice(0, 12).map((item) => {
                      const sev = SEVERITY_LABELS[item.severity] ?? SEVERITY_LABELS.ok;
                      return (
                        <tr key={item.id} className="hover:bg-slate-50">
                          <td className="py-2.5 font-semibold text-slate-900">
                            {item.materialName}
                          </td>
                          <td className="py-2.5 text-slate-700">{item.projectName}</td>
                          <td className="py-2.5 text-slate-600">
                            {item.processStepTitle || '—'}
                          </td>
                          <td className="py-2.5 font-medium text-slate-900 tabular-nums">
                            {formatNumberFa(item.shortageQuantity)} {item.unit}
                          </td>
                          <td className="py-2.5 text-slate-600 tabular-nums">
                            {item.neededByDateJalali
                              ? formatJalaliDisplay(item.neededByDateJalali)
                              : '—'}
                          </td>
                          <td className={`py-2.5 font-semibold ${sev.cls}`}>
                            {sev.label}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Sales Velocity & Delay Sensitivity */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-900">
              آمار واقعی فروش و لیست انتظار
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-500">ارزش کل قراردادها</div>
                <div className="mt-1 font-bold text-slate-900 tabular-nums">
                  {formatCurrencyValue(sales?.totalContractValue ?? 0, currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">نسبت وصول نقدی</div>
                <div className="mt-1 font-bold text-slate-900 tabular-nums">
                  {sales?.collectionRatioPercent !== null &&
                  sales?.collectionRatioPercent !== undefined
                    ? `${toPersianDigits(sales.collectionRatioPercent)}٪`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">میانگین قرارداد در ماه فعال</div>
                <div className="mt-1 font-bold text-slate-900 tabular-nums">
                  {toPersianDigits(sales?.avgOrdersPerActiveMonth ?? 0)} قرارداد
                </div>
              </div>
              <div>
                <div className="text-slate-500">واحدهای آماده فروش</div>
                <div className="mt-1 font-bold text-slate-900 tabular-nums">
                  {toPersianDigits(sales?.inventory.availableUnitsCount ?? 0)} واحد
                </div>
              </div>
            </div>
            <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] leading-5 text-slate-500">
              {sales?.seasonalSales.note}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-900">
              حساسیت نقدینگی به تأخیر در دریافتی‌ها
            </h3>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {(liq?.delaySensitivity ?? []).map((item) => (
                <div key={item.delayDays} className="py-2.5">
                  <div className="font-semibold text-slate-900">{item.label}</div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-slate-600 tabular-nums">
                    <span>
                      تراز پایانی:{' '}
                      <strong className="text-slate-900">
                        {formatCurrencyValue(item.endingBalanceAfterBuffer, currency)}
                      </strong>
                    </span>
                    {item.earliestShortfall ? (
                      <span className="font-semibold text-rose-700">
                        کسری {formatCurrencyValue(item.earliestShortfall.amount, currency)} در{' '}
                        {formatJalaliDisplay(item.earliestShortfall.dateJalali)}
                      </span>
                    ) : (
                      <span className="font-semibold text-emerald-700">بدون کسری</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EDITABLE STRATEGY SETTINGS */}
      {activeTab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-2xl rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <h3 className="text-sm font-bold text-slate-900">
            تنظیمات راهبردی نقدینگی، حاشیه امنیت و تورم
          </h3>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            این مقادیر برای تمام تحلیل‌های کل مجموعه و محاسبه مازاد قابل تبدیل به مصالح و دارایی واقعی استفاده می‌شوند.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                افق برنامه‌ریزی (ماه)
              </label>
              <div className="mb-2 flex items-center gap-1.5">
                {['3', '6', '12'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      setSettingsForm((f) => ({ ...f, planningHorizonMonths: m }))
                    }
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                      settingsForm.planningHorizonMonths === m
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {toPersianDigits(m)} ماه
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                max={60}
                value={settingsForm.planningHorizonMonths}
                onChange={(e) =>
                  setSettingsForm((f) => ({
                    ...f,
                    planningHorizonMonths: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums outline-none focus:border-slate-400"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                واحد پول مرجع مجموعه
              </label>
              <select
                value={settingsForm.currency}
                onChange={(e) =>
                  setSettingsForm((f) => ({
                    ...f,
                    currency: e.target.value as ProjectCurrency,
                  }))
                }
                className="mt-7 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-slate-400"
              >
                <option value="تومان">تومان</option>
                <option value="ریال">ریال</option>
                <option value="تعیین‌نشده">تعیین‌نشده</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                ذخیره احتیاطی نقدینگی ({settingsForm.currency})
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={settingsForm.cashSafetyBufferAmount}
                onChange={(e) =>
                  setSettingsForm((f) => ({
                    ...f,
                    cashSafetyBufferAmount: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums outline-none focus:border-slate-400"
              />
              {formatMoneyHint(
                settingsForm.cashSafetyBufferAmount,
                settingsForm.currency
              ) && (
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {formatMoneyHint(
                    settingsForm.cashSafetyBufferAmount,
                    settingsForm.currency
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                سقف نگهداری نقدینگی راکد ({settingsForm.currency})
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={settingsForm.maxIdleCashAmount}
                onChange={(e) =>
                  setSettingsForm((f) => ({
                    ...f,
                    maxIdleCashAmount: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums outline-none focus:border-slate-400"
              />
              {formatMoneyHint(
                settingsForm.maxIdleCashAmount,
                settingsForm.currency
              ) && (
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {formatMoneyHint(
                    settingsForm.maxIdleCashAmount,
                    settingsForm.currency
                  )}
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                فرض نرخ تورم سالانه (٪) — فقط برای برآورد افت قدرت خرید نقد راکد
              </label>
              <input
                type="number"
                min={0}
                max={300}
                step="0.5"
                value={settingsForm.annualInflationAssumptionPercent}
                onChange={(e) =>
                  setSettingsForm((f) => ({
                    ...f,
                    annualInflationAssumptionPercent: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums outline-none focus:border-slate-400 sm:max-w-[200px]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                سیاست اولویت تبدیل مازاد نقدینگی
              </label>
              <textarea
                rows={3}
                value={settingsForm.hedgingNotes}
                onChange={(e) =>
                  setSettingsForm((f) => ({ ...f, hedgingNotes: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs leading-5 outline-none focus:border-slate-400"
              />
            </div>
          </div>

          {settingsFeedback && (
            <div
              className={`mt-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                settingsFeedback.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {settingsFeedback.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              {settingsFeedback.text}
            </div>
          )}

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {savingSettings && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              ذخیره تنظیمات راهبردی
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
