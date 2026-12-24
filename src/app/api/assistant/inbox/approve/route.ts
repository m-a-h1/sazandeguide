import { NextRequest, NextResponse } from 'next/server';
import {
  autoCloseRelatedInboxMessages,
  getProjectWorkflow,
  listInboxMessagesForActor,
  updateInboxApprovalStatus,
  updateProjectWorkflow,
} from '../../../../../db/executiveAssistantRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['build_process'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const messageId = parsePositiveIntId(String(body?.messageId ?? ''));
    const decision = body?.decision === 'approved' || body?.decision === 'rejected'
      ? body.decision
      : null;
    const evidenceNote =
      typeof body?.evidenceNote === 'string'
        ? body.evidenceNote.trim().slice(0, 300)
        : '';

    if (!messageId || !decision) {
      return NextResponse.json(
        { error: 'شناسه پیام و تصمیم تأیید/رد الزامی هستند.' },
        { status: 400 }
      );
    }

    const recipientActorType =
      auth.actorType === 'team_user' ? 'team_user' : 'builder_admin';
    const recipientActorId =
      auth.actorType === 'team_user' ? auth.actorId : auth.dbUserId;

    const updatedMsg = await updateInboxApprovalStatus({
      builderId: auth.dbUserId,
      recipientActorType,
      recipientActorId,
      messageId,
      approvalStatus: decision,
    });

    if (!updatedMsg) {
      return NextResponse.json(
        { error: 'درخواست تأیید یافت نشد.' },
        { status: 404 }
      );
    }

    // Apply approval ONLY to the linked activity's sensitive gate when explicitly approved
    if (updatedMsg.projectId && updatedMsg.activityKey) {
      const wf = await getProjectWorkflow(auth.dbUserId, updatedMsg.projectId);
      if (wf) {
        const nextActs = wf.activities.map((a) => {
          if (a.key !== updatedMsg.activityKey) return a;
          if (decision === 'approved') {
            return {
              ...a,
              status: a.status === 'awaiting_approval' ? ('pending' as const) : a.status,
              sensitiveGate: {
                ...a.sensitiveGate,
                approved: true,
                approvedByName: auth.displayName || auth.username,
                approvedAt: new Date().toISOString(),
                evidenceNote: evidenceNote || 'تأیید‌شده از طریق صندوق پیام دستیار مدیر اجرایی',
              },
            };
          }
          return {
            ...a,
            status: 'blocked' as const,
            sensitiveGate: {
              ...a.sensitiveGate,
              approved: false,
              evidenceNote: evidenceNote || 'رد‌شده توسط مدیر',
            },
          };
        });

        await updateProjectWorkflow({
          builderId: auth.dbUserId,
          projectId: updatedMsg.projectId,
          activities: nextActs,
          auditEntries: [
            {
              id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              action: 'approval_recorded',
              actorName: auth.displayName || auth.username,
              reason:
                decision === 'approved'
                  ? `تأیید صریح مدیر برای فعالیت حساس (${evidenceNote || 'بدون یادداشت'})`
                  : `رد درخواست مدیر برای فعالیت حساس (${evidenceNote || 'بدون یادداشت'})`,
              activityKey: updatedMsg.activityKey,
              sourceReportId: null,
              previousValue: null,
              newValue: { decision, messageId },
              createdAt: new Date().toISOString(),
              revertedAt: '',
              revertedByName: '',
            },
          ],
        });
      }

      await autoCloseRelatedInboxMessages({
        builderId: auth.dbUserId,
        source: 'approval',
        projectId: updatedMsg.projectId,
        activityKey: updatedMsg.activityKey,
        reasonNote:
          decision === 'approved'
            ? 'پس از تأیید مدیر به‌صورت خودکار بسته شد.'
            : 'پس از رد درخواست توسط مدیر به‌صورت خودکار بسته شد.',
        resolvedByName: auth.displayName || auth.username || 'مدیر',
        resolvedBySource: 'approval',
      }).catch(() => {});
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
    });
  } catch (error) {
    return handleRouteError(error, 'ثبت نتیجه تأیید انجام نشد.');
  }
}
