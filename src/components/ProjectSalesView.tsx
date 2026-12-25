'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  Edit3,
  LayoutGrid,
  Layers,
  Plus,
  Search,
  Settings2,
  ShoppingBag,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  Counterparty,
  PricingVersion,
  ProjectBuyerAccount,
  ProjectSaleConfig,
  ProjectSaleOrder,
  ProjectSalePaymentStatus,
  ProjectSalePaymentStep,
  ProjectSaleUnit,
  ProjectSellQueueEntry,
  ProjectSellQueueStatus,
  ProjectWaitlistEntry,
  ProjectWaitlistStatus,
} from '../types/app';
import { formatJalaliDisplay, toPersianDigits } from '../utils/jalali';
import {
  formatCurrencyValue,
  formatNumberFa,
  formatPercentFa,
  parseStrictNumericInput,
} from '../utils/pricing';
import {
  applyInterestPercent,
  computeAllProjectsSalesOverview,
  computeBuybackAlarmStatus,
  computeLatestVersionCostBasis,
  computePricePerSqmFromTotal,
  computeProjectSalesSummary,
  computeUnitSoldSummary,
  getLatestPricingVersionForProject,
  getUnitEffectivePrice,
  getUnitSalePrice,
  resolveAreaPerShare,
  resolveEffectiveProjectSaleConfig,
} from '../utils/projectSales';
import { ConfirmModal } from './ConfirmModal';
import {
  BulkUnitsSetupModal,
  BuyerAccountModal,
  CreateSaleOrderModal,
  EditSaleOrderModal,
  OrderPaymentModal,
  SaleConfigModal,
  SaleUnitModal,
  SellQueueModal,
  WaitlistModal,
} from './ProjectSalesModals';

type ViewMode = 'overview' | 'project';
type ProjectSalesTab = 'units_shares' | 'shareholders' | 'waitlist' | 'buyers';

const WAITLIST_STATUS_LABELS: Record<ProjectWaitlistStatus, string> = {
  waiting: 'در صف انتظار',
  contacted: 'تماس گرفته شد',
  converted: 'تبدیل به خرید',
  canceled: 'انصراف',
};

const SELL_QUEUE_STATUS_LABELS: Record<ProjectSellQueueStatus, string> = {
  waiting: 'در صف فروش',
  matched: 'تطبیق‌یافته',
  sold: 'فروخته‌شده / بازخرید',
  canceled: 'انصراف',
};

const PAYMENT_STATUS_LABELS: Record<ProjectSalePaymentStatus, string> = {
  paid: 'تسویه کامل',
  partial: 'پرداخت مرحله‌ای',
  pending: 'در انتظار پرداخت',
};

export function ProjectSalesView() {
  const { user, getAuthHeaders } = useAuth();
  const {
    projects,
    activeProjectId,
    setActiveProjectId,
    projectVersions,
    counterparties: workspaceCounterparties,
    refreshCounterpartiesData,
  } = useWorkspace();

  const [viewMode, setViewMode] = useState<ViewMode>('overview');
  const [activeTab, setActiveTab] = useState<ProjectSalesTab>('units_shares');
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(
    activeProjectId ?? projects[0]?.id ?? null
  );

  const [configs, setConfigs] = useState<ProjectSaleConfig[]>([]);
  const [units, setUnits] = useState<ProjectSaleUnit[]>([]);
  const [buyers, setBuyers] = useState<ProjectBuyerAccount[]>([]);
  const [salesCounterparties, setSalesCounterparties] = useState<Counterparty[]>([]);
  const [orders, setOrders] = useState<ProjectSaleOrder[]>([]);
  const [waitlist, setWaitlist] = useState<ProjectWaitlistEntry[]>([]);
  const [sellQueue, setSellQueue] = useState<ProjectSellQueueEntry[]>([]);
  const [latestVersions, setLatestVersions] = useState<PricingVersion[]>([]);

  const [draftInterestInput, setDraftInterestInput] = useState<string>('0');
  const [savingInterest, setSavingInterest] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [scaffoldingUnits, setScaffoldingUnits] = useState(false);

  // Filters / search
  const [buyerSearch, setBuyerSearch] = useState('');
  const [queueSection, setQueueSection] = useState<'buy' | 'sell'>('buy');
  const [waitlistFilter, setWaitlistFilter] = useState<
    'active' | 'all' | 'converted'
  >('active');
  const [sellQueueFilter, setSellQueueFilter] = useState<
    'active' | 'all' | 'sold'
  >('active');
  const [orderSearch, setOrderSearch] = useState('');

  // Modals
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [bulkUnitsModalOpen, setBulkUnitsModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<ProjectSaleUnit | null>(null);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [orderModalMode, setOrderModalMode] = useState<'share' | 'unit'>('share');
  const [orderModalUnitId, setOrderModalUnitId] = useState<number | null>(null);
  const [editingOrder, setEditingOrder] = useState<ProjectSaleOrder | null>(null);
  const [convertingWaitlist, setConvertingWaitlist] =
    useState<ProjectWaitlistEntry | null>(null);
  const [waitlistModalOpen, setWaitlistModalOpen] = useState(false);
  const [sellQueueModalOpen, setSellQueueModalOpen] = useState(false);
  const [editingSellQueueEntry, setEditingSellQueueEntry] =
    useState<ProjectSellQueueEntry | null>(null);
  const [prefillSellQueueOrder, setPrefillSellQueueOrder] =
    useState<ProjectSaleOrder | null>(null);
  const [buyerModalOpen, setBuyerModalOpen] = useState(false);
  const [editingBuyer, setEditingBuyer] = useState<ProjectBuyerAccount | null>(
    null
  );
  const [paymentModalOrder, setPaymentModalOrder] =
    useState<ProjectSaleOrder | null>(null);

  const [confirmState, setConfirmState] = useState<
    | { kind: 'cancel_order'; order: ProjectSaleOrder }
    | { kind: 'delete_order'; order: ProjectSaleOrder }
    | { kind: 'delete_unit'; unit: ProjectSaleUnit }
    | { kind: 'delete_waitlist'; entry: ProjectWaitlistEntry }
    | { kind: 'delete_sell_queue'; entry: ProjectSellQueueEntry }
    | null
  >(null);

  useEffect(() => {
    if (projects.length === 0) {
      setSelectedProjectId(null);
      return;
    }
    if (activeProjectId && projects.some((p) => p.id === activeProjectId)) {
      setSelectedProjectId(activeProjectId);
      return;
    }
    if (
      selectedProjectId === null ||
      !projects.some((p) => p.id === selectedProjectId)
    ) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, activeProjectId, selectedProjectId]);

  const fetchSalesData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/project-sales', {
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(data?.error || 'خطا در دریافت اطلاعات فروش پروژه‌ها.');
        return;
      }
      setConfigs(Array.isArray(data.configs) ? data.configs : []);
      setUnits(Array.isArray(data.units) ? data.units : []);
      setBuyers(Array.isArray(data.buyers) ? data.buyers : []);
      setSalesCounterparties(
        Array.isArray(data.counterparties) ? data.counterparties : []
      );
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      setWaitlist(Array.isArray(data.waitlist) ? data.waitlist : []);
      setSellQueue(Array.isArray(data.sellQueue) ? data.sellQueue : []);
      setLatestVersions(
        Array.isArray(data.latestVersions) ? data.latestVersions : []
      );
    } catch {
      setLoadError('ارتباط با سرور فروش پروژه‌ها برقرار نشد.');
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void fetchSalesData();
  }, [fetchSalesData]);

  const mergedCounterparties = useMemo(() => {
    const map = new Map<number, Counterparty>();
    for (const cp of salesCounterparties) {
      map.set(cp.id, cp);
    }
    for (const cp of workspaceCounterparties) {
      map.set(cp.id, cp);
    }
    return Array.from(map.values()).sort((a, b) =>
      a.fullName.localeCompare(b.fullName, 'fa')
    );
  }, [salesCounterparties, workspaceCounterparties]);

  const mergedLatestVersions = useMemo(() => {
    const map = new Map<number, PricingVersion>();
    for (const v of latestVersions) {
      const prev = map.get(v.projectId);
      if (!prev || v.id > prev.id) {
        map.set(v.projectId, v);
      }
    }
    for (const v of projectVersions) {
      const prev = map.get(v.projectId);
      if (!prev || v.id > prev.id) {
        map.set(v.projectId, v);
      }
    }
    return Array.from(map.values());
  }, [latestVersions, projectVersions]);

  const portfolioOverview = useMemo(
    () =>
      computeAllProjectsSalesOverview({
        projects,
        configs,
        units,
        orders,
        waitlist,
        buyers,
        versions: mergedLatestVersions,
      }),
    [projects, configs, units, orders, waitlist, buyers, mergedLatestVersions]
  );

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null,
    [projects, selectedProjectId]
  );

  const selectedLatestVersion = useMemo(
    () =>
      selectedProject
        ? getLatestPricingVersionForProject(
            selectedProject.id,
            mergedLatestVersions
          )
        : null,
    [selectedProject, mergedLatestVersions]
  );

  const selectedConfig = useMemo(() => {
    if (!selectedProject) return null;
    const rawCfg =
      configs.find((c) => c.projectId === selectedProject.id) ?? null;
    return resolveEffectiveProjectSaleConfig(
      selectedProject,
      rawCfg,
      user?.userId ?? 0,
      selectedLatestVersion
    );
  }, [selectedProject, configs, user, selectedLatestVersion]);

  useEffect(() => {
    if (!selectedConfig) {
      setDraftInterestInput('0');
      return;
    }
    setDraftInterestInput(String(selectedConfig.interestPercent ?? 0));
  }, [selectedProject?.id, selectedConfig]);

  const draftInterestPercent = useMemo(() => {
    const parsed = parseStrictNumericInput(draftInterestInput);
    if (
      parsed !== null &&
      Number.isFinite(parsed) &&
      parsed >= 0 &&
      parsed <= 1000
    ) {
      return Math.round(parsed * 100) / 100;
    }
    return selectedConfig?.interestPercent ?? 0;
  }, [draftInterestInput, selectedConfig?.interestPercent]);

  const liveSelectedConfig = useMemo(() => {
    if (!selectedConfig) return null;
    return {
      ...selectedConfig,
      interestPercent: draftInterestPercent,
    };
  }, [selectedConfig, draftInterestPercent]);

  const selectedVersionCostBasis = useMemo(() => {
    if (!selectedProject) return null;
    return computeLatestVersionCostBasis(
      selectedProject,
      selectedLatestVersion,
      liveSelectedConfig?.totalShares
    );
  }, [selectedProject, selectedLatestVersion, liveSelectedConfig?.totalShares]);

  const selectedSummary = useMemo(() => {
    if (!selectedProject || !liveSelectedConfig) return null;
    return computeProjectSalesSummary({
      project: selectedProject,
      config: liveSelectedConfig,
      units,
      orders,
      waitlist,
      buyers,
      latestVersion: selectedLatestVersion,
    });
  }, [
    selectedProject,
    liveSelectedConfig,
    units,
    orders,
    waitlist,
    buyers,
    selectedLatestVersion,
  ]);

  const projectUnits = useMemo(
    () =>
      selectedProject
        ? units
            .filter((u) => u.projectId === selectedProject.id)
            .sort((a, b) => a.floorNumber - b.floorNumber || a.id - b.id)
        : [],
    [units, selectedProject]
  );

  const projectOrders = useMemo(
    () =>
      selectedProject
        ? orders.filter((o) => o.projectId === selectedProject.id)
        : [],
    [orders, selectedProject]
  );

  const projectWaitlist = useMemo(
    () =>
      selectedProject
        ? waitlist.filter((w) => w.projectId === selectedProject.id)
        : [],
    [waitlist, selectedProject]
  );

  const projectSellQueue = useMemo(
    () =>
      selectedProject
        ? sellQueue.filter((s) => s.projectId === selectedProject.id)
        : [],
    [sellQueue, selectedProject]
  );

  const activeProjectShareOrders = useMemo(
    () =>
      projectOrders.filter(
        (o) => o.status === 'active' && o.saleType === 'share'
      ),
    [projectOrders]
  );

  const activeSellQueueCount = useMemo(
    () =>
      projectSellQueue.filter(
        (s) => s.status === 'waiting' || s.status === 'matched'
      ).length,
    [projectSellQueue]
  );

  const urgentBuybackSummary = useMemo(() => {
    const orderAlarms: Array<{
      id: number;
      name: string;
      status: ReturnType<typeof computeBuybackAlarmStatus>;
    }> = [];
    for (const o of activeProjectShareOrders) {
      const alarm = computeBuybackAlarmStatus({
        commitmentDateJalali: o.buybackCommitmentDateJalali,
        alarmDaysBefore: o.buybackAlarmDaysBefore,
      });
      if (alarm.isUrgent) {
        orderAlarms.push({ id: o.id, name: o.buyerName, status: alarm });
      }
    }

    const queueAlarms: Array<{
      id: number;
      name: string;
      status: ReturnType<typeof computeBuybackAlarmStatus>;
    }> = [];
    for (const s of projectSellQueue) {
      if (s.status === 'sold' || s.status === 'canceled') continue;
      const alarm = computeBuybackAlarmStatus({
        commitmentDateJalali: s.commitmentDateJalali,
        alarmDaysBefore: s.alarmDaysBefore,
      });
      if (alarm.isUrgent) {
        queueAlarms.push({ id: s.id, name: s.sellerName, status: alarm });
      }
    }

    return {
      orderAlarms,
      queueAlarms,
      totalCount: orderAlarms.length + queueAlarms.length,
    };
  }, [activeProjectShareOrders, projectSellQueue]);

  const buyerMap = useMemo(() => {
    const map = new Map<number, ProjectBuyerAccount>();
    for (const b of buyers) map.set(b.id, b);
    return map;
  }, [buyers]);

  const switchToProject = (projectId: number) => {
    setSelectedProjectId(projectId);
    setActiveProjectId(projectId);
    setViewMode('project');
  };

  const showBanner = (tone: 'success' | 'error', text: string) => {
    setActionBanner({ tone, text });
  };

  // Handlers
  const handleSaveConfig = async (
    payload: Record<string, unknown>
  ): Promise<string | null> => {
    const res = await fetch('/api/project-sales', {
      method: 'PUT',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'ذخیره تنظیمات فروش انجام نشد.';
    }
    await fetchSalesData();
    showBanner('success', 'تنظیمات سهام، درصد سود و قیمت‌گذاری طبقات با موفقیت ذخیره شد.');
    return null;
  };

  const handleSaveInterestSettings = async (opts?: {
    interestPercent?: number;
    followLatestVersion?: boolean;
  }) => {
    if (!selectedProject || !selectedConfig || savingInterest) return;
    const parsed =
      opts?.interestPercent !== undefined
        ? opts.interestPercent
        : parseStrictNumericInput(draftInterestInput);
    if (
      parsed === null ||
      !Number.isFinite(parsed) ||
      parsed < 0 ||
      parsed > 1000
    ) {
      showBanner('error', 'درصد سود مورد نظر باید عددی بین ۰ تا ۱۰۰۰ درصد باشد.');
      return;
    }
    const nextInterest = Math.round(parsed * 100) / 100;
    const nextFollow =
      opts?.followLatestVersion !== undefined
        ? opts.followLatestVersion
        : selectedConfig.followLatestVersion !== false;

    setSavingInterest(true);
    try {
      const res = await fetch('/api/project-sales', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: selectedProject.id,
          interestPercent: nextInterest,
          followLatestVersion: nextFollow,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBanner('error', data?.error || 'ذخیره درصد سود فروش انجام نشد.');
        return;
      }
      await fetchSalesData();
      showBanner(
        'success',
        opts?.followLatestVersion !== undefined &&
          opts?.interestPercent === undefined
          ? nextFollow
            ? 'قیمت‌گذاری فروش به‌صورت خودکار از آخرین نسخه قیمت‌ها پیروی می‌کند.'
            : 'تبعیت خودکار از آخرین نسخه قیمت‌ها غیرفعال شد.'
          : `درصد سود مورد نظر روی ${formatPercentFa(nextInterest)} ذخیره شد و قیمت‌های فروش به‌روزرسانی گردید.`
      );
    } finally {
      setSavingInterest(false);
    }
  };

  const handleGenerateUnitsFromProject = async () => {
    if (!selectedProject || scaffoldingUnits) return;
    setScaffoldingUnits(true);
    try {
      const res = await fetch('/api/project-sales/units', {
        method: 'POST',
        credentials: 'include',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: selectedProject.id,
          action: 'generate_from_project',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBanner('error', data?.error || 'ایجاد خودکار واحدها انجام نشد.');
        return;
      }
      await fetchSalesData();
      showBanner(
        'success',
        `واحدهای پروژه «${selectedProject.name}» بر اساس مشخصات طبقات و متراژ ایجاد شد.`
      );
    } finally {
      setScaffoldingUnits(false);
    }
  };

  const handleSaveUnit = async (
    payload: Record<string, unknown>,
    unitId?: number
  ): Promise<string | null> => {
    const res = await fetch('/api/project-sales/units', {
      method: unitId ? 'PATCH' : 'POST',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(unitId ? { ...payload, unitId } : payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'ذخیره واحد انجام نشد.';
    }
    await fetchSalesData();
    showBanner('success', unitId ? 'اطلاعات واحد ویرایش شد.' : 'واحد جدید ثبت شد.');
    return null;
  };

  const handleSaveBulkUnits = async (params: {
    mode: 'create_scaffold' | 'update_existing';
    units: Array<Record<string, unknown>>;
    syncTotalShares: boolean;
  }): Promise<string | null> => {
    if (!selectedProject) return 'پروژه‌ای انتخاب نشده است.';
    const res = await fetch('/api/project-sales/units', {
      method: params.mode === 'create_scaffold' ? 'POST' : 'PUT',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        params.mode === 'create_scaffold'
          ? {
              projectId: selectedProject.id,
              action: 'generate_from_project',
              customUnits: params.units,
              syncTotalShares: params.syncTotalShares,
            }
          : {
              projectId: selectedProject.id,
              units: params.units,
              syncTotalShares: params.syncTotalShares,
            }
      ),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'ذخیره متراژ و مشخصات واحدها انجام نشد.';
    }
    await fetchSalesData();
    showBanner(
      'success',
      params.mode === 'create_scaffold'
        ? `واحدهای پروژه «${selectedProject.name}» با متراژ اختصاصی ثبت شدند.`
        : 'متراژ و مشخصات واحدها با موفقیت به‌روزرسانی شد.'
    );
    return null;
  };

  const handleCreateOrder = async (
    payload: Record<string, unknown>
  ): Promise<string | null> => {
    const res = await fetch('/api/project-sales/orders', {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'ثبت فروش انجام نشد.';
    }
    await Promise.all([
      fetchSalesData(),
      refreshCounterpartiesData().catch(() => {}),
    ]);
    window.dispatchEvent(new CustomEvent('treasury:sync'));
    showBanner('success', 'معامله فروش با موفقیت ثبت و ظرفیت سهام به‌روزرسانی شد.');
    return null;
  };

  const handleUpdateOrderPayment = async (params: {
    orderId: number;
    paidAmount: number;
    paymentStatus: ProjectSalePaymentStatus;
    paymentSteps?: ProjectSalePaymentStep[];
    notes: string;
  }): Promise<string | null> => {
    if (!selectedProject) return 'پروژه‌ای انتخاب نشده است.';
    const res = await fetch('/api/project-sales/orders', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        projectId: selectedProject.id,
        orderId: params.orderId,
        paidAmount: params.paidAmount,
        paymentStatus: params.paymentStatus,
        paymentSteps: params.paymentSteps,
        notes: params.notes,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'به‌روزرسانی پرداخت انجام نشد.';
    }
    await fetchSalesData();
    window.dispatchEvent(new CustomEvent('treasury:sync'));
    showBanner('success', 'وضعیت و مراحل پرداخت قرارداد به‌روزرسانی شد.');
    return null;
  };

  const handleCompleteNextStep = async (orderId: number, stepId: number) => {
    if (!selectedProject) return;
    const res = await fetch('/api/project-sales/orders', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        projectId: selectedProject.id,
        orderId,
        action: 'complete_step',
        stepId,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showBanner('error', data?.error || 'ثبت انجام مرحله پرداخت ناموفق بود.');
      return;
    }
    await fetchSalesData();
    window.dispatchEvent(new CustomEvent('treasury:sync'));
    showBanner('success', 'مرحله پرداخت با موفقیت انجام‌شده ثبت شد.');
  };

  const handleCreateWaitlist = async (
    payload: Record<string, unknown>
  ): Promise<string | null> => {
    const res = await fetch('/api/project-sales/waitlist', {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'ثبت در لیست انتظار انجام نشد.';
    }
    await Promise.all([
      fetchSalesData(),
      refreshCounterpartiesData().catch(() => {}),
    ]);
    showBanner('success', 'درخواست متقاضی در لیست انتظار ثبت شد.');
    return null;
  };

  const handleChangeWaitlistStatus = async (
    entry: ProjectWaitlistEntry,
    status: ProjectWaitlistStatus
  ) => {
    const res = await fetch('/api/project-sales/waitlist', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        projectId: entry.projectId,
        entryId: entry.id,
        status,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showBanner('error', data?.error || 'تغییر وضعیت انجام نشد.');
      return;
    }
    await fetchSalesData();
  };

  const handleEditOrderContract = async (
    payload: Record<string, unknown>
  ): Promise<string | null> => {
    const res = await fetch('/api/project-sales/orders', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...payload,
        action: 'edit_contract',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'ویرایش قرارداد انجام نشد.';
    }
    await Promise.all([
      fetchSalesData(),
      refreshCounterpartiesData().catch(() => {}),
    ]);
    window.dispatchEvent(new CustomEvent('treasury:sync'));
    showBanner('success', 'اطلاعات قرارداد فروش با موفقیت به‌روزرسانی شد.');
    return null;
  };

  const handleSaveSellQueue = async (
    payload: Record<string, unknown>,
    entryId?: number
  ): Promise<string | null> => {
    const res = await fetch('/api/project-sales/sell-queue', {
      method: entryId ? 'PATCH' : 'POST',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(entryId ? { ...payload, entryId } : payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'ذخیره درخواست در صف فروش انجام نشد.';
    }
    await Promise.all([
      fetchSalesData(),
      refreshCounterpartiesData().catch(() => {}),
    ]);
    showBanner(
      'success',
      entryId
        ? 'درخواست صف فروش به‌روزرسانی شد.'
        : 'درخواست فروش سهام در صف فروش ثبت شد.'
    );
    return null;
  };

  const handleChangeSellQueueStatus = async (
    entry: ProjectSellQueueEntry,
    status: ProjectSellQueueStatus
  ) => {
    const res = await fetch('/api/project-sales/sell-queue', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        projectId: entry.projectId,
        entryId: entry.id,
        status,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showBanner('error', data?.error || 'تغییر وضعیت صف فروش انجام نشد.');
      return;
    }
    await fetchSalesData();
  };

  const handleSaveBuyer = async (
    payload: Record<string, unknown>,
    buyerId?: number
  ): Promise<string | null> => {
    const res = await fetch('/api/project-sales/buyers', {
      method: buyerId ? 'PATCH' : 'POST',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buyerId ? { ...payload, buyerId } : payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return data?.error || 'ذخیره حساب خریدار انجام نشد.';
    }
    await Promise.all([
      fetchSalesData(),
      refreshCounterpartiesData().catch(() => {}),
    ]);
    showBanner(
      'success',
      buyerId
        ? 'حساب خریدار در طرف‌حساب‌ها به‌روزرسانی شد.'
        : 'حساب خریدار جدید در طرف‌حساب‌ها ایجاد شد.'
    );
    return null;
  };

  const handleConfirmAction = async () => {
    if (!confirmState) return;
    if (confirmState.kind === 'cancel_order') {
      const res = await fetch('/api/project-sales/orders', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: confirmState.order.projectId,
          orderId: confirmState.order.id,
          action: 'cancel',
        }),
      });
      const data = await res.json().catch(() => ({}));
      setConfirmState(null);
      if (!res.ok) {
        showBanner('error', data?.error || 'لغو قرارداد انجام نشد.');
        return;
      }
      await fetchSalesData();
      window.dispatchEvent(new CustomEvent('treasury:sync'));
      showBanner('success', 'قرارداد لغو، چک‌های مرتبط حذف و سهام/واحد آزاد شد.');
    } else if (confirmState.kind === 'delete_order') {
      const res = await fetch('/api/project-sales/orders', {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: confirmState.order.projectId,
          orderId: confirmState.order.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      setConfirmState(null);
      if (!res.ok) {
        showBanner('error', data?.error || 'حذف قرارداد انجام نشد.');
        return;
      }
      await fetchSalesData();
      window.dispatchEvent(new CustomEvent('treasury:sync'));
      showBanner('success', 'قرارداد و همه چک‌های مرتبط حذف شدند و موجودی به‌روز شد.');
    } else if (confirmState.kind === 'delete_unit') {
      const res = await fetch('/api/project-sales/units', {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: confirmState.unit.projectId,
          unitId: confirmState.unit.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      setConfirmState(null);
      if (!res.ok) {
        showBanner('error', data?.error || 'حذف واحد انجام نشد.');
        return;
      }
      await fetchSalesData();
      showBanner('success', 'واحد حذف شد.');
    } else if (confirmState.kind === 'delete_waitlist') {
      const res = await fetch('/api/project-sales/waitlist', {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: confirmState.entry.projectId,
          entryId: confirmState.entry.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      setConfirmState(null);
      if (!res.ok) {
        showBanner('error', data?.error || 'حذف از لیست انتظار انجام نشد.');
        return;
      }
      await fetchSalesData();
      showBanner('success', 'رکورد لیست انتظار حذف شد.');
    } else if (confirmState.kind === 'delete_sell_queue') {
      const res = await fetch('/api/project-sales/sell-queue', {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: confirmState.entry.projectId,
          entryId: confirmState.entry.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      setConfirmState(null);
      if (!res.ok) {
        showBanner('error', data?.error || 'حذف از صف فروش انجام نشد.');
        return;
      }
      await fetchSalesData();
      showBanner('success', 'رکورد صف فروش حذف شد.');
    }
  };

  // Filtered lists
  const filteredWaitlist = useMemo(() => {
    return projectWaitlist.filter((w) => {
      if (waitlistFilter === 'active') {
        return w.status === 'waiting' || w.status === 'contacted';
      }
      if (waitlistFilter === 'converted') {
        return w.status === 'converted';
      }
      return true;
    });
  }, [projectWaitlist, waitlistFilter]);

  const filteredSellQueue = useMemo(() => {
    return projectSellQueue.filter((s) => {
      if (sellQueueFilter === 'active') {
        return s.status === 'waiting' || s.status === 'matched';
      }
      if (sellQueueFilter === 'sold') {
        return s.status === 'sold';
      }
      return true;
    });
  }, [projectSellQueue, sellQueueFilter]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return projectOrders;
    return projectOrders.filter(
      (o) =>
        o.buyerName.toLowerCase().includes(q) ||
        o.buyerPhone.includes(q) ||
        o.unitTitle.toLowerCase().includes(q)
    );
  }, [projectOrders, orderSearch]);

  const buyerStatsMap = useMemo(() => {
    const stats = new Map<
      number,
      { totalShares: number; ownedUnits: number; waitlistCount: number; projectsCount: number }
    >();
    const projectIdsPerBuyer = new Map<number, Set<number>>();

    for (const o of orders) {
      if (o.status === 'canceled') continue;
      const cur = stats.get(o.buyerId) ?? {
        totalShares: 0,
        ownedUnits: 0,
        waitlistCount: 0,
        projectsCount: 0,
      };
      cur.totalShares += o.sharesCount;
      if (o.saleType === 'unit') cur.ownedUnits += 1;
      stats.set(o.buyerId, cur);

      const pSet = projectIdsPerBuyer.get(o.buyerId) ?? new Set<number>();
      pSet.add(o.projectId);
      projectIdsPerBuyer.set(o.buyerId, pSet);
    }

    for (const w of waitlist) {
      if (w.status === 'waiting' || w.status === 'contacted') {
        const cur = stats.get(w.buyerId) ?? {
          totalShares: 0,
          ownedUnits: 0,
          waitlistCount: 0,
          projectsCount: 0,
        };
        cur.waitlistCount += 1;
        stats.set(w.buyerId, cur);
      }
    }

    for (const [bId, pSet] of projectIdsPerBuyer.entries()) {
      const cur = stats.get(bId);
      if (cur) cur.projectsCount = pSet.size;
    }

    return stats;
  }, [orders, waitlist]);

  const filteredBuyers = useMemo(() => {
    const q = buyerSearch.trim().toLowerCase();
    if (!q) return buyers;
    return buyers.filter(
      (b) =>
        b.fullName.toLowerCase().includes(q) ||
        b.phone.includes(q) ||
        b.nationalId.includes(q)
    );
  }, [buyers, buyerSearch]);

  if (projects.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <Building2 className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="mt-3 text-base font-bold text-slate-900">
          ابتدا یک پروژه تعریف کنید
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          اطلاعات فروش سهمی و واحدی مستقیماً از مشخصات پروژه‌های ثبت‌شده استفاده می‌کند.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Bar: Same-Page Switcher (All Projects Overview vs Specific Project) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              فروش پروژه، سهام‌داری و لیست انتظار
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              فروش پروژه‌ها به‌صورت سهمی (نرخ ثابت هر سهم) یا فروش واحد کامل (قیمت متغیر بر اساس طبقه) با استفاده از مشخصات ثبت‌شده پروژه‌ها
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="نمای صفحه فروش"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'overview'}
                onClick={() => setViewMode('overview')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === 'overview'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                نمای کلی همه پروژه‌ها
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'project'}
                onClick={() => setViewMode('project')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === 'project'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                مدیریت پروژهٔ انتخابی
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="sales-project-switcher" className="sr-only">
                تغییر پروژه در بخش فروش
              </label>
              <select
                id="sales-project-switcher"
                value={selectedProject?.id ?? ''}
                onChange={(e) => {
                  const nextId = Number(e.target.value);
                  if (nextId) switchToProject(nextId);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Quick project chips strip for instant 1-click switching */}
        {projects.length > 1 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
              <ArrowLeftRight className="h-3.5 w-3.5" />
              سوئیچ سریع پروژه:
            </span>
            {portfolioOverview.summaries.map((s) => {
              const isCurrent =
                viewMode === 'project' && selectedProject?.id === s.projectId;
              return (
                <button
                  key={s.projectId}
                  type="button"
                  onClick={() => switchToProject(s.projectId)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors tabular-nums ${
                    isCurrent
                      ? 'border-sky-700 bg-sky-50 text-sky-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{s.projectName}</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {formatNumberFa(s.totalSharesSold)}/{formatNumberFa(s.totalShares)} سهم
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {actionBanner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            actionBanner.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="font-semibold underline"
          >
            بستن
          </button>
        </div>
      )}

      {loadError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void fetchSalesData()}
            className="rounded-lg border border-red-300 bg-white px-3 py-1 font-semibold text-red-800 hover:bg-red-100"
          >
            تلاش مجدد
          </button>
        </div>
      )}

      {loading && configs.length === 0 && orders.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
          در حال بارگذاری اطلاعات فروش و سهامداران...
        </div>
      ) : viewMode === 'overview' ? (
        /* ==================== MODE A: ALL PROJECTS OVERVIEW ==================== */
        <div className="space-y-6">
          {/* Portfolio Totals */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                کل سهام فروخته‌شده همه پروژه‌ها
              </div>
              <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                <span className="text-2xl font-extrabold text-slate-900">
                  {formatNumberFa(portfolioOverview.totalSharesSold)}
                </span>
                <span className="text-xs text-slate-500">
                  از {formatNumberFa(portfolioOverview.totalShares)} سهم
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                باقی‌مانده قابل فروش: {formatNumberFa(portfolioOverview.totalRemainingShares)} سهم
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                واحدهای فروخته‌شده / آزاد
              </div>
              <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                <span className="text-2xl font-extrabold text-slate-900">
                  {formatNumberFa(portfolioOverview.totalSoldUnits)}
                </span>
                <span className="text-xs text-slate-500">
                  از {formatNumberFa(portfolioOverview.totalConfiguredUnits)} واحد تعریف‌شده
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                {formatNumberFa(portfolioOverview.totalAvailableUnits)} واحد آماده فروش
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                متقاضیان در صف انتظار کل پروژه‌ها
              </div>
              <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                <span className="text-2xl font-extrabold text-amber-700">
                  {formatNumberFa(portfolioOverview.totalActiveWaitlist)}
                </span>
                <span className="text-xs text-slate-500">درخواست فعال</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                در {formatNumberFa(portfolioOverview.totalProjects)} پروژه ·{' '}
                {formatNumberFa(buyers.length)} حساب خریدار
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                مجموع ارزش فروش ثبت‌شده
              </div>
              <div className="mt-2 space-y-1 tabular-nums">
                {portfolioOverview.revenueByCurrency.length === 0 ? (
                  <span className="text-xl font-extrabold text-slate-900">۰</span>
                ) : (
                  portfolioOverview.revenueByCurrency.map((r) => (
                    <div
                      key={r.currency}
                      className="text-lg font-extrabold text-emerald-800"
                    >
                      {formatCurrencyValue(r.amount, r.currency)}
                    </div>
                  ))
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                تجمیع فروش سهمی و واحد کامل
              </div>
            </div>
          </div>

          {/* All Projects Comparison Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  مقایسه وضعیت فروش، سهام و لیست انتظار پروژه‌ها
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  برای تنظیم قیمت طبقات، فروش سهم، فروش واحد یا مدیریت صف انتظار هر پروژه وارد صفحه فروش آن شوید.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingBuyer(null);
                  setBuyerModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <UserPlus className="h-3.5 w-3.5" />
                حساب خریدار جدید
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">پروژه و مشخصات پایه</th>
                    <th className="px-4 py-3">سهام فروخته‌شده / کل</th>
                    <th className="px-4 py-3">نرخ تمام‌شده و فروش هر سهم</th>
                    <th className="px-4 py-3">واحدها (فروش / کل)</th>
                    <th className="px-4 py-3">لیست انتظار</th>
                    <th className="px-4 py-3">سهامداران و فروش کل</th>
                    <th className="px-4 py-3 text-left">اقدام</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {portfolioOverview.summaries.map((item) => (
                    <tr
                      key={item.projectId}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-bold text-slate-900">
                          {item.projectName}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          {formatNumberFa(item.projectFloors)} طبقه ·{' '}
                          {formatNumberFa(item.projectPlannedUnits)} واحد طرح ·{' '}
                          {item.projectUsefulAreaSqm
                            ? `${formatNumberFa(item.projectUsefulAreaSqm)} متر مفید`
                            : item.projectAreaSqm
                              ? `${formatNumberFa(item.projectAreaSqm)} متر کل`
                              : 'متراژ ثبت‌نشده'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 min-w-44 tabular-nums">
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                          <span>
                            {formatNumberFa(item.totalSharesSold)} /{' '}
                            {formatNumberFa(item.totalShares)} سهم
                          </span>
                          <span className="text-sky-800">
                            {formatPercentFa(item.soldPercent)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-sky-700 transition-all"
                            style={{ width: `${Math.min(100, item.soldPercent)}%` }}
                          />
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          باقی‌مانده: {formatNumberFa(item.remainingShares)} سهم
                        </div>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        {item.shareUnitPrice > 0 ? (
                          <div className="space-y-0.5">
                            <div className="text-[11px] text-slate-500">
                              تمام‌شده:{' '}
                              <span className="font-semibold text-slate-700">
                                {formatCurrencyValue(
                                  item.shareUnitPrice,
                                  item.currency
                                )}
                              </span>
                            </div>
                            <div className="font-extrabold text-emerald-800">
                              با {formatPercentFa(item.interestPercent)} سود:{' '}
                              {formatCurrencyValue(
                                item.shareSaleUnitPrice,
                                item.currency
                              )}
                            </div>
                            {item.latestVersionName && (
                              <div className="text-[10px] text-sky-800">
                                نسخه مبنا: {item.latestVersionName}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">تعیین‌نشده</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        {item.totalConfiguredUnits > 0 ? (
                          <div>
                            <div className="font-semibold text-slate-800">
                              {formatNumberFa(item.soldUnitsCount)} از{' '}
                              {formatNumberFa(item.totalConfiguredUnits)} واحد
                            </div>
                            <div className="text-[11px] text-emerald-700">
                              {formatNumberFa(item.availableUnitsCount)} آزاد
                              {item.partialShareUnitsCount > 0 ? (
                                <span className="text-amber-800">
                                  {' '}
                                  · {formatNumberFa(item.partialShareUnitsCount)} فروش سهمی
                                </span>
                              ) : null}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            هنوز واحدبندی نشده
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        <div className="font-semibold text-amber-800">
                          {formatNumberFa(item.activeWaitlistCount)} نفر
                        </div>
                        {item.totalWaitlistRequestedShares > 0 && (
                          <div className="text-[11px] text-slate-500">
                            تقاضا: {formatNumberFa(item.totalWaitlistRequestedShares)} سهم
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        <div className="font-bold text-slate-900">
                          {formatCurrencyValue(item.totalRevenue, item.currency)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatNumberFa(item.shareholdersCount)} سهامدار
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-left">
                        <button
                          type="button"
                          onClick={() => switchToProject(item.projectId)}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                        >
                          مدیریت و فروش
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* ==================== MODE B: SINGLE PROJECT SALES WORKSPACE ==================== */
        selectedProject &&
        liveSelectedConfig &&
        selectedSummary && (
          <div className="space-y-6">
            {/* Selected Project Spec & Action Bar */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{selectedProject.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>واحد پول: {selectedProject.currency}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {formatNumberFa(selectedSummary.projectFloors)} طبقه /{' '}
                      {formatNumberFa(selectedSummary.projectPlannedUnits)} واحد
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      زیربنای مفید:{' '}
                      {selectedProject.usefulAreaSqm
                        ? `${formatNumberFa(selectedProject.usefulAreaSqm)} متر`
                        : selectedProject.areaSqm
                          ? `${formatNumberFa(selectedProject.areaSqm)} متر کل`
                          : '—'}
                    </span>
                  </div>
                  <h2 className="mt-1 text-base font-extrabold text-slate-900">
                    پیشخوان فروش «{selectedProject.name}»
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfigModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    قیمت سهام و طبقات
                  </button>
                  <button
                    type="button"
                    onClick={() => setWaitlistModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap shrink-0"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    ثبت در لیست انتظار
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConvertingWaitlist(null);
                      setOrderModalMode('share');
                      setOrderModalUnitId(null);
                      setOrderModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    ثبت فروش سهام / واحد
                  </button>
                </div>
              </div>

              {/* Latest Version Cost & Desired Interest Control Strip */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-sky-50/50 p-4">
                <div className="space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sky-950">
                      مبنای بهای تمام‌شده از آخرین نسخه قیمت‌ها:
                    </span>
                    {selectedLatestVersion && selectedVersionCostBasis ? (
                      <span className="font-semibold text-sky-900">
                        {selectedLatestVersion.name}
                        {selectedLatestVersion.versionDateJalali
                          ? ` (${formatJalaliDisplay(
                              selectedLatestVersion.versionDateJalali
                            )})`
                          : ''}
                      </span>
                    ) : (
                      <span className="text-amber-800 font-medium">
                        هنوز نسخه قیمتی در صفحه قیمت‌ها ثبت نشده است
                      </span>
                    )}
                  </div>

                  {selectedVersionCostBasis &&
                    selectedVersionCostBasis.totalCostWithLandAndTax > 0 && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-700 tabular-nums">
                        <span>
                          جمع کل ساخت + زمین + مالیات:{' '}
                          <strong className="text-slate-900">
                            {formatCurrencyValue(
                              selectedVersionCostBasis.totalCostWithLandAndTax,
                              selectedProject.currency
                            )}
                          </strong>
                        </span>
                        <span>
                          متری تمام‌شده:{' '}
                          <strong className="text-slate-900">
                            {formatCurrencyValue(
                              selectedVersionCostBasis.costPerSqm,
                              selectedProject.currency
                            )}
                          </strong>
                        </span>
                        <span>
                          متری فروش (با {formatPercentFa(draftInterestPercent)} سود):{' '}
                          <strong className="text-emerald-800">
                            {formatCurrencyValue(
                              applyInterestPercent(
                                selectedVersionCostBasis.costPerSqm,
                                draftInterestPercent
                              ),
                              selectedProject.currency
                            )}
                          </strong>
                        </span>
                      </div>
                    )}

                  <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-700 pt-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={liveSelectedConfig.followLatestVersion !== false}
                      disabled={savingInterest}
                      onChange={(e) =>
                        void handleSaveInterestSettings({
                          followLatestVersion: e.target.checked,
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-sky-800 focus:ring-sky-700"
                    />
                    <span>
                      به‌روزرسانی خودکار قیمت پایه هر سهم و طبقات متناسب با آخرین نسخه قیمت‌ها
                    </span>
                  </label>
                </div>

                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label
                      htmlFor="sales-interest-percent-input"
                      className="mb-1 block text-[11px] font-bold text-slate-800"
                    >
                      درصد سود مورد نظر (٪)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="sales-interest-percent-input"
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        value={draftInterestInput}
                        onChange={(e) => setDraftInterestInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveInterestSettings();
                          }
                        }}
                        placeholder="مثلاً 20"
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-xs font-bold text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                      />
                      <span className="text-xs font-bold text-slate-700">٪</span>
                      <button
                        type="button"
                        disabled={savingInterest}
                        onClick={() => void handleSaveInterestSettings()}
                        className="rounded-lg bg-sky-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {savingInterest ? 'در حال ثبت...' : 'ثبت درصد سود'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4 KPI Cards */}
              <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    سهام فروخته‌شده / کل سهام
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between tabular-nums">
                    <span className="text-lg font-extrabold text-slate-900">
                      {formatNumberFa(selectedSummary.totalSharesSold)} /{' '}
                      {formatNumberFa(selectedSummary.totalShares)}
                    </span>
                    <span className="text-xs font-bold text-sky-800">
                      {formatPercentFa(selectedSummary.soldPercent)}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    سهمی: {formatNumberFa(selectedSummary.directSharesSold)} · واحدی:{' '}
                    {formatNumberFa(selectedSummary.unitSharesSold)} · باقی‌مانده:{' '}
                    {formatNumberFa(selectedSummary.remainingShares)}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    وضعیت واحدهای پروژه
                  </div>
                  <div className="mt-1.5 text-lg font-extrabold text-slate-900 tabular-nums">
                    {formatNumberFa(selectedSummary.soldUnitsCount)} تکمیل/فروخته از{' '}
                    {formatNumberFa(selectedSummary.totalConfiguredUnits)} واحد
                  </div>
                  <div className="mt-1 text-[11px] text-emerald-700 tabular-nums">
                    {formatNumberFa(selectedSummary.availableUnitsCount)} آزاد برای فروش کامل
                    {selectedSummary.partialShareUnitsCount > 0 ? (
                      <span className="text-amber-800 font-semibold">
                        {' '}
                        · {formatNumberFa(selectedSummary.partialShareUnitsCount)} فروش سهمی
                      </span>
                    ) : null}
                    {selectedSummary.reservedUnitsCount > 0 ? (
                      <span className="text-slate-600">
                        {' '}
                        · {formatNumberFa(selectedSummary.reservedUnitsCount)} رزرو
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    مجموع فروش و دریافتی
                  </div>
                  <div className="mt-1.5 text-lg font-extrabold text-emerald-800 tabular-nums">
                    {formatCurrencyValue(
                      selectedSummary.totalRevenue,
                      selectedProject.currency
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    وصول‌شده:{' '}
                    {formatCurrencyValue(
                      selectedSummary.totalPaidAmount,
                      selectedProject.currency
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    سهامداران و صف خرید/فروش
                  </div>
                  <div className="mt-1.5 text-lg font-extrabold text-slate-900 tabular-nums">
                    {formatNumberFa(selectedSummary.shareholdersCount)} سهامدار
                  </div>
                  <div className="mt-1 text-[11px] text-amber-800 tabular-nums">
                    خرید: {formatNumberFa(selectedSummary.activeWaitlistCount)} ·
                    فروش: {formatNumberFa(activeSellQueueCount)}
                  </div>
                </div>
              </div>
            </div>

            {urgentBuybackSummary.totalCount > 0 && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <div className="font-bold">
                      هشدار سررسید تعهد بازخرید سهام (
                      {formatNumberFa(urgentBuybackSummary.totalCount)} مورد نزدیک یا
                      گذشته)
                    </div>
                    <div className="mt-0.5 text-[11px] text-amber-900">
                      {urgentBuybackSummary.orderAlarms.length > 0 &&
                        `${formatNumberFa(urgentBuybackSummary.orderAlarms.length)} قرارداد فعال سهام`}
                      {urgentBuybackSummary.orderAlarms.length > 0 &&
                        urgentBuybackSummary.queueAlarms.length > 0 &&
                        ' · '}
                      {urgentBuybackSummary.queueAlarms.length > 0 &&
                        `${formatNumberFa(urgentBuybackSummary.queueAlarms.length)} درخواست فعال در صف فروش`}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {urgentBuybackSummary.orderAlarms.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('shareholders')}
                      className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
                    >
                      مشاهده قراردادها
                    </button>
                  )}
                  {urgentBuybackSummary.queueAlarms.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('waitlist');
                        setQueueSection('sell');
                      }}
                      className="rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                    >
                      مشاهده صف فروش
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Sub-Tabs */}
            <div
              role="tablist"
              aria-label="زیربخش‌های فروش پروژه"
              className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2"
            >
              {(
                [
                  {
                    id: 'units_shares',
                    label: `واحدها و فروش سهمی (${formatNumberFa(projectUnits.length)})`,
                  },
                  {
                    id: 'shareholders',
                    label: `سهامداران و قراردادها (${formatNumberFa(selectedSummary.shareholdersCount)})`,
                  },
                  {
                    id: 'waitlist',
                    label: `صف خرید و فروش (${formatNumberFa(selectedSummary.activeWaitlistCount + activeSellQueueCount)})`,
                  },
                  {
                    id: 'buyers',
                    label: `حساب خریداران (${formatNumberFa(buyers.length)})`,
                  },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    activeTab === t.id
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* TAB 1: UNITS MATRIX & SHARE POOL */}
            {activeTab === 'units_shares' && (
              <div className="space-y-5">
                {/* Fixed-Price Share Pool Panel */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-white p-5">
                  <div>
                    <div className="text-xs font-semibold text-sky-900">
                      فروش سهمی با نرخ ثابت (مستقل از طبقه)
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums">
                      <span className="text-slate-600">
                        بهای تمام‌شده هر سهم (بدون سود):{' '}
                        <strong className="text-slate-900">
                          {liveSelectedConfig.shareUnitPrice > 0
                            ? formatCurrencyValue(
                                liveSelectedConfig.shareUnitPrice,
                                selectedProject.currency
                              )
                            : 'تنظیم‌نشده'}
                        </strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-emerald-900 text-sm font-extrabold">
                        قیمت فروش هر متر (با{' '}
                        {formatPercentFa(liveSelectedConfig.interestPercent)} سود):{' '}
                        {liveSelectedConfig.shareUnitPrice > 0
                          ? formatCurrencyValue(
                              computePricePerSqmFromTotal(
                                applyInterestPercent(
                                  liveSelectedConfig.shareUnitPrice,
                                  liveSelectedConfig.interestPercent
                                ),
                                resolveAreaPerShare({
                                  projectAreaSqm: selectedProject.areaSqm,
                                  projectUsefulAreaSqm: selectedProject.usefulAreaSqm,
                                  totalShares: liveSelectedConfig.totalShares,
                                })
                              ),
                              selectedProject.currency
                            )
                          : 'تنظیم‌نشده'}
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-emerald-800 font-semibold">
                        هر سهم:{' '}
                        {liveSelectedConfig.shareUnitPrice > 0
                          ? formatCurrencyValue(
                              applyInterestPercent(
                                liveSelectedConfig.shareUnitPrice,
                                liveSelectedConfig.interestPercent
                              ),
                              selectedProject.currency
                            )
                          : 'تنظیم‌نشده'}
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="font-bold text-sky-800">
                        سهام قابل فروش باقی‌مانده:{' '}
                        {formatNumberFa(selectedSummary.remainingShares)} سهم
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500">
                      خریدار می‌تواند هر تعداد سهم (مثلاً ۱ سهم یا ۶۰ سهم) را بر اساس قیمت هر متر خریداری کند و جمع کل به‌صورت خودکار محاسبه می‌شود.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfigModalOpen(true)}
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      تنظیم نرخ سهام
                    </button>
                    <button
                      type="button"
                      disabled={selectedSummary.remainingShares <= 0}
                      onClick={() => {
                        setConvertingWaitlist(null);
                        setOrderModalMode('share');
                        setOrderModalUnitId(null);
                        setOrderModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-800 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-900 disabled:opacity-50"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      فروش سهم جدید
                    </button>
                  </div>
                </div>

                {/* Units Management Header */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      ماتریس طبقات و واحدهای قابل فروش
                    </h3>
                    <p className="text-xs text-slate-500">
                      هر واحد طبقهٔ مشخص و قیمت خاص همان طبقه را دارد و با فروش کامل، معادل سهام آن از کل سهام پروژه کسر می‌شود.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkUnitsModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {projectUnits.length === 0
                        ? 'تنظیم متراژ و ساخت واحدها'
                        : 'تنظیم متراژ واحدها'}
                    </button>
                    {projectUnits.length === 0 && (
                      <button
                        type="button"
                        disabled={scaffoldingUnits}
                        onClick={() => void handleGenerateUnitsFromProject()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {scaffoldingUnits
                          ? 'در حال ایجاد واحدها...'
                          : `ساخت سریع ${formatNumberFa(selectedSummary.projectPlannedUnits)} واحد با متراژ مساوی`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUnit(null);
                        setUnitModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      افزودن واحد دستی
                    </button>
                  </div>
                </div>

                {projectUnits.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
                    <Layers className="mx-auto h-9 w-9 text-slate-400" />
                    <h4 className="mt-3 text-sm font-bold text-slate-900">
                      هنوز واحدی برای فروش کامل ثبت نشده است
                    </h4>
                    <p className="mt-1 text-xs text-slate-500">
                      می‌توانید متراژ هر یک از {formatNumberFa(selectedSummary.projectPlannedUnits)} واحد در{' '}
                      {formatNumberFa(selectedSummary.projectFloors)} طبقه را به دلخواه تعیین کنید یا همه را با متراژ مساوی بسازید.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkUnitsModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        تنظیم متراژ دلخواه و ساخت واحدها
                      </button>
                      <button
                        type="button"
                        disabled={scaffoldingUnits}
                        onClick={() => void handleGenerateUnitsFromProject()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        ساخت با متراژ مساوی
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {selectedSummary.floorSummaries.map((floor) => {
                      const unitsOnFloor = projectUnits.filter(
                        (u) => u.floorNumber === floor.floorNumber
                      );
                      if (unitsOnFloor.length === 0) return null;
                      return (
                        <div
                          key={floor.floorNumber}
                          className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                              <span className="font-bold text-slate-900">
                                {floor.label}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-600 tabular-nums">
                                متری تمام‌شده:{' '}
                                <strong className="text-slate-900">
                                  {floor.pricePerSqm > 0
                                    ? formatCurrencyValue(
                                        floor.pricePerSqm,
                                        selectedProject.currency
                                      )
                                    : 'تعیین‌نشده'}
                                </strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-bold text-emerald-800 tabular-nums">
                                متری فروش (با{' '}
                                {formatPercentFa(liveSelectedConfig.interestPercent)}{' '}
                                سود):{' '}
                                {floor.salePricePerSqm > 0
                                  ? formatCurrencyValue(
                                      floor.salePricePerSqm,
                                      selectedProject.currency
                                    )
                                  : 'تعیین‌نشده'}
                              </span>
                            </div>
                            <div className="text-[11px] font-semibold text-slate-600 tabular-nums">
                              {formatNumberFa(floor.availableUnits)} آزاد
                              {floor.partialShareUnits > 0 ? (
                                <span className="text-amber-800">
                                  {' '}
                                  · {formatNumberFa(floor.partialShareUnits)} فروش سهمی
                                </span>
                              ) : null}{' '}
                              · {formatNumberFa(floor.soldUnits)} فروخته‌شده
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
                            {unitsOnFloor.map((unit) => {
                              const owner = unit.buyerId
                                ? buyerMap.get(unit.buyerId)
                                : null;
                              const unitCostPrice = getUnitEffectivePrice(
                                unit,
                                liveSelectedConfig
                              );
                              const unitSalePrice = getUnitSalePrice(
                                unit,
                                liveSelectedConfig
                              );
                              const breakdown =
                                selectedSummary.unitBreakdowns?.[unit.id];
                              const directSharesSoldOnUnit =
                                breakdown?.directSharesSold ?? 0;
                              const remainingSharesOnUnit =
                                breakdown?.remainingShares ??
                                (unit.status === 'sold'
                                  ? 0
                                  : unit.shareEquivalent);
                              const isWholeSold =
                                unit.status === 'sold' ||
                                Boolean(breakdown?.isWholeSold);
                              const isFullySoldByShares =
                                !isWholeSold &&
                                directSharesSoldOnUnit > 0 &&
                                remainingSharesOnUnit === 0;
                              const hasPartialShareSales =
                                !isWholeSold &&
                                directSharesSoldOnUnit > 0 &&
                                remainingSharesOnUnit > 0;
                              const canSellWholeUnit =
                                breakdown?.canSellWholeUnit ??
                                (unit.status !== 'sold' &&
                                  directSharesSoldOnUnit === 0 &&
                                  unit.shareEquivalent <=
                                    selectedSummary.remainingShares);
                              const canSellUnitShares =
                                breakdown?.canSellShares ??
                                (!isWholeSold &&
                                  remainingSharesOnUnit > 0 &&
                                  selectedSummary.remainingShares > 0);
                              const unitSoldPercent =
                                unit.shareEquivalent > 0
                                  ? Math.min(
                                      100,
                                      Math.round(
                                        (directSharesSoldOnUnit /
                                          unit.shareEquivalent) *
                                          100
                                      )
                                    )
                                  : 0;

                              return (
                                <div
                                  key={unit.id}
                                  className={`rounded-xl border p-4 transition-colors ${
                                    isWholeSold || isFullySoldByShares
                                      ? 'border-emerald-200 bg-emerald-50/40'
                                      : hasPartialShareSales
                                        ? 'border-amber-300 bg-amber-50/30'
                                        : unit.status === 'reserved'
                                          ? 'border-amber-200 bg-amber-50/40'
                                          : 'border-slate-200 bg-white'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <div className="font-bold text-sm text-slate-900">
                                        {unit.title}
                                      </div>
                                      <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                        {formatNumberFa(unit.areaSqm)} مترمربع · معادل{' '}
                                        {formatNumberFa(unit.shareEquivalent)} سهم
                                      </div>
                                    </div>
                                    <span
                                      className={`text-[11px] font-bold ${
                                        isWholeSold || isFullySoldByShares
                                          ? 'text-emerald-800'
                                          : hasPartialShareSales
                                            ? 'text-amber-900'
                                            : unit.status === 'reserved'
                                              ? 'text-amber-800'
                                              : 'text-sky-800'
                                      }`}
                                    >
                                      {isWholeSold
                                        ? 'فروخته‌شده کامل'
                                        : isFullySoldByShares
                                          ? 'تکمیل سهام'
                                          : hasPartialShareSales
                                            ? 'فروش سهمی'
                                            : unit.status === 'reserved'
                                              ? 'رزرو'
                                              : 'آزاد'}
                                    </span>
                                  </div>

                                  <div className="mt-3 space-y-1 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 tabular-nums">
                                    {unitCostPrice > 0 ? (
                                      <>
                                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                                          <span>بهای تمام‌شده (بدون سود):</span>
                                          <span className="font-semibold text-slate-800">
                                            {formatCurrencyValue(
                                              unitCostPrice,
                                              selectedProject.currency
                                            )}
                                          </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-emerald-900">
                                          <span>
                                            قیمت کل فروش (با{' '}
                                            {formatPercentFa(
                                              liveSelectedConfig.interestPercent
                                            )}{' '}
                                            سود):
                                          </span>
                                          <span>
                                            {formatCurrencyValue(
                                              unitSalePrice,
                                              selectedProject.currency
                                            )}
                                          </span>
                                        </div>
                                        {unit.areaSqm > 0 && (
                                          <div className="flex items-center justify-between gap-2 text-[10px] text-emerald-700 pt-0.5 border-t border-slate-200/70">
                                            <span>قیمت فروش هر متر مربع:</span>
                                            <span className="font-bold">
                                              {formatCurrencyValue(
                                                computePricePerSqmFromTotal(
                                                  unitSalePrice,
                                                  unit.areaSqm
                                                ),
                                                selectedProject.currency
                                              )}
                                            </span>
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <div className="text-xs font-semibold text-slate-500">
                                        قیمت تعیین‌نشده
                                      </div>
                                    )}
                                    {(() => {
                                      const soldSummary = computeUnitSoldSummary(
                                        unit,
                                        projectOrders
                                      );
                                      if (!soldSummary.hasActiveSales) return null;
                                      return (
                                        <div className="mt-1.5 space-y-0.5 rounded-md border border-emerald-200 bg-emerald-50/80 px-2 py-1.5 text-[11px] text-emerald-950">
                                          <div className="flex items-center justify-between gap-2 font-extrabold">
                                            <span>
                                              {soldSummary.isWholeSold
                                                ? 'مبلغ فروش‌رفته:'
                                                : `فروش‌رفته (${formatNumberFa(soldSummary.soldSharesCount)} سهم):`}
                                            </span>
                                            <span>
                                              {formatCurrencyValue(
                                                soldSummary.soldAmount,
                                                selectedProject.currency
                                              )}
                                            </span>
                                          </div>
                                          {soldSummary.soldPricePerSqm > 0 && (
                                            <div className="flex items-center justify-between gap-2 text-[10px] text-emerald-800">
                                              <span>نرخ فروش هر متر:</span>
                                              <span className="font-bold">
                                                {formatCurrencyValue(
                                                  soldSummary.soldPricePerSqm,
                                                  selectedProject.currency
                                                )}
                                              </span>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  </div>

                                  {directSharesSoldOnUnit > 0 && !isWholeSold && (
                                    <div className="mt-2.5 space-y-1.5 rounded-lg border border-amber-200 bg-white p-2.5 text-[11px] tabular-nums">
                                      <div className="flex items-center justify-between font-semibold text-slate-800">
                                        <span>
                                          سهام فروخته‌شده:{' '}
                                          {formatNumberFa(directSharesSoldOnUnit)} از{' '}
                                          {formatNumberFa(unit.shareEquivalent)} سهم
                                        </span>
                                        <span className="text-amber-800">
                                          باقی‌مانده:{' '}
                                          {formatNumberFa(remainingSharesOnUnit)}
                                        </span>
                                      </div>
                                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                        <div
                                          className="h-full rounded-full bg-amber-600 transition-all"
                                          style={{ width: `${unitSoldPercent}%` }}
                                        />
                                      </div>
                                      {breakdown?.shareholderNames &&
                                        breakdown.shareholderNames.length > 0 && (
                                          <div className="text-slate-600">
                                            سهامداران:{' '}
                                            {breakdown.shareholderNames
                                              .map(
                                                (sh) =>
                                                  `${sh.fullName} (${formatNumberFa(sh.sharesCount)} سهم)`
                                              )
                                              .join('، ')}
                                          </div>
                                        )}
                                      {hasPartialShareSales && (
                                        <div className="font-medium text-amber-900">
                                          به دلیل فروش سهام، فروش یکجای این خانه قفل شده است.
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {isWholeSold && owner && (
                                    <div className="mt-2 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700">
                                      مالک: <strong>{owner.fullName}</strong> ·{' '}
                                      <span dir="ltr" className="tabular-nums">
                                        {toPersianDigits(owner.phone)}
                                      </span>
                                    </div>
                                  )}

                                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                                    {isWholeSold ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        واگذار شده کامل
                                      </span>
                                    ) : isFullySoldByShares ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        تکمیل ظرفیت سهام واحد
                                      </span>
                                    ) : hasPartialShareSales ? (
                                      <button
                                        type="button"
                                        disabled={!canSellUnitShares}
                                        onClick={() => {
                                          setConvertingWaitlist(null);
                                          setOrderModalMode('share');
                                          setOrderModalUnitId(unit.id);
                                          setOrderModalOpen(true);
                                        }}
                                        className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                                      >
                                        فروش از سهام باقی‌مانده ({formatNumberFa(remainingSharesOnUnit)})
                                      </button>
                                    ) : (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={!canSellWholeUnit}
                                          onClick={() => {
                                            setConvertingWaitlist(null);
                                            setOrderModalMode('unit');
                                            setOrderModalUnitId(unit.id);
                                            setOrderModalOpen(true);
                                          }}
                                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                                        >
                                          {canSellWholeUnit
                                            ? 'فروش کامل واحد'
                                            : 'سهام باقی‌مانده ناکافی'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={!canSellUnitShares}
                                          onClick={() => {
                                            setConvertingWaitlist(null);
                                            setOrderModalMode('share');
                                            setOrderModalUnitId(unit.id);
                                            setOrderModalOpen(true);
                                          }}
                                          className="rounded-lg border border-sky-700 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                                        >
                                          فروش سهمی
                                        </button>
                                      </div>
                                    )}

                                    {!isWholeSold && (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingUnit(unit);
                                            setUnitModalOpen(true);
                                          }}
                                          aria-label={`ویرایش ${unit.title}`}
                                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                        >
                                          <Edit3 className="h-3.5 w-3.5" />
                                        </button>
                                        {directSharesSoldOnUnit === 0 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setConfirmState({
                                                kind: 'delete_unit',
                                                unit,
                                              })
                                            }
                                            aria-label={`حذف ${unit.title}`}
                                            className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: SHAREHOLDERS & ORDERS */}
            {activeTab === 'shareholders' && (
              <div className="space-y-6">
                {/* Shareholders Summary */}
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-5 py-3.5">
                    <h3 className="text-sm font-bold text-slate-900">
                      فهرست سهامداران و مالکان «{selectedProject.name}»
                    </h3>
                  </div>
                  {selectedSummary.shareholders.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      هنوز سهامداری برای این پروژه ثبت نشده است.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-4 py-3">سهامدار</th>
                            <th className="px-4 py-3">شماره تماس</th>
                            <th className="px-4 py-3">سهم خریداری‌شده</th>
                            <th className="px-4 py-3">واحدهای کامل</th>
                            <th className="px-4 py-3">مجموع معادل سهام</th>
                            <th className="px-4 py-3">درصد مالکیت</th>
                            <th className="px-4 py-3">مبلغ کل / پرداختی</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {selectedSummary.shareholders.map((sh) => (
                            <tr key={sh.buyerId} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3 font-bold text-slate-900">
                                {sh.fullName}
                              </td>
                              <td className="px-4 py-3 text-slate-600" dir="ltr">
                                {toPersianDigits(sh.phone)}
                              </td>
                              <td className="px-4 py-3 font-semibold text-sky-900">
                                {formatNumberFa(sh.directShares)} سهم
                              </td>
                              <td className="px-4 py-3">
                                {sh.ownedUnitTitles.length > 0 ? (
                                  <span className="font-semibold text-emerald-800">
                                    {sh.ownedUnitTitles.join('، ')} (
                                    {formatNumberFa(sh.unitShares)} سهم)
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="px-4 py-3 font-extrabold text-slate-900">
                                {formatNumberFa(sh.totalEquivalentShares)} سهم
                              </td>
                              <td className="px-4 py-3 font-semibold text-slate-800">
                                {formatPercentFa(sh.ownershipPercent)}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-bold text-slate-900">
                                  {formatCurrencyValue(
                                    sh.totalContractValue,
                                    selectedProject.currency
                                  )}
                                </div>
                                <div className="text-[11px] text-emerald-700">
                                  دریافتی:{' '}
                                  {formatCurrencyValue(
                                    sh.totalPaidAmount,
                                    selectedProject.currency
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Orders Ledger */}
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                    <h3 className="text-sm font-bold text-slate-900">
                      دفتر قراردادها و تراکنش‌های فروش
                    </h3>
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="search"
                        aria-label="جستجو در قراردادهای فروش"
                        placeholder="جستجو نام، موبایل یا واحد..."
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 py-1.5 pr-8 pl-3 text-xs focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                  </div>
                  {filteredOrders.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      قرارداد فروشی یافت نشد.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-4 py-3">خریدار</th>
                            <th className="px-4 py-3">نوع و جزئیات</th>
                            <th className="px-4 py-3">مبلغ قرارداد / پرداختی</th>
                            <th className="px-4 py-3">تاریخ</th>
                            <th className="px-4 py-3">وضعیت</th>
                            <th className="px-4 py-3 text-left">عملیات</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {filteredOrders.map((o) => {
                            const steps = o.paymentSteps ?? [];
                            const hasSteps = steps.length > 0;
                            const paidStepsCount = steps.filter(
                              (st) => st.status === 'paid'
                            ).length;
                            const nextPendingStep = steps.find(
                              (st) => st.status === 'pending'
                            );

                            return (
                              <tr
                                key={o.id}
                                className={
                                  o.status === 'canceled'
                                    ? 'bg-slate-50/70 opacity-65'
                                    : 'hover:bg-slate-50/70'
                                }
                              >
                                <td className="px-4 py-3">
                                  <div className="font-bold text-slate-900">
                                    {o.buyerName}
                                  </div>
                                  <div className="text-[11px] text-slate-500" dir="ltr">
                                    {toPersianDigits(o.buyerPhone)}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-slate-800">
                                    {o.saleType === 'unit'
                                      ? `خرید واحد کامل: ${o.unitTitle}`
                                      : o.unitId !== null && o.unitTitle
                                        ? `خرید ${formatNumberFa(o.sharesCount)} سهم از «${o.unitTitle}»`
                                        : `خرید ${formatNumberFa(o.sharesCount)} سهم`}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {(() => {
                                      const linkedUnit = o.unitId
                                        ? projectUnits.find((u) => u.id === o.unitId) ?? null
                                        : null;
                                      if (o.saleType === 'unit') {
                                        const perSqm = linkedUnit?.areaSqm
                                          ? computePricePerSqmFromTotal(
                                              o.totalAmount,
                                              linkedUnit.areaSqm
                                            )
                                          : 0;
                                        return perSqm > 0
                                          ? `طبقه ${toPersianDigits(o.floorNumber ?? '-')} · ${formatNumberFa(linkedUnit!.areaSqm, { maxDecimals: 2 })} متر · متری: ${formatCurrencyValue(perSqm, selectedProject.currency)}`
                                          : `طبقه ${toPersianDigits(o.floorNumber ?? '-')} · معادل ${formatNumberFa(o.sharesCount)} سهم`;
                                      }
                                      const areaPerShare = resolveAreaPerShare({
                                        unit: linkedUnit,
                                        projectAreaSqm: selectedProject.areaSqm,
                                        projectUsefulAreaSqm: selectedProject.usefulAreaSqm,
                                        totalShares: liveSelectedConfig.totalShares,
                                      });
                                      const perSqm = computePricePerSqmFromTotal(
                                        o.unitPriceApplied,
                                        areaPerShare
                                      );
                                      const base =
                                        o.unitId !== null && o.floorNumber !== null
                                          ? `طبقه ${toPersianDigits(o.floorNumber)} · `
                                          : '';
                                      return `${base}متری: ${formatCurrencyValue(perSqm, selectedProject.currency)} · هر سهم: ${formatCurrencyValue(o.unitPriceApplied, selectedProject.currency)}`;
                                    })()}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-bold text-slate-900">
                                    {formatCurrencyValue(
                                      o.totalAmount,
                                      selectedProject.currency
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    پرداختی:{' '}
                                    {formatCurrencyValue(
                                      o.paidAmount,
                                      selectedProject.currency
                                    )}{' '}
                                    · {PAYMENT_STATUS_LABELS[o.paymentStatus]}
                                  </div>
                                  {hasSteps && (
                                    <div className="mt-1 space-y-0.5 text-[11px] font-medium text-sky-900">
                                      <div>
                                        {toPersianDigits(paidStepsCount)} از{' '}
                                        {toPersianDigits(steps.length)} مرحله انجام شد
                                        {nextPendingStep ? (
                                          <span className="text-slate-500">
                                            {' '}
                                            · بعدی: {nextPendingStep.title} (
                                            {formatCurrencyValue(
                                              nextPendingStep.amount,
                                              selectedProject.currency
                                            )}
                                            {nextPendingStep.dueDateJalali
                                              ? `، سررسید ${formatJalaliDisplay(
                                                  nextPendingStep.dueDateJalali
                                                )}`
                                              : ''}
                                            )
                                          </span>
                                        ) : null}
                                      </div>
                                      {(() => {
                                        const linkedCount = steps.filter((st) =>
                                          Boolean(st.linkedCheckId)
                                        ).length;
                                        if (linkedCount === 0) return null;
                                        return (
                                          <div className="text-[10px] font-semibold text-indigo-700">
                                            {toPersianDigits(linkedCount)} چک متصل به خزانه‌داری
                                          </div>
                                        );
                                      })()}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-slate-600">
                                  <div>{formatJalaliDisplay(o.saleDateJalali)}</div>
                                  {o.saleType === 'share' &&
                                    o.status === 'active' &&
                                    (() => {
                                      const alarm = computeBuybackAlarmStatus({
                                        commitmentDateJalali:
                                          o.buybackCommitmentDateJalali,
                                        alarmDaysBefore:
                                          o.buybackAlarmDaysBefore,
                                      });
                                      if (!alarm.hasCommitment) return null;
                                      return (
                                        <div
                                          className={`mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                            alarm.state === 'overdue'
                                              ? 'bg-red-100 text-red-800'
                                              : alarm.state === 'due' ||
                                                  alarm.state === 'alarm'
                                                ? 'bg-amber-100 text-amber-900'
                                                : 'bg-slate-100 text-slate-700'
                                          }`}
                                          title={`یادآوری ${toPersianDigits(alarm.alarmDaysBefore)} روز قبل از سررسید`}
                                        >
                                          {alarm.isUrgent ? (
                                            <Bell className="h-3 w-3 shrink-0" />
                                          ) : (
                                            <Clock className="h-3 w-3 shrink-0" />
                                          )}
                                          <span>{alarm.label}</span>
                                        </div>
                                      );
                                    })()}
                                </td>
                                <td className="px-4 py-3 font-semibold">
                                  {o.status === 'canceled' ? (
                                    <span className="text-red-700">لغوشده</span>
                                  ) : (
                                    <span className="text-emerald-700">فعال</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-left">
                                  {o.status === 'active' && (
                                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                                      {nextPendingStep && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleCompleteNextStep(
                                              o.id,
                                              nextPendingStep.id
                                            )
                                          }
                                          className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                                        >
                                          تایید مرحله بعدی
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setEditingOrder(o)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
                                      >
                                        <Edit3 className="h-3 w-3" />
                                        ویرایش قرارداد
                                      </button>
                                      {o.saleType === 'share' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingSellQueueEntry(null);
                                            setPrefillSellQueueOrder(o);
                                            setSellQueueModalOpen(true);
                                          }}
                                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                                        >
                                          <ArrowLeftRight className="h-3 w-3" />
                                          افزودن به صف فروش
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setPaymentModalOrder(o)}
                                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                                      >
                                        {hasSteps ? 'مدیریت مراحل' : 'پرداخت'}
                                      </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setConfirmState({
                                              kind: 'cancel_order',
                                              order: o,
                                            })
                                          }
                                          className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap"
                                        >
                                          لغو قرارداد
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setConfirmState({
                                              kind: 'delete_order',
                                              order: o,
                                            })
                                          }
                                          title="حذف کامل قرارداد و چک‌های مرتبط"
                                          className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white p-1 text-rose-700 hover:bg-rose-50"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    )}
                                    {o.status === 'canceled' && (
                                      <div className="flex items-center justify-end">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setConfirmState({
                                              kind: 'delete_order',
                                              order: o,
                                            })
                                          }
                                          title="حذف کامل قرارداد و چک‌های مرتبط"
                                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                          حذف
                                        </button>
                                      </div>
                                    )}
                                  </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: BUY & SELL QUEUES */}
            {activeTab === 'waitlist' && (
              <div className="space-y-4">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setQueueSection('buy')}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      queueSection === 'buy'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    صف خرید / لیست انتظار (
                    {formatNumberFa(selectedSummary.activeWaitlistCount)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueSection('sell')}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      queueSection === 'sell'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    صف فروش سهام و بازخرید (
                    {formatNumberFa(activeSellQueueCount)})
                  </button>
                </div>

                {queueSection === 'buy' ? (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          صف خرید (لیست انتظار خریداران) «{selectedProject.name}»
                        </h3>
                        <p className="text-xs text-slate-500">
                          ثبت متقاضیان خرید سهم یا واحد همراه با شماره تماس و تبدیل یک‌کلیکی به خرید قطعی
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="فیلتر وضعیت لیست انتظار"
                          value={waitlistFilter}
                          onChange={(e) =>
                            setWaitlistFilter(
                              e.target.value as 'active' | 'all' | 'converted'
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-sky-700 focus:outline-none"
                        >
                          <option value="active">در صف انتظار و تماس</option>
                          <option value="converted">تبدیل‌شده به خرید</option>
                          <option value="all">همه موارد</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setWaitlistModalOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          افزودن به صف خرید
                        </button>
                      </div>
                    </div>

                    {filteredWaitlist.length === 0 ? (
                      <div className="p-10 text-center text-xs text-slate-500">
                        در این بخش متقاضی خریدی ثبت نشده است.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                            <tr>
                              <th className="px-4 py-3">متقاضی و تماس</th>
                              <th className="px-4 py-3">درخواست</th>
                              <th className="px-4 py-3">بودجه و تاریخ</th>
                              <th className="px-4 py-3">وضعیت</th>
                              <th className="px-4 py-3 text-left">اقدام</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 tabular-nums">
                            {filteredWaitlist.map((entry) => (
                              <tr key={entry.id} className="hover:bg-slate-50/70">
                                <td className="px-4 py-3">
                                  <div className="font-bold text-slate-900">
                                    {entry.buyerName}
                                  </div>
                                  <div className="text-[11px] text-slate-500" dir="ltr">
                                    {toPersianDigits(entry.buyerPhone)}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-slate-800">
                                    {entry.interestType === 'unit'
                                      ? 'خرید واحد کامل'
                                      : entry.interestType === 'share'
                                        ? 'خرید سهم'
                                        : 'سهم یا واحد'}
                                    {entry.requestedShares
                                      ? ` · ${formatNumberFa(entry.requestedShares)} سهم`
                                      : ''}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {entry.preferredUnitTitle
                                      ? `واحد: ${entry.preferredUnitTitle}`
                                      : entry.preferredFloor
                                        ? `طبقه ${toPersianDigits(entry.preferredFloor)}`
                                        : entry.notes || 'بدون اولویت خاص'}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="text-slate-800">
                                    {entry.maxBudget
                                      ? formatCurrencyValue(
                                          entry.maxBudget,
                                          selectedProject.currency
                                        )
                                      : 'سقف بودجه نامشخص'}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {formatJalaliDisplay(entry.requestedDateJalali)}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  {entry.status === 'converted' ? (
                                    <span className="font-semibold text-emerald-800">
                                      {WAITLIST_STATUS_LABELS[entry.status]}
                                    </span>
                                  ) : (
                                    <select
                                      aria-label={`وضعیت ${entry.buyerName}`}
                                      value={entry.status}
                                      onChange={(e) =>
                                        void handleChangeWaitlistStatus(
                                          entry,
                                          e.target.value as ProjectWaitlistStatus
                                        )
                                      }
                                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-sky-700 focus:outline-none"
                                    >
                                      <option value="waiting">در صف انتظار</option>
                                      <option value="contacted">تماس گرفته شد</option>
                                      <option value="canceled">انصراف</option>
                                    </select>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-left">
                                  <div className="flex items-center justify-end gap-2">
                                    {entry.status !== 'converted' &&
                                      entry.status !== 'canceled' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setConvertingWaitlist(entry);
                                            setOrderModalMode(
                                              entry.interestType === 'unit'
                                                ? 'unit'
                                                : 'share'
                                            );
                                            setOrderModalUnitId(
                                              entry.preferredUnitId
                                            );
                                            setOrderModalOpen(true);
                                          }}
                                          className="rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                                        >
                                          تبدیل به خرید
                                        </button>
                                      )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmState({
                                          kind: 'delete_waitlist',
                                          entry,
                                        })
                                      }
                                      aria-label={`حذف ${entry.buyerName} از لیست انتظار`}
                                      className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          صف فروش سهام و تعهد بازخرید «{selectedProject.name}»
                        </h3>
                        <p className="text-xs text-slate-500">
                          مدیریت سهامدارانی که قصد فروش سهام خود را دارند، همراه با نرخ هر متر مربع، تاریخ تعهد بازخرید و هشدار سررسید
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="فیلتر وضعیت صف فروش"
                          value={sellQueueFilter}
                          onChange={(e) =>
                            setSellQueueFilter(
                              e.target.value as 'active' | 'all' | 'sold'
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-sky-700 focus:outline-none"
                        >
                          <option value="active">در صف فروش و تطبیق‌یافته</option>
                          <option value="sold">فروخته‌شده / بازخرید</option>
                          <option value="all">همه موارد</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSellQueueEntry(null);
                            setPrefillSellQueueOrder(null);
                            setSellQueueModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          ثبت فروشنده در صف فروش
                        </button>
                      </div>
                    </div>

                    {filteredSellQueue.length === 0 ? (
                      <div className="p-10 text-center text-xs text-slate-500">
                        در این بخش فروشنده‌ای در صف فروش سهام ثبت نشده است.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                            <tr>
                              <th className="px-4 py-3">فروشنده و تماس</th>
                              <th className="px-4 py-3">سهام و واحد</th>
                              <th className="px-4 py-3">قیمت پیشنهادی</th>
                              <th className="px-4 py-3">تعهد بازخرید و هشدار</th>
                              <th className="px-4 py-3">وضعیت</th>
                              <th className="px-4 py-3 text-left">اقدام</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 tabular-nums">
                            {filteredSellQueue.map((entry) => {
                              const linkedUnit = entry.unitId
                                ? projectUnits.find((u) => u.id === entry.unitId) ?? null
                                : null;
                              const areaPerShare = resolveAreaPerShare({
                                unit: linkedUnit,
                                projectAreaSqm: selectedProject.areaSqm,
                                projectUsefulAreaSqm: selectedProject.usefulAreaSqm,
                                totalShares: liveSelectedConfig.totalShares,
                              });
                              const computedTotal =
                                entry.askingPricePerSqm && entry.askingPricePerSqm > 0
                                  ? Math.round(
                                      entry.askingPricePerSqm *
                                        areaPerShare *
                                        entry.sharesCount
                                    )
                                  : 0;
                              const alarm = computeBuybackAlarmStatus({
                                commitmentDateJalali: entry.commitmentDateJalali,
                                alarmDaysBefore: entry.alarmDaysBefore,
                              });

                              return (
                                <tr key={entry.id} className="hover:bg-slate-50/70">
                                  <td className="px-4 py-3">
                                    <div className="font-bold text-slate-900">
                                      {entry.sellerName}
                                    </div>
                                    <div
                                      className="text-[11px] text-slate-500"
                                      dir="ltr"
                                    >
                                      {toPersianDigits(entry.sellerPhone)}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="font-semibold text-slate-800">
                                      {formatNumberFa(entry.sharesCount)} سهم
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {entry.unitTitle
                                        ? `واحد: ${entry.unitTitle}`
                                        : 'استخر سهام پروژه'}
                                      {entry.sourceOrderId
                                        ? ` · قرارداد #${toPersianDigits(entry.sourceOrderId)}`
                                        : ''}
                                    </div>
                                    {entry.notes && (
                                      <div className="mt-0.5 text-[10px] text-slate-500">
                                        {entry.notes}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-4 py-3">
                                    {entry.askingPricePerSqm > 0 ? (
                                      <>
                                        <div className="font-semibold text-slate-900">
                                          متری:{' '}
                                          {formatCurrencyValue(
                                            entry.askingPricePerSqm,
                                            selectedProject.currency
                                          )}
                                        </div>
                                        {computedTotal > 0 && (
                                          <div className="text-[11px] text-emerald-800">
                                            کل:{' '}
                                            {formatCurrencyValue(
                                              computedTotal,
                                              selectedProject.currency
                                            )}
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <span className="text-slate-500">
                                        توافقی / نامشخص
                                      </span>
                                    )}
                                    <div className="text-[10px] text-slate-500">
                                      درخواست:{' '}
                                      {formatJalaliDisplay(entry.requestedDateJalali)}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3">
                                    {alarm.hasCommitment ? (
                                      <div className="space-y-1">
                                        <div className="text-[11px] font-medium text-slate-700">
                                          {formatJalaliDisplay(
                                            entry.commitmentDateJalali
                                          )}
                                        </div>
                                        <span
                                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                            alarm.state === 'overdue'
                                              ? 'bg-red-100 text-red-800'
                                              : alarm.state === 'due' ||
                                                  alarm.state === 'alarm'
                                                ? 'bg-amber-100 text-amber-900'
                                                : 'bg-slate-100 text-slate-700'
                                          }`}
                                        >
                                          {alarm.isUrgent ? (
                                            <Bell className="h-3 w-3 shrink-0" />
                                          ) : (
                                            <Clock className="h-3 w-3 shrink-0" />
                                          )}
                                          {alarm.label}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-slate-400">
                                        بدون تاریخ تعهد
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3">
                                    <select
                                      aria-label={`وضعیت صف فروش ${entry.sellerName}`}
                                      value={entry.status}
                                      onChange={(e) =>
                                        void handleChangeSellQueueStatus(
                                          entry,
                                          e.target.value as ProjectSellQueueStatus
                                        )
                                      }
                                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-sky-700 focus:outline-none"
                                    >
                                      {(
                                        Object.keys(
                                          SELL_QUEUE_STATUS_LABELS
                                        ) as ProjectSellQueueStatus[]
                                      ).map((st) => (
                                        <option key={st} value={st}>
                                          {SELL_QUEUE_STATUS_LABELS[st]}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-4 py-3 text-left">
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPrefillSellQueueOrder(null);
                                          setEditingSellQueueEntry(entry);
                                          setSellQueueModalOpen(true);
                                        }}
                                        aria-label={`ویرایش ${entry.sellerName} در صف فروش`}
                                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                      >
                                        <Edit3 className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setConfirmState({
                                            kind: 'delete_sell_queue',
                                            entry,
                                          })
                                        }
                                        aria-label={`حذف ${entry.sellerName} از صف فروش`}
                                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: BUYER ACCOUNTS DIRECTORY */}
            {activeTab === 'buyers' && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      حساب‌های خریداران و سرمایه‌گذاران
                    </h3>
                    <p className="text-xs text-slate-500">
                      حساب هر کاربر با نام کامل و شماره موبایل ثبت می‌شود و در همه پروژه‌ها قابل استفاده است.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="search"
                        aria-label="جستجو در حساب خریداران"
                        placeholder="جستجو نام، موبایل یا کد ملی..."
                        value={buyerSearch}
                        onChange={(e) => setBuyerSearch(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 py-1.5 pr-8 pl-3 text-xs focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBuyer(null);
                        setBuyerModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      حساب جدید
                    </button>
                  </div>
                </div>

                {filteredBuyers.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    <Users className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    هنوز حساب خریداری ثبت نشده است.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3">نام و نام خانوادگی</th>
                          <th className="px-4 py-3">دسته‌بندی</th>
                          <th className="px-4 py-3">شماره تماس</th>
                          <th className="px-4 py-3">سهام در کل پروژه‌ها</th>
                          <th className="px-4 py-3">لیست انتظار فعال</th>
                          <th className="px-4 py-3">تولد / آدرس / توضیحات</th>
                          <th className="px-4 py-3 text-left">ویرایش</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {filteredBuyers.map((buyer) => {
                          const st = buyerStatsMap.get(buyer.id);
                          return (
                            <tr key={buyer.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3 font-bold text-slate-900">
                                {buyer.fullName}
                                {buyer.nationalId && (
                                  <div className="text-[11px] font-normal text-slate-500">
                                    کد ملی: {toPersianDigits(buyer.nationalId)}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 text-sky-900 font-medium">
                                {buyer.categoryName || 'خریدار'}
                              </td>
                              <td className="px-4 py-3 font-semibold text-slate-700" dir="ltr">
                                {toPersianDigits(buyer.phone)}
                              </td>
                              <td className="px-4 py-3">
                                {st && st.totalShares > 0 ? (
                                  <span className="font-semibold text-sky-900">
                                    {formatNumberFa(st.totalShares)} سهم
                                    {st.ownedUnits > 0
                                      ? ` (${formatNumberFa(st.ownedUnits)} واحد)`
                                      : ''}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                {st && st.waitlistCount > 0 ? (
                                  <span className="font-semibold text-amber-800">
                                    {formatNumberFa(st.waitlistCount)} مورد
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-slate-500 max-w-xs space-y-0.5">
                                {buyer.birthdayJalali && (
                                  <div className="text-[11px] text-slate-700">
                                    تولد: {formatJalaliDisplay(buyer.birthdayJalali)}
                                  </div>
                                )}
                                {buyer.address && (
                                  <div className="text-[11px] text-slate-600">
                                    آدرس: {buyer.address}
                                  </div>
                                )}
                                {buyer.notes && (
                                  <div className="text-[11px] text-slate-500">
                                    {buyer.notes}
                                  </div>
                                )}
                                {!buyer.birthdayJalali && !buyer.address && !buyer.notes && '—'}
                              </td>
                              <td className="px-4 py-3 text-left">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingBuyer(buyer);
                                    setBuyerModalOpen(true);
                                  }}
                                  aria-label={`ویرایش حساب ${buyer.fullName}`}
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      )}

      {/* Modals */}
      {selectedProject && liveSelectedConfig && selectedSummary && (
        <>
          <SaleConfigModal
            open={configModalOpen}
            project={selectedProject}
            config={liveSelectedConfig}
            latestVersion={selectedLatestVersion}
            unitsCount={projectUnits.length}
            soldSharesCount={selectedSummary.totalSharesSold}
            onClose={() => setConfigModalOpen(false)}
            onSave={handleSaveConfig}
          />
          <SaleUnitModal
            open={unitModalOpen}
            project={selectedProject}
            config={liveSelectedConfig}
            initialUnit={editingUnit}
            onClose={() => {
              setUnitModalOpen(false);
              setEditingUnit(null);
            }}
            onSave={handleSaveUnit}
          />
          <BulkUnitsSetupModal
            open={bulkUnitsModalOpen}
            project={selectedProject}
            config={liveSelectedConfig}
            existingUnits={projectUnits}
            soldSharesCount={selectedSummary.totalSharesSold}
            builderId={user?.userId ?? 0}
            onClose={() => setBulkUnitsModalOpen(false)}
            onSaveBulk={handleSaveBulkUnits}
          />
          <CreateSaleOrderModal
            open={orderModalOpen}
            project={selectedProject}
            config={liveSelectedConfig}
            summary={selectedSummary}
            units={projectUnits}
            buyers={buyers}
            counterparties={mergedCounterparties}
            initialMode={orderModalMode}
            initialUnitId={orderModalUnitId}
            convertingWaitlist={convertingWaitlist}
            onClose={() => {
              setOrderModalOpen(false);
              setConvertingWaitlist(null);
              setOrderModalUnitId(null);
            }}
            onSubmit={handleCreateOrder}
          />
          <WaitlistModal
            open={waitlistModalOpen}
            project={selectedProject}
            units={projectUnits}
            buyers={buyers}
            counterparties={mergedCounterparties}
            floorNumbers={liveSelectedConfig.floorPrices.map((f) => f.floorNumber)}
            onClose={() => setWaitlistModalOpen(false)}
            onSubmit={handleCreateWaitlist}
          />
          <OrderPaymentModal
            open={Boolean(paymentModalOrder)}
            order={paymentModalOrder}
            project={selectedProject}
            onClose={() => setPaymentModalOrder(null)}
            onSave={handleUpdateOrderPayment}
          />
          <EditSaleOrderModal
            open={Boolean(editingOrder)}
            project={selectedProject}
            config={liveSelectedConfig}
            order={editingOrder}
            units={projectUnits}
            buyers={buyers}
            counterparties={mergedCounterparties}
            onClose={() => setEditingOrder(null)}
            onSave={handleEditOrderContract}
          />
          <SellQueueModal
            open={sellQueueModalOpen}
            project={selectedProject}
            config={liveSelectedConfig}
            units={projectUnits}
            shareOrders={activeProjectShareOrders}
            buyers={buyers}
            counterparties={mergedCounterparties}
            initialEntry={editingSellQueueEntry}
            prefillOrder={prefillSellQueueOrder}
            onClose={() => {
              setSellQueueModalOpen(false);
              setEditingSellQueueEntry(null);
              setPrefillSellQueueOrder(null);
            }}
            onSave={handleSaveSellQueue}
          />
        </>
      )}

      <BuyerAccountModal
        open={buyerModalOpen}
        initialBuyer={editingBuyer}
        onClose={() => {
          setBuyerModalOpen(false);
          setEditingBuyer(null);
        }}
        onSave={handleSaveBuyer}
      />

      <ConfirmModal
        open={Boolean(confirmState)}
        title={
          confirmState?.kind === 'cancel_order'
            ? 'لغو قرارداد فروش'
            : confirmState?.kind === 'delete_order'
              ? 'حذف کامل قرارداد فروش'
              : confirmState?.kind === 'delete_unit'
                ? 'حذف واحد از فهرست فروش'
                : confirmState?.kind === 'delete_sell_queue'
                  ? 'حذف از صف فروش سهام'
                  : 'حذف از لیست انتظار'
        }
        description={
          confirmState?.kind === 'cancel_order'
            ? `آیا مطمئن هستید قرارداد «${confirmState.order.buyerName}» لغو شود؟ همه چک‌های مرتبط حذف، مبالغ دریافتی برگشت داده شده و سهام/واحد مرتبط آزاد خواهند شد.`
            : confirmState?.kind === 'delete_order'
              ? `آیا مطمئن هستید قرارداد «${confirmState.order.buyerName}» به‌طور کامل حذف شود؟ همه چک‌های مرتبط نیز از خزانه‌داری حذف و موجودی اصلاح می‌شود.`
              : confirmState?.kind === 'delete_unit'
                ? `آیا مطمئن هستید «${confirmState.unit.title}» حذف شود؟`
                : confirmState?.kind === 'delete_sell_queue'
                  ? `آیا مطمئن هستید درخواست «${confirmState.entry.sellerName}» از صف فروش سهام حذف شود؟`
                  : confirmState?.kind === 'delete_waitlist'
                    ? `آیا مطمئن هستید درخواست «${confirmState.entry.buyerName}» از لیست انتظار حذف شود؟`
                    : ''
        }
        confirmLabel={
          confirmState?.kind === 'cancel_order' ? 'لغو قرارداد' : 'حذف'
        }
        tone="danger"
        onCancel={() => setConfirmState(null)}
        onConfirm={() => void handleConfirmAction()}
      />
    </div>
  );
}
