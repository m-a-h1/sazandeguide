import { NextRequest, NextResponse } from 'next/server';
import { getPublicVapidKey, isWebPushConfigured } from '../../../../lib/webPush';
import { requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, { requireAdmin: true });
  if (response || !auth) return response!;

  const configured = isWebPushConfigured();
  return NextResponse.json(
    {
      configured,
      publicKey: configured ? getPublicVapidKey() : null,
    },
    { headers: { 'Cache-Control': 'no-store, private' } }
  );
}
