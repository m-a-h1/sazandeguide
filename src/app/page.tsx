import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { BuilderLoginPage } from '../components/BuilderLoginPage';
import { getActiveActorAuthContext } from '../db/teamRepo';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../lib/session';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);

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
