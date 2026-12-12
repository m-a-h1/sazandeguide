import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { BuilderDashboardApp } from '../../App';
import type { AuthUser } from '../../context/AuthContext';
import { getActiveActorAuthContext } from '../../db/teamRepo';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../../lib/session';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);

  if (!session || session.role !== 'builder') {
    redirect('/');
  }

  let initialUser: AuthUser | null = null;
  try {
    const actor = await getActiveActorAuthContext(session);
    if (actor) {
      initialUser = {
        role: 'builder',
        userId: actor.dbUserId,
        username: actor.username,
        displayName: actor.displayName,
        actorType: actor.actorType,
        actorId: actor.actorId,
        isWorkspaceAdmin: actor.isWorkspaceAdmin,
        jobTitle: actor.jobTitle,
        allowedSections: actor.allowedSections,
      };
    }
  } catch {
    initialUser = null;
  }

  if (!initialUser) {
    redirect('/');
  }

  return <BuilderDashboardApp initialUser={initialUser} />;
}
