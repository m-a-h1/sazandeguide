'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  MediaClipboardItem,
  ProjectMediaItem,
  SharedFolderRealtimeEvent,
  SharedFolderSummary,
  WorkspaceShareCandidate,
} from '../types/app';
import { useAuth } from './AuthContext';

export interface OpenSharedWindowState {
  shareId: number;
  title: string;
  minimized: boolean;
  maximized: boolean;
  zIndex: number;
}

type ShareSyncEvent = Extract<
  SharedFolderRealtimeEvent,
  { type: 'shared_folder:sync' }
>;
type ProjectMediaSyncEvent = Extract<
  SharedFolderRealtimeEvent,
  { type: 'project_media:sync' }
>;

interface SharedFoldersContextValue {
  myShares: SharedFolderSummary[];
  sharedWithMe: SharedFolderSummary[];
  workspaceCandidates: WorkspaceShareCandidate[];
  loadingShares: boolean;
  liveConnected: boolean;
  refreshShares: () => Promise<void>;
  getShareForFolder: (
    projectId: number,
    folderId: number
  ) => SharedFolderSummary | undefined;
  // Open file windows
  openWindows: OpenSharedWindowState[];
  activeWindowId: number | null;
  openShareWindow: (shareId: number, title?: string) => void;
  closeShareWindow: (shareId: number) => void;
  toggleMinimizeShareWindow: (shareId: number) => void;
  toggleMaximizeShareWindow: (shareId: number) => void;
  focusShareWindow: (shareId: number) => void;
  // Clipboard (Copy & Paste across normal project folders and shared windows)
  clipboardItems: MediaClipboardItem[];
  copyItems: (items: MediaClipboardItem[]) => void;
  clearClipboard: () => void;
  pasteInto: (target: {
    destKind: 'project' | 'shared';
    destProjectId: number | null;
    destShareId: number | null;
    destParentFolderId: number | null;
  }) => Promise<{
    ok: boolean;
    createdItems?: ProjectMediaItem[];
    error?: string;
  }>;
  // Live SSE event subscription hooks
  subscribeToShare: (
    shareId: number,
    cb: (event: ShareSyncEvent) => void
  ) => () => void;
  subscribeToProjectMedia: (
    projectId: number,
    cb: (event: ProjectMediaSyncEvent) => void
  ) => () => void;
}

const SharedFoldersContext = createContext<SharedFoldersContextValue | null>(
  null
);

export function SharedFoldersProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, getAuthHeaders } = useAuth();

  const [myShares, setMyShares] = useState<SharedFolderSummary[]>([]);
  const [sharedWithMe, setSharedWithMe] = useState<SharedFolderSummary[]>([]);
  const [workspaceCandidates, setWorkspaceCandidates] = useState<
    WorkspaceShareCandidate[]
  >([]);
  const [loadingShares, setLoadingShares] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);

  const [openWindows, setOpenWindows] = useState<OpenSharedWindowState[]>([]);
  const zCounterRef = useRef(60);

  const [clipboardItems, setClipboardItems] = useState<MediaClipboardItem[]>(
    []
  );

  const shareListenersRef = useRef(
    new Map<number, Set<(ev: ShareSyncEvent) => void>>()
  );
  const projectListenersRef = useRef(
    new Map<number, Set<(ev: ProjectMediaSyncEvent) => void>>()
  );

  const hasShareFeatureAccess = useMemo(() => {
    if (!user || user.role !== 'builder') return false;
    if (user.isWorkspaceAdmin) return true;
    const sections = user.allowedSections ?? [];
    return sections.includes('media') || sections.includes('shared_folders');
  }, [user]);

  const refreshShares = useCallback(async () => {
    if (!hasShareFeatureAccess) {
      setMyShares([]);
      setSharedWithMe([]);
      setWorkspaceCandidates([]);
      return;
    }
    setLoadingShares(true);
    try {
      const res = await fetch('/api/shared-folders', {
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data) {
        setMyShares(Array.isArray(data.myShares) ? data.myShares : []);
        setSharedWithMe(
          Array.isArray(data.sharedWithMe) ? data.sharedWithMe : []
        );
        setWorkspaceCandidates(
          Array.isArray(data.workspaceCandidates) ? data.workspaceCandidates : []
        );
      }
    } catch {
      // Silent retry via next event or manual refresh
    } finally {
      setLoadingShares(false);
    }
  }, [hasShareFeatureAccess, getAuthHeaders]);

  useEffect(() => {
    void refreshShares();
  }, [refreshShares]);

  // Reset windows & clipboard on user switch/logout
  useEffect(() => {
    if (!hasShareFeatureAccess) {
      setOpenWindows([]);
      setClipboardItems([]);
      setLiveConnected(false);
    }
  }, [hasShareFeatureAccess]);

  // Real-time SSE listener using fetch ReadableStream so Bearer + HttpOnly auth both work
  useEffect(() => {
    if (!hasShareFeatureAccess) return;

    let stopped = false;
    let activeController: AbortController | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const handleRealtimePayload = (payload: SharedFolderRealtimeEvent) => {
      if (payload.type === 'shared_list:updated') {
        void refreshShares();
        return;
      }

      if (payload.type === 'shared_folder:sync') {
        const listeners = shareListenersRef.current.get(payload.shareId);
        if (listeners) {
          for (const cb of listeners) {
            cb(payload);
          }
        }
        if (
          payload.reason === 'unshared' ||
          payload.reason === 'source_deleted' ||
          payload.reason === 'renamed' ||
          payload.reason === 'permissions_updated'
        ) {
          void refreshShares();
        }
        return;
      }

      if (payload.type === 'project_media:sync') {
        const listeners = projectListenersRef.current.get(payload.projectId);
        if (listeners) {
          for (const cb of listeners) {
            cb(payload);
          }
        }
      }
    };

    const connectStream = async () => {
      if (stopped) return;
      const controller = new AbortController();
      activeController = controller;

      try {
        const res = await fetch('/api/shared-folders/events', {
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'text/event-stream',
            ...getAuthHeaders(),
          },
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`SSE HTTP ${res.status}`);
        }

        setLiveConnected(true);
        attempt = 0;

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!stopped) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          buffer = buffer.replace(/\r\n/g, '\n');

          let boundaryIdx = buffer.indexOf('\n\n');
          while (boundaryIdx !== -1) {
            const rawFrame = buffer.slice(0, boundaryIdx);
            buffer = buffer.slice(boundaryIdx + 2);

            let eventType = 'message';
            const dataLines: string[] = [];
            for (const line of rawFrame.split('\n')) {
              if (!line || line.startsWith(':')) continue;
              if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }

            if (eventType === 'sync' && dataLines.length > 0) {
              try {
                const parsed = JSON.parse(
                  dataLines.join('\n')
                ) as SharedFolderRealtimeEvent;
                handleRealtimePayload(parsed);
              } catch {
                // Ignore malformed SSE payload
              }
            }

            boundaryIdx = buffer.indexOf('\n\n');
          }
        }
      } catch {
        // Ignore abort errors on unmount
      } finally {
        setLiveConnected(false);
        if (!stopped) {
          const delayMs = Math.min(15000, 1200 * Math.pow(2, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(() => {
            void connectStream();
          }, delayMs);
        }
      }
    };

    void connectStream();

    return () => {
      stopped = true;
      activeController?.abort();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
    };
  }, [hasShareFeatureAccess, getAuthHeaders, refreshShares]);

  const getShareForFolder = useCallback(
    (projectId: number, folderId: number) => {
      return myShares.find(
        (s) => s.sourceProjectId === projectId && s.sourceFolderId === folderId
      );
    },
    [myShares]
  );

  const openShareWindow = useCallback(
    (shareId: number, title?: string) => {
      const nextZ = ++zCounterRef.current;
      const found =
        sharedWithMe.find((s) => s.id === shareId) ??
        myShares.find((s) => s.id === shareId);
      const resolvedTitle = title || found?.title || 'پوشه اشتراکی';

      setOpenWindows((prev) => {
        const existing = prev.find((w) => w.shareId === shareId);
        if (existing) {
          return prev.map((w) =>
            w.shareId === shareId
              ? {
                  ...w,
                  title: resolvedTitle || w.title,
                  minimized: false,
                  zIndex: nextZ,
                }
              : w
          );
        }
        return [
          ...prev,
          {
            shareId,
            title: resolvedTitle,
            minimized: false,
            maximized: false,
            zIndex: nextZ,
          },
        ];
      });
    },
    [myShares, sharedWithMe]
  );

  const closeShareWindow = useCallback((shareId: number) => {
    setOpenWindows((prev) => prev.filter((w) => w.shareId !== shareId));
  }, []);

  const toggleMinimizeShareWindow = useCallback((shareId: number) => {
    setOpenWindows((prev) => {
      const nextZ = ++zCounterRef.current;
      return prev.map((w) => {
        if (w.shareId !== shareId) return w;
        const nextMinimized = !w.minimized;
        return {
          ...w,
          minimized: nextMinimized,
          zIndex: nextMinimized ? w.zIndex : nextZ,
        };
      });
    });
  }, []);

  const toggleMaximizeShareWindow = useCallback((shareId: number) => {
    setOpenWindows((prev) => {
      const nextZ = ++zCounterRef.current;
      return prev.map((w) =>
        w.shareId === shareId
          ? { ...w, maximized: !w.maximized, minimized: false, zIndex: nextZ }
          : w
      );
    });
  }, []);

  const focusShareWindow = useCallback((shareId: number) => {
    setOpenWindows((prev) => {
      const target = prev.find((w) => w.shareId === shareId);
      if (!target) return prev;
      const nextZ = ++zCounterRef.current;
      return prev.map((w) =>
        w.shareId === shareId ? { ...w, minimized: false, zIndex: nextZ } : w
      );
    });
  }, []);

  const activeWindowId = useMemo(() => {
    const visible = openWindows.filter((w) => !w.minimized);
    if (visible.length === 0) return null;
    return visible.reduce((top, cur) => (cur.zIndex > top.zIndex ? cur : top))
      .shareId;
  }, [openWindows]);

  const copyItems = useCallback((items: MediaClipboardItem[]) => {
    if (!items || items.length === 0) return;
    setClipboardItems(items);
  }, []);

  const clearClipboard = useCallback(() => {
    setClipboardItems([]);
  }, []);

  const pasteInto = useCallback(
    async (target: {
      destKind: 'project' | 'shared';
      destProjectId: number | null;
      destShareId: number | null;
      destParentFolderId: number | null;
    }) => {
      if (clipboardItems.length === 0) {
        return { ok: false, error: 'هیچ فایلی برای چسباندن در حافظه کپی نیست.' };
      }
      try {
        const res = await fetch('/api/media/paste', {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({
            items: clipboardItems.map((i) => ({
              sourceKind: i.sourceKind,
              sourceProjectId: i.sourceProjectId,
              sourceShareId: i.sourceShareId,
              itemId: i.itemId,
            })),
            destKind: target.destKind,
            destProjectId: target.destProjectId,
            destShareId: target.destShareId,
            destParentFolderId: target.destParentFolderId,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          return {
            ok: false,
            error: data?.error || 'چسباندن فایل‌ها انجام نشد.',
          };
        }
        return {
          ok: true,
          createdItems: Array.isArray(data?.createdItems)
            ? (data.createdItems as ProjectMediaItem[])
            : [],
        };
      } catch {
        return { ok: false, error: 'خطا در ارتباط با سرور هنگام چسباندن.' };
      }
    },
    [clipboardItems, getAuthHeaders]
  );

  const subscribeToShare = useCallback(
    (shareId: number, cb: (event: ShareSyncEvent) => void) => {
      let set = shareListenersRef.current.get(shareId);
      if (!set) {
        set = new Set();
        shareListenersRef.current.set(shareId, set);
      }
      set.add(cb);
      return () => {
        const current = shareListenersRef.current.get(shareId);
        if (!current) return;
        current.delete(cb);
        if (current.size === 0) {
          shareListenersRef.current.delete(shareId);
        }
      };
    },
    []
  );

  const subscribeToProjectMedia = useCallback(
    (projectId: number, cb: (event: ProjectMediaSyncEvent) => void) => {
      let set = projectListenersRef.current.get(projectId);
      if (!set) {
        set = new Set();
        projectListenersRef.current.set(projectId, set);
      }
      set.add(cb);
      return () => {
        const current = projectListenersRef.current.get(projectId);
        if (!current) return;
        current.delete(cb);
        if (current.size === 0) {
          projectListenersRef.current.delete(projectId);
        }
      };
    },
    []
  );

  return (
    <SharedFoldersContext.Provider
      value={{
        myShares,
        sharedWithMe,
        workspaceCandidates,
        loadingShares,
        liveConnected,
        refreshShares,
        getShareForFolder,
        openWindows,
        activeWindowId,
        openShareWindow,
        closeShareWindow,
        toggleMinimizeShareWindow,
        toggleMaximizeShareWindow,
        focusShareWindow,
        clipboardItems,
        copyItems,
        clearClipboard,
        pasteInto,
        subscribeToShare,
        subscribeToProjectMedia,
      }}
    >
      {children}
    </SharedFoldersContext.Provider>
  );
}

export function useSharedFolders() {
  const ctx = useContext(SharedFoldersContext);
  if (!ctx) {
    throw new Error(
      'useSharedFolders must be used inside SharedFoldersProvider'
    );
  }
  return ctx;
}
