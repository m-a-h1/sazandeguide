'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  FileText,
  Lock,
  MessageSquarePlus,
  RefreshCw,
  Scale,
  Send,
  ShieldAlert,
  Trash2,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  AlternativeOpportunityInput,
  DecisionChatMessage,
  DecisionChatThread,
  DecisionTargetType,
  MarketEvidenceConfidence,
  MarketEvidenceKind,
  MarketEvidencePaymentStep,
  ProjectCurrency,
  PropertyDecisionProfile,
  PropertyMarketEvidence,
} from '../types/app';
import {
  formatJalaliDisplay,
  getTodayJalali,
  normalizeDigits,
  toPersianDigits,
} from '../utils/jalali';
import { formatCurrencyValue, formatNumberFa } from '../utils/pricing';
import type { SellVsHoldResult } from '../utils/propertyDecision';

interface TargetProjectItem {
  id: number;
  name: string;
  status: string;
  currency: ProjectCurrency;
  floors: number;
  units: number;
  usefulAreaSqm?: number | null;
  areaSqm?: number | null;
}

interface TargetAssetItem {
  id: number;
  title: string;
  type: string;
  estimatedTotalValue?: number | null;
  areaSqm?: number | null;
}

interface ProfileFormState {
  currency: ProjectCurrency;
  ownershipSharePercent: string;
  monthlyRentIncome: string;
  monthlyHoldingCost: string;
  remainingConstructionCost: string;
  committedCashAmount: string;
  annualDiscountRatePercent: string;
  sellingCostPercent: string;
  holdingHorizonMonths: string;
  expectedAnnualAppreciationPercent: string;
  currentEstimatedValue: string;
  altTitle: string;
  altCapitalRequired: string;
  altAnnualReturnPercent: string;
  altLiquidityMonths: string;
  altNotes: string;
  notes: string;
}

const EMPTY_PROFILE_FORM: ProfileFormState = {
  currency: 'تومان',
  ownershipSharePercent: '',
  monthlyRentIncome: '',
  monthlyHoldingCost: '',
  remainingConstructionCost: '',
  committedCashAmount: '',
  annualDiscountRatePercent: '',
  sellingCostPercent: '',
  holdingHorizonMonths: '12',
  expectedAnnualAppreciationPercent: '',
  currentEstimatedValue: '',
  altTitle: '',
  altCapitalRequired: '',
  altAnnualReturnPercent: '',
  altLiquidityMonths: '',
  altNotes: '',
  notes: '',
};

const FIELD_LABELS: Record<string, string> = {
  currency: 'واحد پول',
  ownershipSharePercent: 'درصد مالکیت',
  monthlyRentIncome: 'اجاره ماهانه',
  monthlyHoldingCost: 'هزینه نگهداری ماهانه',
  remainingConstructionCost: 'هزینه باقی‌مانده ساخت',
  committedCashAmount: 'نقدینگی متعهدشده',
  annualDiscountRatePercent: 'نرخ تنزیل سالانه (٪)',
  sellingCostPercent: 'درصد هزینه فروش (٪)',
  holdingHorizonMonths: 'افق نگهداری (ماه)',
  expectedAnnualAppreciationPercent: 'رشد سالانه فرضی (٪)',
  currentEstimatedValue: 'ارزش برآوردی فعلی',
  alternativeOpportunity: 'فرصت سرمایه‌گذاری جایگزین',
  notes: 'یادداشت',
};

const EVIDENCE_KIND_META: Record<
  MarketEvidenceKind,
  { label: string; desc: string; border: string; bg: string; text: string }
> = {
  formal_offer: {
    label: 'پیشنهاد خرید رسمی',
    desc: 'مبنای محاسبه سناریوی فروش فوری و برنامه زمان‌بندی پرداخت خریدار',
    border: 'border-emerald-200',
    bg: 'bg-emerald-50/60',
    text: 'text-emerald-900',
  },
  actual_transaction: {
    label: 'معامله واقعی انجام‌شده',
    desc: 'معاملات قطعی ثبت‌شده توسط کاربر برای مقایسه واقعی‌تر',
    border: 'border-sky-200',
    bg: 'bg-sky-50/60',
    text: 'text-sky-900',
  },
  asking_listing: {
    label: 'آگهی و قیمت اعلامی',
    desc: 'فقط قیمت پیشنهادی فروشندگان در بازار (معادل معامله واقعی نیست)',
    border: 'border-amber-200',
    bg: 'bg-amber-50/60',
    text: 'text-amber-900',
  },
};

const STARTER_PROMPTS = [
  'آیا الان این ملک را بفروشم یا نگه دارم و چرا؟',
  'حداقل قیمت فروش در آینده برای سر‌به‌سر شدن با فروش فوری چقدر است؟',
  'آیا در طول دوره نگهداری با کسری نقدینگی روبه‌رو می‌شویم؟',
  'اگر پرداخت‌های خریدار یا دریافتی‌های مورد انتظار دیرتر برسند چه تغییری رخ می‌دهد؟',
];

function numToStr(v: number | null | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
}

function parseInputNumber(raw: string): number | null {
  const cleaned = normalizeDigits(raw).replace(/,/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function formatHintMoney(raw: string, currency: ProjectCurrency): string | null {
  const n = parseInputNumber(raw);
  if (n === null || n === 0) return null;
  return formatCurrencyValue(n, currency);
}

function profileToForm(
  profile: PropertyDecisionProfile | null,
  fallbackCurrency: ProjectCurrency
): ProfileFormState {
  if (!profile) {
    return {
      ...EMPTY_PROFILE_FORM,
      currency: fallbackCurrency === 'تعیین‌نشده' ? 'تومان' : fallbackCurrency,
    };
  }
  return {
    currency: profile.currency,
    ownershipSharePercent: numToStr(profile.ownershipSharePercent),
    monthlyRentIncome: numToStr(profile.monthlyRentIncome),
    monthlyHoldingCost: numToStr(profile.monthlyHoldingCost),
    remainingConstructionCost: numToStr(profile.remainingConstructionCost),
    committedCashAmount: numToStr(profile.committedCashAmount),
    annualDiscountRatePercent: numToStr(profile.annualDiscountRatePercent),
    sellingCostPercent: numToStr(profile.sellingCostPercent),
    holdingHorizonMonths: numToStr(profile.holdingHorizonMonths) || '12',
    expectedAnnualAppreciationPercent: numToStr(
      profile.expectedAnnualAppreciationPercent
    ),
    currentEstimatedValue: numToStr(profile.currentEstimatedValue),
    altTitle: profile.alternativeOpportunity?.title ?? '',
    altCapitalRequired: numToStr(profile.alternativeOpportunity?.capitalRequired),
    altAnnualReturnPercent: numToStr(
      profile.alternativeOpportunity?.expectedAnnualReturnPercent
    ),
    altLiquidityMonths: numToStr(profile.alternativeOpportunity?.liquidityMonths),
    altNotes: profile.alternativeOpportunity?.notes ?? '',
    notes: profile.notes ?? '',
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
        if (trimmed.startsWith('### ') || trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
          const headingText = trimmed.replace(/^#{1,3}\s+/, '');
          return (
            <div key={i} className="pt-1 text-xs font-extrabold text-slate-950">
              {renderInlineBold(headingText)}
            </div>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pr-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>{renderInlineBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(trimmed)}</p>;
      })}
    </div>
  );
}

function formatProposedValue(
  key: string,
  val: string | number | null | AlternativeOpportunityInput,
  currency: ProjectCurrency
): string {
  if (val === null || val === undefined || val === '') return 'خالی / نامشخص';
  if (typeof val === 'object') {
    const parts = [val.title];
    if (typeof val.capitalRequired === 'number') {
      parts.push(`سرمایه: ${formatCurrencyValue(val.capitalRequired, currency)}`);
    }
    if (typeof val.expectedAnnualReturnPercent === 'number') {
      parts.push(`بازده سالانه: ${formatNumberFa(val.expectedAnnualReturnPercent)}٪`);
    }
    return parts.join(' · ');
  }
  if (typeof val === 'number') {
    if (key.includes('Percent')) return `${formatNumberFa(val, { maxDecimals: 2 })}٪`;
    if (key === 'holdingHorizonMonths') return `${formatNumberFa(val)} ماه`;
    return formatCurrencyValue(val, currency);
  }
  return val;
}

function formatChatTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return toPersianDigits(`${hh}:${mm}`);
}

export function PropertyDecisionChatView({
  onOpenPropertiesVault,
}: {
  onOpenPropertiesVault?: () => void;
}) {
  const { getAuthHeaders } = useAuth();
  const { activeProjectId } = useWorkspace();

  const [loadingTargets, setLoadingTargets] = useState(true);
  const [vaultConfigured, setVaultConfigured] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [projects, setProjects] = useState<TargetProjectItem[]>([]);
  const [assets, setAssets] = useState<TargetAssetItem[]>([]);
  const [targetsError, setTargetsError] = useState<string | null>(null);

  const [selectedTarget, setSelectedTarget] = useState<{
    targetType: DecisionTargetType;
    targetId: number;
  } | null>(null);

  const [activeSideTab, setActiveSideTab] = useState<
    'calc' | 'profile' | 'evidence'
  >('calc');

  // Target-scoped state
  const [loadingContext, setLoadingContext] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [targetCurrency, setTargetCurrency] =
    useState<ProjectCurrency>('تعیین‌نشده');
  const [targetTitle, setTargetTitle] = useState('');
  const [liquidCashTotal, setLiquidCashTotal] = useState(0);
  const [profile, setProfile] = useState<PropertyDecisionProfile | null>(null);
  const [profileForm, setProfileForm] =
    useState<ProfileFormState>(EMPTY_PROFILE_FORM);
  const [comparison, setComparison] = useState<SellVsHoldResult | null>(null);
  const [evidence, setEvidence] = useState<PropertyMarketEvidence[]>([]);

  // Saving profile
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Market evidence form
  const [showEvidenceForm, setShowEvidenceForm] = useState(false);
  const [evKind, setEvKind] = useState<MarketEvidenceKind>('formal_offer');
  const [evTitle, setEvTitle] = useState('');
  const [evPriceTotal, setEvPriceTotal] = useState('');
  const [evPricePerSqm, setEvPricePerSqm] = useState('');
  const [evAreaSqm, setEvAreaSqm] = useState('');
  const [evFloorNumber, setEvFloorNumber] = useState('');
  const [evLocationText, setEvLocationText] = useState('');
  const [evDate, setEvDate] = useState(getTodayJalali());
  const [evCurrency, setEvCurrency] = useState<ProjectCurrency>('تومان');
  const [evSourceName, setEvSourceName] = useState('');
  const [evConfidence, setEvConfidence] =
    useState<MarketEvidenceConfidence>('medium');
  const [evPaymentTerms, setEvPaymentTerms] = useState('');
  const [evNotes, setEvNotes] = useState('');
  const [evSteps, setEvSteps] = useState<MarketEvidencePaymentStep[]>([]);
  const [savingEvidence, setSavingEvidence] = useState(false);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [confirmDeleteEvidenceId, setConfirmDeleteEvidenceId] = useState<
    number | null
  >(null);

  // Threads & chat state
  const [threads, setThreads] = useState<DecisionChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingUserMessage, setPendingUserMessage] =
    useState<DecisionChatMessage | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [resolvingMessageId, setResolvingMessageId] = useState<string | null>(
    null
  );
  const [confirmDeleteThreadId, setConfirmDeleteThreadId] = useState<
    number | null
  >(null);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const requestEpochRef = useRef(0);

  const loadTargets = useCallback(async () => {
    setLoadingTargets(true);
    setTargetsError(null);
    try {
      const res = await fetch('/api/decision-chat/targets', {
        headers: getAuthHeaders(),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTargetsError(data.error || 'دریافت فهرست پروژه‌ها و املاک ناموفق بود.');
        return;
      }
      const nextProjects: TargetProjectItem[] = Array.isArray(data.projects)
        ? data.projects
        : [];
      const nextAssets: TargetAssetItem[] = Array.isArray(data.assets)
        ? data.assets
        : [];
      setVaultConfigured(Boolean(data.vaultConfigured));
      setVaultUnlocked(Boolean(data.vaultUnlocked));
      setProjects(nextProjects);
      setAssets(nextAssets);

      setSelectedTarget((prev) => {
        if (prev) {
          const stillExists =
            prev.targetType === 'project'
              ? nextProjects.some((p) => p.id === prev.targetId)
              : nextAssets.some((a) => a.id === prev.targetId);
          if (stillExists) return prev;
        }
        if (activeProjectId && nextProjects.some((p) => p.id === activeProjectId)) {
          return { targetType: 'project', targetId: activeProjectId };
        }
        if (nextProjects.length > 0) {
          return { targetType: 'project', targetId: nextProjects[0].id };
        }
        if (nextAssets.length > 0) {
          return { targetType: 'property_asset', targetId: nextAssets[0].id };
        }
        return null;
      });
    } catch {
      setTargetsError('خطا در ارتباط با سرور هنگام بارگذاری فهرست املاک.');
    } finally {
      setLoadingTargets(false);
    }
  }, [activeProjectId, getAuthHeaders]);

  useEffect(() => {
    void loadTargets();
  }, [loadTargets]);

  const loadTargetData = useCallback(
    async (
      target: { targetType: DecisionTargetType; targetId: number },
      opts?: { preserveThreadId?: number | null }
    ) => {
      const epoch = ++requestEpochRef.current;
      setLoadingContext(true);
      setContextError(null);
      setChatError(null);
      setProfileNotice(null);

      try {
        const qs = `targetType=${encodeURIComponent(target.targetType)}&targetId=${encodeURIComponent(
          String(target.targetId)
        )}`;
        const [profileRes, evRes, threadsRes] = await Promise.all([
          fetch(`/api/decision-chat/profile?${qs}`, {
            headers: getAuthHeaders(),
            cache: 'no-store',
          }),
          fetch(`/api/decision-chat/evidence?${qs}`, {
            headers: getAuthHeaders(),
            cache: 'no-store',
          }),
          fetch(`/api/decision-chat/threads?${qs}`, {
            headers: getAuthHeaders(),
            cache: 'no-store',
          }),
        ]);

        if (epoch !== requestEpochRef.current) return;

        const [profileData, evData, threadsData] = await Promise.all([
          profileRes.json().catch(() => ({})),
          evRes.json().catch(() => ({})),
          threadsRes.json().catch(() => ({})),
        ]);

        if (!profileRes.ok) {
          setContextError(
            profileData.error || 'بارگذاری اطلاعات تحلیلی این ملک ناموفق بود.'
          );
          if (profileData.locked) {
            setVaultUnlocked(false);
          }
          return;
        }

        const resolvedCurrency: ProjectCurrency =
          profileData.currency ?? 'تعیین‌نشده';
        setTargetCurrency(resolvedCurrency);
        setTargetTitle(profileData.targetTitle ?? '');
        setLiquidCashTotal(
          typeof profileData.liquidCashTotal === 'number'
            ? profileData.liquidCashTotal
            : 0
        );
        setProfile(profileData.profile ?? null);
        setProfileForm(profileToForm(profileData.profile ?? null, resolvedCurrency));
        setComparison(profileData.comparison ?? null);
        setEvCurrency(
          resolvedCurrency === 'تعیین‌نشده' ? 'تومان' : resolvedCurrency
        );

        if (evRes.ok && Array.isArray(evData.evidence)) {
          setEvidence(evData.evidence);
        } else {
          setEvidence([]);
        }

        if (threadsRes.ok && Array.isArray(threadsData.threads)) {
          const list: DecisionChatThread[] = threadsData.threads;
          setThreads(list);
          if (
            opts?.preserveThreadId &&
            list.some((t) => t.id === opts.preserveThreadId)
          ) {
            setActiveThreadId(opts.preserveThreadId);
          } else if (opts?.preserveThreadId === null) {
            setActiveThreadId(null);
          } else {
            setActiveThreadId(list[0]?.id ?? null);
          }
        } else {
          setThreads([]);
          setActiveThreadId(null);
        }
      } catch {
        if (epoch !== requestEpochRef.current) return;
        setContextError('خطا در بارگذاری داده‌های این پروژه/ملک.');
      } finally {
        if (epoch === requestEpochRef.current) {
          setLoadingContext(false);
        }
      }
    },
    [getAuthHeaders]
  );

  // Immediately clear thread/draft when target switches to prevent cross-property mixing
  const handleSelectTarget = (value: string) => {
    const [kind, rawId] = value.split(':');
    const id = Number(rawId);
    if ((kind !== 'project' && kind !== 'property_asset') || !Number.isInteger(id)) {
      return;
    }
    setActiveThreadId(null);
    setThreads([]);
    setDraft('');
    setPendingUserMessage(null);
    setChatError(null);
    setProfile(null);
    setComparison(null);
    setEvidence([]);
    setConfirmDeleteThreadId(null);
    setSelectedTarget({ targetType: kind, targetId: id });
  };

  useEffect(() => {
    if (!selectedTarget) return;
    void loadTargetData(selectedTarget);
  }, [selectedTarget, loadTargetData]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  const activeMessages: DecisionChatMessage[] = useMemo(() => {
    const persisted = activeThread?.messages ?? [];
    if (!pendingUserMessage) return persisted;
    return [...persisted, pendingUserMessage];
  }, [activeThread, pendingUserMessage]);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [activeMessages.length, sending]);

  const handleStartNewThread = () => {
    setActiveThreadId(null);
    setPendingUserMessage(null);
    setChatError(null);
    setDraft('');
  };

  const handleSendMessage = async (overrideText?: string) => {
    if (!selectedTarget || sending) return;
    const text = (overrideText ?? draft).trim();
    if (!text) return;

    const optimisticMsg: DecisionChatMessage = {
      id: `pending_${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };

    setSending(true);
    setPendingUserMessage(optimisticMsg);
    setChatError(null);
    if (!overrideText) setDraft('');

    try {
      const res = await fetch('/api/decision-chat/message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          threadId: activeThreadId ?? undefined,
          targetType: selectedTarget.targetType,
          targetId: selectedTarget.targetId,
          message: text,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!overrideText) setDraft(text);
        setChatError(
          data.detail
            ? `${data.error || 'ارسال پیام با خطا مواجه شد.'} (${data.detail})`
            : data.error || 'ارسال پیام با خطا مواجه شد. لطفاً دوباره تلاش کنید.'
        );
        return;
      }

      if (data.thread) {
        const updated: DecisionChatThread = data.thread;
        setThreads((prev) => {
          const exists = prev.some((t) => t.id === updated.id);
          const next = exists
            ? prev.map((t) => (t.id === updated.id ? updated : t))
            : [updated, ...prev];
          return next.sort((a, b) =>
            (b.updatedAt || '').localeCompare(a.updatedAt || '')
          );
        });
        setActiveThreadId(updated.id);
      }
    } catch {
      if (!overrideText) setDraft(text);
      setChatError('ارتباط با سرور برقرار نشد.');
    } finally {
      setPendingUserMessage(null);
      setSending(false);
    }
  };

  const handleDeleteThread = async (threadId: number) => {
    try {
      const res = await fetch(`/api/decision-chat/threads/${threadId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setChatError(data.error || 'حذف گفت‌وگو انجام نشد.');
        return;
      }
      setThreads((prev) => {
        const rest = prev.filter((t) => t.id !== threadId);
        if (activeThreadId === threadId) {
          setActiveThreadId(rest[0]?.id ?? null);
        }
        return rest;
      });
      setConfirmDeleteThreadId(null);
    } catch {
      setChatError('خطا در حذف گفت‌وگو.');
    }
  };

  const handleResolvePendingUpdate = async (
    threadId: number,
    messageId: string,
    msg: DecisionChatMessage,
    decision: 'confirm' | 'reject'
  ) => {
    if (!selectedTarget || !msg.pendingUpdate) return;
    setResolvingMessageId(messageId);
    setChatError(null);
    try {
      const payload =
        decision === 'reject'
          ? {
              targetType: selectedTarget.targetType,
              targetId: selectedTarget.targetId,
              action: 'reject_chat_update',
              threadId,
              messageId,
            }
          : {
              targetType: selectedTarget.targetType,
              targetId: selectedTarget.targetId,
              patch: msg.pendingUpdate.proposedChanges,
              threadId,
              messageId,
            };

      const res = await fetch('/api/decision-chat/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChatError(data.error || 'اعمال تغییر در پروفایل انجام نشد.');
        return;
      }
      if (data.thread) {
        const updated: DecisionChatThread = data.thread;
        setThreads((prev) =>
          prev.map((t) => (t.id === updated.id ? updated : t))
        );
      }
      if (decision === 'confirm') {
        await loadTargetData(selectedTarget, { preserveThreadId: threadId });
      }
    } catch {
      setChatError('خطا در ارتباط با سرور هنگام تأیید پیشنهاد.');
    } finally {
      setResolvingMessageId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTarget) return;
    setSavingProfile(true);
    setProfileNotice(null);

    const alternativeOpportunity: AlternativeOpportunityInput | null =
      profileForm.altTitle.trim()
        ? {
            title: profileForm.altTitle.trim(),
            capitalRequired: parseInputNumber(profileForm.altCapitalRequired),
            expectedAnnualReturnPercent: parseInputNumber(
              profileForm.altAnnualReturnPercent
            ),
            liquidityMonths: parseInputNumber(profileForm.altLiquidityMonths),
            notes: profileForm.altNotes.trim(),
          }
        : null;

    const patch: Record<string, unknown> = {
      ownershipSharePercent: parseInputNumber(profileForm.ownershipSharePercent),
      monthlyRentIncome: parseInputNumber(profileForm.monthlyRentIncome),
      monthlyHoldingCost: parseInputNumber(profileForm.monthlyHoldingCost),
      remainingConstructionCost: parseInputNumber(
        profileForm.remainingConstructionCost
      ),
      committedCashAmount: parseInputNumber(profileForm.committedCashAmount),
      annualDiscountRatePercent: parseInputNumber(
        profileForm.annualDiscountRatePercent
      ),
      sellingCostPercent: parseInputNumber(profileForm.sellingCostPercent),
      holdingHorizonMonths: parseInputNumber(profileForm.holdingHorizonMonths),
      expectedAnnualAppreciationPercent: parseInputNumber(
        profileForm.expectedAnnualAppreciationPercent
      ),
      currentEstimatedValue: parseInputNumber(profileForm.currentEstimatedValue),
      alternativeOpportunity,
      notes: profileForm.notes.trim(),
    };
    if (selectedTarget.targetType === 'property_asset') {
      patch.currency = profileForm.currency;
    }

    try {
      const res = await fetch('/api/decision-chat/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          targetType: selectedTarget.targetType,
          targetId: selectedTarget.targetId,
          patch,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProfileNotice({
          type: 'err',
          text: data.error || 'ذخیره پروفایل انجام نشد.',
        });
        return;
      }
      setProfileNotice({
        type: 'ok',
        text: 'مفروضات ذخیره و محاسبه قطعی به‌روزرسانی شد.',
      });
      await loadTargetData(selectedTarget, { preserveThreadId: activeThreadId });
    } catch {
      setProfileNotice({ type: 'err', text: 'خطا در ذخیره اطلاعات.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTarget) return;
    setSavingEvidence(true);
    setEvidenceError(null);
    try {
      const res = await fetch('/api/decision-chat/evidence', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          targetType: selectedTarget.targetType,
          targetId: selectedTarget.targetId,
          kind: evKind,
          title: evTitle.trim(),
          priceTotal: parseInputNumber(evPriceTotal),
          pricePerSqm: parseInputNumber(evPricePerSqm),
          areaSqm: parseInputNumber(evAreaSqm),
          floorNumber: parseInputNumber(evFloorNumber),
          locationText: evLocationText.trim(),
          currency: evCurrency,
          evidenceDateJalali: evDate.trim(),
          paymentTerms: evPaymentTerms.trim(),
          paymentSteps: evKind === 'formal_offer' ? evSteps : [],
          sourceName: evSourceName.trim(),
          confidence: evConfidence,
          notes: evNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEvidenceError(data.error || 'ثبت شاهد بازار انجام نشد.');
        return;
      }
      setEvTitle('');
      setEvPriceTotal('');
      setEvPricePerSqm('');
      setEvAreaSqm('');
      setEvFloorNumber('');
      setEvLocationText('');
      setEvSourceName('');
      setEvPaymentTerms('');
      setEvNotes('');
      setEvSteps([]);
      setShowEvidenceForm(false);
      await loadTargetData(selectedTarget, { preserveThreadId: activeThreadId });
    } catch {
      setEvidenceError('خطا در ارتباط با سرور هنگام ثبت شاهد بازار.');
    } finally {
      setSavingEvidence(false);
    }
  };

  const handleDeleteEvidence = async (evidenceId: number) => {
    if (!selectedTarget) return;
    try {
      const res = await fetch('/api/decision-chat/evidence', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ evidenceId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setEvidenceError(data.error || 'حذف رکورد ناموفق بود.');
        return;
      }
      setConfirmDeleteEvidenceId(null);
      await loadTargetData(selectedTarget, { preserveThreadId: activeThreadId });
    } catch {
      setEvidenceError('خطا در حذف رکورد.');
    }
  };

  const groupedEvidence = useMemo(() => {
    return {
      formal_offer: evidence.filter((e) => e.kind === 'formal_offer'),
      actual_transaction: evidence.filter((e) => e.kind === 'actual_transaction'),
      asking_listing: evidence.filter((e) => e.kind === 'asking_listing'),
    };
  }, [evidence]);

  const signalBanner = useMemo(() => {
    if (!comparison) return null;
    switch (comparison.decisionSignal) {
      case 'sell_favored_by_liquidity':
        return {
          title: 'هشدار نقدینگی در سناریوی نگهداری',
          cls: 'border-amber-300 bg-amber-50 text-amber-950',
        };
      case 'hold_feasible':
        return {
          title: 'نگهداری بدون کسری نقدینگی در افق انتخاب‌شده امکان‌پذیر است',
          cls: 'border-emerald-200 bg-emerald-50 text-emerald-950',
        };
      case 'currency_blocked':
        return {
          title: 'محاسبه متوقف شد: نیاز به تعیین یا یکسان‌سازی واحد پول',
          cls: 'border-red-200 bg-red-50 text-red-900',
        };
      default:
        return {
          title: 'برای مقایسه قطعی، برخی مفروضات کلیدی هنوز تکمیل نشده‌اند',
          cls: 'border-sky-200 bg-sky-50 text-sky-950',
        };
    }
  }, [comparison]);

  return (
    <div className="space-y-4">
      {/* Header & Target Selector */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Scale className="h-5 w-5 text-slate-900" />
              <h1 className="text-base font-extrabold text-slate-950">
                مشاوره تصمیم‌گیری فروش یا نگهداری
              </h1>
            </div>
            <p className="text-xs leading-5 text-slate-600">
              مقایسه قطعی جریان نقد، ارزش فعلی، کسری نقدینگی و قیمت سر‌به‌سر برای پروژه‌ها و املاک خزانه. این بخش فقط تحلیل می‌کند و هیچ تراکنش مالی ثبت نمی‌کند.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[240px]">
              <label
                htmlFor="decision-target-select"
                className="block text-[11px] font-semibold text-slate-600"
              >
                پروژه یا ملک مورد تحلیل
              </label>
              <select
                id="decision-target-select"
                disabled={loadingTargets || (projects.length === 0 && assets.length === 0)}
                value={
                  selectedTarget
                    ? `${selectedTarget.targetType}:${selectedTarget.targetId}`
                    : ''
                }
                onChange={(e) => handleSelectTarget(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                {projects.length > 0 && (
                  <optgroup label="پروژه‌های ساختمانی">
                    {projects.map((p) => (
                      <option key={`project:${p.id}`} value={`project:${p.id}`}>
                        {p.name} ({p.currency || 'تعیین‌نشده'})
                      </option>
                    ))}
                  </optgroup>
                )}
                {assets.length > 0 && (
                  <optgroup label="املاک خزانه محرمانه">
                    {assets.map((a) => (
                      <option
                        key={`property_asset:${a.id}`}
                        value={`property_asset:${a.id}`}
                      >
                        {a.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void loadTargets()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              بروزرسانی فهرست
            </button>
          </div>
        </div>

        {/* Vault locked notice */}
        {!loadingTargets && vaultConfigured && !vaultUnlocked && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                املاک محرمانه خزانه قفل هستند؛ برای تحلیل آن‌ها ابتدا بخش «املاک و دارایی‌ها» را بازگشایی کنید.
              </span>
            </div>
            {onOpenPropertiesVault && (
              <button
                type="button"
                onClick={onOpenPropertiesVault}
                className="font-bold underline hover:text-amber-950"
              >
                بازگشایی خزانه املاک
              </button>
            )}
          </div>
        )}

        {/* Currency unset warning */}
        {selectedTarget && targetCurrency === 'تعیین‌نشده' && !loadingContext && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              واحد پول این پروژه «تعیین‌نشده» است. پیش از تکیه بر نتایج عددی، واحد پول (تومان یا ریال) را در مدیریت پروژه‌ها مشخص کنید.
            </span>
          </div>
        )}

        {(targetsError || contextError) && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
            {targetsError || contextError}
          </div>
        )}
      </div>

      {!selectedTarget && !loadingTargets ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-600">
          <Building2 className="mx-auto mb-2 h-8 w-8 text-slate-400" />
          هنوز پروژه یا ملک قابل تحلیلی ثبت نشده است.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Chat Column */}
          <section className="flex h-[640px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:h-[700px] xl:col-span-7">
            {/* Thread bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <select
                  aria-label="انتخاب گفت‌وگو"
                  value={activeThreadId ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setActiveThreadId(val ? Number(val) : null);
                    setChatError(null);
                  }}
                  className="min-w-0 max-w-[280px] flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                >
                  <option value="">گفت‌وگوی جدید ({targetTitle || 'ملک'})</option>
                  {threads.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({toPersianDigits(t.messages.length)} پیام)
                    </option>
                  ))}
                </select>

                {activeThreadId &&
                  (confirmDeleteThreadId === activeThreadId ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteThread(activeThreadId)}
                        className="rounded border border-red-300 bg-red-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-red-700"
                      >
                        تأیید حذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteThreadId(null)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        انصراف
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteThreadId(activeThreadId)}
                      title="حذف این گفت‌وگو"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ))}
              </div>

              <button
                type="button"
                onClick={handleStartNewThread}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                گفت‌وگوی جدید
              </button>
            </div>

            {/* Messages list */}
            <div
              ref={messagesContainerRef}
              className="flex-1 space-y-4 overflow-y-auto overscroll-contain bg-slate-100/70 px-4 py-4"
            >
              {loadingContext ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  در حال بارگذاری اطلاعات و گفت‌وگوهای {targetTitle || 'ملک'}...
                </div>
              ) : activeMessages.length === 0 ? (
                <div className="mx-auto max-w-lg space-y-4 py-8 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-900 text-white shadow-xs">
                    <Scale className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-sm font-extrabold text-slate-900">
                      تحلیل «{targetTitle || 'ملک انتخاب‌شده'}» را شروع کنید
                    </h2>
                    <p className="text-xs leading-5 text-slate-600">
                      دستیار پیش از پاسخ‌گویی، مشخصات پروژه، آخرین نسخه قیمت‌گذاری، جریان نقد بدون شمارش مضاعف، شواهد بازار و محاسبه قطعی فروش در برابر نگهداری را بررسی می‌کند.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {STARTER_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={sending}
                        onClick={() => void handleSendMessage(q)}
                        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-right text-xs font-medium text-slate-800 shadow-2xs transition hover:border-sky-300 hover:bg-sky-50/60 disabled:opacity-50"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                activeMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const timeLabel = formatChatTime(msg.createdAt);
                  return (
                    <div
                      key={msg.id}
                      className={`flex items-end gap-2.5 ${
                        isUser ? 'justify-start' : 'justify-end'
                      }`}
                    >
                      {isUser && (
                        <div
                          title="شما"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white shadow-2xs"
                        >
                          <User className="h-4 w-4" />
                        </div>
                      )}

                      <div
                        className={`flex max-w-[82%] flex-col gap-1 ${
                          isUser ? 'items-start' : 'items-end'
                        }`}
                      >
                        <div className="flex items-center gap-2 px-1 text-[10px] font-semibold text-slate-500">
                          <span>{isUser ? 'شما' : 'مشاور تصمیم'}</span>
                          {timeLabel && (
                            <span className="font-normal text-slate-400 tabular-nums">
                              {timeLabel}
                            </span>
                          )}
                        </div>

                        <div
                          className={`rounded-2xl px-4 py-2.5 shadow-2xs ${
                            isUser
                              ? 'rounded-tr-sm bg-slate-900 text-white'
                              : 'rounded-tl-sm border border-slate-200 bg-white text-slate-900'
                          }`}
                        >
                          {isUser ? (
                            <p className="whitespace-pre-wrap text-[13px] leading-6">
                              {msg.content}
                            </p>
                          ) : (
                            <div className="space-y-3">
                              <SafeFormattedText content={msg.content} />

                              {/* Source citations */}
                              {Array.isArray(msg.citations) &&
                                msg.citations.length > 0 && (
                                  <div className="border-t border-slate-100 pt-2">
                                    <div className="mb-1 text-[10px] font-semibold text-slate-500">
                                      منابع استفاده‌شده در این پاسخ:
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {msg.citations.map((c, idx) => (
                                        <span
                                          key={`${c.toolName}-${idx}`}
                                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${
                                            c.sourceType === 'calculation'
                                              ? 'border-sky-200 bg-sky-50 text-sky-900'
                                              : c.sourceType === 'user_input'
                                                ? 'border-amber-200 bg-amber-50 text-amber-900'
                                                : 'border-slate-200 bg-slate-50 text-slate-700'
                                          }`}
                                        >
                                          <span>
                                            {c.sourceType === 'calculation'
                                              ? 'محاسبه قطعی'
                                              : c.sourceType === 'user_input'
                                                ? 'ورودی کاربر'
                                                : 'داده ثبت‌شده'}
                                            :
                                          </span>
                                          <span>{c.label}</span>
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                )}

                              {/* Pending update explicit confirmation card */}
                              {msg.pendingUpdate && (
                                <div
                                  className={`rounded-lg border p-3 ${
                                    msg.pendingUpdate.status === 'confirmed'
                                      ? 'border-emerald-200 bg-emerald-50'
                                      : msg.pendingUpdate.status === 'rejected'
                                        ? 'border-slate-200 bg-slate-100'
                                        : 'border-sky-300 bg-sky-50/70'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="text-xs font-bold text-slate-900">
                                      پیشنهاد به‌روزرسانی مفروضات پروفایل
                                    </div>
                                    {msg.pendingUpdate.status === 'confirmed' && (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800">
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        ذخیره شد
                                      </span>
                                    )}
                                    {msg.pendingUpdate.status === 'rejected' && (
                                      <span className="text-[11px] font-medium text-slate-600">
                                        رد شد
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 text-xs text-slate-700">
                                    {msg.pendingUpdate.summary}
                                  </p>
                                  <dl className="mt-2 grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2">
                                    {Object.entries(
                                      msg.pendingUpdate.proposedChanges
                                    ).map(([k, v]) => (
                                      <div
                                        key={k}
                                        className="rounded border border-white/80 bg-white/80 px-2 py-1"
                                      >
                                        <dt className="text-slate-500">
                                          {FIELD_LABELS[k] ?? k}
                                        </dt>
                                        <dd className="font-bold text-slate-900 tabular-nums">
                                          {formatProposedValue(k, v, targetCurrency)}
                                        </dd>
                                      </div>
                                    ))}
                                  </dl>

                                  {msg.pendingUpdate.status === 'pending' &&
                                    activeThreadId && (
                                      <div className="mt-3 flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          disabled={resolvingMessageId === msg.id}
                                          onClick={() =>
                                            void handleResolvePendingUpdate(
                                              activeThreadId,
                                              msg.id,
                                              msg,
                                              'confirm'
                                            )
                                          }
                                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                                        >
                                          <Check className="h-3.5 w-3.5" />
                                          {resolvingMessageId === msg.id
                                            ? 'در حال ذخیره...'
                                            : 'تأیید و ذخیره در پروفایل'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={resolvingMessageId === msg.id}
                                          onClick={() =>
                                            void handleResolvePendingUpdate(
                                              activeThreadId,
                                              msg.id,
                                              msg,
                                              'reject'
                                            )
                                          }
                                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                          رد پیشنهاد
                                        </button>
                                      </div>
                                    )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {!isUser && (
                        <div
                          title="مشاور تصمیم"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-2xs"
                        >
                          <Scale className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {sending && (
                <div className="flex items-end justify-end gap-2.5">
                  <div className="flex flex-col items-end gap-1">
                    <span className="px-1 text-[10px] font-semibold text-slate-500">
                      مشاور تصمیم
                    </span>
                    <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-2xs">
                      <span className="flex items-center gap-1">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.2s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.1s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" />
                      </span>
                      <span>در حال بررسی داده‌ها و محاسبه قطعی...</span>
                    </div>
                  </div>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-2xs">
                    <Scale className="h-4 w-4" />
                  </div>
                </div>
              )}
            </div>

            {chatError && (
              <div className="mx-4 mb-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{chatError}</span>
              </div>
            )}

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="border-t border-slate-200 p-3"
            >
              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={draft}
                  disabled={!selectedTarget || sending}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                  placeholder="سؤال خود را بنویسید (مثلاً: اگر یک پیشنهاد ۱۵ میلیاردی با دو قسط داشته باشم بفروشم یا نگه دارم؟)"
                  className="flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-5 text-slate-900 focus:border-sky-700 focus:outline-none disabled:bg-slate-50"
                />
                <button
                  type="submit"
                  disabled={!selectedTarget || sending || !draft.trim()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  ارسال
                </button>
              </div>
            </form>
          </section>

          {/* Right Analysis & Inputs Column */}
          <aside className="rounded-xl border border-slate-200 bg-white xl:col-span-5">
            <div className="grid grid-cols-3 border-b border-slate-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setActiveSideTab('calc')}
                className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-3 transition ${
                  activeSideTab === 'calc'
                    ? 'border-slate-900 bg-slate-50 text-slate-950'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Calculator className="h-3.5 w-3.5" />
                محاسبه قطعی
              </button>
              <button
                type="button"
                onClick={() => setActiveSideTab('profile')}
                className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-3 transition ${
                  activeSideTab === 'profile'
                    ? 'border-slate-900 bg-slate-50 text-slate-950'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                مفروضات
              </button>
              <button
                type="button"
                onClick={() => setActiveSideTab('evidence')}
                className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-3 transition ${
                  activeSideTab === 'evidence'
                    ? 'border-slate-900 bg-slate-50 text-slate-950'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                شواهد بازار
              </button>
            </div>

            <div className="max-h-[700px] overflow-y-auto p-4">
              {/* Tab 1: Deterministic calculation */}
              {activeSideTab === 'calc' && (
                <div className="space-y-3 text-xs">
                  {signalBanner && (
                    <div
                      className={`rounded-lg border px-3 py-2 font-bold ${signalBanner.cls}`}
                    >
                      {signalBanner.title}
                    </div>
                  )}

                  {!comparison ? (
                    <p className="py-8 text-center text-slate-500">
                      در حال بارگذاری محاسبات...
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                          <div className="text-[11px] text-slate-500">
                            موجودی نقد خزانه
                          </div>
                          <div className="mt-1 font-bold text-slate-900 tabular-nums">
                            {formatCurrencyValue(liquidCashTotal, targetCurrency)}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                          <div className="text-[11px] text-slate-500">
                            نقدینگی قابل مصرف
                          </div>
                          <div className="mt-1 font-bold text-slate-900 tabular-nums">
                            {comparison.usableCashStart !== null
                              ? formatCurrencyValue(
                                  comparison.usableCashStart,
                                  targetCurrency
                                )
                              : '—'}
                          </div>
                        </div>

                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5">
                          <div className="text-[11px] text-emerald-800">
                            خالص عواید فروش فوری
                          </div>
                          <div className="mt-1 font-bold text-emerald-950 tabular-nums">
                            {comparison.sellNow
                              ? formatCurrencyValue(
                                  comparison.sellNow.netProceeds,
                                  targetCurrency
                                )
                              : 'ثبت نشده'}
                          </div>
                          {comparison.sellNow?.presentValueNetProceeds !== null &&
                            comparison.sellNow?.presentValueNetProceeds !==
                              undefined && (
                              <div className="mt-0.5 text-[10px] text-emerald-800 tabular-nums">
                                ارزش فعلی:{' '}
                                {formatCurrencyValue(
                                  comparison.sellNow.presentValueNetProceeds,
                                  targetCurrency
                                )}
                              </div>
                            )}
                        </div>

                        <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-2.5">
                          <div className="text-[11px] text-sky-800">
                            مانده نقد پایان افق نگهداری
                          </div>
                          <div className="mt-1 font-bold text-sky-950 tabular-nums">
                            {comparison.hold
                              ? formatCurrencyValue(
                                  comparison.hold.endingCashBalance,
                                  targetCurrency
                                )
                              : 'ثبت نشده'}
                          </div>
                          {comparison.comparisonDateJalali && (
                            <div className="mt-0.5 text-[10px] text-sky-800">
                              تا {formatJalaliDisplay(comparison.comparisonDateJalali)}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Earliest Shortfall */}
                      <div
                        className={`rounded-lg border p-3 ${
                          comparison.hold?.earliestShortfall
                            ? 'border-red-200 bg-red-50'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <div className="text-[11px] font-bold text-slate-800">
                          اولین کسری نقدینگی در سناریوی نگهداری
                        </div>
                        {comparison.hold?.earliestShortfall ? (
                          <div className="mt-1 space-y-0.5 text-red-900">
                            <div className="font-extrabold tabular-nums">
                              {formatCurrencyValue(
                                comparison.hold.earliestShortfall.amount,
                                targetCurrency
                              )}{' '}
                              در تاریخ{' '}
                              {formatJalaliDisplay(
                                comparison.hold.earliestShortfall.dateJalali
                              )}
                            </div>
                            <div className="text-[11px]">
                              عامل: {comparison.hold.earliestShortfall.trigger}
                            </div>
                          </div>
                        ) : (
                          <div className="mt-1 text-slate-600">
                            {comparison.hold
                              ? 'در این افق زمانی کسری نقدینگی شناسایی نشد.'
                              : 'برای بررسی کسری نقدینگی، افق نگهداری را مشخص کنید.'}
                          </div>
                        )}
                      </div>

                      {/* Break-even future sale price */}
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="text-[11px] font-bold text-slate-800">
                          قیمت فروش سر‌به‌سر در آینده (هم‌ارزش فروش فوری)
                        </div>
                        {comparison.breakEvenFutureSalePrice !== null ? (
                          <div className="mt-1 font-extrabold text-slate-950 tabular-nums">
                            {formatCurrencyValue(
                              comparison.breakEvenFutureSalePrice,
                              targetCurrency
                            )}
                          </div>
                        ) : (
                          <div className="mt-1 text-[11px] text-amber-800">
                            {comparison.breakEvenUnavailableReason ||
                              'نیازمند نرخ تنزیل و پیشنهاد خرید رسمی است.'}
                          </div>
                        )}
                      </div>

                      {/* Late payment sensitivity */}
                      {comparison.latePaymentSensitivity.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-slate-800">
                            تحلیل حساسیت به تأخیر پرداخت‌ها
                          </div>
                          <div className="overflow-x-auto rounded-lg border border-slate-200">
                            <table className="w-full text-right text-[11px]">
                              <thead className="bg-slate-50 text-slate-600">
                                <tr>
                                  <th className="px-2 py-1.5 font-semibold">
                                    سناریو
                                  </th>
                                  <th className="px-2 py-1.5 font-semibold">
                                    اولین کسری
                                  </th>
                                  <th className="px-2 py-1.5 font-semibold">
                                    اثر ارزش فعلی
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {comparison.latePaymentSensitivity.map((s, idx) => (
                                  <tr key={idx}>
                                    <td className="px-2 py-1.5 text-slate-800">
                                      {s.label}
                                    </td>
                                    <td className="px-2 py-1.5 tabular-nums">
                                      {s.earliestShortfall
                                        ? `${formatCurrencyValue(
                                            s.earliestShortfall.amount,
                                            targetCurrency
                                          )} (${formatJalaliDisplay(
                                            s.earliestShortfall.dateJalali
                                          )})`
                                        : 'ندارد'}
                                    </td>
                                    <td className="px-2 py-1.5 tabular-nums text-slate-700">
                                      {s.presentValueImpact !== 0
                                        ? formatCurrencyValue(
                                            s.presentValueImpact,
                                            targetCurrency
                                          )
                                        : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Missing inputs */}
                      {comparison.missingFields.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                          <div className="text-[11px] font-bold text-amber-900">
                            فیلدهای ناقص برای محاسبه کامل:
                          </div>
                          <ul className="mt-1 list-inside list-disc space-y-0.5 text-[11px] text-amber-900">
                            {comparison.missingFields.map((f) => (
                              <li key={f}>{f}</li>
                            ))}
                          </ul>
                          <button
                            type="button"
                            onClick={() => setActiveSideTab('profile')}
                            className="mt-2 font-bold text-amber-950 underline"
                          >
                            تکمیل در تب مفروضات
                          </button>
                        </div>
                      )}

                      {/* Warnings */}
                      {comparison.warnings.length > 0 && (
                        <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-700">
                          {comparison.warnings.map((w, i) => (
                            <p key={i}>• {w}</p>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Tab 2: Profile & assumptions */}
              {activeSideTab === 'profile' && (
                <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
                  {selectedTarget?.targetType === 'project' ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                      واحد پول این پروژه به‌صورت خودکار از تنظیمات پروژه پیروی می‌کند:{' '}
                      <strong className="text-slate-900">{targetCurrency}</strong>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        واحد پول ملک خزانه
                      </label>
                      <select
                        value={profileForm.currency}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            currency: e.target.value as ProjectCurrency,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="تومان">تومان</option>
                        <option value="ریال">ریال</option>
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        درآمد اجاره ماهانه
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.monthlyRentIncome}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            monthlyRentIncome: e.target.value,
                          }))
                        }
                        placeholder="مثلاً 0 یا 25000000"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                      {formatHintMoney(profileForm.monthlyRentIncome, targetCurrency) && (
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {formatHintMoney(profileForm.monthlyRentIncome, targetCurrency)}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        هزینه نگهداری ماهانه
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.monthlyHoldingCost}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            monthlyHoldingCost: e.target.value,
                          }))
                        }
                        placeholder="شارژ، نگهبانی، مالیات"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                      {formatHintMoney(profileForm.monthlyHoldingCost, targetCurrency) && (
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {formatHintMoney(profileForm.monthlyHoldingCost, targetCurrency)}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        هزینه باقی‌مانده ساخت
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.remainingConstructionCost}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            remainingConstructionCost: e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                      {formatHintMoney(
                        profileForm.remainingConstructionCost,
                        targetCurrency
                      ) && (
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {formatHintMoney(
                            profileForm.remainingConstructionCost,
                            targetCurrency
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        نقدینگی متعهدشده / بلوکه
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.committedCashAmount}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            committedCashAmount: e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                      {formatHintMoney(
                        profileForm.committedCashAmount,
                        targetCurrency
                      ) && (
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {formatHintMoney(
                            profileForm.committedCashAmount,
                            targetCurrency
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        نرخ تنزیل سالانه (٪)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.annualDiscountRatePercent}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            annualDiscountRatePercent: e.target.value,
                          }))
                        }
                        placeholder="مثلاً 35"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        درصد هزینه فروش (٪)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.sellingCostPercent}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            sellingCostPercent: e.target.value,
                          }))
                        }
                        placeholder="مثلاً 2"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        افق نگهداری (ماه)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={profileForm.holdingHorizonMonths}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            holdingHorizonMonths: e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        سهم مالکیت (٪)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.ownershipSharePercent}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            ownershipSharePercent: e.target.value,
                          }))
                        }
                        placeholder="مثلاً 100"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600">
                        نرخ رشد سالانه فرضی (اختیاری — فقط برای سناریو)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.expectedAnnualAppreciationPercent}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            expectedAnnualAppreciationPercent: e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Alternative opportunity */}
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] font-bold text-slate-800">
                      فرصت سرمایه‌گذاری جایگزین (اختیاری)
                    </div>
                    <input
                      type="text"
                      value={profileForm.altTitle}
                      onChange={(e) =>
                        setProfileForm((p) => ({ ...p, altTitle: e.target.value }))
                      }
                      placeholder="عنوان فرصت جایگزین (مثلاً خرید زمین در منطقه ...)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.altCapitalRequired}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            altCapitalRequired: e.target.value,
                          }))
                        }
                        placeholder="سرمایه مورد نیاز"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={profileForm.altAnnualReturnPercent}
                        onChange={(e) =>
                          setProfileForm((p) => ({
                            ...p,
                            altAnnualReturnPercent: e.target.value,
                          }))
                        }
                        placeholder="بازده سالانه مورد انتظار (٪)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      یادداشت
                    </label>
                    <textarea
                      rows={2}
                      value={profileForm.notes}
                      onChange={(e) =>
                        setProfileForm((p) => ({ ...p, notes: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  {profileNotice && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-[11px] ${
                        profileNotice.type === 'ok'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-red-200 bg-red-50 text-red-900'
                      }`}
                    >
                      {profileNotice.text}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingProfile || !selectedTarget}
                    className="w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {savingProfile
                      ? 'در حال ذخیره...'
                      : 'ذخیره مفروضات و محاسبه مجدد'}
                  </button>
                  {profile?.updatedAt && (
                    <p className="text-center text-[10px] text-slate-400">
                      آخرین ویرایش توسط {profile.updatedBy || 'مدیر'}
                    </p>
                  )}
                </form>
              )}

              {/* Tab 3: Manual market evidence & offers */}
              {activeSideTab === 'evidence' && (
                <div className="space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11px] leading-5 text-slate-600">
                      شواهد بازار فعلاً دستی ثبت می‌شوند. آگهی‌های قیمتی، معاملات واقعی و پیشنهادهای خرید رسمی کاملاً جداگانه نگهداری می‌شوند.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowEvidenceForm((s) => !s)}
                      className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                    >
                      {showEvidenceForm ? 'بستن فرم' : '+ ثبت مورد جدید'}
                    </button>
                  </div>

                  {showEvidenceForm && (
                    <form
                      onSubmit={handleAddEvidence}
                      className="space-y-2.5 rounded-lg border border-slate-300 bg-slate-50 p-3"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <select
                          value={evKind}
                          onChange={(e) =>
                            setEvKind(e.target.value as MarketEvidenceKind)
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                        >
                          <option value="formal_offer">پیشنهاد خرید رسمی</option>
                          <option value="actual_transaction">معامله واقعی</option>
                          <option value="asking_listing">آگهی / قیمت اعلامی</option>
                        </select>
                        <select
                          value={evConfidence}
                          onChange={(e) =>
                            setEvConfidence(
                              e.target.value as MarketEvidenceConfidence
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="high">اطمینان بالا</option>
                          <option value="medium">اطمینان متوسط</option>
                          <option value="low">اطمینان پایین</option>
                        </select>
                      </div>

                      <input
                        type="text"
                        required
                        value={evTitle}
                        onChange={(e) => setEvTitle(e.target.value)}
                        placeholder="عنوان (مثلاً پیشنهاد خریدار نقدی واحد ۱ یا معامله کوچه مجاور)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={evPriceTotal}
                            onChange={(e) => setEvPriceTotal(e.target.value)}
                            placeholder="قیمت کل"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                          />
                          {formatHintMoney(evPriceTotal, evCurrency) && (
                            <div className="mt-0.5 text-[10px] text-slate-500">
                              {formatHintMoney(evPriceTotal, evCurrency)}
                            </div>
                          )}
                        </div>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={evPricePerSqm}
                          onChange={(e) => setEvPricePerSqm(e.target.value)}
                          placeholder="قیمت هر متر مربع"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                        />
                        <input
                          type="text"
                          value={evDate}
                          onChange={(e) => setEvDate(e.target.value)}
                          placeholder="تاریخ شمسی (1405/09/27)"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                        />
                        <select
                          value={evCurrency}
                          onChange={(e) =>
                            setEvCurrency(e.target.value as ProjectCurrency)
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="تومان">تومان</option>
                          <option value="ریال">ریال</option>
                        </select>
                      </div>

                      <input
                        type="text"
                        value={evSourceName}
                        onChange={(e) => setEvSourceName(e.target.value)}
                        placeholder="منبع (مثلاً مشاور املاک، دیوار، تماس مستقیم)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />

                      {evKind === 'formal_offer' && (
                        <div className="space-y-1.5 rounded border border-emerald-200 bg-white p-2">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-900">
                            <span>برنامه مراحل پرداخت خریدار (اختیاری)</span>
                            <button
                              type="button"
                              onClick={() =>
                                setEvSteps((prev) => [
                                  ...prev,
                                  {
                                    title: `قسط ${toPersianDigits(prev.length + 1)}`,
                                    amount: 0,
                                    dueDateJalali: getTodayJalali(),
                                    confirmed: prev.length === 0,
                                  },
                                ])
                              }
                              className="text-sky-700 underline"
                            >
                              + افزودن قسط
                            </button>
                          </div>
                          {evSteps.map((st, idx) => (
                            <div key={idx} className="grid grid-cols-12 gap-1">
                              <input
                                type="text"
                                value={st.title}
                                onChange={(e) =>
                                  setEvSteps((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, title: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="عنوان"
                                className="col-span-4 rounded border border-slate-300 px-1.5 py-1 text-[11px]"
                              />
                              <input
                                type="text"
                                inputMode="decimal"
                                value={st.amount ? String(st.amount) : ''}
                                onChange={(e) =>
                                  setEvSteps((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            amount:
                                              parseInputNumber(e.target.value) ?? 0,
                                          }
                                        : x
                                    )
                                  )
                                }
                                placeholder="مبلغ"
                                className="col-span-4 rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                              />
                              <input
                                type="text"
                                value={st.dueDateJalali}
                                onChange={(e) =>
                                  setEvSteps((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? { ...x, dueDateJalali: e.target.value }
                                        : x
                                    )
                                  )
                                }
                                placeholder="تاریخ"
                                className="col-span-3 rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setEvSteps((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                                className="col-span-1 text-red-600"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {evidenceError && (
                        <div className="text-[11px] text-red-700">{evidenceError}</div>
                      )}

                      <button
                        type="submit"
                        disabled={savingEvidence}
                        className="w-full rounded-lg bg-slate-900 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {savingEvidence ? 'در حال ثبت...' : 'ثبت در شواهد بازار'}
                      </button>
                    </form>
                  )}

                  {(['formal_offer', 'actual_transaction', 'asking_listing'] as const).map(
                    (kind) => {
                      const meta = EVIDENCE_KIND_META[kind];
                      const items = groupedEvidence[kind];
                      return (
                        <div
                          key={kind}
                          className={`rounded-lg border p-2.5 ${meta.border} ${meta.bg}`}
                        >
                          <div className={`text-[11px] font-bold ${meta.text}`}>
                            {meta.label} ({toPersianDigits(items.length)})
                          </div>
                          <p className="text-[10px] text-slate-600">{meta.desc}</p>
                          {items.length === 0 ? (
                            <p className="mt-2 text-[11px] text-slate-500">
                              موردی ثبت نشده است.
                            </p>
                          ) : (
                            <div className="mt-2 space-y-1.5">
                              {items.map((item) => (
                                <div
                                  key={item.id}
                                  className="rounded border border-white/80 bg-white p-2"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900">
                                        {item.title}
                                      </div>
                                      <div className="mt-0.5 text-[11px] text-slate-700 tabular-nums">
                                        {item.priceTotal !== null &&
                                          formatCurrencyValue(
                                            item.priceTotal,
                                            item.currency
                                          )}
                                        {item.pricePerSqm !== null &&
                                          ` · متری ${formatCurrencyValue(
                                            item.pricePerSqm,
                                            item.currency
                                          )}`}
                                      </div>
                                      <div className="mt-0.5 text-[10px] text-slate-500">
                                        {item.evidenceDateJalali &&
                                          formatJalaliDisplay(item.evidenceDateJalali)}
                                        {item.sourceName && ` · منبع: ${item.sourceName}`}
                                      </div>
                                    </div>
                                    {confirmDeleteEvidenceId === item.id ? (
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleDeleteEvidence(item.id)
                                          }
                                          className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                                        >
                                          حذف
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setConfirmDeleteEvidenceId(null)
                                          }
                                          className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px]"
                                        >
                                          لغو
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setConfirmDeleteEvidenceId(item.id)
                                        }
                                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
