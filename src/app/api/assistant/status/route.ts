import { NextRequest, NextResponse } from 'next/server';
import {
  getProjectWorkflow,
  listInboxMessagesForActor,
  listTemplatesForBuilder,
} from '../../../../db/executiveAssistantRepo';
import { getCentralAiToolCatalog } from '../../../../lib/aiTools/registry';
import { ensureDailyReviewOncePerDay } from '../../../../lib/executiveAssistantEngine';
import { syncTreasuryCheckAlarmsForBuilder } from '../../../../lib/treasuryCheckAlerts';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['build_process', 'treasury'],
  });
  if (response || !auth) return response!;

  try {
    // Non-blocking daily check for active projects & pending Treasury checks
    if (auth.allowedSections.includes('build_process')) {
      void ensureDailyReviewOncePerDay(auth.dbUserId);
    }
    void syncTreasuryCheckAlarmsForBuilder(auth.dbUserId).catch(() => {});

    const projectIdParam = request.nextUrl.searchParams.get('projectId');
    const projectId = projectIdParam ? parsePositiveIntId(projectIdParam) : null;
    const recipientActorType =
      auth.actorType === 'team_user' ? 'team_user' : 'builder_admin';
    const recipientActorId =
      auth.actorType === 'team_user' ? auth.actorId : auth.dbUserId;

    const [inbox, templates, workflow] = await Promise.all([
      listInboxMessagesForActor({
        builderId: auth.dbUserId,
        recipientActorType,
        recipientActorId,
        limit: 60,
      }),
      listTemplatesForBuilder(auth.dbUserId),
      projectId ? getProjectWorkflow(auth.dbUserId, projectId) : Promise.resolve(null),
    ]);

    return NextResponse.json(
      {
        unreadCount: inbox.unreadCount,
        messages: inbox.messages,
        workflow,
        baseTemplates: templates.baseTemplates,
        learnedTemplates: templates.learnedTemplates,
        toolLibrary: getCentralAiToolCatalog(),
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت وضعیت دستیار مدیر اجرایی.');
  }
}
