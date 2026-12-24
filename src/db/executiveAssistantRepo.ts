import { connectToDatabase } from '../lib/mongodb';
import { getNextSequence } from '../models/Counter';
import { AssistantChatMessageModel } from '../models/AssistantChatMessage';
import {
  AssistantInboxMessageModel,
  type AssistantInboxKind,
  type AssistantInboxMessageDoc,
  type AssistantInboxResolutionSource,
  type AssistantInboxResolutionStatus,
} from '../models/AssistantInboxMessage';
import {
  findAutoClosableInboxMessageIds,
  type AutoCloseEvent,
} from '../utils/assistantInboxResolution';
import {
  ProjectWorkflowModel,
  type ProjectWorkflowDoc,
  type WorkflowAuditEntry,
} from '../models/ProjectWorkflow';
import { UserPresenceModel } from '../models/UserPresence';
import {
  WorkflowTemplateModel,
  type WorkflowTemplateDoc,
} from '../models/WorkflowTemplate';
import {
  DEFAULT_WORK_WEEKDAYS,
  buildBaseFullConstructionTemplate,
  buildBaseInitiationTemplate,
  computeWorkflowSchedule,
  instantiateActivitiesFromTemplate,
  sanitizeActivityForTemplate,
  type ProjectWorkflowContext,
  type TemplateActivityDefinition,
  type WorkflowActivity,
} from '../utils/executiveAssistant';
import { ProjectModel } from '../models/Project';

const PRESENCE_TTL_MS = 45_000;

export async function ensureBaseWorkflowTemplate(
  preferredKey: string = 'base_full_residential_0_to_100'
): Promise<WorkflowTemplateDoc> {
  await connectToDatabase();
  const defs = [buildBaseFullConstructionTemplate(), buildBaseInitiationTemplate()];
  const seeded: WorkflowTemplateDoc[] = [];

  for (const def of defs) {
    const existing = await WorkflowTemplateModel.findOne({
      builderId: null,
      scope: 'base',
      key: def.key,
    })
      .sort({ version: -1 })
      .lean();
    if (existing) {
      seeded.push(existing);
      continue;
    }
    const id = await getNextSequence('workflow_template');
    const created = await WorkflowTemplateModel.create({
      id,
      builderId: null,
      scope: 'base',
      key: def.key,
      version: 1,
      parentTemplateId: null,
      title: def.title,
      description: def.description,
      phaseScope: def.phaseScope,
      activities: def.activities,
      sanitizedLessons: [],
      createdByName: 'سیستم (الگوی پایه)',
    });
    seeded.push(created.toObject());
  }

  return (
    seeded.find((t) => t.key === preferredKey) ??
    seeded[0]
  );
}

export async function listTemplatesForBuilder(builderId: number): Promise<{
  baseTemplates: WorkflowTemplateDoc[];
  learnedTemplates: WorkflowTemplateDoc[];
}> {
  await connectToDatabase();
  await ensureBaseWorkflowTemplate();
  const [baseTemplates, learnedTemplates] = await Promise.all([
    WorkflowTemplateModel.find({
      scope: 'base',
      $or: [{ builderId: null }, { builderId }],
    })
      .sort({ key: 1, version: -1 })
      .lean(),
    WorkflowTemplateModel.find({
      scope: 'learned',
      builderId,
    })
      .sort({ version: -1, id: -1 })
      .lean(),
  ]);
  return { baseTemplates, learnedTemplates };
}

export async function saveLearnedTemplateVersion(params: {
  builderId: number;
  parentTemplateId: number | null;
  sourceProjectName: string;
  baseActivities: WorkflowActivity[];
  lessonNote: string;
  createdByName: string;
}): Promise<WorkflowTemplateDoc> {
  await connectToDatabase();
  const baseTemplate = await ensureBaseWorkflowTemplate();

  const latestLearned = await WorkflowTemplateModel.findOne({
    builderId: params.builderId,
    scope: 'learned',
    key: 'learned_initiation_to_excavation',
  })
    .sort({ version: -1 })
    .lean();

  const nextVersion = (latestLearned?.version ?? 0) + 1;
  const sanitizedActivities: TemplateActivityDefinition[] = params.baseActivities
    .filter((a) => !a.reverted)
    .map((a) => sanitizeActivityForTemplate(a));

  // Strip any embedded Jalali dates from the lesson note too
  const cleanLesson = params.lessonNote
    .replace(/[1۱][3۳4۴][0-9۰-۹]{2}\/[0-9۰-۹]{2}\/[0-9۰-۹]{2}/g, '[تاریخ]')
    .trim()
    .slice(0, 300);

  const prevLessons = latestLearned?.sanitizedLessons ?? [];
  const nextLessons =
    cleanLesson && !prevLessons.includes(cleanLesson)
      ? [...prevLessons, cleanLesson]
      : [...prevLessons];

  const id = await getNextSequence('workflow_template');
  const created = await WorkflowTemplateModel.create({
    id,
    builderId: params.builderId,
    scope: 'learned',
    key: 'learned_initiation_to_excavation',
    version: nextVersion,
    parentTemplateId: params.parentTemplateId ?? latestLearned?.id ?? baseTemplate.id,
    title: `الگوی آموخته‌شده نسخه ${nextVersion}: آغاز تا هماهنگی گودبرداری`,
    description:
      'نسخه قابل‌استفاده مجدد بر اساس تجربیات بدون اطلاعات اختصاصی پروژه قبلی (نام افراد، قیمت‌ها و تاریخ رزرو حذف شده‌اند).',
    phaseScope: 'initiation_to_excavation',
    activities: sanitizedActivities,
    sanitizedLessons: nextLessons,
    createdByName: params.createdByName || 'دستیار مدیر اجرایی',
  });
  return created.toObject();
}

export async function getProjectWorkflow(
  builderId: number,
  projectId: number
): Promise<ProjectWorkflowDoc | null> {
  await connectToDatabase();
  return ProjectWorkflowModel.findOne({ builderId, projectId }).lean();
}

export async function initializeProjectWorkflow(params: {
  builderId: number;
  projectId: number;
  actorName: string;
  templateId?: number | null;
  templateKey?: string | null;
  context: Partial<ProjectWorkflowContext>;
  includeSuggestedConditions?: string[];
  workWeekdays?: number[];
  holidayDatesJalali?: string[];
}): Promise<ProjectWorkflowDoc> {
  await connectToDatabase();
  const project = await ProjectModel.findOne({
    id: params.projectId,
    userId: params.builderId,
  })
    .select({ id: 1, name: 1, startDateJalali: 1 })
    .lean();
  if (!project) {
    throw new Error('پروژه انتخاب‌شده یافت نشد یا متعلق به این مجموعه نیست.');
  }

  const isPlainEmpty = !params.templateId && params.templateKey === 'plain_empty';
  let template: WorkflowTemplateDoc | null = null;
  if (!isPlainEmpty) {
    if (params.templateId) {
      template = await WorkflowTemplateModel.findOne({
        id: params.templateId,
        $or: [{ builderId: null }, { builderId: params.builderId }],
      }).lean();
    }
    if (!template) {
      const safeKey =
        params.templateKey &&
        params.templateKey !== 'base_initiation_to_excavation'
          ? params.templateKey
          : 'base_full_residential_0_to_100';
      template = await ensureBaseWorkflowTemplate(safeKey);
    }
  }

  const fullContext: ProjectWorkflowContext = {
    demolitionRequired:
      params.context.demolitionRequired === undefined
        ? null
        : params.context.demolitionRequired,
    plannedStartDateJalali:
      (params.context.plannedStartDateJalali || project.startDateJalali || '').trim(),
    durationEstimateReliable:
      params.context.durationEstimateReliable === undefined
        ? null
        : params.context.durationEstimateReliable,
    accessConstraintNotes: (params.context.accessConstraintNotes || '').trim(),
    excavationContractorReservedDateJalali: (
      params.context.excavationContractorReservedDateJalali || ''
    ).trim(),
    excavationContractorName: (params.context.excavationContractorName || '').trim(),
  };

  const workWeekdays =
    params.workWeekdays && params.workWeekdays.length > 0
      ? params.workWeekdays
      : [...DEFAULT_WORK_WEEKDAYS];
  const holidays = params.holidayDatesJalali ?? [];

  const scheduledActivities: WorkflowActivity[] = isPlainEmpty || !template
    ? []
    : computeWorkflowSchedule({
        activities: instantiateActivitiesFromTemplate({
          templateActivities: template.activities,
          context: fullContext,
          origin: template.scope === 'learned' ? 'learned_template' : 'base_template',
          includeSuggestedConditions: params.includeSuggestedConditions,
        }),
        context: fullContext,
        workWeekdays,
        holidayDatesJalali: holidays,
      }).activities;

  const existing = await ProjectWorkflowModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
  }).lean();

  const auditEntry: WorkflowAuditEntry = {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action: 'workflow_initialized',
    actorName: params.actorName,
    reason: isPlainEmpty
      ? 'ایجاد نقشه خالی (شروع از صفر)'
      : `ساخت روند اولیه از ${template!.title} (نسخه ${template!.version})`,
    activityKey: '',
    sourceReportId: null,
    previousValue: null,
    newValue: {
      templateId: template?.id ?? null,
      templateVersion: template?.version ?? 1,
      plainEmpty: isPlainEmpty,
      activitiesCount: scheduledActivities.length,
    },
    createdAt: new Date().toISOString(),
    revertedAt: '',
    revertedByName: '',
  };

  if (existing) {
    const updated = await ProjectWorkflowModel.findOneAndUpdate(
      { builderId: params.builderId, projectId: params.projectId },
      {
        $set: {
          sourceTemplateId: template?.id ?? null,
          sourceTemplateVersion: template?.version ?? 1,
          sourceTemplateScope: template?.scope ?? 'base',
          workWeekdays,
          holidayDatesJalali: holidays,
          context: fullContext,
          activities: scheduledActivities,
        },
        $push: { auditLog: auditEntry },
      },
      { returnDocument: 'after' }
    ).lean();
    return updated!;
  }

  const id = await getNextSequence('project_workflow');
  const created = await ProjectWorkflowModel.create({
    id,
    builderId: params.builderId,
    projectId: params.projectId,
    sourceTemplateId: template?.id ?? null,
    sourceTemplateVersion: template?.version ?? 1,
    sourceTemplateScope: template?.scope ?? 'base',
    workWeekdays,
    holidayDatesJalali: holidays,
    context: fullContext,
    activities: scheduledActivities,
    auditLog: [auditEntry],
    lastReviewedDateJalali: '',
    lastReviewedReportId: null,
    lastReviewSummary: '',
  });
  return created.toObject();
}

export async function updateProjectWorkflow(params: {
  builderId: number;
  projectId: number;
  activities?: WorkflowActivity[];
  context?: ProjectWorkflowContext;
  workWeekdays?: number[];
  holidayDatesJalali?: string[];
  auditEntries?: WorkflowAuditEntry[];
  lastReviewedDateJalali?: string;
  lastReviewedReportId?: number | null;
  lastReviewSummary?: string;
}): Promise<ProjectWorkflowDoc | null> {
  await connectToDatabase();
  const $set: Record<string, unknown> = {};
  if (params.activities !== undefined) $set.activities = params.activities;
  if (params.context !== undefined) $set.context = params.context;
  if (params.workWeekdays !== undefined) $set.workWeekdays = params.workWeekdays;
  if (params.holidayDatesJalali !== undefined) {
    $set.holidayDatesJalali = params.holidayDatesJalali;
  }
  if (params.lastReviewedDateJalali !== undefined) {
    $set.lastReviewedDateJalali = params.lastReviewedDateJalali;
  }
  if (params.lastReviewedReportId !== undefined) {
    $set.lastReviewedReportId = params.lastReviewedReportId;
  }
  if (params.lastReviewSummary !== undefined) {
    $set.lastReviewSummary = params.lastReviewSummary;
  }

  const update: Record<string, unknown> = {};
  if (Object.keys($set).length > 0) update.$set = $set;
  if (params.auditEntries && params.auditEntries.length > 0) {
    update.$push = { auditLog: { $each: params.auditEntries } };
  }
  if (Object.keys(update).length === 0) {
    return getProjectWorkflow(params.builderId, params.projectId);
  }
  return ProjectWorkflowModel.findOneAndUpdate(
    { builderId: params.builderId, projectId: params.projectId },
    update,
    { returnDocument: 'after' }
  ).lean();
}

export async function upsertAssistantInboxMessage(params: {
  builderId: number;
  recipientActorType: 'builder_admin' | 'team_user';
  recipientActorId: number;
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
}): Promise<{ doc: AssistantInboxMessageDoc; created: boolean }> {
  await connectToDatabase();
  const existing = await AssistantInboxMessageModel.findOne({
    builderId: params.builderId,
    recipientActorType: params.recipientActorType,
    recipientActorId: params.recipientActorId,
    dedupeKey: params.dedupeKey,
  }).lean();
  if (existing) {
    return { doc: existing, created: false };
  }

  const id = await getNextSequence('assistant_inbox_message');
  try {
    const doc = await AssistantInboxMessageModel.create({
      id,
      builderId: params.builderId,
      recipientActorType: params.recipientActorType,
      recipientActorId: params.recipientActorId,
      projectId: params.projectId,
      projectName: params.projectName,
      kind: params.kind,
      title: params.title,
      body: params.body,
      basisSummary: params.basisSummary,
      dueDateJalali: params.dueDateJalali,
      dedupeKey: params.dedupeKey,
      activityKey: params.activityKey ?? '',
      approvalStatus: params.approvalStatus ?? 'none',
      approvalPayload: params.approvalPayload ?? null,
      resolutionStatus: 'open',
      resolutionNote: '',
      resolvedAt: null,
      resolvedByName: '',
      resolvedBySource: '',
      isRead: false,
      readAt: null,
      deliveryChannel: 'inbox_pending',
      pushAttemptedAt: null,
      pushSentCount: 0,
    });
    return { doc: doc.toObject(), created: true };
  } catch (err: unknown) {
    // Handle concurrent unique index collision gracefully
    const dup = await AssistantInboxMessageModel.findOne({
      builderId: params.builderId,
      recipientActorType: params.recipientActorType,
      recipientActorId: params.recipientActorId,
      dedupeKey: params.dedupeKey,
    }).lean();
    if (dup) return { doc: dup, created: false };
    throw err;
  }
}

export async function updateInboxDeliveryStatus(params: {
  messageId: number;
  deliveryChannel: 'in_app_badge' | 'web_push' | 'inbox_pending';
  pushAttempted: boolean;
  pushSentCount: number;
}): Promise<void> {
  await connectToDatabase();
  await AssistantInboxMessageModel.updateOne(
    { id: params.messageId },
    {
      $set: {
        deliveryChannel: params.deliveryChannel,
        pushSentCount: params.pushSentCount,
        ...(params.pushAttempted ? { pushAttemptedAt: new Date() } : {}),
      },
    }
  );
}

export async function listInboxMessagesForActor(params: {
  builderId: number;
  recipientActorType: 'builder_admin' | 'team_user';
  recipientActorId: number;
  limit?: number;
}): Promise<{ messages: AssistantInboxMessageDoc[]; unreadCount: number }> {
  await connectToDatabase();
  const filter = {
    builderId: params.builderId,
    recipientActorType: params.recipientActorType,
    recipientActorId: params.recipientActorId,
  };
  const [messages, unreadCount] = await Promise.all([
    AssistantInboxMessageModel.find(filter)
      .sort({ id: -1 })
      .limit(Math.min(100, Math.max(1, params.limit ?? 50)))
      .lean(),
    AssistantInboxMessageModel.countDocuments({ ...filter, isRead: false }),
  ]);
  return { messages, unreadCount };
}

export async function markInboxMessageRead(params: {
  builderId: number;
  recipientActorType: 'builder_admin' | 'team_user';
  recipientActorId: number;
  messageId?: number | null;
  markAll?: boolean;
}): Promise<number> {
  await connectToDatabase();
  const filter: Record<string, unknown> = {
    builderId: params.builderId,
    recipientActorType: params.recipientActorType,
    recipientActorId: params.recipientActorId,
  };
  if (!params.markAll && params.messageId) {
    filter.id = params.messageId;
  }
  await AssistantInboxMessageModel.updateMany(filter, {
    $set: { isRead: true, readAt: new Date() },
  });
  return AssistantInboxMessageModel.countDocuments({
    builderId: params.builderId,
    recipientActorType: params.recipientActorType,
    recipientActorId: params.recipientActorId,
    isRead: false,
  });
}

export async function updateInboxApprovalStatus(params: {
  builderId: number;
  recipientActorType: 'builder_admin' | 'team_user';
  recipientActorId: number;
  messageId: number;
  approvalStatus: 'approved' | 'rejected';
}): Promise<AssistantInboxMessageDoc | null> {
  await connectToDatabase();
  return AssistantInboxMessageModel.findOneAndUpdate(
    {
      id: params.messageId,
      builderId: params.builderId,
      recipientActorType: params.recipientActorType,
      recipientActorId: params.recipientActorId,
    },
    {
      $set: {
        approvalStatus: params.approvalStatus,
        isRead: true,
        readAt: new Date(),
      },
    },
    { returnDocument: 'after' }
  ).lean();
}

export async function resolveInboxMessage(params: {
  builderId: number;
  recipientActorType: 'builder_admin' | 'team_user';
  recipientActorId: number;
  messageId: number;
  resolutionStatus: Exclude<AssistantInboxResolutionStatus, 'open'>;
  resolutionNote: string;
  resolvedByName: string;
  resolvedBySource: Exclude<AssistantInboxResolutionSource, ''>;
}): Promise<AssistantInboxMessageDoc | null> {
  await connectToDatabase();
  return AssistantInboxMessageModel.findOneAndUpdate(
    {
      id: params.messageId,
      builderId: params.builderId,
      recipientActorType: params.recipientActorType,
      recipientActorId: params.recipientActorId,
      kind: { $ne: 'approval_request' },
    },
    {
      $set: {
        resolutionStatus: params.resolutionStatus,
        resolutionNote: params.resolutionNote.slice(0, 1000),
        resolvedAt: new Date(),
        resolvedByName: params.resolvedByName.slice(0, 120),
        resolvedBySource: params.resolvedBySource,
        isRead: true,
        readAt: new Date(),
      },
    },
    { returnDocument: 'after' }
  ).lean();
}

export async function autoCloseRelatedInboxMessages(
  params: AutoCloseEvent & {
    builderId: number;
    reasonNote: string;
    resolvedByName: string;
    resolvedBySource: 'chat_message' | 'workflow_update' | 'approval';
  }
): Promise<{ closedCount: number; closedIds: number[] }> {
  await connectToDatabase();
  const projectClauses: Array<Record<string, unknown>> = [];
  if (params.projectId !== null) {
    projectClauses.push({ projectId: params.projectId });
  }
  if (params.includeUnlinkedQuestions) {
    projectClauses.push({ projectId: null });
  }
  if (projectClauses.length === 0) {
    return { closedCount: 0, closedIds: [] };
  }

  const openDocs = await AssistantInboxMessageModel.find({
    builderId: params.builderId,
    kind: { $in: ['question', 'conflict', 'reminder'] },
    $and: [
      { $or: projectClauses },
      {
        $or: [
          { resolutionStatus: 'open' },
          { resolutionStatus: { $exists: false } },
          { resolutionStatus: null },
        ],
      },
    ],
  })
    .select({
      id: 1,
      projectId: 1,
      kind: 1,
      title: 1,
      body: 1,
      basisSummary: 1,
      dedupeKey: 1,
      activityKey: 1,
      approvalStatus: 1,
      resolutionStatus: 1,
    })
    .lean();

  if (openDocs.length === 0) {
    return { closedCount: 0, closedIds: [] };
  }

  const closedIds = findAutoClosableInboxMessageIds(openDocs, {
    source: params.source,
    projectId: params.projectId,
    activityKey: params.activityKey,
    updatedFields: params.updatedFields,
    linkedReportId: params.linkedReportId,
    messageText: params.messageText,
    includeUnlinkedQuestions: params.includeUnlinkedQuestions,
    excludeMessageId: params.excludeMessageId,
  });

  if (closedIds.length === 0) {
    return { closedCount: 0, closedIds: [] };
  }

  const now = new Date();
  await AssistantInboxMessageModel.updateMany(
    {
      builderId: params.builderId,
      id: { $in: closedIds },
    },
    {
      $set: {
        resolutionStatus: 'auto_closed',
        resolutionNote: params.reasonNote.slice(0, 500),
        resolvedAt: now,
        resolvedByName: params.resolvedByName.slice(0, 120),
        resolvedBySource: params.resolvedBySource,
        isRead: true,
        readAt: now,
      },
    }
  );

  return { closedCount: closedIds.length, closedIds };
}

export async function listChatMessages(params: {
  builderId: number;
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  projectId: number | null;
}) {
  await connectToDatabase();
  return AssistantChatMessageModel.find({
    builderId: params.builderId,
    actorType: params.actorType,
    actorId: params.actorId,
    projectId: params.projectId,
  })
    .sort({ id: 1 })
    .limit(80)
    .lean();
}

export async function appendChatMessage(params: {
  builderId: number;
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  projectId: number | null;
  role: 'user' | 'assistant';
  content: string;
  toolsUsed?: Array<{ name: string; label: string; mode: 'read' | 'write' }>;
}) {
  await connectToDatabase();
  const id = await getNextSequence('assistant_chat_message');
  const created = await AssistantChatMessageModel.create({
    id,
    builderId: params.builderId,
    actorType: params.actorType,
    actorId: params.actorId,
    projectId: params.projectId,
    role: params.role,
    content: params.content,
    toolsUsed: params.toolsUsed ?? [],
  });
  return created.toObject();
}

export async function upsertUserPresenceHeartbeat(params: {
  builderId: number;
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  deviceTabId: string;
  isVisible: boolean;
  isChatOpen?: boolean;
  path?: string;
}): Promise<void> {
  await connectToDatabase();
  const cleanTabId = params.deviceTabId.trim().slice(0, 120);
  if (!cleanTabId) return;
  const visible = Boolean(params.isVisible);
  await UserPresenceModel.updateOne(
    { deviceTabId: cleanTabId },
    {
      $set: {
        builderId: params.builderId,
        actorType: params.actorType,
        actorId: params.actorId,
        isVisible: visible,
        isChatOpen: visible && Boolean(params.isChatOpen),
        path: (params.path || '/dashboard').slice(0, 160),
        lastHeartbeatAt: new Date(),
      },
    },
    { upsert: true }
  );
}

export async function isActorCurrentlyVisible(params: {
  builderId: number;
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
}): Promise<boolean> {
  await connectToDatabase();
  const cutoff = new Date(Date.now() - PRESENCE_TTL_MS);
  const count = await UserPresenceModel.countDocuments({
    builderId: params.builderId,
    actorType: params.actorType,
    actorId: params.actorId,
    isVisible: true,
    lastHeartbeatAt: { $gte: cutoff },
  });
  return count > 0;
}

export async function isActorCurrentlyOnChat(params: {
  builderId: number;
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
}): Promise<boolean> {
  await connectToDatabase();
  const cutoff = new Date(Date.now() - PRESENCE_TTL_MS);
  const count = await UserPresenceModel.countDocuments({
    builderId: params.builderId,
    actorType: params.actorType,
    actorId: params.actorId,
    isVisible: true,
    isChatOpen: true,
    lastHeartbeatAt: { $gte: cutoff },
  });
  return count > 0;
}
