import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '../../../../lib/mongodb';
import { requireAuth } from '../../../../lib/serverAuth';
import { getSharedFolderEventBus } from '../../../../lib/sharedFolderRealtime';
import { SharedFolderModel } from '../../../../models/SharedFolder';
import type { SharedFolderRealtimeEvent } from '../../../../types/app';
import { buildActorKey, getActorSharePermission } from '../../../../utils/sharedFolders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  const encoder = new TextEncoder();
  const actorKey = buildActorKey(auth.actorType, auth.actorId);
  const canViewWorkspaceMedia =
    auth.isWorkspaceAdmin || auth.allowedSections.includes('media');

  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const sendFrame = (eventName: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Stream already closed
        }
      };

      sendFrame('connected', { ok: true, timestamp: new Date().toISOString() });

      const bus = getSharedFolderEventBus();
      const onChange = async (event: SharedFolderRealtimeEvent) => {
        if (closed) return;
        try {
          if (event.type === 'project_media:sync') {
            if (event.builderId === auth.dbUserId && canViewWorkspaceMedia) {
              sendFrame('sync', event);
            }
            return;
          }

          if (event.type === 'shared_list:updated') {
            if (
              event.ownerBuilderId === auth.dbUserId ||
              event.recipientKeys.includes(actorKey)
            ) {
              sendFrame('sync', event);
            }
            return;
          }

          if (event.type === 'shared_folder:sync') {
            await connectToDatabase();
            const shareDoc = await SharedFolderModel.findOne({
              id: event.shareId,
            }).lean();
            if (!shareDoc) return;
            const isClosingNotice =
              event.reason === 'unshared' || event.reason === 'source_deleted';
            if (!shareDoc.isActive && !isClosingNotice) return;

            const perm = getActorSharePermission(shareDoc, {
              actorType: auth.actorType,
              actorId: auth.actorId,
              dbUserId: auth.dbUserId,
              isWorkspaceAdmin: auth.isWorkspaceAdmin,
            });
            if (perm) {
              sendFrame('sync', event);
            }
          }
        } catch {
          // Ignore transient listener error
        }
      };

      bus.on('change', onChange);

      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          // Stream closed
        }
      }, 20000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        bus.off('change', onChange);
        try {
          controller.close();
        } catch {
          // Ignore close error
        }
      };

      request.signal.addEventListener('abort', () => {
        cleanup?.();
      });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
