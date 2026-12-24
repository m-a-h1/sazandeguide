import { NextRequest, NextResponse } from 'next/server';
import {
  autoCloseRelatedInboxMessages,
  getProjectWorkflow,
  initializeProjectWorkflow,
  listTemplatesForBuilder,
  saveLearnedTemplateVersion,
  updateProjectWorkflow,
} from '../../../../db/executiveAssistantRepo';
import { runProjectDailyReview } from '../../../../lib/executiveAssistantEngine';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';
import {
  computeWorkflowSchedule,
  type DurationConfidence,
  type WorkflowActivity,
  type WorkflowActivityStatus,
} from '../../../../utils/executiveAssistant';
import {
  diffReminderShifts,
  wouldCreateCycle,
} from '../../../../utils/processTreeLayout';
import { parseJalaliDate } from '../../../../utils/jalali';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_STATUSES: WorkflowActivityStatus[] = [
  'pending',
  'awaiting_approval',
  'in_progress',
  'blocked',
  'completed',
  'skipped',
];

const ALLOWED_CONFIDENCES: DurationConfidence[] = [
  'unknown',
  'low',
  'medium',
  'high',
];

function sanitizeKey(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || `step_${Date.now()}`;
}

function clearDownstreamPlannedDates(
  activities: WorkflowActivity[],
  changedKey: string
): WorkflowActivity[] {
  const dependents = new Set<string>();
  const queue = [changedKey];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const act of activities) {
      if (act.reverted || dependents.has(act.key)) continue;
      if (act.dependencies.includes(curr)) {
        dependents.add(act.key);
        queue.push(act.key);
      }
    }
  }

  return activities.map((act) => {
    if (!dependents.has(act.key)) return act;
    if (act.actualStartDateJalali || act.actualEndDateJalali) return act;
    return {
      ...act,
      plannedStartDateJalali: '',
      plannedEndDateJalali: '',
      forecastEndDateJalali: '',
    };
  });
}

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['build_process', 'detailed', 'expenses', 'warehousing'],
  });
  if (response || !auth) return response!;

  try {
    const projectId = parsePositiveIntId(
      request.nextUrl.searchParams.get('projectId') ?? ''
    );
    if (!projectId) {
      return NextResponse.json(
        { error: 'شناسه پروژه الزامی است.' },
        { status: 400 }
      );
    }

    const canAccessFullProcess =
      auth.actorType === 'builder_admin' ||
      auth.actorType === 'superadmin' ||
      auth.allowedSections.includes('build_process');

    if (!canAccessFullProcess) {
      const workflow = await getProjectWorkflow(auth.dbUserId, projectId);
      const minimalActivities = workflow
        ? workflow.activities.map((a) => ({
            key: a.key,
            title: a.title,
            phaseLabel: a.phaseLabel ?? '',
            status: a.status,
            reverted: Boolean(a.reverted),
          }))
        : [];
      return NextResponse.json(
        {
          workflow: workflow
            ? { id: workflow.id, projectId: workflow.projectId, activities: minimalActivities }
            : null,
          baseTemplates: [],
          learnedTemplates: [],
        },
        { headers: { 'Cache-Control': 'no-store, private' } }
      );
    }

    const [workflow, templates] = await Promise.all([
      getProjectWorkflow(auth.dbUserId, projectId),
      listTemplatesForBuilder(auth.dbUserId),
    ]);
    return NextResponse.json(
      { workflow, ...templates },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت روند پروژه.');
  }
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['build_process'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const projectId = parsePositiveIntId(String(body?.projectId ?? ''));
    if (!projectId) {
      return NextResponse.json(
        { error: 'شناسه پروژه نامعتبر است.' },
        { status: 400 }
      );
    }

    const startRaw =
      typeof body?.plannedStartDateJalali === 'string'
        ? body.plannedStartDateJalali.trim()
        : '';
    if (startRaw && !parseJalaliDate(startRaw).valid) {
      return NextResponse.json(
        { error: 'فرمت تاریخ شروع شمسی معتبر نیست.' },
        { status: 400 }
      );
    }

    const reserveRaw =
      typeof body?.excavationContractorReservedDateJalali === 'string'
        ? body.excavationContractorReservedDateJalali.trim()
        : '';
    if (reserveRaw && !parseJalaliDate(reserveRaw).valid) {
      return NextResponse.json(
        { error: 'فرمت تاریخ رزرو پیمانکار معتبر نیست.' },
        { status: 400 }
      );
    }

    const templateId =
      body?.templateId !== undefined && body?.templateId !== null
        ? parsePositiveIntId(String(body.templateId))
        : null;
    const rawTemplateKey =
      typeof body?.templateKey === 'string' && body.templateKey.trim()
        ? body.templateKey.trim()
        : 'base_full_residential_0_to_100';
    const templateKey =
      rawTemplateKey === 'base_initiation_to_excavation'
        ? 'base_full_residential_0_to_100'
        : rawTemplateKey;

    const workflow = await initializeProjectWorkflow({
      builderId: auth.dbUserId,
      projectId,
      actorName: auth.displayName || auth.username,
      templateId,
      templateKey,
      context: {
        demolitionRequired:
          typeof body?.demolitionRequired === 'boolean'
            ? body.demolitionRequired
            : null,
        plannedStartDateJalali: startRaw,
        durationEstimateReliable:
          typeof body?.durationEstimateReliable === 'boolean'
            ? body.durationEstimateReliable
            : null,
        accessConstraintNotes:
          typeof body?.accessConstraintNotes === 'string'
            ? body.accessConstraintNotes.trim().slice(0, 400)
            : '',
        excavationContractorReservedDateJalali: reserveRaw,
        excavationContractorName:
          typeof body?.excavationContractorName === 'string'
            ? body.excavationContractorName.trim().slice(0, 120)
            : '',
      },
      includeSuggestedConditions: Array.isArray(body?.includeSuggestedConditions)
        ? body.includeSuggestedConditions.filter(
            (x: unknown): x is string => typeof x === 'string'
          )
        : [],
    });

    return NextResponse.json({ workflow }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, 'ساخت روند اولیه پروژه انجام نشد.');
  }
}

export async function PATCH(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['build_process'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const projectId = parsePositiveIntId(String(body?.projectId ?? ''));
    const action = typeof body?.action === 'string' ? body.action : '';
    const confirmReminderShifts = Boolean(body?.confirmReminderShifts);
    if (!projectId) {
      return NextResponse.json(
        { error: 'شناسه پروژه نامعتبر است.' },
        { status: 400 }
      );
    }

    const wf = await getProjectWorkflow(auth.dbUserId, projectId);
    if (!wf) {
      return NextResponse.json(
        { error: 'نقشه فرایند این پروژه هنوز ساخته نشده است.' },
        { status: 404 }
      );
    }

    // ADD NEW NODE (root or child branch)
    if (action === 'add_activity') {
      const title =
        typeof body?.title === 'string' ? body.title.trim().slice(0, 140) : '';
      if (!title) {
        return NextResponse.json(
          { error: 'عنوان مرحله الزامی است.' },
          { status: 400 }
        );
      }

      const rawKey =
        typeof body?.key === 'string' && body.key.trim()
          ? sanitizeKey(body.key)
          : `step_${Date.now()}`;
      const existingKeys = new Set(wf.activities.map((a) => a.key));
      let key = rawKey;
      let suffix = 2;
      while (existingKeys.has(key)) {
        key = `${rawKey}_${suffix++}`;
      }

      const activeKeys = new Set(
        wf.activities.filter((a) => !a.reverted).map((a) => a.key)
      );
      const deps = Array.isArray(body?.dependencies)
        ? body.dependencies.filter(
            (d: unknown): d is string =>
              typeof d === 'string' && activeKeys.has(d)
          )
        : [];

      const durationRaw =
        body?.estimatedDurationDays === '' ||
        body?.estimatedDurationDays === null ||
        body?.estimatedDurationDays === undefined
          ? null
          : Number(body.estimatedDurationDays);
      const duration =
        durationRaw !== null && Number.isFinite(durationRaw) && durationRaw > 0
          ? Math.min(730, Math.round(durationRaw))
          : null;

      const costRaw =
        body?.estimatedCost === '' ||
        body?.estimatedCost === null ||
        body?.estimatedCost === undefined
          ? null
          : Number(body.estimatedCost);
      const cost =
        costRaw !== null && Number.isFinite(costRaw) && costRaw >= 0
          ? costRaw
          : null;

      const newAct: WorkflowActivity = {
        key,
        title,
        phaseLabel:
          typeof body?.phaseLabel === 'string'
            ? body.phaseLabel.trim().slice(0, 80)
            : '',
        status:
          typeof body?.status === 'string' &&
          ALLOWED_STATUSES.includes(body.status as WorkflowActivityStatus)
            ? (body.status as WorkflowActivityStatus)
            : 'pending',
        ownerName:
          typeof body?.ownerName === 'string'
            ? body.ownerName.trim().slice(0, 120)
            : '',
        defaultDurationDays: duration,
        estimatedDurationDays: duration,
        durationBasis:
          typeof body?.durationBasis === 'string' && body.durationBasis.trim()
            ? body.durationBasis.trim().slice(0, 200)
            : 'تعریف‌شده توسط کاربر روی نقشه فرایند',
        durationConfidence:
          typeof body?.durationConfidence === 'string' &&
          ALLOWED_CONFIDENCES.includes(body.durationConfidence as DurationConfidence)
            ? (body.durationConfidence as DurationConfidence)
            : duration !== null
              ? 'medium'
              : 'unknown',
        estimatedCost: cost,
        costBasis:
          typeof body?.costBasis === 'string'
            ? body.costBasis.trim().slice(0, 200)
            : cost !== null
              ? 'ثبت‌شده روی نقشه فرایند'
              : 'نامشخص',
        plannedStartDateJalali: '',
        plannedEndDateJalali: '',
        actualStartDateJalali: '',
        actualEndDateJalali: '',
        forecastEndDateJalali: '',
        dependencies: deps,
        conditionTag: 'custom',
        conditionRule:
          typeof body?.conditionRule === 'string'
            ? body.conditionRule.trim().slice(0, 240)
            : '',
        reminderRule: {
          enabled: Boolean(body?.reminderEnabled ?? true),
          leadDaysBeforeEnd:
            typeof body?.reminderLeadDaysBeforeEnd === 'number' &&
            Number.isFinite(body.reminderLeadDaysBeforeEnd)
              ? Math.max(0, Math.min(60, Math.round(body.reminderLeadDaysBeforeEnd)))
              : 2,
          reminderDateJalali: '',
          label:
            typeof body?.reminderLabel === 'string' && body.reminderLabel.trim()
              ? body.reminderLabel.trim().slice(0, 200)
              : `پیگیری ${title}`,
          status: 'open',
          supersededReason: '',
          previousReminderDates: [],
        },
        sensitiveGate: {
          required: Boolean(body?.isSafetyMandatory),
          type: body?.isSafetyMandatory ? 'safety' : null,
          approved: false,
          approvedByName: '',
          approvedAt: '',
          evidenceNote: '',
        },
        origin: 'manager_added',
        addedReason: 'افزوده‌شده روی نقشه درختی فرایند ساخت',
        sourceReportId: null,
        isSafetyMandatory: Boolean(body?.isSafetyMandatory),
        suggestedFromExperienceOnly: false,
        reverted: false,
      };

      const nextActs = [...wf.activities, newAct];
      const scheduled = computeWorkflowSchedule({
        activities: nextActs,
        context: wf.context,
        workWeekdays: wf.workWeekdays,
        holidayDatesJalali: wf.holidayDatesJalali,
      });

      const shiftedReminders = diffReminderShifts(wf.activities, scheduled.activities);
      if (shiftedReminders.length > 0 && !confirmReminderShifts) {
        return NextResponse.json({
          requiresConfirmation: true,
          shiftedReminders,
          conflicts: scheduled.conflicts,
          message:
            'این تغییر باعث جابه‌جایی تاریخ برخی یادآوری‌ها می‌شود. لطفاً تغییر را تأیید کنید.',
        });
      }

      const updated = await updateProjectWorkflow({
        builderId: auth.dbUserId,
        projectId,
        activities: scheduled.activities,
        auditEntries: [
          {
            id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            action: 'activity_added',
            actorName: auth.displayName || auth.username,
            reason: `افزودن مرحله «${title}» روی نقشه فرایند`,
            activityKey: key,
            sourceReportId: null,
            previousValue: null,
            newValue: { key, title, dependencies: deps },
            createdAt: new Date().toISOString(),
            revertedAt: '',
            revertedByName: '',
          },
        ],
      });

      return NextResponse.json({
        workflow: updated,
        addedActivityKey: key,
        supersededReminders: scheduled.supersededReminders,
        conflicts: scheduled.conflicts,
      });
    }

    // DELETE OR REVERT ANY ACTIVITY (including safety steps — freely deletable!)
    if (action === 'revert_activity' || action === 'delete_activity') {
      const activityKey = String(body?.activityKey ?? '').trim();
      const target = wf.activities.find((a) => a.key === activityKey && !a.reverted);
      if (!target) {
        return NextResponse.json(
          { error: 'فعالیت مورد نظر یافت نشد.' },
          { status: 404 }
        );
      }

      const nextActs =
        action === 'delete_activity'
          ? wf.activities
              .filter((a) => a.key !== activityKey)
              .map((a) => ({
                ...a,
                dependencies: a.dependencies.filter((d) => d !== activityKey),
              }))
          : wf.activities.map((a) =>
              a.key === activityKey
                ? { ...a, reverted: true }
                : {
                    ...a,
                    dependencies: a.dependencies.filter((d) => d !== activityKey),
                  }
            );

      const recalculatedBase = clearDownstreamPlannedDates(
        nextActs,
        activityKey
      );
      // Also recalculate any direct children whose dependency was removed
      const directChildren = wf.activities
        .filter((a) => !a.reverted && a.dependencies.includes(activityKey))
        .map((a) => a.key);
      const cleared = recalculatedBase.map((a) =>
        directChildren.includes(a.key) &&
        !a.actualStartDateJalali &&
        !a.actualEndDateJalali
          ? {
              ...a,
              plannedStartDateJalali: '',
              plannedEndDateJalali: '',
              forecastEndDateJalali: '',
            }
          : a
      );

      const scheduled = computeWorkflowSchedule({
        activities: cleared,
        context: wf.context,
        workWeekdays: wf.workWeekdays,
        holidayDatesJalali: wf.holidayDatesJalali,
      });

      const shiftedReminders = diffReminderShifts(wf.activities, scheduled.activities);
      if (shiftedReminders.length > 0 && !confirmReminderShifts) {
        return NextResponse.json({
          requiresConfirmation: true,
          shiftedReminders,
          conflicts: scheduled.conflicts,
          message:
            'حذف این مرحله باعث جابه‌جایی موعد یادآوری مراحل بعدی می‌شود. لطفاً تأیید کنید.',
        });
      }

      const updated = await updateProjectWorkflow({
        builderId: auth.dbUserId,
        projectId,
        activities: scheduled.activities,
        auditEntries: [
          {
            id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            action: action === 'delete_activity' ? 'activity_deleted' : 'activity_reverted',
            actorName: auth.displayName || auth.username,
            reason:
              action === 'delete_activity'
                ? `حذف مرحله «${target.title}» از نقشه فرایند`
                : `بازگردانی مرحله «${target.title}»`,
            activityKey,
            sourceReportId: target.sourceReportId,
            previousValue: { title: target.title, dependencies: target.dependencies },
            newValue: { deleted: true },
            createdAt: new Date().toISOString(),
            revertedAt: new Date().toISOString(),
            revertedByName: auth.displayName || auth.username,
          },
        ],
      });

      await autoCloseRelatedInboxMessages({
        builderId: auth.dbUserId,
        source: 'workflow_update',
        projectId,
        activityKey,
        updatedFields: ['deleted'],
        reasonNote:
          action === 'delete_activity'
            ? `مرحله «${target.title}» از نقشه حذف شد.`
            : `مرحله «${target.title}» بازگردانی شد.`,
        resolvedByName: auth.displayName || auth.username || 'کاربر',
        resolvedBySource: 'workflow_update',
      }).catch(() => {});

      return NextResponse.json({
        workflow: updated,
        supersededReminders: scheduled.supersededReminders,
        conflicts: scheduled.conflicts,
      });
    }

    // FULL UPDATE OF AN ACTIVITY (title, phase, duration, cost, dates, dependencies, reminder, safety)
    if (action === 'update_activity') {
      const activityKey = String(body?.activityKey ?? '').trim();
      let nextActs: WorkflowActivity[] = wf.activities.map((a) => ({
        ...a,
        dependencies: [...a.dependencies],
        reminderRule: {
          ...a.reminderRule,
          previousReminderDates: [...(a.reminderRule?.previousReminderDates ?? [])],
        },
        sensitiveGate: { ...a.sensitiveGate },
      }));
      const act = nextActs.find((a) => a.key === activityKey && !a.reverted);
      if (!act) {
        return NextResponse.json(
          { error: 'فعالیت مورد نظر یافت نشد.' },
          { status: 404 }
        );
      }

      let scheduleNeedsCascade = false;

      if (typeof body?.title === 'string' && body.title.trim()) {
        act.title = body.title.trim().slice(0, 140);
      }
      if (typeof body?.phaseLabel === 'string') {
        act.phaseLabel = body.phaseLabel.trim().slice(0, 80);
      }
      if (typeof body?.conditionRule === 'string') {
        act.conditionRule = body.conditionRule.trim().slice(0, 240);
      }
      if (typeof body?.ownerName === 'string') {
        act.ownerName = body.ownerName.trim().slice(0, 120);
      }
      if (typeof body?.isSafetyMandatory === 'boolean') {
        act.isSafetyMandatory = body.isSafetyMandatory;
      }

      if (body?.estimatedCost !== undefined) {
        if (body.estimatedCost === null || body.estimatedCost === '') {
          act.estimatedCost = null;
        } else {
          const parsedCost = Number(body.estimatedCost);
          if (Number.isFinite(parsedCost) && parsedCost >= 0) {
            act.estimatedCost = parsedCost;
          }
        }
      }
      if (typeof body?.costBasis === 'string') {
        act.costBasis = body.costBasis.trim().slice(0, 200);
      }

      if (body?.estimatedDurationDays !== undefined) {
        if (
          body.estimatedDurationDays === null ||
          body.estimatedDurationDays === ''
        ) {
          act.estimatedDurationDays = null;
          act.durationConfidence = 'unknown';
          scheduleNeedsCascade = true;
        } else {
          const d = Number(body.estimatedDurationDays);
          if (Number.isFinite(d) && d > 0) {
            const rounded = Math.min(730, Math.round(d));
            if (rounded !== act.estimatedDurationDays) {
              act.estimatedDurationDays = rounded;
              if (!act.actualEndDateJalali) {
                act.plannedEndDateJalali = '';
                act.forecastEndDateJalali = '';
              }
              scheduleNeedsCascade = true;
            }
          }
        }
      }
      if (typeof body?.durationBasis === 'string') {
        act.durationBasis = body.durationBasis.trim().slice(0, 200);
      }
      if (
        typeof body?.durationConfidence === 'string' &&
        ALLOWED_CONFIDENCES.includes(body.durationConfidence as DurationConfidence)
      ) {
        act.durationConfidence = body.durationConfidence as DurationConfidence;
      }

      // Dependencies with cycle prevention
      if (Array.isArray(body?.dependencies)) {
        const activeKeys = new Set(
          nextActs.filter((a) => !a.reverted && a.key !== activityKey).map((a) => a.key)
        );
        const requestedDeps: string[] = Array.from(
          new Set(
            body.dependencies.filter(
              (d: unknown): d is string =>
                typeof d === 'string' && activeKeys.has(d)
            )
          )
        );
        const tempActs = nextActs.map((a) =>
          a.key === activityKey ? { ...a, dependencies: [] } : a
        );
        for (const depKey of requestedDeps) {
          if (wouldCreateCycle(tempActs, activityKey, depKey)) {
            return NextResponse.json(
              {
                error:
                  'افزودن این وابستگی باعث ایجاد حلقه در نقشه فرایند می‌شود.',
              },
              { status: 400 }
            );
          }
        }
        const prevDepsSorted = [...act.dependencies].sort().join(',');
        const nextDepsSorted = [...requestedDeps].sort().join(',');
        if (prevDepsSorted !== nextDepsSorted) {
          act.dependencies = requestedDeps;
          if (!act.actualStartDateJalali) {
            act.plannedStartDateJalali = '';
            act.plannedEndDateJalali = '';
            act.forecastEndDateJalali = '';
          }
          scheduleNeedsCascade = true;
        }
      }

      // Explicit Jalali dates
      for (const field of [
        'plannedStartDateJalali',
        'plannedEndDateJalali',
        'actualStartDateJalali',
        'actualEndDateJalali',
        'forecastEndDateJalali',
      ] as const) {
        if (typeof body?.[field] === 'string') {
          const val = body[field].trim();
          if (val === '') {
            act[field] = '';
            scheduleNeedsCascade = true;
          } else {
            const p = parseJalaliDate(val);
            if (!p.valid || !p.normalized) {
              return NextResponse.json(
                { error: `فرمت تاریخ شمسی معتبر نیست (${field}).` },
                { status: 400 }
              );
            }
            if (act[field] !== p.normalized) {
              act[field] = p.normalized;
              scheduleNeedsCascade = true;
            }
          }
        }
      }

      // Reminder rule updates
      if (body?.reminderRule && typeof body.reminderRule === 'object') {
        const rr = body.reminderRule as Record<string, unknown>;
        if (typeof rr.enabled === 'boolean') {
          act.reminderRule.enabled = rr.enabled;
        }
        if (
          typeof rr.leadDaysBeforeEnd === 'number' &&
          Number.isFinite(rr.leadDaysBeforeEnd)
        ) {
          act.reminderRule.leadDaysBeforeEnd = Math.max(
            0,
            Math.min(60, Math.round(rr.leadDaysBeforeEnd))
          );
        }
        if (typeof rr.label === 'string') {
          act.reminderRule.label = rr.label.trim().slice(0, 200);
        }
      }

      if (
        typeof body?.status === 'string' &&
        ALLOWED_STATUSES.includes(body.status as WorkflowActivityStatus)
      ) {
        act.status = body.status as WorkflowActivityStatus;
      }

      if (scheduleNeedsCascade) {
        nextActs = clearDownstreamPlannedDates(nextActs, activityKey);
      }

      const scheduled = computeWorkflowSchedule({
        activities: nextActs,
        context: wf.context,
        workWeekdays: wf.workWeekdays,
        holidayDatesJalali: wf.holidayDatesJalali,
      });

      const shiftedReminders = diffReminderShifts(wf.activities, scheduled.activities);
      if (shiftedReminders.length > 0 && !confirmReminderShifts) {
        return NextResponse.json({
          requiresConfirmation: true,
          shiftedReminders,
          conflicts: scheduled.conflicts,
          message:
            'این ویرایش باعث تغییر موعد یادآوری مراحل می‌شود. پیش از اعمال، تغییرات را تأیید کنید.',
        });
      }

      const updated = await updateProjectWorkflow({
        builderId: auth.dbUserId,
        projectId,
        activities: scheduled.activities,
        auditEntries: [
          {
            id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            action: 'activity_updated',
            actorName: auth.displayName || auth.username,
            reason:
              typeof body?.reason === 'string' && body.reason.trim()
                ? body.reason.trim()
                : `ویرایش مرحله «${act.title}»`,
            activityKey,
            sourceReportId: null,
            previousValue: null,
            newValue: {
              title: act.title,
              status: act.status,
              estimatedDurationDays: act.estimatedDurationDays,
              forecastEndDateJalali: act.forecastEndDateJalali,
              dependencies: act.dependencies,
            },
            createdAt: new Date().toISOString(),
            revertedAt: '',
            revertedByName: '',
          },
        ],
      });

      await autoCloseRelatedInboxMessages({
        builderId: auth.dbUserId,
        source: 'workflow_update',
        projectId,
        activityKey,
        updatedFields: Object.keys(body ?? {}),
        reasonNote: `وضعیت یا زمان‌بندی مرحله «${act.title}» به‌روزرسانی شد.`,
        resolvedByName: auth.displayName || auth.username || 'کاربر',
        resolvedBySource: 'workflow_update',
      }).catch(() => {});

      const reviewResult = await runProjectDailyReview({
        builderId: auth.dbUserId,
        projectId,
        trigger: 'manual',
      });

      return NextResponse.json({
        workflow: updated,
        supersededReminders: scheduled.supersededReminders,
        conflicts: scheduled.conflicts,
        reviewResult,
      });
    }

    if (action === 'update_context') {
      const reserveRaw =
        typeof body?.excavationContractorReservedDateJalali === 'string'
          ? body.excavationContractorReservedDateJalali.trim()
          : wf.context.excavationContractorReservedDateJalali;
      if (reserveRaw && !parseJalaliDate(reserveRaw).valid) {
        return NextResponse.json(
          { error: 'تاریخ رزرو پیمانکار معتبر نیست.' },
          { status: 400 }
        );
      }
      const nextContext = {
        ...wf.context,
        excavationContractorReservedDateJalali: reserveRaw,
        ...(typeof body?.excavationContractorName === 'string'
          ? { excavationContractorName: body.excavationContractorName.trim().slice(0, 120) }
          : {}),
        ...(typeof body?.accessConstraintNotes === 'string'
          ? { accessConstraintNotes: body.accessConstraintNotes.trim().slice(0, 400) }
          : {}),
      };
      const scheduled = computeWorkflowSchedule({
        activities: wf.activities,
        context: nextContext,
        workWeekdays: wf.workWeekdays,
        holidayDatesJalali: wf.holidayDatesJalali,
      });

      const shiftedReminders = diffReminderShifts(wf.activities, scheduled.activities);
      if (shiftedReminders.length > 0 && !confirmReminderShifts) {
        return NextResponse.json({
          requiresConfirmation: true,
          shiftedReminders,
          conflicts: scheduled.conflicts,
          message:
            'این تغییر باعث جابه‌جایی یادآوری‌ها می‌شود. لطفاً تأیید کنید.',
        });
      }

      const updated = await updateProjectWorkflow({
        builderId: auth.dbUserId,
        projectId,
        context: nextContext,
        activities: scheduled.activities,
        auditEntries: [
          {
            id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            action: 'context_updated',
            actorName: auth.displayName || auth.username,
            reason: 'به‌روزرسانی اطلاعات زمینه / رزرو پیمانکار',
            activityKey: '',
            sourceReportId: null,
            previousValue: wf.context,
            newValue: nextContext,
            createdAt: new Date().toISOString(),
            revertedAt: '',
            revertedByName: '',
          },
        ],
      });
      const updatedContextFields = [
        typeof body?.excavationContractorReservedDateJalali === 'string'
          ? 'excavationContractorReservedDateJalali'
          : '',
        typeof body?.excavationContractorName === 'string'
          ? 'excavationContractorName'
          : '',
        typeof body?.accessConstraintNotes === 'string'
          ? 'accessConstraintNotes'
          : '',
      ].filter(Boolean);
      if (updatedContextFields.length > 0) {
        await autoCloseRelatedInboxMessages({
          builderId: auth.dbUserId,
          source: 'workflow_update',
          projectId,
          updatedFields: updatedContextFields,
          reasonNote: 'اطلاعات زمینه / رزرو پیمانکار به‌روزرسانی شد.',
          resolvedByName: auth.displayName || auth.username || 'کاربر',
          resolvedBySource: 'workflow_update',
        }).catch(() => {});
      }

      const reviewResult = await runProjectDailyReview({
        builderId: auth.dbUserId,
        projectId,
        trigger: 'manual',
      });
      return NextResponse.json({
        workflow: updated,
        conflicts: scheduled.conflicts,
        reviewResult,
      });
    }

    if (action === 'save_learned_template') {
      const lessonNote =
        typeof body?.lessonNote === 'string' && body.lessonNote.trim()
          ? body.lessonNote.trim().slice(0, 300)
          : 'الگوی سفارشی ذخیره‌شده از نقشه فرایند ساخت (بدون نام افراد، قیمت‌ها و تاریخ رزرو).';
      const learned = await saveLearnedTemplateVersion({
        builderId: auth.dbUserId,
        parentTemplateId: wf.sourceTemplateId,
        sourceProjectName: `Project #${projectId}`,
        baseActivities: wf.activities,
        lessonNote,
        createdByName: auth.displayName || auth.username,
      });
      return NextResponse.json({ learnedTemplate: learned });
    }

    if (action === 'clear_map') {
      const removedCount = wf.activities.filter((a) => !a.reverted).length;
      const updated = await updateProjectWorkflow({
        builderId: auth.dbUserId,
        projectId,
        activities: [],
        lastReviewSummary: 'نقشه فرایند توسط کاربر پاک‌سازی شد (آماده ساخت از صفر).',
        auditEntries: [
          {
            id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            action: 'activity_deleted',
            actorName: auth.displayName || auth.username,
            reason: `پاک‌سازی کامل نقشه (${removedCount} مرحله حذف شد) برای شروع از صفر`,
            activityKey: '',
            sourceReportId: null,
            previousValue: { removedCount },
            newValue: { activitiesCount: 0 },
            createdAt: new Date().toISOString(),
            revertedAt: '',
            revertedByName: '',
          },
        ],
      });
      return NextResponse.json({ workflow: updated, clearedCount: removedCount });
    }

    if (action === 'reseed_map') {
      const updated = await initializeProjectWorkflow({
        builderId: auth.dbUserId,
        projectId,
        actorName: auth.displayName || auth.username,
        templateId: null,
        templateKey: 'base_full_residential_0_to_100',
        context: wf.context,
        workWeekdays: wf.workWeekdays,
        holidayDatesJalali: wf.holidayDatesJalali,
      });
      return NextResponse.json({ workflow: updated });
    }

    return NextResponse.json(
      { error: 'عملیات درخواستی معتبر نیست.' },
      { status: 400 }
    );
  } catch (error) {
    return handleRouteError(error, 'به‌روزرسانی روند پروژه انجام نشد.');
  }
}
