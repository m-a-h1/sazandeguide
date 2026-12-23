'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BarChart3,
  Bell,
  Bot,
  Calendar,
  Check,
  Clock,
  Coins,
  GitBranch,
  List,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  DurationConfidence,
  ProjectWorkflowContext,
  WorkflowActivity,
  WorkflowActivityStatus,
} from '../utils/executiveAssistant';
import {
  collectConnectedKeys,
  computeRootTreeLayout,
  wouldCreateCycle,
  type ReminderShiftPreview,
} from '../utils/processTreeLayout';
import { computeProjectTimingReport } from '../utils/processTimingAnalytics';
import { computeProjectPricesReport } from '../utils/processPricesAnalytics';
import { formatCurrencyValue } from '../utils/pricing';
import { getTodayJalali, toPersianDigits } from '../utils/jalali';
import { ProcessTimingAnalyticsTab } from './ProcessTimingAnalyticsTab';
import { ProcessPricesAnalyticsTab } from './ProcessPricesAnalyticsTab';

interface WorkflowTemplateSummary {
  id: number;
  scope: 'base' | 'learned';
  key: string;
  version: number;
  title: string;
  description: string;
  activities: Array<{ key: string; title: string }>;
}

interface ProjectWorkflowPayload {
  id: number;
  projectId: number;
  sourceTemplateId: number | null;
  sourceTemplateVersion: number;
  sourceTemplateScope: 'base' | 'learned';
  workWeekdays: number[];
  holidayDatesJalali: string[];
  context: ProjectWorkflowContext;
  activities: WorkflowActivity[];
  lastReviewedDateJalali: string;
  lastReviewSummary: string;
}

interface PendingConfirmState {
  title: string;
  message: string;
  shiftedReminders: ReminderShiftPreview[];
  conflicts: Array<{ title: string; detail: string }>;
  payload: Record<string, unknown>;
}

const STATUS_META: Record<
  WorkflowActivityStatus,
  { label: string; badge: string; accent: string; dot: string }
> = {
  pending: {
    label: 'در انتظار',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    accent: 'border-r-slate-400',
    dot: 'bg-slate-400',
  },
  awaiting_approval: {
    label: 'نیازمند تأیید',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    accent: 'border-r-amber-500',
    dot: 'bg-amber-500',
  },
  in_progress: {
    label: 'در حال اجرا',
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
    accent: 'border-r-sky-600',
    dot: 'bg-sky-600',
  },
  blocked: {
    label: 'مسدود',
    badge: 'bg-red-50 text-red-800 border-red-200',
    accent: 'border-r-red-500',
    dot: 'bg-red-500',
  },
  completed: {
    label: 'تکمیل‌شده',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    accent: 'border-r-emerald-600',
    dot: 'bg-emerald-600',
  },
  skipped: {
    label: 'غیرمشمول',
    badge: 'bg-slate-50 text-slate-400 border-slate-200',
    accent: 'border-r-slate-300',
    dot: 'bg-slate-300',
  },
};

const CONFIDENCE_OPTIONS: Array<{ value: DurationConfidence; label: string }> = [
  { value: 'unknown', label: 'نامشخص' },
  { value: 'low', label: 'اولیه / نامطمئن' },
  { value: 'medium', label: 'متوسط' },
  { value: 'high', label: 'قطعی / مطمئن' },
];

export const ASSISTANT_SYNC_EVENT = 'sazande:assistant-sync';
export const OPEN_ASSISTANT_CHAT_EVENT = 'sazande:open-assistant-chat';

export function emitAssistantSync(projectId: number | null) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(ASSISTANT_SYNC_EVENT, { detail: { projectId } })
  );
}

export function BuildProcessAssistantView() {
  const { activeProject, activeProjectId, projectExpenses } = useWorkspace();

  const [workflow, setWorkflow] = useState<ProjectWorkflowPayload | null>(null);
  const [baseTemplates, setBaseTemplates] = useState<WorkflowTemplateSummary[]>([]);
  const [learnedTemplates, setLearnedTemplates] = useState<
    WorkflowTemplateSummary[]
  >([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Active view tab divider (Root Tree Map vs Timing Analytics vs Prices & Expenses)
  const [activeTab, setActiveTab] = useState<'map' | 'timing' | 'prices'>('map');
  const [mapViewMode, setMapViewMode] = useState<'map' | 'list'>('map');
  const [focusedPriceStepKey, setFocusedPriceStepKey] = useState<string | null>(
    null
  );

  // Selected node & side inspector form
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPhase, setEditPhase] = useState('');
  const [editStatus, setEditStatus] = useState<WorkflowActivityStatus>('pending');
  const [editOwner, setEditOwner] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editDurationBasis, setEditDurationBasis] = useState('');
  const [editConfidence, setEditConfidence] =
    useState<DurationConfidence>('unknown');
  const [editCost, setEditCost] = useState('');
  const [editCostBasis, setEditCostBasis] = useState('');
  const [editPlannedStart, setEditPlannedStart] = useState('');
  const [editPlannedEnd, setEditPlannedEnd] = useState('');
  const [editActualStart, setEditActualStart] = useState('');
  const [editActualEnd, setEditActualEnd] = useState('');
  const [editForecastEnd, setEditForecastEnd] = useState('');
  const [editDeps, setEditDeps] = useState<string[]>([]);
  const [editConditionRule, setEditConditionRule] = useState('');
  const [editSafety, setEditSafety] = useState(false);
  const [editRemEnabled, setEditRemEnabled] = useState(false);
  const [editRemLead, setEditRemLead] = useState('2');
  const [editRemLabel, setEditRemLabel] = useState('');

  // Add node modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPhase, setNewPhase] = useState('');
  const [newDuration, setNewDuration] = useState('5');
  const [newDeps, setNewDeps] = useState<string[]>([]);
  const [newRemEnabled, setNewRemEnabled] = useState(true);
  const [newRemLead, setNewRemLead] = useState('2');
  const [newRemLabel, setNewRemLabel] = useState('');
  const [newSafety, setNewSafety] = useState(false);

  // Reminder shift confirmation modal
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState | null>(
    null
  );

  // Starter template form
  const [initTemplateChoice, setInitTemplateChoice] = useState<string>(
    'key:base_full_residential_0_to_100'
  );
  const [initDemolition, setInitDemolition] = useState<'yes' | 'no' | 'unknown'>(
    'yes'
  );
  const [initStartDate, setInitStartDate] = useState(() => getTodayJalali());
  const [initReliable, setInitReliable] = useState<'yes' | 'no' | 'unknown'>(
    'unknown'
  );
  const [initReserveDate, setInitReserveDate] = useState('');

  // Interactive pan & zoom state for the root-tree canvas
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasCardRef = useRef<HTMLDivElement | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const [zoom, setZoom] = useState(0.86);
  const [pan, setPan] = useState({ x: 0, y: 12 });
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });
  const pinchStateRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    worldX: number;
    worldY: number;
  }>({
    active: false,
    startDist: 0,
    startZoom: 1,
    worldX: 0,
    worldY: 0,
  });
  const suppressNodeClickRef = useRef(false);
  const [isPanning, setIsPanning] = useState(false);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  // Template save modal
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [lessonNote, setLessonNote] = useState('');

  // Clear / Reseed map modal
  const [clearModalOpen, setClearModalOpen] = useState(false);

  const flash = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  }, []);

  const fetchWorkflow = useCallback(
    async (silent = false) => {
      if (!activeProjectId) {
        setWorkflow(null);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const res = await fetch(
          `/api/assistant/workflow?projectId=${activeProjectId}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        setWorkflow(data.workflow ?? null);
        setBaseTemplates(
          Array.isArray(data.baseTemplates) ? data.baseTemplates : []
        );
        setLearnedTemplates(
          Array.isArray(data.learnedTemplates) ? data.learnedTemplates : []
        );
      } catch {
        // Ignore transient network errors during background sync
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeProjectId]
  );

  useEffect(() => {
    setSelectedKey(null);
    void fetchWorkflow();
  }, [fetchWorkflow]);

  // Listen for live sync events triggered by the floating island chat
  useEffect(() => {
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: number | null }>).detail;
      if (!detail?.projectId || detail.projectId === activeProjectId) {
        void fetchWorkflow(true);
      }
    };
    window.addEventListener(ASSISTANT_SYNC_EVENT, onSync);
    return () => window.removeEventListener(ASSISTANT_SYNC_EVENT, onSync);
  }, [activeProjectId, fetchWorkflow]);

  const activeActivities = useMemo(
    () => (workflow?.activities ?? []).filter((a) => !a.reverted),
    [workflow]
  );

  const layout = useMemo(
    () => computeRootTreeLayout(activeActivities),
    [activeActivities]
  );

  const selectedActivity = useMemo(
    () => activeActivities.find((a) => a.key === selectedKey) ?? null,
    [activeActivities, selectedKey]
  );

  const connectedKeys = useMemo(
    () => collectConnectedKeys(activeActivities, selectedKey),
    [activeActivities, selectedKey]
  );

  // Sync inspector fields whenever selected node changes
  useEffect(() => {
    if (!selectedActivity) return;
    setEditTitle(selectedActivity.title);
    setEditPhase(selectedActivity.phaseLabel ?? '');
    setEditStatus(selectedActivity.status);
    setEditOwner(selectedActivity.ownerName ?? '');
    setEditDuration(
      selectedActivity.estimatedDurationDays !== null &&
        selectedActivity.estimatedDurationDays !== undefined
        ? String(selectedActivity.estimatedDurationDays)
        : ''
    );
    setEditDurationBasis(selectedActivity.durationBasis ?? '');
    setEditConfidence(selectedActivity.durationConfidence ?? 'unknown');
    setEditCost(
      selectedActivity.estimatedCost !== null &&
        selectedActivity.estimatedCost !== undefined
        ? String(selectedActivity.estimatedCost)
        : ''
    );
    setEditCostBasis(selectedActivity.costBasis ?? '');
    setEditPlannedStart(selectedActivity.plannedStartDateJalali ?? '');
    setEditPlannedEnd(selectedActivity.plannedEndDateJalali ?? '');
    setEditActualStart(selectedActivity.actualStartDateJalali ?? '');
    setEditActualEnd(selectedActivity.actualEndDateJalali ?? '');
    setEditForecastEnd(selectedActivity.forecastEndDateJalali ?? '');
    setEditDeps([...selectedActivity.dependencies]);
    setEditConditionRule(selectedActivity.conditionRule ?? '');
    setEditSafety(Boolean(selectedActivity.isSafetyMandatory));
    setEditRemEnabled(Boolean(selectedActivity.reminderRule?.enabled));
    setEditRemLead(String(selectedActivity.reminderRule?.leadDaysBeforeEnd ?? 2));
    setEditRemLabel(selectedActivity.reminderRule?.label ?? '');
  }, [selectedActivity]);

  const fitView = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || layout.width <= 0) return;
    const rect = vp.getBoundingClientRect();
    if (rect.width <= 0) return;
    const padX = rect.width < 640 ? 16 : 48;
    const minScale = rect.width < 640 ? 0.2 : 0.35;
    const fitScale = Math.min(
      1,
      Math.max(minScale, (rect.width - padX) / layout.width)
    );
    const centeredX = (rect.width - layout.width * fitScale) / 2;
    setZoom(Number(fitScale.toFixed(2)));
    setPan({ x: Math.round(centeredX), y: 12 });
  }, [layout.width]);

  // Fit tree nicely on initial load of a workflow or when switching back to map view
  useEffect(() => {
    if (
      workflow &&
      activeActivities.length > 0 &&
      activeTab === 'map' &&
      mapViewMode === 'map'
    ) {
      const id = window.setTimeout(fitView, 80);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [workflow?.id, activeActivities.length > 0, activeTab, mapViewMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pointer drag pan & two-finger touch pinch-to-zoom handlers
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeActivities.length === 0) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        '[data-no-pan="true"], button, a, input, select, textarea'
      )
    ) {
      return;
    }
    const isOnNode = Boolean(target.closest('[data-tree-node="true"]'));
    if (e.pointerType === 'mouse' && isOnNode) {
      return;
    }

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const rect = e.currentTarget.getBoundingClientRect();
      const localX = midX - rect.left;
      const localY = midY - rect.top;
      const currZoom = zoomRef.current;
      const currPan = panRef.current;
      pinchStateRef.current = {
        active: true,
        startDist: Math.max(dist, 1),
        startZoom: currZoom,
        worldX: (localX - currPan.x) / currZoom,
        worldY: (localY - currPan.y) / currZoom,
      };
      dragStateRef.current.active = false;
      suppressNodeClickRef.current = true;
      setIsPanning(true);
      return;
    }

    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: panRef.current.x,
      originY: panRef.current.y,
      moved: false,
    };
    if (e.pointerType === 'mouse') {
      setIsPanning(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pinchStateRef.current.active && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const rect = e.currentTarget.getBoundingClientRect();
      const localX = midX - rect.left;
      const localY = midY - rect.top;
      const nextZoom = Number(
        Math.min(
          1.5,
          Math.max(
            0.2,
            pinchStateRef.current.startZoom * (dist / pinchStateRef.current.startDist)
          )
        ).toFixed(2)
      );
      setZoom(nextZoom);
      setPan({
        x: Math.round(localX - pinchStateRef.current.worldX * nextZoom),
        y: Math.round(localY - pinchStateRef.current.worldY * nextZoom),
      });
      suppressNodeClickRef.current = true;
      return;
    }

    if (!dragStateRef.current.active) return;
    if (
      dragStateRef.current.pointerId !== null &&
      e.pointerId !== dragStateRef.current.pointerId
    ) {
      return;
    }
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    if (!dragStateRef.current.moved && Math.hypot(dx, dy) > 6) {
      dragStateRef.current.moved = true;
      suppressNodeClickRef.current = true;
      setIsPanning(true);
    }
    if (dragStateRef.current.moved || e.pointerType === 'mouse') {
      setPan({
        x: dragStateRef.current.originX + dx,
        y: dragStateRef.current.originY + dy,
      });
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);

    if (pinchStateRef.current.active && activePointersRef.current.size < 2) {
      pinchStateRef.current.active = false;
      const remaining = Array.from(activePointersRef.current.entries())[0];
      if (remaining) {
        dragStateRef.current = {
          active: true,
          pointerId: remaining[0],
          startX: remaining[1].x,
          startY: remaining[1].y,
          originX: panRef.current.x,
          originY: panRef.current.y,
          moved: true,
        };
      } else {
        dragStateRef.current.active = false;
        dragStateRef.current.pointerId = null;
        setIsPanning(false);
      }
      window.setTimeout(() => {
        if (activePointersRef.current.size === 0) {
          suppressNodeClickRef.current = false;
        }
      }, 80);
      return;
    }

    if (dragStateRef.current.pointerId === e.pointerId) {
      const didMove = dragStateRef.current.moved;
      dragStateRef.current.active = false;
      dragStateRef.current.pointerId = null;
      dragStateRef.current.moved = false;
      setIsPanning(false);
      if (didMove) {
        window.setTimeout(() => {
          suppressNodeClickRef.current = false;
        }, 80);
      } else {
        suppressNodeClickRef.current = false;
      }
    }
  };

  // Smooth direct wheel zoom on the map viewport (non-passive so scrolling zooms map without scrolling page)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.06 : -0.06;
      setZoom((z) => Number(Math.min(1.5, Math.max(0.2, z + delta)).toFixed(2)));
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      vp.removeEventListener('wheel', onWheel);
    };
  }, [workflow?.id, activeTab, mapViewMode]);

  // Helper to select a node and auto-scroll to the edit form on phone/tablet sizes
  const handleSelectNode = useCallback((activityKey: string) => {
    setSelectedKey(activityKey);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.setTimeout(() => {
        inspectorRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
    }
  }, []);

  // Summary metrics
  const metrics = useMemo(() => {
    const countable = activeActivities.filter((a) => a.status !== 'skipped');
    const completed = countable.filter((a) => a.status === 'completed').length;
    const inProgress = countable.filter((a) => a.status === 'in_progress').length;
    const reminders = countable.filter(
      (a) => a.reminderRule?.enabled && a.reminderRule?.reminderDateJalali
    ).length;
    const pct =
      countable.length > 0 ? Math.round((completed / countable.length) * 100) : 0;
    return {
      total: countable.length,
      completed,
      inProgress,
      reminders,
      pct,
    };
  }, [activeActivities]);

  // Complete project & per-step timing variance analytics
  const timingReport = useMemo(
    () =>
      computeProjectTimingReport({
        activities: activeActivities,
        todayJalali: getTodayJalali(),
        workWeekdays: workflow?.workWeekdays,
        holidayDatesJalali: workflow?.holidayDatesJalali,
      }),
    [activeActivities, workflow?.workWeekdays, workflow?.holidayDatesJalali]
  );

  // Complete project & per-step expense/prices analytics
  const pricesReport = useMemo(
    () =>
      computeProjectPricesReport({
        activities: activeActivities,
        expenses: projectExpenses,
      }),
    [activeActivities, projectExpenses]
  );

  const selectedStepPriceRow = useMemo(
    () =>
      selectedKey
        ? pricesReport.rows.find((r) => r.key === selectedKey) ?? null
        : null,
    [pricesReport.rows, selectedKey]
  );

  // Grouped activities in tree order for the readable mobile-friendly list view
  const phaseGroups = useMemo(() => {
    const map = new Map<
      string,
      { phaseLabel: string; activities: WorkflowActivity[]; completedCount: number }
    >();
    const orderedActivities = layout.nodes.map((n) => n.activity);
    for (const act of orderedActivities) {
      const label = act.phaseLabel?.trim() || 'مراحل عمومی';
      let group = map.get(label);
      if (!group) {
        group = { phaseLabel: label, activities: [], completedCount: 0 };
        map.set(label, group);
      }
      group.activities.push(act);
      if (act.status === 'completed') group.completedCount += 1;
    }
    return Array.from(map.values());
  }, [layout.nodes]);

  const priceRowByKey = useMemo(() => {
    const map = new Map<string, (typeof pricesReport.rows)[number]>();
    for (const row of pricesReport.rows) {
      map.set(row.key, row);
    }
    return map;
  }, [pricesReport.rows]);

  const handleJumpToStepFromTiming = useCallback(
    (activityKey: string) => {
      setActiveTab('map');
      setSelectedKey(activityKey);
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        window.setTimeout(() => {
          inspectorRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }, 120);
      }
    },
    []
  );

  const handleOpenStepExpenses = useCallback((activityKey: string) => {
    setFocusedPriceStepKey(activityKey);
    setActiveTab('prices');
  }, []);

  const executePatch = useCallback(
    async (
      payload: Record<string, unknown>,
      confirmTitle: string,
      successMsg: string,
      onDone?: (data: Record<string, unknown>) => void
    ) => {
      if (!activeProjectId) return;
      setBusy(String(payload.action ?? 'patch'));
      try {
        const res = await fetch('/api/assistant/workflow', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId: activeProjectId, ...payload }),
        });
        const data = (await res.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        if (!res.ok) {
          flash('err', String(data.error ?? 'ذخیره تغییر انجام نشد.'));
          return;
        }
        if (data.requiresConfirmation) {
          setPendingConfirm({
            title: confirmTitle,
            message: String(
              data.message ??
                'این تغییر تاریخ برخی یادآوری‌ها را جابه‌جا می‌کند.'
            ),
            shiftedReminders: Array.isArray(data.shiftedReminders)
              ? (data.shiftedReminders as ReminderShiftPreview[])
              : [],
            conflicts: Array.isArray(data.conflicts)
              ? (data.conflicts as Array<{ title: string; detail: string }>)
              : [],
            payload,
          });
          return;
        }
        if (data.workflow) {
          setWorkflow(data.workflow as ProjectWorkflowPayload);
        }
        setPendingConfirm(null);
        flash('ok', successMsg);
        emitAssistantSync(activeProjectId);
        onDone?.(data);
      } finally {
        setBusy(null);
      }
    },
    [activeProjectId, flash]
  );

  const handleInitWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setBusy('init');
    try {
      const isIdChoice = initTemplateChoice.startsWith('id:');
      const bodyPayload: Record<string, unknown> = {
        projectId: activeProjectId,
        templateId: isIdChoice ? Number(initTemplateChoice.slice(3)) : null,
        templateKey: isIdChoice
          ? 'base_full_residential_0_to_100'
          : initTemplateChoice.replace(/^key:/, ''),
        demolitionRequired:
          initDemolition === 'unknown' ? null : initDemolition === 'yes',
        plannedStartDateJalali: initStartDate.trim(),
        durationEstimateReliable:
          initReliable === 'unknown' ? null : initReliable === 'yes',
        excavationContractorReservedDateJalali: initReserveDate.trim(),
      };
      const res = await fetch('/api/assistant/workflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'ساخت نقشه فرایند انجام نشد.');
        return;
      }
      setWorkflow(data.workflow ?? null);
      flash('ok', 'نقشه درختی فرایند ساخت ایجاد شد و با چت دستیار همگام است.');
      emitAssistantSync(activeProjectId);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedActivity) return;
    await executePatch(
      {
        action: 'update_activity',
        activityKey: selectedActivity.key,
        title: editTitle.trim(),
        phaseLabel: editPhase.trim(),
        status: editStatus,
        ownerName: editOwner.trim(),
        estimatedDurationDays: editDuration.trim() === '' ? null : Number(editDuration),
        durationBasis: editDurationBasis.trim(),
        durationConfidence: editConfidence,
        estimatedCost: editCost.trim() === '' ? null : Number(editCost),
        costBasis: editCostBasis.trim(),
        plannedStartDateJalali: editPlannedStart.trim(),
        plannedEndDateJalali: editPlannedEnd.trim(),
        actualStartDateJalali: editActualStart.trim(),
        actualEndDateJalali: editActualEnd.trim(),
        forecastEndDateJalali: editForecastEnd.trim(),
        dependencies: editDeps,
        conditionRule: editConditionRule.trim(),
        isSafetyMandatory: editSafety,
        reminderRule: {
          enabled: editRemEnabled,
          leadDaysBeforeEnd: Number(editRemLead) || 0,
          label: editRemLabel.trim(),
        },
        reason: `ویرایش «${editTitle.trim() || selectedActivity.title}» از نقشه درختی`,
      },
      'تأیید جابه‌جایی موعد یادآوری‌ها',
      'تغییرات مرحله ذخیره شد و با چت دستیار همگام گردید.'
    );
  };

  const handleOpenAddChild = (parentKey?: string) => {
    const parent = parentKey
      ? activeActivities.find((a) => a.key === parentKey)
      : null;
    setNewTitle('');
    setNewPhase(parent?.phaseLabel ?? '');
    setNewDuration('5');
    setNewDeps(parentKey ? [parentKey] : []);
    setNewRemEnabled(true);
    setNewRemLead('2');
    setNewRemLabel('');
    setNewSafety(false);
    setAddModalOpen(true);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await executePatch(
      {
        action: 'add_activity',
        title: newTitle.trim(),
        phaseLabel: newPhase.trim(),
        estimatedDurationDays: newDuration.trim() ? Number(newDuration) : null,
        dependencies: newDeps,
        reminderEnabled: newRemEnabled,
        reminderLeadDaysBeforeEnd: Number(newRemLead) || 0,
        reminderLabel: newRemLabel.trim(),
        isSafetyMandatory: newSafety,
      },
      'تأیید جابه‌جایی یادآوری‌ها پس از افزودن شاخه',
      'مرحله جدید به نقشه فرایند اضافه شد.',
      (data) => {
        setAddModalOpen(false);
        if (typeof data.addedActivityKey === 'string') {
          setSelectedKey(data.addedActivityKey);
        }
      }
    );
  };

  const handleDeleteNode = async (activity: WorkflowActivity) => {
    await executePatch(
      {
        action: 'delete_activity',
        activityKey: activity.key,
      },
      'تأیید جابه‌جایی یادآوری‌ها پس از حذف مرحله',
      `مرحله «${activity.title}» از نقشه حذف شد و با چت دستیار همگام گردید.`,
      () => {
        if (selectedKey === activity.key) setSelectedKey(null);
      }
    );
  };

  const handleRunDailyReview = async () => {
    if (!activeProjectId) return;
    setBusy('review');
    try {
      const res = await fetch('/api/assistant/review/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: activeProjectId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        flash('err', data.error || 'اجرای بررسی روزانه انجام نشد.');
        return;
      }
      const created = Number(data.result?.messagesCreated ?? 0);
      flash(
        'ok',
        created > 0
          ? `بررسی انجام شد؛ ${toPersianDigits(created)} یادآوری/هشدار جدید ثبت شد.`
          : 'بررسی انجام شد؛ همه موارد روی نقشه به‌روز است.'
      );
      await fetchWorkflow(true);
      emitAssistantSync(activeProjectId);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveAsTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    await executePatch(
      {
        action: 'save_learned_template',
        lessonNote: lessonNote.trim(),
      },
      'تأیید ذخیره الگو',
      'نسخه جدید الگوی آموخته‌شده (بدون نام افراد، قیمت‌ها و تاریخ رزرو) ذخیره شد.',
      () => {
        setSaveTemplateOpen(false);
        setLessonNote('');
      }
    );
  };

  const handleClearMap = async () => {
    await executePatch(
      { action: 'clear_map' },
      'تأیید پاک‌سازی نقشه',
      'نقشه پاک‌سازی شد. اکنون می‌توانید مراحل را از صفر بسازید یا الگوی پیش‌فرض را دوباره بارگذاری کنید.',
      () => {
        setSelectedKey(null);
        setClearModalOpen(false);
      }
    );
  };

  const handleReseedMap = async () => {
    await executePatch(
      { action: 'reseed_map' },
      'تأیید بازنشانی نقشه',
      'نقشه کامل پیش‌فرض (۲۴ مرحله مسکونی) با موفقیت دوباره بارگذاری شد.',
      () => {
        setSelectedKey(null);
        setClearModalOpen(false);
      }
    );
  };

  const openSyncedChat = () => {
    window.dispatchEvent(
      new CustomEvent(OPEN_ASSISTANT_CHAT_EVENT, {
        detail: { projectId: activeProjectId, tab: 'chat' },
      })
    );
  };

  if (!activeProject) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <GitBranch className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="mt-3 text-base font-bold text-slate-900">
          هنوز پروژه‌ای انتخاب نشده است
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          ابتدا از منوی کناری یک پروژه ایجاد یا انتخاب کنید تا نقشه درختی فرایند ساخت آن نمایش داده شود.
        </p>
      </div>
    );
  }

  return (
    <div dir="rtl" className="space-y-4">
      {/* Top Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-[240px]">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm sm:text-base font-extrabold leading-snug text-slate-900">
                نقشه فرایند ساخت (۰ تا ۱۰۰) — {activeProject.name}
              </h1>
              {workflow && (
                <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-sky-900 whitespace-nowrap">
                  همگام با چت دستیار
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] sm:text-xs leading-5 text-slate-500">
              درخت ریشه‌ای وابستگی‌ها از زمین و مجوزها تا تحویل نهایی؛ زمان‌بندی، هوش مصنوعی و یادآوری‌ها دقیقاً بر اساس این نقشه کار می‌کنند.
            </p>
          </div>

          <div className="flex w-full sm:w-auto flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={openSyncedChat}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-700 bg-sky-50 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
            >
              <Bot className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              گفت‌وگو با دستیار
            </button>
            {workflow && (
              <>
                <button
                  type="button"
                  onClick={() => handleOpenAddChild(selectedKey ?? undefined)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  افزودن مرحله
                </button>
                <button
                  type="button"
                  disabled={busy === 'review'}
                  onClick={handleRunDailyReview}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${busy === 'review' ? 'animate-spin' : ''}`}
                  />
                  بررسی یادآوری‌ها
                </button>
                <button
                  type="button"
                  onClick={() => setSaveTemplateOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  ذخیره الگو
                </button>
                <button
                  type="button"
                  onClick={() => setClearModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  پاک‌سازی / بازنشانی
                </button>
              </>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        {workflow && (
          <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                پیشرفت کل نقشه
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-base font-extrabold text-slate-900 tabular-nums">
                  {toPersianDigits(metrics.pct)}٪
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  ({toPersianDigits(metrics.completed)} از{' '}
                  {toPersianDigits(metrics.total)} مرحله)
                </span>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                در حال اجرا
              </div>
              <div className="mt-0.5 text-base font-extrabold text-sky-800 tabular-nums">
                {toPersianDigits(metrics.inProgress)} مرحله
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                یادآوری‌های فعال روی نقشه
              </div>
              <div className="mt-0.5 text-base font-extrabold text-amber-800 tabular-nums">
                {toPersianDigits(metrics.reminders)} مورد
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                الگوی مبدأ / آخرین بررسی
              </div>
              <div className="mt-0.5 truncate text-xs font-bold text-slate-800 tabular-nums">
                {workflow.sourceTemplateScope === 'learned'
                  ? 'آموخته‌شده'
                  : 'الگوی پایه'}{' '}
                v{toPersianDigits(workflow.sourceTemplateVersion)} •{' '}
                {workflow.lastReviewedDateJalali || 'بررسی‌نشده'}
              </div>
            </div>
          </div>
        )}

        {/* Tab Divider: Tree Map vs Timing Analysis vs Prices & Expenses */}
        {workflow && (
          <div
            role="tablist"
            aria-label="بخش‌های نقشه فرایند ساخت"
            className="mt-3 flex flex-nowrap items-center gap-1 overflow-x-auto border-t border-slate-200 pt-2.5 pb-0.5 [-webkit-overflow-scrolling:touch]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'map'}
              onClick={() => setActiveTab('map')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'map'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              نقشه درختی (۰ تا ۱۰۰)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'timing'}
              onClick={() => setActiveTab('timing')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'timing'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              تحلیل زمان‌بندی (تخمین / واقعی)
              {timingReport.behindCount > 0 && (
                <span
                  className={`inline-flex min-w-5 items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    activeTab === 'timing'
                      ? 'bg-red-500 text-white'
                      : 'bg-red-100 text-red-800'
                  }`}
                >
                  {toPersianDigits(timingReport.behindCount)} عقب‌تر
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'prices'}
              onClick={() => setActiveTab('prices')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'prices'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Coins className="h-3.5 w-3.5" />
              قیمت‌ها و هزینه‌ها
              {pricesReport.stepsWithExpenseCount > 0 && (
                <span
                  className={`inline-flex min-w-5 items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    activeTab === 'prices'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {toPersianDigits(pricesReport.stepsWithExpenseCount)} مرحله
                </span>
              )}
            </button>
          </div>
        )}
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

      {/* Loading or Starter Setup */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
          در حال بارگذاری نقشه فرایند ساخت...
        </div>
      ) : !workflow ? (
        <form
          onSubmit={handleInitWorkflow}
          className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <GitBranch className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                ساخت نقشه درختی ۰ تا ۱۰۰ برای «{activeProject.name}»
              </h2>
              <p className="mt-1 text-xs leading-6 text-slate-600">
                یک الگوی استاندارد مسکونی (از بررسی زمین و پروانه تا اسکلت، شاخه‌های موازی سفت‌کاری/نازک‌کاری، پایان‌کار و تحویل نهایی) آماده شده است. پس از ایجاد، می‌توانید هر شاخه‌ای را اضافه، ویرایش یا آزادانه حذف کنید.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700">
                الگوی شروع
              </label>
              <select
                value={initTemplateChoice}
                onChange={(e) => setInitTemplateChoice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900"
              >
                <option value="key:base_full_residential_0_to_100">
                  الگوی کامل ۰ تا ۱۰۰: ساخت مسکونی (پیشنهادی — ۲۴ مرحله درختی)
                </option>
                <option value="key:plain_empty">
                  نقشه خالی (شروع از صفر — ساخت کامل توسط شما)
                </option>
                {baseTemplates
                  .filter(
                    (t) =>
                      t.key !== 'base_full_residential_0_to_100' &&
                      t.key !== 'base_initiation_to_excavation'
                  )
                  .map((t) => (
                    <option key={t.id} value={`id:${t.id}`}>
                      {t.title}
                    </option>
                  ))}
                {learnedTemplates.map((t) => (
                  <option key={t.id} value={`id:${t.id}`}>
                    [آموخته‌شده] {t.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700">
                آیا پروژه نیاز به تخریب دارد؟
              </label>
              <select
                value={initDemolition}
                onChange={(e) =>
                  setInitDemolition(e.target.value as 'yes' | 'no' | 'unknown')
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs"
              >
                <option value="yes">بله، تخریب لازم است</option>
                <option value="no">خیر، زمین خام است</option>
                <option value="unknown">فعلاً نامشخص</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700">
                تاریخ برنامه‌ای شروع (شمسی)
              </label>
              <input
                type="text"
                value={initStartDate}
                onChange={(e) => setInitStartDate(e.target.value)}
                placeholder="۱۴۰۵/۰۱/۲۰"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700">
                اعتبار برآورد مدت مراحل
              </label>
              <select
                value={initReliable}
                onChange={(e) =>
                  setInitReliable(e.target.value as 'yes' | 'no' | 'unknown')
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs"
              >
                <option value="unknown">تخمینی و قابل اصلاح (پیشنهادی)</option>
                <option value="yes">برآورد پایه قابل اتکاست</option>
                <option value="no">مدت‌ها خالی بماند تا خودم پر کنم</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700">
                تاریخ رزرو پیمانکار گودبرداری (اختیاری)
              </label>
              <input
                type="text"
                value={initReserveDate}
                onChange={(e) => setInitReserveDate(e.target.value)}
                placeholder="مثلاً ۱۴۰۵/۰۴/۱۰"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy === 'init'}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy === 'init' ? 'در حال ساخت نقشه...' : 'ایجاد نقشه درختی ۰ تا ۱۰۰'}
          </button>
        </form>
      ) : activeTab === 'timing' ? (
        <ProcessTimingAnalyticsTab
          report={timingReport}
          onJumpToStep={handleJumpToStepFromTiming}
        />
      ) : activeTab === 'prices' ? (
        <ProcessPricesAnalyticsTab
          report={pricesReport}
          currency={activeProject.currency}
          focusedStepKey={focusedPriceStepKey}
          onClearFocus={() => setFocusedPriceStepKey(null)}
          onJumpToStep={handleJumpToStepFromTiming}
        />
      ) : (
        /* Main Split View: Root-Tree Drafting Canvas + Side Inspector */
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* Interactive Pan/Zoom Root-Tree Canvas or Mobile-Friendly Step List */}
          <div
            ref={canvasCardRef}
            className="flex min-w-0 scroll-mt-4 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
          >
            {/* Canvas Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-600">
                <div
                  role="group"
                  aria-label="حالت نمایش مراحل"
                  className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setMapViewMode('map')}
                    aria-pressed={mapViewMode === 'map'}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      mapViewMode === 'map'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <GitBranch className="h-3 w-3" />
                    نقشه
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapViewMode('list')}
                    aria-pressed={mapViewMode === 'list'}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      mapViewMode === 'list'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <List className="h-3 w-3" />
                    لیست مراحل
                  </button>
                </div>
                {mapViewMode === 'map' && (
                  <span className="hidden sm:inline text-[11px] text-slate-500">
                    برای جابه‌جایی بوم را بکشید؛ برای زوم اسکرول یا نیشگون دو انگشتی
                  </span>
                )}
              </div>

              {mapViewMode === 'map' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setZoom((z) => Number(Math.max(0.2, z - 0.1).toFixed(2)))
                    }
                    title="کوچک‌نمایی"
                    aria-label="کوچک‌نمایی"
                    className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <div className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1">
                    <input
                      type="range"
                      min={20}
                      max={150}
                      step={5}
                      value={Math.round(zoom * 100)}
                      onChange={(e) =>
                        setZoom(Number((Number(e.target.value) / 100).toFixed(2)))
                      }
                      aria-label="نوار بزرگ‌نمایی نقشه"
                      title="بزرگ‌نمایی و کوچک‌نمایی نقشه"
                      className="h-1.5 w-20 sm:w-32 cursor-pointer accent-sky-700"
                    />
                    <span className="w-8 sm:w-9 text-center text-[11px] font-bold tabular-nums text-slate-700">
                      {toPersianDigits(Math.round(zoom * 100))}٪
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setZoom((z) => Number(Math.min(1.5, z + 0.1).toFixed(2)))
                    }
                    title="بزرگ‌نمایی"
                    aria-label="بزرگ‌نمایی"
                    className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={fitView}
                    title="تنظیم کامل دید"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Maximize2 className="h-3 w-3" />
                    <span className="hidden sm:inline">تنظیم دید</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(0.9);
                      setPan({ x: 0, y: 12 });
                    }}
                    title="بازنشانی نما"
                    aria-label="بازنشانی نما"
                    className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {mapViewMode === 'list' ? (
              <div
                dir="rtl"
                className="space-y-4 bg-slate-50/70 p-3 sm:p-4 lg:max-h-[680px] lg:overflow-y-auto"
              >
                {activeActivities.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center space-y-3">
                    <GitBranch className="h-9 w-9 text-slate-400" />
                    <h3 className="text-sm font-extrabold text-slate-900">
                      نقشه این پروژه فعلاً خالی است
                    </h3>
                    <p className="text-xs leading-5 text-slate-600">
                      می‌توانید مراحل و شاخه‌های پروژه را از صفر خودتان بسازید یا الگوی استاندارد ۲۴ مرحله‌ای (۰ تا ۱۰۰) را دوباره بارگذاری کنید.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenAddChild(undefined)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        <Plus className="h-4 w-4" />
                        افزودن اولین مرحله
                      </button>
                      <button
                        type="button"
                        disabled={busy === 'reseed_map'}
                        onClick={() => void handleReseedMap()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${busy === 'reseed_map' ? 'animate-spin' : ''}`}
                        />
                        بارگذاری الگوی کامل (۲۴ مرحله)
                      </button>
                    </div>
                  </div>
                ) : (
                  phaseGroups.map((group) => (
                    <section key={group.phaseLabel} className="space-y-2">
                      <div className="flex items-center justify-between gap-2 px-1">
                        <h3 className="text-xs font-extrabold text-slate-800">
                          {group.phaseLabel}
                        </h3>
                        <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 tabular-nums">
                          {toPersianDigits(group.completedCount)} از{' '}
                          {toPersianDigits(group.activities.length)} تکمیل
                        </span>
                      </div>
                      <div className="space-y-2">
                        {group.activities.map((act) => {
                          const meta = STATUS_META[act.status];
                          const isSelected = selectedKey === act.key;
                          const stepPrice = priceRowByKey.get(act.key);
                          return (
                            <div
                              key={act.key}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleSelectNode(act.key)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleSelectNode(act.key);
                                }
                              }}
                              className={`flex cursor-pointer flex-col gap-2 rounded-xl border border-r-4 bg-white p-3 text-right shadow-2xs transition-colors ${
                                meta.accent
                              } ${
                                isSelected
                                  ? 'border-sky-600 ring-2 ring-sky-200'
                                  : 'border-slate-200 hover:border-sky-300'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${meta.badge}`}
                                    >
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full ${meta.dot}`}
                                      />
                                      {meta.label}
                                    </span>
                                    {act.isSafetyMandatory && (
                                      <span
                                        title="علامت ایمنی (قابل ویرایش/حذف)"
                                        className="inline-flex items-center gap-0.5 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800"
                                      >
                                        <ShieldAlert className="h-3 w-3" />
                                        ایمنی
                                      </span>
                                    )}
                                    {act.dependencies.length > 0 && (
                                      <span className="text-[10px] text-slate-500 tabular-nums">
                                        {toPersianDigits(act.dependencies.length)} وابستگی
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs font-extrabold leading-5 text-slate-900">
                                    {act.title}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenAddChild(act.key);
                                  }}
                                  className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-900"
                                >
                                  + شاخه
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-1.5 text-[11px] text-slate-600 tabular-nums">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3 w-3 text-slate-400" />
                                  {act.estimatedDurationDays !== null
                                    ? `${toPersianDigits(act.estimatedDurationDays)} روز`
                                    : 'مدت نامشخص'}
                                </span>
                                <span>
                                  {act.plannedStartDateJalali || '—'} →{' '}
                                  {act.forecastEndDateJalali ||
                                    act.plannedEndDateJalali ||
                                    '—'}
                                </span>
                                {act.ownerName && (
                                  <span className="text-slate-700 font-medium">
                                    مسئول: {act.ownerName}
                                  </span>
                                )}
                                {act.reminderRule?.enabled &&
                                  act.reminderRule?.reminderDateJalali && (
                                    <span className="inline-flex items-center gap-1 font-semibold text-sky-800">
                                      <Bell className="h-3 w-3" />
                                      {act.reminderRule.reminderDateJalali}
                                    </span>
                                  )}
                                {stepPrice && stepPrice.actualExpenseTotal > 0 && (
                                  <span className="font-bold text-emerald-800">
                                    {formatCurrencyValue(
                                      stepPrice.actualExpenseTotal,
                                      activeProject.currency
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))
                )}
              </div>
            ) : (
            /* Interactive Viewport */
            <div
              ref={viewportRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              onPointerLeave={handleCanvasPointerUp}
              dir="ltr"
              className={`relative h-[400px] sm:h-[540px] lg:h-[680px] overflow-hidden touch-none select-none bg-slate-50 [background-image:radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px] ${
                activeActivities.length === 0
                  ? 'cursor-default'
                  : isPanning
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
              }`}
            >
              {activeActivities.length === 0 ? (
                <div
                  dir="rtl"
                  className="flex h-full flex-col items-center justify-center p-6 text-center"
                >
                  <div
                    data-no-pan="true"
                    onPointerDown={(e) => e.stopPropagation()}
                    className="max-w-md space-y-3 rounded-2xl border border-dashed border-slate-300 bg-white/95 p-6 shadow-xs"
                  >
                    <GitBranch className="mx-auto h-9 w-9 text-slate-400" />
                    <h3 className="text-sm font-extrabold text-slate-900">
                      نقشه این پروژه فعلاً خالی است
                    </h3>
                    <p className="text-xs leading-5 text-slate-600">
                      می‌توانید مراحل و شاخه‌های پروژه را از صفر خودتان بسازید یا الگوی استاندارد ۲۴ مرحله‌ای (۰ تا ۱۰۰) را دوباره بارگذاری کنید.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenAddChild(undefined)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        <Plus className="h-4 w-4" />
                        افزودن اولین مرحله
                      </button>
                      <button
                        type="button"
                        disabled={busy === 'reseed_map'}
                        onClick={() => void handleReseedMap()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${busy === 'reseed_map' ? 'animate-spin' : ''}`}
                        />
                        بارگذاری الگوی کامل (۲۴ مرحله)
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
              <div
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: 'top left',
                  width: layout.width,
                  height: layout.height,
                }}
                className="relative"
              >
                {/* SVG Organic Root Connectors */}
                <svg
                  width={layout.width}
                  height={layout.height}
                  className="pointer-events-none absolute inset-0"
                  aria-hidden="true"
                >
                  <defs>
                    <marker
                      id="root-arrow-slate"
                      markerWidth="8"
                      markerHeight="8"
                      refX="6"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0,1 L7,4 L0,7 Z" fill="#94a3b8" />
                    </marker>
                    <marker
                      id="root-arrow-sky"
                      markerWidth="8"
                      markerHeight="8"
                      refX="6"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0,1 L7,4 L0,7 Z" fill="#0284c7" />
                    </marker>
                    <marker
                      id="root-arrow-emerald"
                      markerWidth="8"
                      markerHeight="8"
                      refX="6"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0,1 L7,4 L0,7 Z" fill="#059669" />
                    </marker>
                  </defs>

                  {/* Horizontal subtle level guide lines */}
                  {layout.levels.map((lvl) => (
                    <g key={lvl.level}>
                      <line
                        x1={20}
                        y1={lvl.y - 14}
                        x2={layout.width - 20}
                        y2={lvl.y - 14}
                        stroke="#e2e8f0"
                        strokeDasharray="4 6"
                        strokeWidth={1}
                      />
                    </g>
                  ))}

                  {layout.edges.map((edge) => {
                    const isHighlighted =
                      selectedKey !== null &&
                      (edge.fromKey === selectedKey || edge.toKey === selectedKey);
                    const isDimmed = selectedKey !== null && !isHighlighted;
                    const strokeColor = isHighlighted
                      ? '#0284c7'
                      : edge.isCompleted
                        ? '#059669'
                        : edge.isActive
                          ? '#0ea5e9'
                          : '#94a3b8';
                    const markerId = isHighlighted
                      ? 'root-arrow-sky'
                      : edge.isCompleted
                        ? 'root-arrow-emerald'
                        : 'root-arrow-slate';

                    return (
                      <g
                        key={edge.id}
                        style={{ opacity: isDimmed ? 0.2 : 1 }}
                        className="transition-opacity duration-200"
                      >
                        <circle
                          cx={edge.x1}
                          cy={edge.y1}
                          r={3.5}
                          fill={strokeColor}
                        />
                        <path
                          d={edge.d}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={isHighlighted ? 2.6 : 1.9}
                          markerEnd={`url(#${markerId})`}
                        />
                      </g>
                    );
                  })}
                </svg>

                {/* Phase Labels on the right edge of each row */}
                {layout.levels.map((lvl) =>
                  lvl.phaseLabel ? (
                    <div
                      key={`phase_${lvl.level}`}
                      dir="rtl"
                      style={{ top: lvl.y - 26, right: 16 }}
                      className="pointer-events-none absolute rounded bg-white/90 px-2 py-0.5 text-[10px] font-bold text-slate-500 border border-slate-200"
                    >
                      {lvl.phaseLabel}
                    </div>
                  ) : null
                )}

                {/* Positioned Tree Nodes */}
                {layout.nodes.map((node) => {
                  const act = node.activity;
                  const meta = STATUS_META[act.status];
                  const isSelected = selectedKey === act.key;
                  const isDimmed =
                    selectedKey !== null && !connectedKeys.has(act.key);

                  return (
                    <div
                      key={act.key}
                      data-tree-node="true"
                      dir="rtl"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressNodeClickRef.current) return;
                        handleSelectNode(act.key);
                      }}
                      style={{
                        left: node.x,
                        top: node.y,
                        width: node.width,
                        height: node.height,
                        opacity: isDimmed ? 0.45 : 1,
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectNode(act.key);
                        }
                      }}
                      className={`group absolute flex cursor-pointer flex-col justify-between rounded-xl border border-r-4 bg-white p-2.5 text-right shadow-sm transition-all ${
                        meta.accent
                      } ${
                        isSelected
                          ? 'border-sky-600 ring-2 ring-sky-200 shadow-md z-20'
                          : 'border-slate-200 hover:border-sky-300 hover:shadow-md z-10'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-bold ${meta.badge}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                            {meta.label}
                          </span>
                          <div className="flex items-center gap-1">
                            {act.isSafetyMandatory && (
                              <span
                                title="علامت ایمنی (قابل ویرایش/حذف)"
                                className="text-amber-600"
                              >
                                <ShieldAlert className="h-3.5 w-3.5" />
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenAddChild(act.key);
                              }}
                              title="افزودن شاخه زیرمجموعه"
                              aria-label={`افزودن شاخه زیرمجموعه برای ${act.title}`}
                              className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-[9px] font-bold text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-900"
                            >
                              + شاخه
                            </button>
                          </div>
                        </div>

                        <div className="line-clamp-2 text-[11px] font-extrabold leading-4 text-slate-900">
                          {act.title}
                        </div>
                      </div>

                      <div className="space-y-1 border-t border-slate-100 pt-1.5 text-[10px] text-slate-600 tabular-nums">
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-slate-400" />
                            {act.estimatedDurationDays !== null
                              ? `${toPersianDigits(act.estimatedDurationDays)} روز`
                              : 'مدت نامشخص'}
                          </span>
                          <span className="text-[9px] text-slate-500">
                            {act.plannedStartDateJalali || '—'} →{' '}
                            {act.forecastEndDateJalali ||
                              act.plannedEndDateJalali ||
                              '—'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1 text-[9px]">
                          {act.reminderRule?.enabled &&
                          act.reminderRule?.reminderDateJalali ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-sky-800">
                              <Bell className="h-2.5 w-2.5" />
                              یادآوری: {act.reminderRule.reminderDateJalali}
                            </span>
                          ) : (
                            <span className="text-slate-400">بدون یادآوری</span>
                          )}
                          {node.parentKeys.length > 0 && (
                            <span className="text-slate-400">
                              {toPersianDigits(node.parentKeys.length)} وابستگی
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </div>
            )}
            {mapViewMode === 'map' && activeActivities.length > 0 && (
              <div
                dir="rtl"
                className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500 sm:hidden"
              >
                <span>با یک انگشت جابه‌جا کنید و با دو انگشت زوم کنید.</span>
                <button
                  type="button"
                  onClick={() => setMapViewMode('list')}
                  className="shrink-0 font-bold text-sky-800 hover:underline"
                >
                  نمای لیستی
                </button>
              </div>
            )}
          </div>

          {/* Side Inspector Panel */}
          <aside
            ref={inspectorRef}
            className="flex min-w-0 lg:max-h-[732px] scroll-mt-4 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
          >
            {!selectedActivity ? (
              <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                <Calendar className="h-9 w-9 text-slate-300" />
                <h3 className="mt-3 text-sm font-bold text-slate-800">
                  یک گره را روی نقشه انتخاب کنید
                </h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  با کلیک روی هر مرحله، جزئیات زمان، هزینه، وابستگی‌ها، یادآوری و وضعیت آن اینجا باز می‌شود و می‌توانید ویرایش یا حذف کنید.
                </p>
                <button
                  type="button"
                  onClick={() => handleOpenAddChild(undefined)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Plus className="h-4 w-4" />
                  افزودن ریشه / مرحله جدید
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSaveNode}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-slate-500">
                      ویرایش گره نقشه فرایند
                    </div>
                    <div className="truncate text-xs font-extrabold text-slate-900">
                      {selectedActivity.title}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        canvasCardRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'start',
                        })
                      }
                      className="inline-flex lg:hidden items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      <ArrowUp className="h-3 w-3" />
                      نقشه
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedKey(null)}
                      aria-label="بستن پنل ویرایش"
                      className="rounded-md p-1 text-slate-500 hover:bg-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="min-h-0 flex-1 space-y-3 lg:overflow-y-auto p-4 text-xs">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">
                      عنوان مرحله
                    </label>
                    <input
                      type="text"
                      required
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-sky-700 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        فاز / گروه
                      </label>
                      <input
                        type="text"
                        value={editPhase}
                        onChange={(e) => setEditPhase(e.target.value)}
                        placeholder="مثلاً فاز ۴: سفت‌کاری"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        وضعیت
                      </label>
                      <select
                        value={editStatus}
                        onChange={(e) =>
                          setEditStatus(e.target.value as WorkflowActivityStatus)
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                      >
                        {(Object.keys(STATUS_META) as WorkflowActivityStatus[]).map(
                          (st) => (
                            <option key={st} value={st}>
                              {STATUS_META[st].label}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">
                      مسئول / پیمانکار
                    </label>
                    <input
                      type="text"
                      value={editOwner}
                      onChange={(e) => setEditOwner(e.target.value)}
                      placeholder="نام مسئول اجرا"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        مدت (روز کاری)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={730}
                        value={editDuration}
                        onChange={(e) => setEditDuration(e.target.value)}
                        placeholder="نامشخص"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        میزان اطمینان مدت
                      </label>
                      <select
                        value={editConfidence}
                        onChange={(e) =>
                          setEditConfidence(e.target.value as DurationConfidence)
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                      >
                        {CONFIDENCE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">
                      مبنای برآورد مدت
                    </label>
                    <input
                      type="text"
                      value={editDurationBasis}
                      onChange={(e) => setEditDurationBasis(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        برآورد هزینه ({activeProject.currency})
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={editCost}
                        onChange={(e) => setEditCost(e.target.value)}
                        placeholder="اختیاری"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        مبنای هزینه
                      </label>
                      <input
                        type="text"
                        value={editCostBasis}
                        onChange={(e) => setEditCostBasis(e.target.value)}
                        placeholder="نامشخص"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px]"
                      />
                    </div>
                  </div>

                  {selectedStepPriceRow && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px]">
                      <div className="min-w-0">
                        <div className="font-bold text-emerald-950 tabular-nums">
                          هزینه واقعی ثبت‌شده:{' '}
                          {formatCurrencyValue(
                            selectedStepPriceRow.actualExpenseTotal,
                            activeProject.currency
                          )}
                        </div>
                        <div className="text-[10px] text-emerald-800 tabular-nums">
                          {toPersianDigits(selectedStepPriceRow.expenseCount)} ردیف متصل به این مرحله
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenStepExpenses(selectedStepPriceRow.key)}
                        className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                      >
                        مشاهده هزینه‌ها
                      </button>
                    </div>
                  )}

                  {/* Dates */}
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] font-bold text-slate-800">
                      تاریخ‌های شمسی (تقویم کاری پروژه)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-600">
                          شروع برنامه‌ای
                        </label>
                        <input
                          type="text"
                          value={editPlannedStart}
                          onChange={(e) => setEditPlannedStart(e.target.value)}
                          placeholder="۱۴۰۵/۰۲/۰۱"
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-600">
                          پایان برنامه‌ای
                        </label>
                        <input
                          type="text"
                          value={editPlannedEnd}
                          onChange={(e) => setEditPlannedEnd(e.target.value)}
                          placeholder="۱۴۰۵/۰۲/۱۵"
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-600">
                          شروع واقعی
                        </label>
                        <input
                          type="text"
                          value={editActualStart}
                          onChange={(e) => setEditActualStart(e.target.value)}
                          placeholder="اختیاری"
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-600">
                          پایان واقعی
                        </label>
                        <input
                          type="text"
                          value={editActualEnd}
                          onChange={(e) => setEditActualEnd(e.target.value)}
                          placeholder="اختیاری"
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] tabular-nums"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-semibold text-sky-900">
                          آخرین پیش‌بینی پایان (مبنای یادآوری‌ها)
                        </label>
                        <input
                          type="text"
                          value={editForecastEnd}
                          onChange={(e) => setEditForecastEnd(e.target.value)}
                          placeholder="۱۴۰۵/۰۲/۲۰"
                          className="mt-0.5 w-full rounded border border-sky-300 bg-white px-2 py-1 text-[11px] tabular-nums"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Reminder Rule */}
                  <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/50 p-2.5">
                    <label className="flex items-center gap-2 text-[11px] font-bold text-sky-950">
                      <input
                        type="checkbox"
                        checked={editRemEnabled}
                        onChange={(e) => setEditRemEnabled(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      یادآوری هوشمند فعال باشد
                    </label>
                    {editRemEnabled && (
                      <>
                        <div className="grid grid-cols-2 gap-2 items-center">
                          <label className="text-[10px] text-slate-700">
                            چند روز کاری قبل از پایان؟
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={60}
                            value={editRemLead}
                            onChange={(e) => setEditRemLead(e.target.value)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] tabular-nums"
                          />
                        </div>
                        <input
                          type="text"
                          value={editRemLabel}
                          onChange={(e) => setEditRemLabel(e.target.value)}
                          placeholder="متن یادآوری..."
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                        />
                        {selectedActivity.reminderRule?.reminderDateJalali && (
                          <div className="text-[10px] font-semibold text-sky-900 tabular-nums">
                            موعد فعلی یادآوری:{' '}
                            {selectedActivity.reminderRule.reminderDateJalali}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Dependencies checklist (with cycle prevention!) */}
                  <div className="space-y-1.5 rounded-xl border border-slate-200 p-2.5">
                    <div className="text-[11px] font-bold text-slate-800">
                      وابسته به مراحل (والدهای این گره)
                    </div>
                    <div className="max-h-36 space-y-1 overflow-y-auto pl-1">
                      {activeActivities
                        .filter((a) => a.key !== selectedActivity.key)
                        .map((cand) => {
                          const checked = editDeps.includes(cand.key);
                          const tempList = activeActivities.map((a) =>
                            a.key === selectedActivity.key
                              ? { ...a, dependencies: editDeps }
                              : a
                          );
                          const createsCycle =
                            !checked &&
                            wouldCreateCycle(
                              tempList,
                              selectedActivity.key,
                              cand.key
                            );
                          return (
                            <label
                              key={cand.key}
                              className={`flex items-center gap-2 rounded px-1.5 py-1 text-[11px] ${
                                createsCycle
                                  ? 'opacity-45 cursor-not-allowed'
                                  : 'hover:bg-slate-50 cursor-pointer'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={createsCycle}
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setEditDeps((prev) => [...prev, cand.key]);
                                  } else {
                                    setEditDeps((prev) =>
                                      prev.filter((d) => d !== cand.key)
                                    );
                                  }
                                }}
                              />
                              <span className="truncate">{cand.title}</span>
                              {createsCycle && (
                                <span className="text-[9px] text-red-600 shrink-0">
                                  (ایجاد حلقه)
                                </span>
                              )}
                            </label>
                          );
                        })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">
                      شرط / توضیح
                    </label>
                    <input
                      type="text"
                      value={editConditionRule}
                      onChange={(e) => setEditConditionRule(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px]"
                    />
                  </div>

                  <label className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-2 text-[11px] font-semibold text-amber-900">
                    <input
                      type="checkbox"
                      checked={editSafety}
                      onChange={(e) => setEditSafety(e.target.checked)}
                    />
                    دارای نشان ایمنی / حساس (در این صفحه آزادانه قابل حذف است)
                  </label>
                </div>

                {/* Sticky Footer Actions */}
                <div className="shrink-0 space-y-2 border-t border-slate-200 bg-slate-50 p-3">
                  <button
                    type="submit"
                    disabled={busy === 'update_activity'}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    {busy === 'update_activity'
                      ? 'در حال بررسی و ذخیره...'
                      : 'ذخیره تغییرات مرحله'}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenAddChild(selectedActivity.key)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      شاخه زیرمجموعه
                    </button>
                    <button
                      type="button"
                      disabled={busy === 'delete_activity'}
                      onClick={() => void handleDeleteNode(selectedActivity)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 bg-red-50 py-1.5 text-[11px] font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      حذف مرحله
                    </button>
                  </div>
                </div>
              </form>
            )}
          </aside>
        </div>
      )}

      {/* Add Step Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-slate-900/50 p-3 sm:p-4">
          <form
            onSubmit={handleAddSubmit}
            className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                افزودن مرحله جدید به نقشه درختی
              </h3>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="بستن"
              >
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                عنوان مرحله
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثلاً: هماهنگی داربست یا بازرسی ویژه"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  فاز
                </label>
                <input
                  type="text"
                  value={newPhase}
                  onChange={(e) => setNewPhase(e.target.value)}
                  placeholder="مثلاً فاز ۴: سفت‌کاری"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  مدت (روز کاری)
                </label>
                <input
                  type="number"
                  min={1}
                  max={730}
                  value={newDuration}
                  onChange={(e) => setNewDuration(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                وابسته به (خالی = ریشه مستقل)
              </label>
              <div className="mt-1 max-h-32 overflow-y-auto rounded-lg border border-slate-200 p-2 space-y-1">
                {activeActivities.map((act) => (
                  <label
                    key={act.key}
                    className="flex items-center gap-2 text-[11px] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={newDeps.includes(act.key)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setNewDeps((prev) => [...prev, act.key]);
                        } else {
                          setNewDeps((prev) => prev.filter((d) => d !== act.key));
                        }
                      }}
                    />
                    <span className="truncate">{act.title}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/50 p-2.5">
              <label className="flex items-center gap-2 text-[11px] font-bold text-sky-950">
                <input
                  type="checkbox"
                  checked={newRemEnabled}
                  onChange={(e) => setNewRemEnabled(e.target.checked)}
                />
                ایجاد یادآوری هوشمند
              </label>
              {newRemEnabled && (
                <div className="grid grid-cols-[1fr_80px] gap-2">
                  <input
                    type="text"
                    value={newRemLabel}
                    onChange={(e) => setNewRemLabel(e.target.value)}
                    placeholder="متن یادآوری"
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={newRemLead}
                    onChange={(e) => setNewRemLead(e.target.value)}
                    placeholder="روز قبل"
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] tabular-nums"
                  />
                </div>
              )}
            </div>
            <label className="flex items-center gap-2 text-[11px] font-semibold text-amber-900">
              <input
                type="checkbox"
                checked={newSafety}
                onChange={(e) => setNewSafety(e.target.checked)}
              />
              نشانه‌گذاری به‌عنوان مرحله ایمنی / حساس
            </label>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700"
              >
                لغو
              </button>
              <button
                type="submit"
                disabled={busy === 'add_activity'}
                className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                افزودن به نقشه
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Save Learned Template Modal */}
      {saveTemplateOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-slate-900/50 p-3 sm:p-4">
          <form
            onSubmit={handleSaveAsTemplate}
            className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl text-xs"
          >
            <h3 className="text-sm font-extrabold text-slate-900">
              ذخیره این نقشه به‌عنوان الگوی آموخته‌شده
            </h3>
            <p className="text-[11px] leading-5 text-slate-600">
              تمام نام افراد، قیمت‌ها و تاریخ‌های رزرو اختصاصی به‌صورت خودکار حذف می‌شوند تا در پروژه‌های بعدی قابل‌استفاده باشد.
            </p>
            <input
              type="text"
              value={lessonNote}
              onChange={(e) => setLessonNote(e.target.value)}
              placeholder="نکته یا تجربه کلیدی (اختیاری)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveTemplateOpen(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold"
              >
                لغو
              </button>
              <button
                type="submit"
                disabled={busy === 'save_learned_template'}
                className="rounded-lg bg-sky-700 px-4 py-1.5 font-bold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                ذخیره نسخه جدید
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Reminder Shift Modal */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-slate-900/55 p-3 sm:p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl border border-amber-200 bg-white p-4 sm:p-5 shadow-2xl text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {pendingConfirm.title}
                </h3>
                <p className="mt-1 text-[11px] leading-5 text-slate-600">
                  {pendingConfirm.message}
                </p>
              </div>
            </div>

            {pendingConfirm.shiftedReminders.length > 0 && (
              <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
                {pendingConfirm.shiftedReminders.map((item) => (
                  <div
                    key={item.activityKey}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="font-bold text-slate-800">{item.title}</span>
                    <span className="font-semibold tabular-nums text-sky-900">
                      {item.oldDateJalali} ← {item.newDateJalali}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {pendingConfirm.conflicts.length > 0 && (
              <div className="space-y-1 rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-900">
                {pendingConfirm.conflicts.map((c, idx) => (
                  <div key={idx}>
                    <strong>{c.title}:</strong> {c.detail}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                لغو تغییر
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void executePatch(
                    { ...pendingConfirm.payload, confirmReminderShifts: true },
                    pendingConfirm.title,
                    'تغییر نقشه و موعد جدید یادآوری‌ها با تأیید شما اعمال و همگام شد.'
                  )
                }
                className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                تأیید و جابه‌جایی یادآوری‌ها
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Clear / Reseed Map Modal */}
      {clearModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-slate-900/55 p-3 sm:p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xl text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    پاک‌سازی یا بازنشانی نقشه فرایند
                  </h3>
                  <p className="mt-1 text-[11px] leading-5 text-slate-600">
                    مشخص کنید می‌خواهید نقشه فعلی ({toPersianDigits(activeActivities.length)} مرحله) را کاملاً پاک کنید و از صفر بسازید، یا الگوی کامل ۲۴ مرحله‌ای پیش‌فرض را دوباره بارگذاری نمایید.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                aria-label="بستن"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleClearMap()}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-right transition-colors hover:bg-red-100 disabled:opacity-50"
              >
                <div>
                  <div className="text-xs font-extrabold text-red-900">
                    پاک‌سازی کامل (نقشه خالی)
                  </div>
                  <div className="mt-0.5 text-[10px] text-red-700">
                    حذف تمام مراحل فعلی تا نقشه را کاملاً از صفر خودتان بسازید.
                  </div>
                </div>
                <Trash2 className="h-4 w-4 shrink-0 text-red-700" />
              </button>

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleReseedMap()}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-right transition-colors hover:bg-sky-100 disabled:opacity-50"
              >
                <div>
                  <div className="text-xs font-extrabold text-sky-950">
                    بازنشانی و بارگذاری مجدد نقشه کامل
                  </div>
                  <div className="mt-0.5 text-[10px] text-sky-800">
                    جایگزینی با الگوی استاندارد ۲۴ مرحله‌ای (زمین تا تحویل نهایی).
                  </div>
                </div>
                <RefreshCw
                  className={`h-4 w-4 shrink-0 text-sky-800 ${busy === 'reseed_map' ? 'animate-spin' : ''}`}
                />
              </button>
            </div>

            <div className="flex items-center justify-end pt-1">
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
