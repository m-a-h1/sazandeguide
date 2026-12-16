import { NextRequest, NextResponse } from 'next/server';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import { clearPropertiesVaultCookies } from '../../../../lib/propertiesVaultSession';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  const res = NextResponse.json(
    { unlocked: false },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      },
    }
  );
  clearPropertiesVaultCookies(res);
  return res;
}
