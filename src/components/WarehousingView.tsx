'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bot,
  CheckCircle2,
  Clock,
  Edit3,
  GitBranch,
  Link2,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  Warehouse,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  ProjectMaterialRequirementDTO,
  WarehouseMaterialDTO,
  WarehousingSnapshot,
} from '../db/warehousingRepo';
import { formatJalaliDisplay, getTodayJalali, toPersianDigits } from '../utils/jalali';
import { formatCurrencyValue } from '../utils/pricing';
import {
  computeAlarmDateJalali,
  DEFAULT_ALARM_LEAD_DAYS,
  MATERIAL_CATEGORIES,
  MATERIAL_UNITS,
  type MaterialAlarmSeverity,
  type MaterialRequirementStatus,
} from '../utils/warehousing';

interface WorkflowStepOption {
  key: string;
  title: string;
  phaseLabel: string;
  status: string;
}

const REQ_STATUS_META: Record<
  MaterialRequirementStatus,
  { label: string; badge: string }
> = {
  needed: {
    label: 'نیازمند تأمین',
    badge: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  partially_allocated: {
    label: 'تخصیص جزئی',
    badge: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  allocated: {
    label: 'رزرو و تأمین‌شده',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  ordered: {
    label: 'سفارش‌داده‌شده',
    badge: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  },
  consumed: {
    label: 'مصرف‌شده',
    badge: 'border-slate-200 bg-slate-100 text-slate-600',
  },
  cancelled: {
    label: 'لغوشده',
    badge: 'border-slate-200 bg-slate-50 text-slate-400',
  },
};

const ALARM_STYLE: Record<
  MaterialAlarmSeverity,
  { badge: string; row: string; label: string }
> = {
  overdue: {
    badge: 'border-red-300 bg-red-100 text-red-900',
    row: 'border-r-4 border-r-red-600',
    label: 'عقب‌افتاده',
  },
  urgent: {
    badge: 'border-red-200 bg-red-50 text-red-800',
    row: 'border-r-4 border-r-red-500',
    label: 'فوری',
  },
  soon: {
    badge: 'border-amber-300 bg-amber-50 text-amber-900',
    row: 'border-r-4 border-r-amber-500',
    label: 'زمان هشدار رسیده',
  },
  ok: {
    badge: 'border-slate-200 bg-slate-50 text-slate-600',
    row: 'border-r-4 border-r-slate-200',
    label: 'عادی',
  },
};

export function WarehousingView() {
  const { activeProjectId, activeProject } = useWorkspace();

  const [snapshot, setSnapshot] = useState<WarehousingSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [activeTab, setActiveTab] = useState<'requirements' | 'stock' | 'alarms'>(
    'requirements'
  );
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  // Workflow steps cache per projectId for step linking
  const [stepsByProject, setStepsByProject] = useState<
    Record<number, WorkflowStepOption[]>
  >({});

  // Stock Material Modal
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [editingStock, setEditingStock] = useState<WarehouseMaterialDTO | null>(null);
  const [stockName, setStockName] = useState('');
  const [stockCategory, setStockCategory] = useState<string>(MATERIAL_CATEGORIES[0]);
  const [stockUnit, setStockUnit] = useState<string>(MATERIAL_UNITS[0]);
  const [stockQty, setStockQty] = useState('');
  const [stockLocation, setStockLocation] = useState('انبار مرکزی');
  const [stockPrice, setStockPrice] = useState('');
  const [stockNotes, setStockNotes] = useState('');

  // Requirement Modal
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [editingReq, setEditingReq] =
    useState<ProjectMaterialRequirementDTO | null>(null);
  const [reqProjectId, setReqProjectId] = useState<string>('');
  const [reqMaterialId, setReqMaterialId] = useState<string>('');
  const [reqMaterialName, setReqMaterialName] = useState('');
  const [reqCategory, setReqCategory] = useState<string>(MATERIAL_CATEGORIES[0]);
  const [reqUnit, setReqUnit] = useState<string>(MATERIAL_UNITS[0]);
  const [reqQty, setReqQty] = useState('');
  const [reqAllocQty, setReqAllocQty] = useState('0');
  const [reqStepKey, setReqStepKey] = useState('');
  const [reqNeededDate, setReqNeededDate] = useState('');
  const [reqAlarmLead, setReqAlarmLead] = useState(String(DEFAULT_ALARM_LEAD_DAYS));
  const [reqNotes, setReqNotes] = useState('');

  // Quick Allocate Modal
  const [allocModalReq, setAllocModalReq] =
    useState<ProjectMaterialRequirementDTO | null>(null);
  const [allocMaterialId, setAllocMaterialId] = useState<string>('');
  const [allocAmount, setAllocAmount] = useState('');

  const flash = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 5500);
  }, []);

  const fetchSnapshot = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/warehousing', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        flash('err', data?.error || 'بارگذاری اطلاعات انبارداری انجام نشد.');
        return;
      }
      setSnapshot(data as WarehousingSnapshot);
    } catch {
      if (!silent) flash('err', 'خطا در برقراری ارتباط با سرور.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [flash]);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  const loadProjectSteps = useCallback(
    async (projectId: number) => {
      if (!projectId || stepsByProject[projectId]) return;
      try {
        const res = await fetch(`/api/assistant/workflow?projectId=${projectId}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const list = Array.isArray(data?.workflow?.activities)
          ? data.workflow.activities
              .filter((a: { reverted?: boolean }) => !a.reverted)
              .map(
                (a: {
                  key: string;
                  title: string;
                  phaseLabel?: string;
                  status?: string;
                }) => ({
                  key: a.key,
                  title: a.title,
                  phaseLabel: a.phaseLabel ?? '',
                  status: a.status ?? 'pending',
                })
              )
          : [];
        setStepsByProject((prev) => ({ ...prev, [projectId]: list }));
      } catch {
        // Ignore transient step fetch errors
      }
    },
    [stepsByProject]
  );

  useEffect(() => {
    const pid = Number(reqProjectId);
    if (Number.isInteger(pid) && pid > 0) {
      void loadProjectSteps(pid);
    }
  }, [reqProjectId, loadProjectSteps]);

  const stockList = snapshot?.stockMaterials ?? [];
  const reqList = snapshot?.requirements ?? [];
  const projects = snapshot?.projects ?? [];

  const filteredStock = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stockList.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.allocations.some((a) => a.projectName.toLowerCase().includes(q))
      );
    });
  }, [stockList, categoryFilter, query]);

  const filteredRequirements = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reqList.filter((req) => {
      if (projectFilter !== 'all' && String(req.projectId) !== projectFilter) {
        return false;
      }
      if (statusFilter === 'active') {
        if (req.status === 'cancelled' || req.status === 'consumed') return false;
      } else if (statusFilter === 'alarm') {
        if (!req.alarm.isAlarmDue) return false;
      } else if (statusFilter === 'shortage') {
        if (
          req.shortageQuantity <= 0 ||
          req.status === 'cancelled' ||
          req.status === 'consumed'
        ) {
          return false;
        }
      } else if (statusFilter !== 'all' && req.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        req.materialName.toLowerCase().includes(q) ||
        req.projectName.toLowerCase().includes(q) ||
        req.processStepTitle.toLowerCase().includes(q) ||
        req.category.toLowerCase().includes(q)
      );
    });
  }, [reqList, projectFilter, statusFilter, query]);

  const alarmItems = useMemo(() => {
    const rank: Record<MaterialAlarmSeverity, number> = {
      overdue: 0,
      urgent: 1,
      soon: 2,
      ok: 3,
    };
    return reqList
      .filter(
        (r) =>
          (projectFilter === 'all' || String(r.projectId) === projectFilter) &&
          r.status !== 'cancelled' &&
          r.status !== 'consumed' &&
          r.status !== 'allocated' &&
          r.shortageQuantity > 0
      )
      .sort((a, b) => {
        const ra = rank[a.alarm.severity];
        const rb = rank[b.alarm.severity];
        if (ra !== rb) return ra - rb;
        const da = a.alarm.daysUntilNeeded ?? 9999;
        const db = b.alarm.daysUntilNeeded ?? 9999;
        return da - db;
      });
  }, [reqList, projectFilter]);

  // Modal helpers
  const openAddStock = () => {
    setEditingStock(null);
    setStockName('');
    setStockCategory(MATERIAL_CATEGORIES[0]);
    setStockUnit(MATERIAL_UNITS[0]);
    setStockQty('');
    setStockLocation('انبار مرکزی');
    setStockPrice('');
    setStockNotes('');
    setStockModalOpen(true);
  };

  const openEditStock = (item: WarehouseMaterialDTO) => {
    setEditingStock(item);
    setStockName(item.name);
    setStockCategory(item.category);
    setStockUnit(item.unit);
    setStockQty(String(item.totalQuantity));
    setStockLocation(item.location);
    setStockPrice(item.unitEstimatedPrice !== null ? String(item.unitEstimatedPrice) : '');
    setStockNotes(item.notes);
    setStockModalOpen(true);
  };

  const openAddRequirement = () => {
    const defaultPid =
      projectFilter !== 'all'
        ? projectFilter
        : activeProjectId
          ? String(activeProjectId)
          : projects[0]
            ? String(projects[0].id)
            : '';
    setEditingReq(null);
    setReqProjectId(defaultPid);
    setReqMaterialId('');
    setReqMaterialName('');
    setReqCategory(MATERIAL_CATEGORIES[0]);
    setReqUnit(MATERIAL_UNITS[0]);
    setReqQty('');
    setReqAllocQty('0');
    setReqStepKey('');
    setReqNeededDate(getTodayJalali());
    setReqAlarmLead(String(DEFAULT_ALARM_LEAD_DAYS));
    setReqNotes('');
    setReqModalOpen(true);
  };

  const openEditRequirement = (req: ProjectMaterialRequirementDTO) => {
    setEditingReq(req);
    setReqProjectId(String(req.projectId));
    setReqMaterialId(req.materialId !== null ? String(req.materialId) : '');
    setReqMaterialName(req.materialName);
    setReqCategory(req.category);
    setReqUnit(req.unit);
    setReqQty(String(req.requiredQuantity));
    setReqAllocQty(String(req.allocatedQuantity));
    setReqStepKey(req.processStepKey ?? '');
    setReqNeededDate(req.neededByDateJalali);
    setReqAlarmLead(String(req.alarmLeadDays));
    setReqNotes(req.notes);
    setReqModalOpen(true);
  };

  const openAllocateModal = (req: ProjectMaterialRequirementDTO) => {
    setAllocModalReq(req);
    const matching =
      req.materialId !== null
        ? String(req.materialId)
        : (() => {
            const norm = req.materialName.trim().toLowerCase();
            const found = stockList.find(
              (s) =>
                s.name.trim().toLowerCase() === norm ||
                s.name.toLowerCase().includes(norm.split(' ')[0] ?? '')
            );
            return found ? String(found.id) : '';
          })();
    setAllocMaterialId(matching);
    const chosenStock = stockList.find((s) => String(s.id) === matching);
    const freePlusSelf = chosenStock
      ? chosenStock.availableQuantity +
        (req.materialId === chosenStock.id ? req.allocatedQuantity : 0)
      : 0;
    const suggested = Math.min(req.requiredQuantity, Math.max(freePlusSelf, req.allocatedQuantity));
    setAllocAmount(String(suggested > 0 ? suggested : req.requiredQuantity));
  };

  const handleSaveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('save_stock');
    try {
      const payload = {
        name: stockName.trim(),
        category: stockCategory,
        unit: stockUnit,
        totalQuantity: Number(stockQty),
        location: stockLocation.trim() || 'انبار مرکزی',
        unitEstimatedPrice: stockPrice.trim() ? Number(stockPrice) : null,
        notes: stockNotes.trim(),
      };
      const url = editingStock
        ? `/api/warehousing/materials/${editingStock.id}`
        : '/api/warehousing/materials';
      const res = await fetch(url, {
        method: editingStock ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'ذخیره موجودی انبار انجام نشد.');
        return;
      }
      setStockModalOpen(false);
      flash('ok', editingStock ? 'موجودی انبار به‌روزرسانی شد.' : 'مصالح جدید در انبار ثبت شد.');
      await fetchSnapshot(true);
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteStock = async (item: WarehouseMaterialDTO) => {
    setBusy(`del_stock_${item.id}`);
    try {
      const res = await fetch(`/api/warehousing/materials/${item.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'حذف انجام نشد.');
        return;
      }
      flash('ok', `«${item.name}» از انبار حذف شد.`);
      await fetchSnapshot(true);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveRequirement = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('save_req');
    try {
      const pid = Number(reqProjectId);
      const stepOpts = stepsByProject[pid] ?? [];
      const chosenStep = stepOpts.find((s) => s.key === reqStepKey);
      const payload = {
        projectId: pid,
        materialId: reqMaterialId ? Number(reqMaterialId) : null,
        materialName: reqMaterialName.trim(),
        category: reqCategory,
        unit: reqUnit,
        requiredQuantity: Number(reqQty),
        allocatedQuantity: reqMaterialId ? Number(reqAllocQty || 0) : 0,
        processStepKey: reqStepKey || null,
        processStepTitle: chosenStep?.title ?? editingReq?.processStepTitle ?? '',
        neededByDateJalali: reqNeededDate.trim(),
        alarmLeadDays: Number(reqAlarmLead || DEFAULT_ALARM_LEAD_DAYS),
        notes: reqNotes.trim(),
      };
      const url = editingReq
        ? `/api/warehousing/requirements/${editingReq.id}`
        : '/api/warehousing/requirements';
      const res = await fetch(url, {
        method: editingReq ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'ذخیره نیاز پروژه انجام نشد.');
        return;
      }
      setReqModalOpen(false);
      flash(
        'ok',
        editingReq
          ? 'نیاز مصالح پروژه و تخصیص آن ذخیره شد.'
          : 'نیاز مصالح جدید برای پروژه ثبت شد.'
      );
      await fetchSnapshot(true);
    } finally {
      setBusy(null);
    }
  };

  const handleQuickAllocateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocModalReq || !allocMaterialId) return;
    setBusy('allocate');
    try {
      const res = await fetch(`/api/warehousing/requirements/${allocModalReq.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          materialId: Number(allocMaterialId),
          allocatedQuantity: Number(allocAmount || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'تخصیص از انبار انجام نشد.');
        return;
      }
      setAllocModalReq(null);
      flash(
        'ok',
        `مقدار ${toPersianDigits(Number(allocAmount || 0))} ${allocModalReq.unit} اختصاصی برای «${allocModalReq.projectName}» رزرو شد.`
      );
      await fetchSnapshot(true);
    } finally {
      setBusy(null);
    }
  };

  const handleUpdateReqStatus = async (
    req: ProjectMaterialRequirementDTO,
    nextStatus: MaterialRequirementStatus
  ) => {
    setBusy(`st_${req.id}`);
    try {
      const res = await fetch(`/api/warehousing/requirements/${req.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'تغییر وضعیت انجام نشد.');
        return;
      }
      const msg =
        nextStatus === 'consumed'
          ? 'مصرف مصالح ثبت شد و از موجودی کل انبار کسر گردید.'
          : nextStatus === 'ordered'
            ? 'وضعیت به «سفارش‌داده‌شده» تغییر یافت.'
            : 'وضعیت نیاز مصالح به‌روزرسانی شد.';
      flash('ok', msg);
      await fetchSnapshot(true);
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteReq = async (req: ProjectMaterialRequirementDTO) => {
    setBusy(`del_req_${req.id}`);
    try {
      const res = await fetch(`/api/warehousing/requirements/${req.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'حذف انجام نشد.');
        return;
      }
      flash('ok', `نیاز «${req.materialName}» حذف و هر رزرو مربوطه آزاد شد.`);
      await fetchSnapshot(true);
    } finally {
      setBusy(null);
    }
  };

  const handleRunAiSync = async () => {
    setBusy('ai_sync');
    try {
      const res = await fetch('/api/warehousing/ai-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: projectFilter !== 'all' ? Number(projectFilter) : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'بررسی هوشمند انجام نشد.');
        return;
      }
      flash(
        'ok',
        `بررسی انجام شد (${toPersianDigits(data.projectsChecked ?? 0)} پروژه جاری): ${toPersianDigits(
          data.insertedCount ?? 0
        )} نیاز مصالح جدید اضافه شد و ${toPersianDigits(
          data.alarmsSentCount ?? 0
        )} هشدار ارسال گردید.`
      );
      await fetchSnapshot(true);
    } finally {
      setBusy(null);
    }
  };

  const summary = snapshot?.summary;
  const currency = activeProject?.currency ?? 'تومان';
  const reqStepOptions = stepsByProject[Number(reqProjectId)] ?? [];
  const selectedReqStock = stockList.find((s) => String(s.id) === reqMaterialId);
  const selectedAllocStock = stockList.find((s) => String(s.id) === allocMaterialId);

  const reqFreeCapacity = selectedReqStock
    ? selectedReqStock.availableQuantity +
      (editingReq && editingReq.materialId === selectedReqStock.id
        ? editingReq.allocatedQuantity
        : 0)
    : 0;

  const allocFreeCapacity = selectedAllocStock
    ? selectedAllocStock.availableQuantity +
      (allocModalReq && allocModalReq.materialId === selectedAllocStock.id
        ? allocModalReq.allocatedQuantity
        : 0)
    : 0;

  const previewAlarmDate = computeAlarmDateJalali(
    reqNeededDate,
    Number(reqAlarmLead || 0)
  );

  return (
    <div dir="rtl" className="space-y-4">
      {/* Top Toolbar & Summary */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-[240px]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
                <Warehouse className="h-4 w-4" />
              </div>
              <h1 className="text-sm sm:text-base font-extrabold text-slate-900">
                انبارداری و مدیریت مصالح پروژه‌ها
              </h1>
            </div>
            <p className="mt-1 text-[11px] sm:text-xs leading-5 text-slate-500">
              موجودی قابل استفاده انبار مرکزی، رزرو اختصاصی مصالح برای هر پروژه (بدون تداخل بین پروژه‌ها)، اتصال به مراحل پیشرفت، پیشنهاد دوره‌ای هوشمند و هشدار خودکار موعد تأمین.
            </p>
          </div>

          <div className="flex w-full sm:w-auto flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={busy === 'ai_sync'}
              onClick={() => void handleRunAiSync()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-700 bg-sky-50 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50 whitespace-nowrap"
            >
              {busy === 'ai_sync' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Bot className="h-3.5 w-3.5" />
              )}
              پیشنهاد هوشمند و هشدارها
            </button>
            <button
              type="button"
              onClick={openAddStock}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Package className="h-3.5 w-3.5" />
              ثبت موجودی انبار
            </button>
            <button
              type="button"
              onClick={openAddRequirement}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              ثبت نیاز پروژه
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        {summary && (
          <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                اقلام موجود در انبار
              </div>
              <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">
                {toPersianDigits(summary.stockItemsCount)} قلم
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                تأمین و رزروشده کامل
              </div>
              <div className="mt-0.5 text-base font-extrabold text-emerald-700 tabular-nums">
                {toPersianDigits(summary.allocatedCount)} مورد
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                کسری / نیازمند تأمین
              </div>
              <div className="mt-0.5 text-base font-extrabold text-amber-800 tabular-nums">
                {toPersianDigits(summary.shortageCount)} مورد
              </div>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/70 px-3 py-2">
              <div className="text-[11px] font-medium text-red-800">
                هشدارهای فعال موعد نیاز
              </div>
              <div className="mt-0.5 text-base font-extrabold text-red-700 tabular-nums">
                {toPersianDigits(summary.dueAlarmsCount)} هشدار
              </div>
            </div>
          </div>
        )}

        {/* Tab Divider */}
        <div
          role="tablist"
          aria-label="بخش‌های انبارداری"
          className="mt-3 flex flex-nowrap items-center gap-1 overflow-x-auto border-t border-slate-200 pt-2.5 pb-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'requirements'}
            onClick={() => setActiveTab('requirements')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
              activeTab === 'requirements'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            نیازهای پروژه‌ها و تخصیص
            {summary && summary.shortageCount > 0 && (
              <span
                className={`inline-flex min-w-5 items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  activeTab === 'requirements'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {toPersianDigits(summary.shortageCount)}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stock'}
            onClick={() => setActiveTab('stock')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
              activeTab === 'stock'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            موجودی انبار مرکزی
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'alarms'}
            onClick={() => setActiveTab('alarms')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
              activeTab === 'alarms'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            هشدارها و زمان‌بندی تأمین
            {summary && summary.dueAlarmsCount > 0 && (
              <span
                className={`inline-flex min-w-5 items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  activeTab === 'alarms'
                    ? 'bg-red-500 text-white'
                    : 'bg-red-100 text-red-800'
                }`}
              >
                {toPersianDigits(summary.dueAlarmsCount)}
              </span>
            )}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="بستن اعلان"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
          در حال بارگذاری اطلاعات انبارداری...
        </div>
      ) : activeTab === 'requirements' ? (
        /* TAB 1: Project Material Requirements & Exclusive Reservations */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="relative min-w-0 flex-1 basis-[180px]">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="جستجوی مصالح، پروژه یا مرحله پیشرفت..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="all">همه پروژه‌ها</option>
              {projects.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name} ({p.status})
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="active">فعال (نیازمند / رزرو / سفارش)</option>
              <option value="alarm">فقط دارای هشدار فعال</option>
              <option value="shortage">فقط دارای کسری</option>
              <option value="allocated">تأمین و رزروشده کامل</option>
              <option value="ordered">سفارش‌داده‌شده</option>
              <option value="consumed">مصرف‌شده</option>
              <option value="all">همه وضعیت‌ها</option>
            </select>
          </div>

          {filteredRequirements.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2.5">
              <Package className="mx-auto h-9 w-9 text-slate-300" />
              <div className="text-sm font-bold text-slate-800">
                هنوز نیاز مصالحی با این فیلتر ثبت نشده است
              </div>
              <p className="mx-auto max-w-md text-xs text-slate-500">
                می‌توانید نیاز مصالح را دستی ثبت کنید یا دکمه «پیشنهاد هوشمند و هشدارها» را بزنید تا سیستم برای مراحل پیش‌روی پروژه‌های جاری، مصالح مورد نیاز را همراه با زمان‌بندی هشدار اضافه کند.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredRequirements.map((req) => {
                const stMeta = REQ_STATUS_META[req.status];
                const alStyle = ALARM_STYLE[req.alarm.severity];
                const pct =
                  req.requiredQuantity > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (req.allocatedQuantity / req.requiredQuantity) * 100
                        )
                      )
                    : 0;

                return (
                  <div
                    key={req.id}
                    className={`rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5 ${alStyle.row}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-extrabold text-slate-900">
                            {req.materialName}
                          </span>
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-bold ${stMeta.badge}`}
                          >
                            {stMeta.label}
                          </span>
                          {req.source === 'ai' && (
                            <span className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                              <Bot className="h-3 w-3" />
                              پیشنهاد هوشمند
                            </span>
                          )}
                          {req.alarm.isAlarmDue && (
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${alStyle.badge}`}
                            >
                              <AlertTriangle className="h-3 w-3" />
                              {alStyle.label}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                          <span className="font-bold text-slate-800">
                            پروژه: {req.projectName}
                          </span>
                          {req.processStepTitle && (
                            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                              <GitBranch className="h-3 w-3 text-slate-500" />
                              مرحله: {req.processStepTitle}
                            </span>
                          )}
                          <span>{req.category}</span>
                        </div>
                      </div>

                      <div className="text-left tabular-nums shrink-0">
                        <div className="text-xs font-extrabold text-slate-900">
                          نیاز: {toPersianDigits(req.requiredQuantity)} {req.unit}
                        </div>
                        <div className="text-[11px] text-emerald-700 font-semibold">
                          رزروشده: {toPersianDigits(req.allocatedQuantity)} {req.unit}
                        </div>
                        {req.shortageQuantity > 0 &&
                          req.status !== 'consumed' &&
                          req.status !== 'cancelled' && (
                            <div className="text-[11px] text-red-700 font-bold">
                              کسری: {toPersianDigits(req.shortageQuantity)} {req.unit}
                            </div>
                          )}
                      </div>
                    </div>

                    {/* Allocation progress bar */}
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all ${
                          pct >= 100
                            ? 'bg-emerald-600'
                            : pct > 0
                              ? 'bg-sky-600'
                              : 'bg-amber-400'
                        }`}
                        style={{ width: `${Math.max(pct, 0)}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                          موعد نیاز:{' '}
                          <strong className="text-slate-900">
                            {formatJalaliDisplay(req.neededByDateJalali)}
                          </strong>
                        </span>
                        {req.alarmDateJalali && (
                          <span className="inline-flex items-center gap-1">
                            <Bell className="h-3.5 w-3.5 text-amber-600" />
                            زمان هشدار: {formatJalaliDisplay(req.alarmDateJalali)} (
                            {toPersianDigits(req.alarmLeadDays)} روز قبل)
                          </span>
                        )}
                        <span className="text-slate-500">{req.alarm.headline}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {req.status !== 'consumed' &&
                          req.status !== 'cancelled' && (
                            <>
                              <button
                                type="button"
                                onClick={() => openAllocateModal(req)}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
                              >
                                <Link2 className="h-3 w-3" />
                                تخصیص از انبار
                              </button>
                              {req.shortageQuantity > 0 && req.status !== 'ordered' && (
                                <button
                                  type="button"
                                  disabled={busy === `st_${req.id}`}
                                  onClick={() =>
                                    void handleUpdateReqStatus(req, 'ordered')
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                                >
                                  <ShoppingCart className="h-3 w-3" />
                                  سفارش دادم
                                </button>
                              )}
                              {req.allocatedQuantity > 0 && (
                                <button
                                  type="button"
                                  disabled={busy === `st_${req.id}`}
                                  onClick={() =>
                                    void handleUpdateReqStatus(req, 'consumed')
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  ثبت مصرف
                                </button>
                              )}
                            </>
                          )}
                        <button
                          type="button"
                          onClick={() => openEditRequirement(req)}
                          aria-label="ویرایش"
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy === `del_req_${req.id}`}
                          onClick={() => void handleDeleteReq(req)}
                          aria-label="حذف"
                          className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {(req.aiSuggestionNote || req.notes) && (
                      <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                        {req.notes || req.aiSuggestionNote}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeTab === 'stock' ? (
        /* TAB 2: Central Warehouse Available Stock */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="relative min-w-0 flex-1 basis-[180px]">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="جستجوی نام مصالح، محل نگهداری یا پروژه..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="all">همه دسته‌ها</option>
              {MATERIAL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {filteredStock.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2.5">
              <Warehouse className="mx-auto h-9 w-9 text-slate-300" />
              <div className="text-sm font-bold text-slate-800">
                هنوز کالایی در انبار مرکزی ثبت نشده است
              </div>
              <p className="text-xs text-slate-500">
                مصالحی که در اختیار دارید را ثبت کنید تا بتوانید آن‌ها را به‌صورت اختصاصی به پروژه‌ها تخصیص دهید و از دوباره‌شماری جلوگیری شود.
              </p>
              <button
                type="button"
                onClick={openAddStock}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                ثبت اولین موجودی انبار
              </button>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {filteredStock.map((item) => {
                const reservedPct =
                  item.totalQuantity > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (item.reservedQuantity / item.totalQuantity) * 100
                        )
                      )
                    : 0;
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold text-slate-900 truncate">
                          {item.name}
                        </h3>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {item.category} • محل: {item.location}
                          {item.unitEstimatedPrice !== null
                            ? ` • نرخ تخمینی: ${formatCurrencyValue(
                                item.unitEstimatedPrice,
                                currency
                              )}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditStock(item)}
                          aria-label="ویرایش موجودی"
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy === `del_stock_${item.id}`}
                          onClick={() => void handleDeleteStock(item)}
                          aria-label="حذف موجودی"
                          className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                        <div className="text-[10px] text-slate-500">کل انبار</div>
                        <div className="mt-0.5 text-xs font-extrabold text-slate-900">
                          {toPersianDigits(item.totalQuantity)} {item.unit}
                        </div>
                      </div>
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-2">
                        <div className="text-[10px] text-amber-800">رزروشده</div>
                        <div className="mt-0.5 text-xs font-extrabold text-amber-900">
                          {toPersianDigits(item.reservedQuantity)} {item.unit}
                        </div>
                      </div>
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2">
                        <div className="text-[10px] text-emerald-800">
                          آزاد و قابل استفاده
                        </div>
                        <div className="mt-0.5 text-xs font-extrabold text-emerald-900">
                          {toPersianDigits(item.availableQuantity)} {item.unit}
                        </div>
                      </div>
                    </div>

                    <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-100">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${reservedPct}%` }}
                      />
                    </div>

                    {item.allocations.length > 0 ? (
                      <div className="space-y-1 border-t border-slate-100 pt-2">
                        <div className="text-[10px] font-bold text-slate-500">
                          تخصیص اختصاصی به پروژه‌ها (غیرقابل استفاده برای سایر پروژه‌ها):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {item.allocations.map((al) => (
                            <span
                              key={al.requirementId}
                              className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50/70 px-2 py-0.5 text-[10px] font-bold text-amber-950 tabular-nums"
                            >
                              {al.projectName}: {toPersianDigits(al.allocatedQuantity)}{' '}
                              {item.unit}
                              {al.processStepTitle ? ` (${al.processStepTitle})` : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="border-t border-slate-100 pt-2 text-[11px] text-emerald-700">
                        تمام موجودی این قلم آزاد و آماده تخصیص به پروژه‌ها است.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* TAB 3: Alarms & Procurement Schedule */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs">
            <div className="flex items-center gap-2 text-amber-950">
              <Bell className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                این بخش تمام مصالح <strong>موجودنشده یا دارای کسری</strong> را به ترتیب فوریت موعد نیاز نمایش می‌دهد.
              </span>
            </div>
            <button
              type="button"
              disabled={busy === 'ai_sync'}
              onClick={() => void handleRunAiSync()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Bell className="h-3.5 w-3.5" />
              ارسال هشدارهای سررسیدشده
            </button>
          </div>

          {alarmItems.length === 0 ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-10 text-center space-y-1.5">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
              <div className="text-sm font-bold text-emerald-950">
                هیچ کمبود یا هشدار بازی وجود ندارد
              </div>
              <p className="text-xs text-emerald-800">
                همه مصالح مورد نیاز فعلاً تأمین یا رزرو شده‌اند.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {alarmItems.map((req) => {
                const st = ALARM_STYLE[req.alarm.severity];
                return (
                  <div
                    key={req.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs ${st.row}`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-bold ${st.badge}`}
                        >
                          {st.label}
                        </span>
                        <span className="text-sm font-extrabold text-slate-900">
                          {req.materialName}
                        </span>
                        <span className="text-xs font-bold text-red-700 tabular-nums">
                          کسری: {toPersianDigits(req.shortageQuantity)} {req.unit}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                        <span className="font-bold text-slate-800">
                          {req.projectName}
                        </span>
                        {req.processStepTitle && (
                          <span>مرحله: {req.processStepTitle}</span>
                        )}
                        <span>
                          موعد نیاز: {formatJalaliDisplay(req.neededByDateJalali)}
                        </span>
                        <span>
                          شروع هشدار: {formatJalaliDisplay(req.alarmDateJalali)}
                        </span>
                        <span className="font-semibold text-slate-700">
                          {req.alarm.headline}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openAllocateModal(req)}
                        className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
                      >
                        تخصیص از انبار
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditRequirement(req)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        تنظیم زمان
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Stock Material Modal */}
      {stockModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-slate-900/50 p-3 sm:p-4">
          <form
            onSubmit={handleSaveStock}
            className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                {editingStock
                  ? 'ویرایش موجودی انبار'
                  : 'ثبت موجودی جدید در انبار مرکزی'}
              </h3>
              <button
                type="button"
                onClick={() => setStockModalOpen(false)}
                aria-label="بستن"
              >
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                نام مصالح
              </label>
              <input
                type="text"
                required
                value={stockName}
                onChange={(e) => setStockName(e.target.value)}
                placeholder="مثلاً: میلگرد آجدار ۱۶ یا سیمان تیپ ۲"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  دسته‌بندی
                </label>
                <select
                  value={stockCategory}
                  onChange={(e) => setStockCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                >
                  {MATERIAL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  واحد شمارش
                </label>
                <select
                  value={stockUnit}
                  onChange={(e) => setStockUnit(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                >
                  {MATERIAL_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  موجودی کل انبار
                </label>
                <input
                  type="number"
                  step="any"
                  min={editingStock ? editingStock.reservedQuantity : 0}
                  required
                  value={stockQty}
                  onChange={(e) => setStockQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums"
                />
                {editingStock && editingStock.reservedQuantity > 0 && (
                  <p className="mt-0.5 text-[10px] text-amber-700 tabular-nums">
                    حداقل {toPersianDigits(editingStock.reservedQuantity)} رزروشده است
                  </p>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  محل نگهداری
                </label>
                <input
                  type="text"
                  value={stockLocation}
                  onChange={(e) => setStockLocation(e.target.value)}
                  placeholder="انبار مرکزی"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                قیمت تخمینی هر واحد ({currency}) — اختیاری
              </label>
              <input
                type="number"
                min={0}
                value={stockPrice}
                onChange={(e) => setStockPrice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                توضیحات
              </label>
              <input
                type="text"
                value={stockNotes}
                onChange={(e) => setStockNotes(e.target.value)}
                placeholder="برند، سایز، مشخصات فنی..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStockModalOpen(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700"
              >
                لغو
              </button>
              <button
                type="submit"
                disabled={busy === 'save_stock'}
                className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                ذخیره موجودی
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Project Requirement Modal */}
      {reqModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-slate-900/50 p-3 sm:p-4">
          <form
            onSubmit={handleSaveRequirement}
            className="my-auto max-h-[90dvh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                {editingReq
                  ? 'ویرایش نیاز مصالح و زمان‌بندی هشدار'
                  : 'ثبت نیاز مصالح جدید برای پروژه'}
              </h3>
              <button
                type="button"
                onClick={() => setReqModalOpen(false)}
                aria-label="بستن"
              >
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  پروژه
                </label>
                <select
                  required
                  value={reqProjectId}
                  disabled={Boolean(editingReq)}
                  onChange={(e) => {
                    setReqProjectId(e.target.value);
                    setReqStepKey('');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs disabled:bg-slate-100"
                >
                  <option value="">انتخاب پروژه...</option>
                  {projects.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  مرحله پیشرفت مرتبط (نقشه فرایند)
                </label>
                <select
                  value={reqStepKey}
                  onChange={(e) => setReqStepKey(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                >
                  <option value="">بدون اتصال به مرحله</option>
                  {reqStepOptions.map((st) => (
                    <option key={st.key} value={st.key}>
                      {st.phaseLabel ? `${st.phaseLabel} — ` : ''}
                      {st.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                اتصال به موجودی انبار مرکزی (اختیاری — برای رزرو اختصاصی)
              </label>
              <select
                value={reqMaterialId}
                onChange={(e) => {
                  const idVal = e.target.value;
                  setReqMaterialId(idVal);
                  const found = stockList.find((s) => String(s.id) === idVal);
                  if (found) {
                    if (!reqMaterialName.trim()) setReqMaterialName(found.name);
                    setReqCategory(found.category);
                    setReqUnit(found.unit);
                  } else {
                    setReqAllocQty('0');
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
              >
                <option value="">فعلاً در انبار موجود نیست / تأمین خارجی</option>
                {stockList.map((s) => {
                  const freeForThis =
                    s.availableQuantity +
                    (editingReq && editingReq.materialId === s.id
                      ? editingReq.allocatedQuantity
                      : 0);
                  return (
                    <option key={s.id} value={String(s.id)}>
                      {s.name} (آزاد: {toPersianDigits(freeForThis)} {s.unit})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                نام مصالح مورد نیاز
              </label>
              <input
                type="text"
                required
                value={reqMaterialName}
                onChange={(e) => setReqMaterialName(e.target.value)}
                placeholder="مثلاً: سیمان تیپ ۲"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  دسته‌بندی
                </label>
                <select
                  value={reqCategory}
                  onChange={(e) => setReqCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                >
                  {MATERIAL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  واحد
                </label>
                <select
                  value={reqUnit}
                  onChange={(e) => setReqUnit(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                >
                  {MATERIAL_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  مقدار مورد نیاز پروژه
                </label>
                <input
                  type="number"
                  step="any"
                  min={0.001}
                  required
                  value={reqQty}
                  onChange={(e) => setReqQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  مقدار رزروشده اختصاصی از انبار
                </label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  disabled={!reqMaterialId}
                  value={reqAllocQty}
                  onChange={(e) => setReqAllocQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums disabled:bg-slate-100"
                />
                {selectedReqStock && (
                  <p className="mt-0.5 text-[10px] text-emerald-700 tabular-nums">
                    ظرفیت آزاد قابل رزرو: {toPersianDigits(reqFreeCapacity)}{' '}
                    {selectedReqStock.unit}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl border border-amber-200 bg-amber-50/50 p-2.5">
              <div>
                <label className="block text-[11px] font-bold text-amber-950">
                  موعد نیاز (تاریخ شمسی)
                </label>
                <input
                  type="text"
                  value={reqNeededDate}
                  onChange={(e) => setReqNeededDate(e.target.value)}
                  placeholder="۱۴۰۵/۰۲/۲۰"
                  className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-amber-950">
                  هشدار چند روز قبل؟
                </label>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={reqAlarmLead}
                  onChange={(e) => setReqAlarmLead(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
              {previewAlarmDate && (
                <div className="col-span-2 text-[10px] font-semibold text-amber-900 tabular-nums">
                  در صورت کمبود/نبودن در انبار، دستیار هوشمند از تاریخ{' '}
                  <strong>{formatJalaliDisplay(previewAlarmDate)}</strong> پیام و هشدار ارسال می‌کند.
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                توضیحات
              </label>
              <input
                type="text"
                value={reqNotes}
                onChange={(e) => setReqNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReqModalOpen(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700"
              >
                لغو
              </button>
              <button
                type="submit"
                disabled={busy === 'save_req'}
                className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                ذخیره نیاز پروژه
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Exclusive Allocation Modal */}
      {allocModalReq && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-slate-900/50 p-3 sm:p-4">
          <form
            onSubmit={handleQuickAllocateSubmit}
            className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                تخصیص اختصاصی از انبار به «{allocModalReq.projectName}»
              </h3>
              <button
                type="button"
                onClick={() => setAllocModalReq(null)}
                aria-label="بستن"
              >
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <p className="rounded-lg bg-slate-50 p-2.5 text-[11px] leading-5 text-slate-600">
              مقداری که رزرو می‌کنید فقط متعلق به پروژه{' '}
              <strong>{allocModalReq.projectName}</strong> خواهد بود و از موجودی آزاد سایر پروژه‌ها کسر می‌شود تا دوباره‌شماری نشود.
            </p>

            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                انتخاب کالا از انبار مرکزی
              </label>
              <select
                required
                value={allocMaterialId}
                onChange={(e) => setAllocMaterialId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
              >
                <option value="">انتخاب کنید...</option>
                {stockList.map((s) => {
                  const freeForThis =
                    s.availableQuantity +
                    (allocModalReq.materialId === s.id
                      ? allocModalReq.allocatedQuantity
                      : 0);
                  return (
                    <option key={s.id} value={String(s.id)}>
                      {s.name} — آزاد: {toPersianDigits(freeForThis)} {s.unit} (کل:{' '}
                      {toPersianDigits(s.totalQuantity)})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                مقدار رزرو ({allocModalReq.unit}) — نیاز کل:{' '}
                {toPersianDigits(allocModalReq.requiredQuantity)}
              </label>
              <input
                type="number"
                step="any"
                min={0}
                required
                value={allocAmount}
                onChange={(e) => setAllocAmount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums"
              />
              {selectedAllocStock && (
                <div className="mt-1 text-[10px] text-slate-600 tabular-nums">
                  حداکثر قابل تخصیص بدون تداخل با پروژه‌های دیگر:{' '}
                  <strong className="text-emerald-800">
                    {toPersianDigits(Math.min(allocModalReq.requiredQuantity, allocFreeCapacity))}{' '}
                    {selectedAllocStock.unit}
                  </strong>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAllocModalReq(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={busy === 'allocate' || !allocMaterialId}
                className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                تأیید و رزرو اختصاصی
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
