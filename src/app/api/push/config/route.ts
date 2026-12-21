import { NextRequest, NextResponse } from 'next/server';
import { getPublicVapidKey, isWebPushConfigured } from '../../../../lib/webPush';
import { requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request);
  if (response || !auth) return response!;
  if (auth.actorType === 'superadmin') {
    return NextResponse.json({ configured: false, publicKey: null });
  }

  const configured = isWebPushConfigured();
  return NextResponse.json(
    {
      configured,
      publicKey: configured ? getPublicVapidKey() : null,
    },
    { headers: { 'Cache-Control': 'no-store, private' } }
  );
}
