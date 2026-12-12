import { NextRequest, NextResponse } from 'next/server';
import { getOrSeedUserWorkspace } from '../../../db/projectsRepo';
import { getUnreadReportsCount } from '../../../db/reportsRepo';
import { listTeamData } from '../../../db/teamRepo';
import { handleRouteError, requireAuth } from '../../../lib/serverAuth';
import { hasAnySectionAccess } from '../../../utils/rbac';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request);
  if (response || !auth) return response!;

  try {
    const [workspace, teamData, unreadReportsCount] = await Promise.all([
      getOrSeedUserWorkspace(auth.dbUserId),
      auth.isWorkspaceAdmin ? listTeamData(auth.dbUserId) : Promise.resolve(null),
      auth.isWorkspaceAdmin
        ? getUnreadReportsCount(auth.dbUserId)
        : Promise.resolve(0),
    ]);

    const allow = (sections: Parameters<typeof hasAnySectionAccess>[1]) =>
      auth.isWorkspaceAdmin || hasAnySectionAccess(auth.allowedSections, sections);

    const canSeeCategories = allow([
      'dashboard',
      'detailed',
      'expenses',
      'categories',
      'treasury',
      'versions',
    ]);
    const canSeeExpenses = allow(['dashboard', 'detailed', 'expenses', 'versions']);
    const canSeeVersions = allow(['dashboard', 'versions']);
    const canSeeTreasury = allow(['treasury']);

    return NextResponse.json({
      projects: workspace.projects,
      categories: canSeeCategories ? workspace.categories : [],
      expenses: canSeeExpenses ? workspace.expenses : [],
      tags: canSeeExpenses ? workspace.tags : [],
      versions: canSeeVersions ? workspace.versions : [],
      cashBalance: canSeeTreasury ? workspace.cashBalance : 0,
      checks: canSeeTreasury ? workspace.checks : [],
      invoices: canSeeTreasury ? workspace.invoices : [],
      teamRoles: teamData ? teamData.roles : [],
      teamUsers: teamData ? teamData.users : [],
      unreadReportsCount,
    });
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت اطلاعات.');
  }
}

