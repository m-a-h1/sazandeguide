import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { BuilderLoginPage } from '../components/BuilderLoginPage';
import { resolveActiveSessionFromTokens } from '../db/revokedSessionsRepo';
import { getActiveActorAuthContext } from '../db/teamRepo';
import { SESSION_COOKIE_NAME } from '../lib/session';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const cookieStore = await cookies();
  const tokens = cookieStore
    .getAll(SESSION_COOKIE_NAME)
    .map((cookie) => cookie.value);
  const resolved = await resolveActiveSessionFromTokens(tokens);
  const session = resolved?.user ?? null;

  if (session?.role === 'builder') {
    let isActiveActor = false;
    try {
      const actor = await getActiveActorAuthContext(session);
      isActiveActor = Boolean(actor);
    } catch {
      isActiveActor = false;
    }
    if (isActiveActor) {
      redirect('/dashboard');
    }
  }

  return <BuilderLoginPage initialUser={null} />;
}
