import { NextRequest, NextResponse } from 'next/server';
import {
  appendChatMessage,
  autoCloseRelatedInboxMessages,
  getProjectWorkflow,
  listInboxMessagesForActor,
  resolveInboxMessage,
  updateProjectWorkflow,
} from '../../../../../db/executiveAssistantRepo';
import { connectToDatabase } from '../../../../../lib/mongodb';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';
import { DailyReportModel } from '../../../../../models/DailyReport';
import { ProjectModel } from '../../../../../models/Project';
import type { WorkflowAuditEntry } from '../../../../../models/ProjectWorkflow';
import { getTodayJalali } from '../../../../../utils/jalali';
import {
  analyzeReportForBuildProgress,
  findMentionedProjects,
  getStatusLabelFa,
} from '../../../../../utils/reportProgressAssistant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['build_process', 'warehousing', 'detailed', 'expenses', 'reports'],
  });
  if (response || !auth) return response!;

  try {
    if (auth.actorType === 'superadmin') {
      return NextResponse.json(
        { error: 'دستیار مدیر اجرایی فقط در حساب مجموعه فعال است.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const messageId = parsePositiveIntId(String(body?.messageId ?? ''));
    const action =
      body?.action === 'reply' || body?.action === 'cancel'
        ? body.action
        : null;
    const answer =
      typeof body?.answer === 'string' ? body.answer.trim().slice(0, 2000) : '';

    if (!messageId || !action) {
      return NextResponse.json(
        { error: 'شناسه پیام و نوع عملیات الزامی هستند.' },
        { status: 400 }
      );
    }

    if (action === 'reply' && !answer) {
      return NextResponse.json(
        { error: 'لطفاً متن پاسخ خود را وارد کنید.' },
        { status: 400 }
      );
    }

    const recipientActorType =
      auth.actorType === 'team_user' ? 'team_user' : 'builder_admin';
    const recipientActorId =
      auth.actorType === 'team_user' ? auth.actorId : auth.dbUserId;
    const actorName = auth.displayName || auth.username || 'کاربر';

    if (action === 'cancel') {
      const updatedMsg = await resolveInboxMessage({
        builderId: auth.dbUserId,
        recipientActorType,
        recipientActorId,
        messageId,
        resolutionStatus: 'dismissed',
        resolutionNote: answer || 'لغو / رد توسط کاربر',
        resolvedByName: actorName,
        resolvedBySource: 'inline_cancel',
      });

      if (!updatedMsg) {
        return NextResponse.json(
          { error: 'پیام قابل بستن یافت نشد.' },
          { status: 404 }
        );
      }

      const inbox = await listInboxMessagesForActor({
        builderId: auth.dbUserId,
        recipientActorType,
        recipientActorId,
        limit: 60,
      });

      return NextResponse.json({
        ok: true,
        message: updatedMsg,
        unreadCount: inbox.unreadCount,
        progressUpdated: false,
        closedInboxCount: 0,
      });
    }

    // action === 'reply'
    const updatedMsg = await resolveInboxMessage({
      builderId: auth.dbUserId,
      recipientActorType,
      recipientActorId,
      messageId,
      resolutionStatus: 'answered',
      resolutionNote: answer,
      resolvedByName: actorName,
      resolvedBySource: 'inline_reply',
    });

    if (!updatedMsg) {
      return NextResponse.json(
        { error: 'پیام مورد نظر برای پاسخ یافت نشد.' },
        { status: 404 }
      );
    }

    const threadProjectId: number | null = updatedMsg.projectId ?? null;
    await appendChatMessage({
      builderId: auth.dbUserId,
      actorType: auth.actorType,
      actorId: auth.actorId,
      projectId: threadProjectId,
      role: 'user',
      content: `پاسخ به «${updatedMsg.title}»: ${answer}`,
    });

    const canEditWorkflow =
      auth.actorType === 'builder_admin' ||
      auth.allowedSections.includes('build_process');
    let progressUpdated = false;
    let resolvedProjectId: number | null = threadProjectId;
    let assistantNote = '';
    let matchedActivityKey: string | null = updatedMsg.activityKey || null;
    let linkedReportId: number | null = null;

    if (canEditWorkflow) {
      await connectToDatabase();
      const workspaceProjects = await ProjectModel.find({
        userId: auth.dbUserId,
      })
        .select({ id: 1, name: 1 })
        .lean();

      const projectFromMsg = updatedMsg.projectId
        ? workspaceProjects.find((p) => p.id === updatedMsg.projectId) ?? null
        : null;
      const targetProject =
        projectFromMsg ?? findMentionedProjects(answer, workspaceProjects)[0] ?? null;

      if (targetProject) {
        resolvedProjectId = targetProject.id;
        const wf = await getProjectWorkflow(auth.dbUserId, targetProject.id);

        if (!updatedMsg.projectId) {
          const matchFromDedupe = /^report_missing_project:(\d+)/.exec(
            updatedMsg.dedupeKey || ''
          );
          if (matchFromDedupe) {
            linkedReportId = Number(matchFromDedupe[1]) || null;
          } else {
            const latestUnlinked = await DailyReportModel.findOne({
              builderId: auth.dbUserId,
              authorActorType: auth.actorType,
              authorActorId: auth.actorId,
              projectId: null,
            })
              .sort({ id: -1 })
              .lean();
            if (latestUnlinked) linkedReportId = latestUnlinked.id;
          }
          if (linkedReportId) {
            await DailyReportModel.updateOne(
              { id: linkedReportId, builderId: auth.dbUserId },
              { $set: { projectId: targetProject.id } }
            );
            progressUpdated = true;
          }
        }

        if (wf && wf.activities.length > 0) {
          const combinedText = updatedMsg.activityKey
            ? `${wf.activities.find((a) => a.key === updatedMsg.activityKey)?.title ?? ''} ${answer}`
            : answer;
          const analysis = analyzeReportForBuildProgress({
            reportTitle: '',
            reportText: combinedText,
            selectedProjectId: targetProject.id,
            selectedProjectName: targetProject.name,
            workspaceProjects,
            activities: wf.activities,
          });

          if (
            analysis.outcome === 'update_progress' &&
            analysis.matchedActivityKey &&
            analysis.nextStatus
          ) {
            matchedActivityKey = analysis.matchedActivityKey;
            const today = getTodayJalali();
            let changed = false;
            const nextActivities = wf.activities.map((act) => {
              if (act.key !== analysis.matchedActivityKey || act.reverted) {
                return act;
              }
              if (act.status === analysis.nextStatus) return act;
              changed = true;
              return {
                ...act,
                status: analysis.nextStatus!,
                actualStartDateJalali:
                  act.actualStartDateJalali ||
                  (analysis.nextStatus === 'in_progress' ||
                  analysis.nextStatus === 'completed'
                    ? today
                    : ''),
                actualEndDateJalali:
                  analysis.nextStatus === 'completed'
                    ? act.actualEndDateJalali || today
                    : act.actualEndDateJalali,
                sourceReportId: linkedReportId ?? act.sourceReportId,
              };
            });

            if (changed) {
              const auditEntry: WorkflowAuditEntry = {
                id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                action: 'report_progress_updated',
                actorName,
                reason: `به‌روزرسانی از پاسخ داخل صندوق پیام: «${analysis.matchedActivityTitle}» ← «${getStatusLabelFa(
                  analysis.nextStatus
                )}»`,
                activityKey: analysis.matchedActivityKey,
                sourceReportId: linkedReportId,
                previousValue: { status: analysis.previousStatus },
                newValue: { status: analysis.nextStatus },
                createdAt: new Date().toISOString(),
                revertedAt: '',
                revertedByName: '',
              };
              await updateProjectWorkflow({
                builderId: auth.dbUserId,
                projectId: targetProject.id,
                activities: nextActivities,
                auditEntries: [auditEntry],
                lastReviewedDateJalali: today,
                lastReviewSummary: `پیشرفت «${analysis.matchedActivityTitle}» از پاسخ صندوق پیام ثبت شد.`,
              });
              progressUpdated = true;
              assistantNote = `پاسخ شما ثبت شد و وضعیت مرحله «${analysis.matchedActivityTitle}» در پروژه «${targetProject.name}» به «${getStatusLabelFa(
                analysis.nextStatus
              )}» به‌روزرسانی گردید.`;
            }
          }
        }

        if (!assistantNote && linkedReportId) {
          assistantNote = `پاسخ شما ثبت شد و گزارش شماره ${linkedReportId} به پروژه «${targetProject.name}» متصل گردید.`;
        }
      }
    }

    if (assistantNote) {
      await appendChatMessage({
        builderId: auth.dbUserId,
        actorType: auth.actorType,
        actorId: auth.actorId,
        projectId: threadProjectId,
        role: 'assistant',
        content: assistantNote,
        toolsUsed: [
          {
            name: 'inboxInlineReplySync',
            label: 'ثبت پاسخ و همگام‌سازی نقشه',
            mode: 'write',
          },
        ],
      });
    }

    // Close any other open duplicate/related questions resolved by this reply
    const autoClosed = await autoCloseRelatedInboxMessages({
      builderId: auth.dbUserId,
      source: 'chat_message',
      projectId: resolvedProjectId,
      activityKey: matchedActivityKey,
      linkedReportId,
      messageText: answer,
      includeUnlinkedQuestions: Boolean(linkedReportId && resolvedProjectId),
      excludeMessageId: messageId,
      reasonNote: `بسته‌شده با پاسخ داخل صندوق پیام: ${answer.slice(0, 120)}`,
      resolvedByName: actorName,
      resolvedBySource: 'chat_message',
    }).catch(() => ({ closedCount: 0, closedIds: [] as number[] }));

    const inbox = await listInboxMessagesForActor({
      builderId: auth.dbUserId,
      recipientActorType,
      recipientActorId,
      limit: 60,
    });

    return NextResponse.json({
      ok: true,
      message: updatedMsg,
      unreadCount: inbox.unreadCount,
      progressUpdated,
      resolvedProjectId,
      assistantNote,
      closedInboxCount: autoClosed.closedCount,
    });
  } catch (error) {
    return handleRouteError(error, 'ثبت پاسخ پیام انجام نشد.');
  }
}
