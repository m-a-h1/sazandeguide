import { cookies } from 'next/headers';
import { SuperAdminPageClient } from '../../components/SuperAdminPageClient';
import type { AuthUser } from '../../context/AuthContext';
import { resolveActiveSessionFromTokens } from '../../db/revokedSessionsRepo';
import { SESSION_COOKIE_NAME } from '../../lib/session';

export const dynamic = 'force-dynamic';

export default async function SuperAdminPage() {
  const cookieStore = await cookies();
  const tokens = cookieStore
    .getAll(SESSION_COOKIE_NAME)
    .map((cookie) => cookie.value);
  const resolved = await resolveActiveSessionFromTokens(tokens);
  const session = resolved?.user ?? null;

  const initialUser: AuthUser | null =
    session?.role === 'superadmin' ? session : null;

  return <SuperAdminPageClient initialUser={initialUser} />;
}
