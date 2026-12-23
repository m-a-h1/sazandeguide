import {
  appendChatMessage,
  getProjectWorkflow,
  isActorCurrentlyOnChat,
  isActorCurrentlyVisible,
  saveLearnedTemplateVersion,
  updateInboxDeliveryStatus,
  updateProjectWorkflow,
  upsertAssistantInboxMessage,
} from '../db/executiveAssistantRepo';
import { DailyReportModel } from '../models/DailyReport';
import { ProjectModel } from '../models/Project';
import type { WorkflowAuditEntry } from '../models/ProjectWorkflow';
import type { AssistantInboxKind } from '../models/AssistantInboxMessage';
import {
  decideNotificationDeliveryChannel,
  evaluateDailyProjectReview,
} from '../utils/executiveAssistant';
import {
  analyzeReportForBuildProgress,
  getStatusLabelFa,
} from '../utils/reportProgressAssistant';
import { getTodayJalali } from '../utils/jalali';
import { connectToDatabase } from './mongodb';
import {
  isWebPushConfigured,
  sendPushPayloadToActor,
} from './webPush';

// Per-builder in-memory guard to avoid duplicate daily auto-runs within the same server instance
const lastAutoReviewDayByBuilder = new Map<number, string>();
const activeReviewLocks = new Set<number>();

export async function deliverAssistantInboxItem(params: {
  builderId: number;
  recipientActorType?: 'builder_admin' | 'team_user';
  recipientActorId?: number;
  projectId: number | null;
  projectName: string;
  kind: AssistantInboxKind;
  title: string;
  body: string;
  basisSummary: string;
  dueDateJalali: string;
  dedupeKey: string;
  activityKey?: string;
  approvalStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  approvalPayload?: Record<string, unknown> | null;
  tab?: 'inbox' | 'chat';
  checkChatPresence?: boolean;
}): Promise<{
  created: boolean;
  messageId: number;
  deliveryChannel: 'in_app_badge' | 'web_push' | 'inbox_pending';
}> {
  const recipientActorType = params.recipientActorType ?? 'builder_admin';
  const recipientActorId = params.recipientActorId ?? params.builderId;
  const targetTab = params.tab ?? 'inbox';

  // Step 1: Store ONCE inside THAT user's assistant inbox (single source of truth)
  const { doc, created } = await upsertAssistantInboxMessage({
    builderId: params.builderId,
    recipientActorType,
    recipientActorId,
    projectId: params.projectId,
    projectName: params.projectName,
    kind: params.kind,
    title: params.title,
    body: params.body,
    basisSummary: params.basisSummary,
    dueDateJalali: params.dueDateJalali,
    dedupeKey: params.dedupeKey,
    activityKey: params.activityKey,
    approvalStatus: params.approvalStatus,
    approvalPayload: params.approvalPayload,
  });

  if (!created) {
    return {
      created: false,
      messageId: doc.id,
      deliveryChannel: doc.deliveryChannel,
    };
  }

  // Step 2: Check REAL presence RIGHT before sending Web Push strictly to THAT user.
  // For chat messages, only suppress push if the user is actively viewing the chat.
  const hasVisibleActiveSession = params.checkChatPresence
    ? await isActorCurrentlyOnChat({
        builderId: params.builderId,
        actorType: recipientActorType,
        actorId: recipientActorId,
      })
    : await isActorCurrentlyVisible({
        builderId: params.builderId,
        actorType: recipientActorType,
        actorId: recipientActorId,
      });

  const pushConfigured = isWebPushConfigured();
  let pushAttempted = false;
  let pushSentCount = 0;

  if (!hasVisibleActiveSession && pushConfigured) {
    pushAttempted = true;
    const projectParam = params.projectId ? String(params.projectId) : 'general';
    const targetUrl = `/dashboard?assistant=1&tab=${targetTab}&messageId=${doc.id}&projectId=${projectParam}`;
    const res = await sendPushPayloadToActor({
      builderId: params.builderId,
      actorType: recipientActorType,
      actorId: recipientActorId,
      payload: {
        title: `دستیار فرایند ساخت — ${params.projectName || 'پیام جدید'}`,
        body: params.title,
        url: targetUrl,
        tag: `exec-assistant-${recipientActorType}-${recipientActorId}-${doc.id}`,
        reportId: 0,
        senderName: 'دستیار فرایند ساخت',
      },
    });
    pushSentCount = res.sent;
  }

  const deliveryChannel = decideNotificationDeliveryChannel({
    hasVisibleActiveSession,
    pushConfigured,
    pushSentCount,
  });

  await updateInboxDeliveryStatus({
    messageId: doc.id,
    deliveryChannel,
    pushAttempted,
    pushSentCount,
  });

  return { created: true, messageId: doc.id, deliveryChannel };
}

export async function processReportForBuildAssistant(params: {
  builderId: number;
  reportId: number;
  source: 'created' | 'ai_summary';
}): Promise<{
  outcome: string;
  updatedProgress: boolean;
  notifiedAuthor: boolean;
}> {
  await connectToDatabase();
  const report = await DailyReportModel.findOne({
    id: params.reportId,
    builderId: params.builderId,
  }).lean();
  if (!report) {
    return { outcome: 'not_found', updatedProgress: false, notifiedAuthor: false };
  }

  const authorActorType: 'builder_admin' | 'team_user' =
    report.authorActorType === 'team_user' ? 'team_user' : 'builder_admin';
  const authorActorId = Number(report.authorActorId) || params.builderId;

  const workspaceProjects = await ProjectModel.find({
    userId: params.builderId,
  })
    .select({ id: 1, name: 1 })
    .lean();

  const selectedProjectId = report.projectId ?? null;
  const selectedProject = selectedProjectId
    ? workspaceProjects.find((p) => p.id === selectedProjectId) ?? null
    : null;

  const wf = selectedProjectId
    ? await getProjectWorkflow(params.builderId, selectedProjectId)
    : null;

  // Prefer AI summary when available; fall back to notes + transcript
  const reportText = [report.summary, report.notes, report.transcript]
    .filter(Boolean)
    .join('\n')
    .trim();

  const analysis = analyzeReportForBuildProgress({
    reportTitle: report.title,
    reportText,
    reportDateJalali: report.reportDateJalali,
    selectedProjectId,
    selectedProjectName: selectedProject?.name ?? '',
    workspaceProjects,
    activities: wf?.activities ?? [],
  });

  const today = getTodayJalali();
  const targetProjectIdForChat = selectedProjectId ?? null;
  const projectLabel = selectedProject?.name || 'پروژه نامشخص';
  const dedupeKey = `report_progress_chat:${report.id}`;

  // Clean update path
  if (
    analysis.outcome === 'update_progress' &&
    wf &&
    selectedProjectId &&
    analysis.matchedActivityKey &&
    analysis.nextStatus
  ) {
    let statusChanged = false;
    const nextActivities = wf.activities.map((act) => {
      if (act.key !== analysis.matchedActivityKey || act.reverted) return act;
      if (act.status === analysis.nextStatus) return act;
      statusChanged = true;
      return {
        ...act,
        status: analysis.nextStatus!,
        actualStartDateJalali:
          act.actualStartDateJalali ||
          (analysis.nextStatus === 'in_progress' ||
          analysis.nextStatus === 'completed'
            ? report.reportDateJalali || today
            : ''),
        actualEndDateJalali:
          analysis.nextStatus === 'completed'
            ? act.actualEndDateJalali || report.reportDateJalali || today
            : act.actualEndDateJalali,
        sourceReportId: report.id,
      };
    });

    const auditEntries: WorkflowAuditEntry[] = statusChanged
      ? [
          {
            id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            action: 'report_progress_updated',
            actorName: 'دستیار فرایند ساخت',
            reason:
              analysis.reason ||
              `به‌روزرسانی مرحله «${analysis.matchedActivityTitle}» به «${getStatusLabelFa(
                analysis.nextStatus
              )}» از روی گزارش #${report.id}`,
            activityKey: analysis.matchedActivityKey,
            sourceReportId: report.id,
            previousValue: { status: analysis.previousStatus },
            newValue: { status: analysis.nextStatus },
            createdAt: new Date().toISOString(),
            revertedAt: '',
            revertedByName: '',
          },
        ]
      : [];

    if (statusChanged) {
      await updateProjectWorkflow({
        builderId: params.builderId,
        projectId: selectedProjectId,
        activities: nextActivities,
        auditEntries,
        lastReviewedDateJalali: today,
        lastReviewedReportId: report.id,
        lastReviewSummary: analysis.confirmationMessage || '',
      });
    }

    const inboxRes = await deliverAssistantInboxItem({
      builderId: params.builderId,
      recipientActorType: authorActorType,
      recipientActorId: authorActorId,
      projectId: targetProjectIdForChat,
      projectName: projectLabel,
      kind: 'chat_reply',
      title: statusChanged
        ? `پیشرفت «${analysis.matchedActivityTitle}» روی نقشه به‌روز شد`
        : `گزارش «${report.title}» با نقشه تطبیق داده شد`,
      body: analysis.confirmationMessage || '',
      basisSummary: `گزارش شماره ${report.id} (${params.source === 'ai_summary' ? 'خلاصه هوشمند' : 'متن گزارش'})`,
      dueDateJalali: report.reportDateJalali || today,
      dedupeKey,
      activityKey: analysis.matchedActivityKey,
      tab: 'chat',
      checkChatPresence: true,
    });

    if (inboxRes.created && analysis.confirmationMessage) {
      await appendChatMessage({
        builderId: params.builderId,
        actorType: authorActorType,
        actorId: authorActorId,
        projectId: targetProjectIdForChat,
        role: 'assistant',
        content: analysis.confirmationMessage,
        toolsUsed: statusChanged
          ? [
              {
                name: 'reportProgressSync',
                label: 'به‌روزرسانی پیشرفت از گزارش',
                mode: 'write',
              },
            ]
          : [],
      });
    }

    return {
      outcome: analysis.outcome,
      updatedProgress: statusChanged,
      notifiedAuthor: inboxRes.created,
    };
  }

  // Clarification / missing info / inconsistency path: ask THAT exact report author inside their chat
  const questionText = analysis.questionMessage || '';
  if (!questionText) {
    return {
      outcome: analysis.outcome,
      updatedProgress: false,
      notifiedAuthor: false,
    };
  }

  const inboxTitle =
    analysis.outcome === 'missing_project'
      ? `نیاز به مشخص کردن پروژه گزارش «${report.title}»`
      : analysis.outcome === 'inconsistency'
        ? `تعارض اطلاعاتی در گزارش «${report.title}»`
        : analysis.outcome === 'missing_workflow'
          ? `نقشه ساخت پروژه «${projectLabel}» آماده نیست`
          : `نیاز به تکمیل اطلاعات گزارش «${report.title}»`;

  const inboxRes = await deliverAssistantInboxItem({
    builderId: params.builderId,
    recipientActorType: authorActorType,
    recipientActorId: authorActorId,
    projectId: targetProjectIdForChat,
    projectName: projectLabel,
    kind: 'question',
    title: inboxTitle,
    body: questionText,
    basisSummary: analysis.reason || `بررسی گزارش شماره ${report.id}`,
    dueDateJalali: report.reportDateJalali || today,
    dedupeKey,
    activityKey: analysis.matchedActivityKey ?? '',
    tab: 'chat',
    checkChatPresence: true,
  });

  if (inboxRes.created) {
    await appendChatMessage({
      builderId: params.builderId,
      actorType: authorActorType,
      actorId: authorActorId,
      projectId: targetProjectIdForChat,
      role: 'assistant',
      content: questionText,
      toolsUsed: [
        {
          name: 'reportConsistencyCheck',
          label: 'بررسی تطبیق گزارش با نقشه ساخت',
          mode: 'read',
        },
      ],
    });
  }

  return {
    outcome: analysis.outcome,
    updatedProgress: false,
    notifiedAuthor: inboxRes.created,
  };
}

export async function runProjectDailyReview(params: {
  builderId: number;
  projectId: number;
  trigger: 'daily' | 'report_event' | 'manual';
  triggerReportId?: number | null;
}): Promise<{
  skipped: boolean;
  actionNeeded: boolean;
  messagesCreated: number;
  addedActivitiesCount: number;
  conflictsCount: number;
  supersededRemindersCount: number;
  learnedTemplateVersion: number | null;
  summary: string;
}> {
  await connectToDatabase();
  const project = await ProjectModel.findOne({
    id: params.projectId,
    userId: params.builderId,
  }).lean();
  if (!project) {
    return {
      skipped: true,
      actionNeeded: false,
      messagesCreated: 0,
      addedActivitiesCount: 0,
      conflictsCount: 0,
      supersededRemindersCount: 0,
      learnedTemplateVersion: null,
      summary: 'پروژه یافت نشد.',
    };
  }

  const wf = await getProjectWorkflow(params.builderId, params.projectId);
  if (!wf) {
    return {
      skipped: true,
      actionNeeded: false,
      messagesCreated: 0,
      addedActivitiesCount: 0,
      conflictsCount: 0,
      supersededRemindersCount: 0,
      learnedTemplateVersion: null,
      summary: 'روند اولیه این پروژه هنوز ساخته نشده است.',
    };
  }

  const today = getTodayJalali();
  const latestReport = await DailyReportModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    ...(params.triggerReportId ? { id: params.triggerReportId } : {}),
  })
    .sort({ reportDateJalali: -1, id: -1 })
    .lean();

  const evalResult = evaluateDailyProjectReview({
    projectId: project.id,
    projectName: project.name,
    todayJalali: today,
    activities: wf.activities,
    context: wf.context,
    latestReport: latestReport
      ? {
          id: latestReport.id,
          reportDateJalali: latestReport.reportDateJalali,
          title: latestReport.title,
          text: [
            latestReport.title,
            latestReport.notes,
            latestReport.summary,
            latestReport.transcript,
          ]
            .filter(Boolean)
            .join('\n'),
        }
      : null,
    workWeekdays: wf.workWeekdays,
    holidayDatesJalali: wf.holidayDatesJalali,
  });

  const auditEntries: WorkflowAuditEntry[] = [];
  for (const act of evalResult.addedActivities) {
    auditEntries.push({
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'activity_added',
      actorName: 'دستیار مدیر اجرایی',
      reason: act.addedReason,
      activityKey: act.key,
      sourceReportId: act.sourceReportId,
      previousValue: null,
      newValue: {
        key: act.key,
        title: act.title,
        dependencies: act.dependencies,
      },
      createdAt: new Date().toISOString(),
      revertedAt: '',
      revertedByName: '',
    });
  }

  if (evalResult.supersededReminders.length > 0) {
    auditEntries.push({
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'schedule_recalculated',
      actorName: 'دستیار مدیر اجرایی',
      reason: `بازمحاسبه ${evalResult.supersededReminders.length} یادآوری پس از تغییر پیش‌بینی پایان`,
      activityKey: evalResult.supersededReminders[0]?.activityKey ?? '',
      sourceReportId: latestReport?.id ?? null,
      previousValue: evalResult.supersededReminders.map((s) => ({
        activityKey: s.activityKey,
        oldDateJalali: s.oldDateJalali,
      })),
      newValue: evalResult.supersededReminders.map((s) => ({
        activityKey: s.activityKey,
        newDateJalali: s.newDateJalali,
      })),
      createdAt: new Date().toISOString(),
      revertedAt: '',
      revertedByName: '',
    });
  }

  let learnedTemplateVersion: number | null = null;
  if (evalResult.suggestedLessonActivities.length > 0) {
    const learned = await saveLearnedTemplateVersion({
      builderId: params.builderId,
      parentTemplateId: wf.sourceTemplateId,
      sourceProjectName: project.name,
      baseActivities: evalResult.updatedActivities,
      lessonNote:
        'در صورت محدودیت ورود ماشین‌آلات، هماهنگی دسترسی پیش از گودبرداری به‌عنوان شرط پیشنهادی بررسی شود.',
      createdByName: 'دستیار مدیر اجرایی',
    });
    learnedTemplateVersion = learned.version;
    auditEntries.push({
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'template_learned',
      actorName: 'دستیار مدیر اجرایی',
      reason: `ذخیره خودکار نسخه آموخته‌شده ${learned.version} (بدون اطلاعات اختصاصی پروژه)`,
      activityKey: evalResult.addedActivities[0]?.key ?? '',
      sourceReportId: latestReport?.id ?? null,
      previousValue: null,
      newValue: { templateId: learned.id, version: learned.version },
      createdAt: new Date().toISOString(),
      revertedAt: '',
      revertedByName: '',
    });

    evalResult.findings.push({
      kind: 'lesson_learned',
      title: `الگوی آموخته‌شده نسخه ${learned.version} ذخیره شد`,
      body: 'تجربه قابل انتقال (شرط پیشنهادی «هماهنگی دسترسی ماشین‌آلات» بدون نام افراد، قیمت‌ها یا تاریخ رزرو) برای پروژه‌های بعدی ذخیره شد و برنامه پروژه‌های جاری تغییر نکرد.',
      basisSummary: `الگوی آموخته‌شده نسخه ${learned.version}`,
      dueDateJalali: today,
      dedupeKey: `lesson:${project.id}:v${learned.version}`,
    });
  }

  let messagesCreated = 0;
  for (const finding of evalResult.findings) {
    const res = await deliverAssistantInboxItem({
      builderId: params.builderId,
      projectId: project.id,
      projectName: project.name,
      kind: finding.kind,
      title: finding.title,
      body: finding.body,
      basisSummary: finding.basisSummary,
      dueDateJalali: finding.dueDateJalali,
      dedupeKey: finding.dedupeKey,
      activityKey: finding.activityKey,
      approvalStatus: finding.kind === 'approval_request' ? 'pending' : 'none',
    });
    if (res.created) messagesCreated += 1;
  }

  const summary = evalResult.actionNeeded
    ? `${evalResult.findings.length} مورد بررسی شد (${evalResult.addedActivities.length} فعالیت جدید، ${evalResult.supersededReminders.length} بازمحاسبه یادآوری، ${evalResult.conflicts.length} تعارض رزرو).`
    : 'تغییری یا اقدام تازه‌ای لازم نیست؛ پیامی ارسال نشد.';

  await updateProjectWorkflow({
    builderId: params.builderId,
    projectId: project.id,
    activities: evalResult.updatedActivities,
    auditEntries,
    lastReviewedDateJalali: today,
    lastReviewedReportId: latestReport?.id ?? wf.lastReviewedReportId,
    lastReviewSummary: summary,
  });

  return {
    skipped: false,
    actionNeeded: evalResult.actionNeeded,
    messagesCreated,
    addedActivitiesCount: evalResult.addedActivities.length,
    conflictsCount: evalResult.conflicts.length,
    supersededRemindersCount: evalResult.supersededReminders.length,
    learnedTemplateVersion,
    summary,
  };
}

export async function runDailyReviewForAllActiveProjects(params: {
  builderId: number;
  trigger: 'daily' | 'manual';
}) {
  await connectToDatabase();
  const projects = await ProjectModel.find({
    userId: params.builderId,
    status: 'در حال ساخت',
  })
    .select({ id: 1, name: 1 })
    .lean();

  const results = [];
  for (const p of projects) {
    const res = await runProjectDailyReview({
      builderId: params.builderId,
      projectId: p.id,
      trigger: params.trigger,
    });
    results.push({ projectId: p.id, projectName: p.name, ...res });
  }
  return results;
}

export async function ensureDailyReviewOncePerDay(builderId: number): Promise<void> {
  const today = getTodayJalali();
  if (lastAutoReviewDayByBuilder.get(builderId) === today) return;
  if (activeReviewLocks.has(builderId)) return;

  activeReviewLocks.add(builderId);
  try {
    await runDailyReviewForAllActiveProjects({ builderId, trigger: 'daily' });
    const { ensurePeriodicWarehouseSyncOncePerDay } = await import(
      './warehousingAiEngine'
    );
    await ensurePeriodicWarehouseSyncOncePerDay(builderId);
    lastAutoReviewDayByBuilder.set(builderId, today);
  } catch {
    // Non-blocking background daily check
  } finally {
    activeReviewLocks.delete(builderId);
  }
}
