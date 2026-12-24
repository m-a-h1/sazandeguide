'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Check,
  CheckSquare,
  ChevronLeft,
  ClipboardPaste,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  File as FileIcon,
  FileAudio,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  LayoutGrid,
  List,
  MoreVertical,
  Radio,
  Search,
  Share2,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSharedFolders } from '../context/SharedFoldersContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type { MediaFileCategory, ProjectMediaItem } from '../types/app';
import { formatJalaliDisplay, getTodayJalali } from '../utils/jalali';
import { formatNumberFa } from '../utils/pricing';
import {
  collectSubtreeIds,
  filterAndSortMediaItems,
  formatFileSizeFa,
  getFolderBreadcrumbs,
  getFolderPathLabel,
  getMediaCategoryLabel,
  isDescendantOrSelfFolder,
  MAX_PROJECT_MEDIA_BYTES,
  stripFileExtension,
  type MediaSortBy,
  type MediaTypeFilter,
} from '../utils/projectMedia';
import { ConfirmModal } from './ConfirmModal';
import { JalaliDatePicker } from './JalaliDatePicker';
import { MediaPreviewModal } from './MediaPreviewModal';
import { ShareFolderModal } from './ShareFolderModal';

interface MediaViewProps {
  externalUploadNonce?: number;
}

const TYPE_FILTER_OPTIONS: Array<{ id: MediaTypeFilter; label: string }> = [
  { id: 'all', label: 'همه' },
  { id: 'folder', label: 'پوشه‌ها' },
  { id: 'image', label: 'تصاویر' },
  { id: 'pdf', label: 'PDF' },
  { id: 'spreadsheet', label: 'اکسل و جدول' },
  { id: 'document', label: 'اسناد متنی' },
  { id: 'other', label: 'سایر فرمت‌ها' },
];

function MediaTypeIcon({
  category,
  className = 'h-6 w-6',
}: {
  category: MediaFileCategory;
  className?: string;
}) {
  switch (category) {
    case 'folder':
      return <Folder className={`${className} text-amber-600`} />;
    case 'image':
      return <ImageIcon className={`${className} text-sky-700`} />;
    case 'pdf':
      return <FileText className={`${className} text-red-700`} />;
    case 'spreadsheet':
      return <FileSpreadsheet className={`${className} text-emerald-700`} />;
    case 'document':
      return <FileText className={`${className} text-indigo-700`} />;
    case 'audio':
      return <FileAudio className={`${className} text-violet-700`} />;
    case 'video':
      return <FileVideo className={`${className} text-rose-700`} />;
    case 'archive':
      return <Archive className={`${className} text-amber-700`} />;
    default:
      return <FileIcon className={`${className} text-slate-600`} />;
  }
}

export function MediaView({ externalUploadNonce = 0 }: MediaViewProps) {
  const { getAuthHeaders } = useAuth();
  const { activeProject, activeProjectId } = useWorkspace();
  const {
    getShareForFolder,
    openShareWindow,
    clipboardItems,
    copyItems,
    pasteInto,
    liveConnected,
    subscribeToProjectMedia,
    activeWindowId,
    refreshShares,
  } = useSharedFolders();

  const [items, setItems] = useState<ProjectMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Navigation, search, filter & view
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchAllFolders, setSearchAllFolders] = useState(true);
  const [typeFilter, setTypeFilter] = useState<MediaTypeFilter>('all');
  const [sortBy, setSortBy] = useState<MediaSortBy>('date_desc');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Selection mode
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Drag & drop upload state
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Preview Modal
  const [previewItem, setPreviewItem] = useState<ProjectMediaItem | null>(null);

  // Context Menu / Action Sheet state (desktop right-click + mobile long-press + ⋮ button)
  const [contextMenu, setContextMenu] = useState<{
    item: ProjectMediaItem;
    x: number;
    y: number;
  } | null>(null);

  // Long-press handling
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickIdRef = useRef<number | null>(null);

  // Create Folder Modal
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderDesc, setFolderDesc] = useState('');
  const [folderDate, setFolderDate] = useState(() => getTodayJalali());
  const [folderSaving, setFolderSaving] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  // Create File In-App Modal (text note OR excel sheet)
  const [createFileModalOpen, setCreateFileModalOpen] = useState(false);
  const [createFileType, setCreateFileType] = useState<'text' | 'sheet'>('text');
  const [newFileName, setNewFileName] = useState('');
  const [newFileDesc, setNewFileDesc] = useState('');
  const [newFileDate, setNewFileDate] = useState(() => getTodayJalali());
  const [newTextContent, setNewTextContent] = useState('');
  const [sheetRows, setSheetRows] = useState<string[][]>([
    ['عنوان', 'مقدار / تعداد', 'واحد', 'توضیحات'],
    ['', '', '', ''],
    ['', '', '', ''],
  ]);
  const [createFileSaving, setCreateFileSaving] = useState(false);
  const [createFileError, setCreateFileError] = useState<string | null>(null);

  // Upload Files Modal
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [uploadName, setUploadName] = useState('');
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploadDate, setUploadDate] = useState(() => getTodayJalali());
  const [uploadSaving, setUploadSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Edit Metadata Modal
  const [editItem, setEditItem] = useState<ProjectMediaItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDate, setEditDate] = useState(() => getTodayJalali());
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Move to Folder Modal
  const [moveTargetIds, setMoveTargetIds] = useState<number[]>([]);
  const [moveDestFolderId, setMoveDestFolderId] = useState<number | null>(null);
  const [moveSaving, setMoveSaving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  // Delete Confirm Modal
  const [deleteTargetIds, setDeleteTargetIds] = useState<number[]>([]);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Folder Sharing Modal & Paste Busy
  const [shareTargetFolder, setShareTargetFolder] =
    useState<ProjectMediaItem | null>(null);
  const [pasting, setPasting] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const fetchMediaItems = useCallback(
    async (projectId: number, options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const res = await fetch(`/api/projects/${projectId}/media`, {
          credentials: 'include',
          cache: 'no-store',
          headers: getAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (!silent) {
            setLoadError(data.error || 'خطا در دریافت فایل‌های پروژه.');
            setItems([]);
          }
        } else {
          const loaded: ProjectMediaItem[] = Array.isArray(data.items)
            ? data.items
            : [];
          setItems(loaded);
          setPreviewItem((prev) =>
            prev ? (loaded.find((i) => i.id === prev.id) ?? null) : null
          );
        }
      } catch {
        if (!silent) {
          setLoadError('ارتباط با سرور برقرار نشد.');
          setItems([]);
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [getAuthHeaders]
  );

  useEffect(() => {
    setCurrentFolderId(null);
    setSelectionMode(false);
    setSelectedIds([]);
    setContextMenu(null);
    setPreviewItem(null);
    if (activeProjectId) {
      void fetchMediaItems(activeProjectId);
    } else {
      setItems([]);
      setLoading(false);
    }
  }, [activeProjectId, fetchMediaItems]);

  // Live SSE sync when a shared folder inside this project is modified by recipients
  useEffect(() => {
    if (!activeProjectId) return;
    return subscribeToProjectMedia(activeProjectId, () => {
      void fetchMediaItems(activeProjectId, { silent: true });
    });
  }, [activeProjectId, subscribeToProjectMedia, fetchMediaItems]);

  const lastUploadNonceRef = useRef(externalUploadNonce);
  useEffect(() => {
    if (externalUploadNonce !== lastUploadNonceRef.current) {
      lastUploadNonceRef.current = externalUploadNonce;
      setQueuedFiles([]);
      setUploadName('');
      setUploadDesc('');
      setUploadDate(getTodayJalali());
      setUploadError(null);
      setUploadModalOpen(true);
    }
  }, [externalUploadNonce]);

  useEffect(() => {
    if (!contextMenu) return;
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [contextMenu]);

  const breadcrumbs = useMemo(
    () => getFolderBreadcrumbs(items, currentFolderId),
    [items, currentFolderId]
  );

  const folderChildCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of items) {
      if (item.parentFolderId !== null) {
        map.set(item.parentFolderId, (map.get(item.parentFolderId) ?? 0) + 1);
      }
    }
    return map;
  }, [items]);

  const displayedItems = useMemo(
    () =>
      filterAndSortMediaItems({
        items,
        currentFolderId,
        searchQuery,
        searchAllFolders,
        typeFilter,
        sortBy,
      }),
    [items, currentFolderId, searchQuery, searchAllFolders, typeFilter, sortBy]
  );

  const previewableSiblings = useMemo(
    () => displayedItems.filter((i) => i.kind === 'file'),
    [displayedItems]
  );

  const allFolders = useMemo(
    () =>
      items
        .filter((i) => i.kind === 'folder')
        .sort((a, b) => a.name.localeCompare(b.name, 'fa')),
    [items]
  );

  const totalFilesCount = useMemo(
    () => items.filter((i) => i.kind === 'file').length,
    [items]
  );
  const totalFoldersCount = useMemo(
    () => items.filter((i) => i.kind === 'folder').length,
    [items]
  );
  const totalStorageBytes = useMemo(
    () => items.reduce((sum, i) => sum + (i.kind === 'file' ? i.sizeBytes : 0), 0),
    [items]
  );

  const openContextPanel = (
    item: ProjectMediaItem,
    clientX: number,
    clientY: number
  ) => {
    const menuWidth = 236;
    const menuHeight = item.kind === 'file' ? 320 : 230;
    const safeX =
      typeof window !== 'undefined'
        ? Math.max(12, Math.min(clientX, window.innerWidth - menuWidth - 12))
        : clientX;
    const safeY =
      typeof window !== 'undefined'
        ? Math.max(12, Math.min(clientY, window.innerHeight - menuHeight - 12))
        : clientY;
    setContextMenu({ item, x: safeX, y: safeY });
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  const handlePointerDownItem = (
    item: ProjectMediaItem,
    e: React.PointerEvent
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button, input, a')) return;
    clearLongPress();
    const startX = e.clientX;
    const startY = e.clientY;
    longPressStartRef.current = { x: startX, y: startY };
    longPressTimerRef.current = window.setTimeout(() => {
      suppressNextClickIdRef.current = item.id;
      openContextPanel(item, startX, startY);
      clearLongPress();
    }, 480);
  };

  const handlePointerMoveItem = (e: React.PointerEvent) => {
    if (!longPressStartRef.current) return;
    const dx = Math.abs(e.clientX - longPressStartRef.current.x);
    const dy = Math.abs(e.clientY - longPressStartRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPress();
    }
  };

  const toggleSelectItem = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleItemClick = (item: ProjectMediaItem) => {
    if (suppressNextClickIdRef.current === item.id) {
      suppressNextClickIdRef.current = null;
      return;
    }
    if (selectionMode) {
      toggleSelectItem(item.id);
      return;
    }
    if (item.kind === 'folder') {
      setCurrentFolderId(item.id);
      setSearchQuery('');
    } else {
      setPreviewItem(item);
    }
  };

  const handleDownload = (item: ProjectMediaItem) => {
    if (item.kind !== 'file') return;
    const url = `/api/projects/${item.projectId}/media/${item.id}/file?download=1`;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = item.fileName || `${item.name}.${item.extension || 'bin'}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    showToast(`دانلود «${item.name}» آغاز شد.`);
  };

  const handleShare = async (item: ProjectMediaItem) => {
    if (item.kind !== 'file') return;
    const absoluteUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/api/projects/${item.projectId}/media/${item.id}/file?download=1`
        : '';
    const shareText = [
      `فایل پروژه: ${item.name}`,
      item.description ? `توضیحات: ${item.description}` : '',
      `تاریخ: ${formatJalaliDisplay(item.dateJalali)} | حجم: ${formatFileSizeFa(item.sizeBytes)}`,
      absoluteUrl ? `لینک دریافت: ${absoluteUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const res = await fetch(
            `/api/projects/${item.projectId}/media/${item.id}/file`,
            {
              credentials: 'include',
              headers: getAuthHeaders(),
            }
          );
          if (res.ok) {
            const blob = await res.blob();
            const fileObj = new File(
              [blob],
              item.fileName || `${item.name}.${item.extension || 'bin'}`,
              { type: item.mimeType || blob.type || 'application/octet-stream' }
            );
            if (
              typeof navigator.canShare === 'function' &&
              navigator.canShare({ files: [fileObj] })
            ) {
              await navigator.share({
                title: item.name,
                text: item.description || item.name,
                files: [fileObj],
              });
              showToast('فایل با موفقیت به اشتراک گذاشته شد.');
              return;
            }
          }
        } catch {
          // Fall through to link share
        }

        await navigator.share({
          title: item.name,
          text: shareText,
          url: absoluteUrl,
        });
        showToast('اطلاعات فایل به اشتراک گذاشته شد.');
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        showToast('لینک و مشخصات فایل در حافظه کپی شد.');
      } else {
        showToast('مرورگر امکان کپی یا اشتراک‌گذاری مستقیم را ندارد.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText).catch(() => {});
        showToast('لینک و مشخصات فایل در حافظه کپی شد.');
      }
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setFolderError(null);
    if (!folderName.trim()) {
      setFolderError('نام پوشه را وارد کنید.');
      return;
    }

    setFolderSaving(true);
    try {
      const res = await fetch(`/api/projects/${activeProjectId}/media`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          action: 'folder',
          parentFolderId: currentFolderId,
          name: folderName.trim(),
          description: folderDesc.trim(),
          dateJalali: folderDate,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.item) {
        setFolderError(data.error || 'خطا در ایجاد پوشه.');
        return;
      }
      setItems((prev) => [data.item, ...prev]);
      setFolderModalOpen(false);
      showToast(`پوشهٔ «${data.item.name}» ایجاد شد.`);
    } catch {
      setFolderError('ارتباط با سرور برقرار نشد.');
    } finally {
      setFolderSaving(false);
    }
  };

  const handleCreateInAppFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setCreateFileError(null);
    if (!newFileName.trim()) {
      setCreateFileError('نام فایل را وارد کنید.');
      return;
    }
    if (createFileType === 'text' && !newTextContent.trim()) {
      setCreateFileError('متن یا محتوای فایل را وارد کنید.');
      return;
    }

    setCreateFileSaving(true);
    try {
      const payload =
        createFileType === 'text'
          ? {
              action: 'create_text',
              parentFolderId: currentFolderId,
              name: newFileName.trim(),
              description: newFileDesc.trim(),
              dateJalali: newFileDate,
              content: newTextContent,
            }
          : {
              action: 'create_sheet',
              parentFolderId: currentFolderId,
              name: newFileName.trim(),
              description: newFileDesc.trim(),
              dateJalali: newFileDate,
              rows: sheetRows,
            };

      const res = await fetch(`/api/projects/${activeProjectId}/media`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.item) {
        setCreateFileError(data.error || 'خطا در ایجاد فایل.');
        return;
      }
      setItems((prev) => [data.item, ...prev]);
      setCreateFileModalOpen(false);
      showToast(`فایل «${data.item.name}» ایجاد و ذخیره شد.`);
    } catch {
      setCreateFileError('ارتباط با سرور برقرار نشد.');
    } finally {
      setCreateFileSaving(false);
    }
  };

  const openUploadWithFiles = (files: File[]) => {
    setQueuedFiles(files);
    setUploadName(files.length === 1 ? stripFileExtension(files[0].name) : '');
    setUploadDesc('');
    setUploadDate(getTodayJalali());
    setUploadError(null);
    setUploadModalOpen(true);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setUploadError(null);
    if (queuedFiles.length === 0) {
      setUploadError('حداقل یک فایل را انتخاب کنید.');
      return;
    }

    const oversized = queuedFiles.find((f) => f.size > MAX_PROJECT_MEDIA_BYTES);
    if (oversized) {
      setUploadError(
        `حجم فایل «${oversized.name}» بیشتر از سقف مجاز ۱۲ مگابایت است.`
      );
      return;
    }

    setUploadSaving(true);
    const created: ProjectMediaItem[] = [];
    try {
      for (let i = 0; i < queuedFiles.length; i++) {
        const file = queuedFiles[i];
        const fd = new FormData();
        fd.append('file', file);
        if (currentFolderId !== null) {
          fd.append('parentFolderId', String(currentFolderId));
        }
        const itemName =
          queuedFiles.length === 1 && uploadName.trim()
            ? uploadName.trim()
            : stripFileExtension(file.name);
        fd.append('name', itemName);
        fd.append('description', uploadDesc.trim());
        fd.append('dateJalali', uploadDate);

        const res = await fetch(`/api/projects/${activeProjectId}/media`, {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: fd,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.item) {
          setUploadError(
            data.error || `آپلود فایل «${file.name}» با خطا متوقف شد.`
          );
          if (created.length > 0) {
            setItems((prev) => [...created.reverse(), ...prev]);
          }
          setUploadSaving(false);
          return;
        }
        created.push(data.item);
      }

      setItems((prev) => [...created.reverse(), ...prev]);
      setUploadModalOpen(false);
      showToast(
        created.length === 1
          ? `فایل «${created[0].name}» بارگذاری شد.`
          : `${formatNumberFa(created.length)} فایل با موفقیت بارگذاری شد.`
      );
    } catch {
      if (created.length > 0) {
        setItems((prev) => [...created.reverse(), ...prev]);
      }
      setUploadError('خطا در ارسال فایل‌ها به سرور.');
    } finally {
      setUploadSaving(false);
    }
  };

  const openEditModal = (item: ProjectMediaItem) => {
    setEditItem(item);
    setEditName(item.name);
    setEditDesc(item.description);
    setEditDate(item.dateJalali || getTodayJalali());
    setEditError(null);
  };

  const handleSaveEditMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !editItem) return;
    setEditError(null);
    if (!editName.trim()) {
      setEditError('نام آیتم نمی‌تواند خالی باشد.');
      return;
    }

    setEditSaving(true);
    try {
      const res = await fetch(
        `/api/projects/${activeProjectId}/media/${editItem.id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({
            name: editName.trim(),
            description: editDesc.trim(),
            dateJalali: editDate,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.item) {
        setEditError(data.error || 'خطا در ویرایش مشخصات.');
        return;
      }
      setItems((prev) =>
        prev.map((i) => (i.id === data.item.id ? data.item : i))
      );
      if (previewItem?.id === data.item.id) {
        setPreviewItem(data.item);
      }
      setEditItem(null);
      showToast('مشخصات با موفقیت به‌روزرسانی شد.');
    } catch {
      setEditError('ارتباط با سرور برقرار نشد.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleSaveInlineTextContent = async (
    item: ProjectMediaItem,
    nextContent: string
  ): Promise<boolean> => {
    if (!activeProjectId) return false;
    try {
      const res = await fetch(
        `/api/projects/${activeProjectId}/media/${item.id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({ textContent: nextContent }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.item) return false;
      setItems((prev) =>
        prev.map((i) => (i.id === data.item.id ? data.item : i))
      );
      setPreviewItem(data.item);
      showToast('محتوای فایل متنی ذخیره شد.');
      return true;
    } catch {
      return false;
    }
  };

  const openMoveModal = (ids: number[]) => {
    setMoveTargetIds(ids);
    setMoveDestFolderId(currentFolderId);
    setMoveError(null);
  };

  const handleConfirmMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || moveTargetIds.length === 0) return;
    setMoveError(null);

    // Check cycle prevention
    for (const id of moveTargetIds) {
      const moving = items.find((i) => i.id === id);
      if (
        moving?.kind === 'folder' &&
        isDescendantOrSelfFolder(items, moveDestFolderId, moving.id)
      ) {
        setMoveError('نمی‌توانید پوشه را به داخل خودش یا زیرپوشه‌هایش منتقل کنید.');
        return;
      }
    }

    setMoveSaving(true);
    try {
      const updatedMap = new Map<number, ProjectMediaItem>();
      for (const id of moveTargetIds) {
        const res = await fetch(
          `/api/projects/${activeProjectId}/media/${id}`,
          {
            method: 'PATCH',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...getAuthHeaders(),
            },
            body: JSON.stringify({ parentFolderId: moveDestFolderId }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.item) {
          setMoveError(data.error || 'خطا در انتقال برخی موارد.');
          setMoveSaving(false);
          return;
        }
        updatedMap.set(data.item.id, data.item);
      }

      setItems((prev) => prev.map((i) => updatedMap.get(i.id) ?? i));
      setMoveTargetIds([]);
      setSelectionMode(false);
      setSelectedIds([]);
      showToast('انتقال با موفقیت انجام شد.');
    } catch {
      setMoveError('ارتباط با سرور برقرار نشد.');
    } finally {
      setMoveSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeProjectId || deleteTargetIds.length === 0) return;
    setDeleteBusy(true);
    try {
      let deletedSet: Set<number> = new Set();
      if (deleteTargetIds.length === 1) {
        const res = await fetch(
          `/api/projects/${activeProjectId}/media/${deleteTargetIds[0]}`,
          {
            method: 'DELETE',
            credentials: 'include',
            headers: getAuthHeaders(),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          const ids = Array.isArray(data.deletedIds)
            ? data.deletedIds
            : deleteTargetIds;
          deletedSet = new Set(ids);
        } else {
          showToast(data.error || 'حذف آیتم با خطا روبه‌رو شد.');
          setDeleteBusy(false);
          return;
        }
      } else {
        const res = await fetch(`/api/projects/${activeProjectId}/media`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({ action: 'bulk_delete', ids: deleteTargetIds }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          const ids = Array.isArray(data.deletedIds)
            ? data.deletedIds
            : deleteTargetIds;
          deletedSet = new Set(ids);
        } else {
          showToast(data.error || 'حذف موارد با خطا روبه‌رو شد.');
          setDeleteBusy(false);
          return;
        }
      }

      setItems((prev) => prev.filter((i) => !deletedSet.has(i.id)));
      setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      if (currentFolderId !== null && deletedSet.has(currentFolderId)) {
        setCurrentFolderId(null);
      }
      if (previewItem && deletedSet.has(previewItem.id)) {
        setPreviewItem(null);
      }
      setDeleteTargetIds([]);
      setSelectionMode(false);
      void refreshShares();
      showToast('حذف با موفقیت انجام شد.');
    } catch {
      showToast('خطا در ارتباط با سرور هنگام حذف.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const deletingHasFolder = useMemo(() => {
    const sub = collectSubtreeIds(items, deleteTargetIds);
    return sub.length > deleteTargetIds.length;
  }, [items, deleteTargetIds]);

  const handleCopyMediaItems = useCallback(
    (targets: ProjectMediaItem[]) => {
      if (targets.length === 0) return;
      copyItems(
        targets.map((t) => ({
          sourceKind: 'project',
          sourceProjectId: t.projectId,
          sourceShareId: null,
          itemId: t.id,
          name: t.name,
          kind: t.kind,
          fileCategory: t.fileCategory,
          extension: t.extension,
          sizeBytes: t.sizeBytes,
        }))
      );
      showToast(
        targets.length === 1
          ? `«${targets[0].name}» کپی شد. می‌توانید در پوشه‌های پروژه یا پنجره‌های اشتراکی بچسبانید.`
          : `${formatNumberFa(targets.length)} مورد کپی شد.`
      );
    },
    [copyItems, showToast]
  );

  const handlePasteHere = useCallback(async () => {
    if (!activeProjectId || clipboardItems.length === 0 || pasting) return;
    setPasting(true);
    try {
      const result = await pasteInto({
        destKind: 'project',
        destProjectId: activeProjectId,
        destShareId: null,
        destParentFolderId: currentFolderId,
      });
      if (!result.ok) {
        showToast(result.error || 'چسباندن فایل‌ها انجام نشد.');
        return;
      }
      await fetchMediaItems(activeProjectId, { silent: true });
      const count = result.createdItems?.length ?? clipboardItems.length;
      showToast(`${formatNumberFa(count)} مورد در این پوشه چسبانده شد.`);
    } finally {
      setPasting(false);
    }
  }, [
    activeProjectId,
    clipboardItems.length,
    currentFolderId,
    fetchMediaItems,
    pasteInto,
    pasting,
    showToast,
  ]);

  // Ctrl+C / Ctrl+V support when no modal or floating window is focused
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeWindowId !== null) return;
      if (
        folderModalOpen ||
        createFileModalOpen ||
        uploadModalOpen ||
        editItem ||
        moveTargetIds.length > 0 ||
        deleteTargetIds.length > 0 ||
        previewItem ||
        shareTargetFolder
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'c' && selectedIds.length > 0) {
          e.preventDefault();
          const chosen = items.filter((i) => selectedIds.includes(i.id));
          handleCopyMediaItems(chosen);
        } else if (lower === 'v' && clipboardItems.length > 0) {
          e.preventDefault();
          void handlePasteHere();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeWindowId,
    clipboardItems.length,
    createFileModalOpen,
    deleteTargetIds.length,
    editItem,
    folderModalOpen,
    handleCopyMediaItems,
    handlePasteHere,
    items,
    moveTargetIds.length,
    previewItem,
    selectedIds,
    shareTargetFolder,
    uploadModalOpen,
  ]);

  if (!activeProject) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
        لطفاً ابتدا یک پروژه انتخاب یا ایجاد کنید تا مدیریت فایل‌ها فعال شود.
      </div>
    );
  }

  return (
    <div
      className={`space-y-4 transition-colors ${
        isDraggingOver ? 'rounded-2xl ring-2 ring-sky-600 ring-offset-4' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        const dropped = Array.from(e.dataTransfer.files || []);
        if (dropped.length > 0) {
          openUploadWithFiles(dropped);
        }
      }}
    >
      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-md rounded-xl border border-slate-800 bg-slate-900 px-4 py-3 text-center text-xs font-semibold text-white shadow-xl sm:left-6 sm:right-auto"
        >
          {toastMsg}
        </div>
      )}

      {/* Top Header & Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-extrabold text-slate-900 sm:text-lg">
                فایل‌ها و مستندات پروژه
              </h1>
              {liveConnected && (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <Radio className="h-3 w-3" />
                  همگام‌سازی زنده
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {activeProject.name} · {formatNumberFa(totalFoldersCount)} پوشه ·{' '}
              {formatNumberFa(totalFilesCount)} فایل ·{' '}
              {formatFileSizeFa(totalStorageBytes)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {clipboardItems.length > 0 && (
              <button
                type="button"
                disabled={pasting}
                onClick={() => void handlePasteHere()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <ClipboardPaste className="h-4 w-4 text-sky-700" />
                {pasting
                  ? 'در حال چسباندن...'
                  : `چسباندن اینجا (${formatNumberFa(clipboardItems.length)})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setFolderName('');
                setFolderDesc('');
                setFolderDate(getTodayJalali());
                setFolderError(null);
                setFolderModalOpen(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-4 w-4 text-amber-600" />
              ایجاد پوشه
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateFileType('text');
                setNewFileName('');
                setNewFileDesc('');
                setNewFileDate(getTodayJalali());
                setNewTextContent('');
                setSheetRows([
                  ['عنوان', 'مقدار / تعداد', 'واحد', 'توضیحات'],
                  ['', '', '', ''],
                  ['', '', '', ''],
                ]);
                setCreateFileError(null);
                setCreateFileModalOpen(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-4 w-4 text-sky-700" />
              ایجاد فایل
            </button>
            <button
              type="button"
              onClick={() => openUploadWithFiles([])}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Upload className="h-4 w-4" />
              آپلود فایل
            </button>
          </div>
        </div>

        {/* Breadcrumb Path Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <nav
            aria-label="مسیر پوشه‌ها"
            className="flex flex-wrap items-center gap-1 text-xs"
          >
            <button
              type="button"
              onClick={() => setCurrentFolderId(null)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                currentFolderId === null
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              ریشهٔ پروژه
            </button>
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.id}>
                  <ChevronLeft className="h-3.5 w-3.5 text-slate-400" />
                  <button
                    type="button"
                    onClick={() => setCurrentFolderId(crumb.id)}
                    className={`rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                      isLast
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>

          {currentFolderId !== null && (
            <button
              type="button"
              onClick={() => {
                const parentId =
                  items.find((i) => i.id === currentFolderId)?.parentFolderId ??
                  null;
                setCurrentFolderId(parentId);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              بازگشت به پوشه قبل
            </button>
          )}
        </div>

        {/* Search + Filter + View Controls */}
        <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-xl">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در نام، توضیحات یا فرمت فایل..."
              aria-label="جستجو در فایل‌ها و پوشه‌ها"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2.5 pr-9 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-700 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="پاک کردن جستجو"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {searchQuery.trim().length > 0 && (
              <button
                type="button"
                onClick={() => setSearchAllFolders((v) => !v)}
                className={`rounded-lg border px-2.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  searchAllFolders
                    ? 'border-sky-700 bg-sky-50 text-sky-900'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {searchAllFolders ? 'جستجو در کل پروژه' : 'فقط پوشهٔ فعلی'}
              </button>
            )}

            <select
              aria-label="مرتب‌سازی فایل‌ها"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as MediaSortBy)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 focus:border-sky-700 focus:outline-none"
            >
              <option value="date_desc">جدیدترین تاریخ</option>
              <option value="newest">آخرین ثبت‌شده</option>
              <option value="name_asc">مرتب‌سازی الفبایی</option>
              <option value="size_desc">بیشترین حجم</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setSelectionMode((prev) => !prev);
                setSelectedIds([]);
              }}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                selectionMode
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              انتخاب
            </button>

            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="نمای شبکه‌ای"
                className={`rounded-md p-1.5 ${
                  viewMode === 'grid'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="نمای لیستی"
                className={`rounded-md p-1.5 ${
                  viewMode === 'list'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* File Type Filter Tabs */}
        <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
          {TYPE_FILTER_OPTIONS.map((opt) => {
            const active = typeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Multi-Select Bulk Action Bar */}
      {(selectionMode || selectedIds.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-bold text-sky-950 tabular-nums">
            <span>
              {selectedIds.length > 0
                ? `${formatNumberFa(selectedIds.length)} مورد انتخاب شده`
                : 'روی فایل‌ها یا پوشه‌ها بزنید تا انتخاب شوند'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setSelectedIds(displayedItems.map((i) => i.id))
              }
              className="rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
            >
              انتخاب همه ({formatNumberFa(displayedItems.length)})
            </button>
            {selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const chosen = items.filter((i) =>
                      selectedIds.includes(i.id)
                    );
                    handleCopyMediaItems(chosen);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Copy className="h-3.5 w-3.5 text-sky-700" />
                  کپی ({formatNumberFa(selectedIds.length)})
                </button>
                <button
                  type="button"
                  onClick={() => openMoveModal(selectedIds)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <FolderInput className="h-3.5 w-3.5" />
                  انتقال به پوشه
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTargetIds(selectedIds)}
                  className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  حذف ({formatNumberFa(selectedIds.length)})
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectionMode(false);
                setSelectedIds([]);
              }}
              className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              بستن انتخاب
            </button>
          </div>
        </div>
      )}

      {/* Drag & Drop Banner */}
      {isDraggingOver && (
        <div className="rounded-xl border-2 border-dashed border-sky-600 bg-sky-50 p-6 text-center text-sm font-bold text-sky-900">
          فایل‌ها را اینجا رها کنید تا در این پوشه بارگذاری شوند
        </div>
      )}

      {/* Main Content Area */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="h-24 rounded-lg bg-slate-100" />
              <div className="mt-3 h-3.5 w-2/3 rounded bg-slate-100" />
              <div className="mt-2 h-3 w-1/2 rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-xs font-semibold text-red-800">
          {loadError}
        </div>
      ) : displayedItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-sm font-bold text-slate-900">
            {searchQuery.trim() || typeFilter !== 'all'
              ? 'فایل یا پوشه‌ای با این مشخصات یافت نشد'
              : 'این پوشه هنوز خالی است'}
          </h2>
          <p className="mt-1 text-xs leading-6 text-slate-500">
            {searchQuery.trim() || typeFilter !== 'all'
              ? 'عبارت جستجو یا فیلتر نوع فایل را تغییر دهید.'
              : 'می‌توانید تصویر، PDF، فایل اکسل و اسناد پروژه را بارگذاری کنید یا پوشه و یادداشت جدید بسازید. برای دسترسی سریع به گزینه‌ها، روی دکمه ⋮ یا با کلیک راست (و نگه داشتن روی موبایل) منو را باز کنید.'}
          </p>
          {!searchQuery.trim() && typeFilter === 'all' && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => openUploadWithFiles([])}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Upload className="h-4 w-4" />
                آپلود اولین فایل
              </button>
              <button
                type="button"
                onClick={() => {
                  setFolderName('');
                  setFolderDesc('');
                  setFolderDate(getTodayJalali());
                  setFolderError(null);
                  setFolderModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <FolderPlus className="h-4 w-4 text-amber-600" />
                ایجاد پوشه
              </button>
            </div>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {displayedItems.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            const childCount =
              item.kind === 'folder' ? (folderChildCounts.get(item.id) ?? 0) : 0;
            const folderShare =
              item.kind === 'folder'
                ? getShareForFolder(item.projectId, item.id)
                : undefined;
            const thumbUrl =
              item.kind === 'file' && item.fileCategory === 'image'
                ? `/api/projects/${item.projectId}/media/${item.id}/file`
                : null;
            const locationNote =
              searchQuery.trim() && searchAllFolders
                ? getFolderPathLabel(items, item.parentFolderId)
                : null;

            return (
              <div
                key={item.id}
                onClick={() => handleItemClick(item)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openContextPanel(item, e.clientX, e.clientY);
                }}
                onPointerDown={(e) => handlePointerDownItem(item, e)}
                onPointerMove={handlePointerMoveItem}
                onPointerUp={clearLongPress}
                onPointerCancel={clearLongPress}
                className={`group relative flex cursor-pointer select-none flex-col overflow-hidden rounded-xl border bg-white transition-colors ${
                  isSelected
                    ? 'border-sky-600 ring-2 ring-sky-200'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Selection checkbox in selection mode */}
                {selectionMode && (
                  <button
                    type="button"
                    aria-label={isSelected ? 'لغو انتخاب' : 'انتخاب آیتم'}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelectItem(item.id);
                    }}
                    className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white/95 shadow-sm"
                  >
                    {isSelected ? (
                      <Check className="h-4 w-4 text-sky-700" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-400" />
                    )}
                  </button>
                )}

                {/* Thumbnail / Icon Preview Area */}
                <div className="relative flex h-36 items-center justify-center overflow-hidden border-b border-slate-100 bg-slate-50">
                  {thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl}
                      alt={item.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1.5">
                      <MediaTypeIcon
                        category={item.fileCategory}
                        className="h-10 w-10"
                      />
                      {item.extension && (
                        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                          {item.extension}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Accessible ⋮ Trigger Button (>=44px mobile touch hitbox) */}
                  <button
                    type="button"
                    aria-label={`گزینه‌های ${item.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      openContextPanel(item, rect.left, rect.bottom + 4);
                    }}
                    className="absolute left-1.5 top-1.5 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-white/90 text-slate-600 shadow-sm hover:bg-white hover:text-slate-900"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                </div>

                {/* Card Body */}
                <div className="flex flex-1 flex-col justify-between p-3.5">
                  <div>
                    <div className="truncate text-sm font-bold text-slate-900">
                      {item.name}
                    </div>
                    {folderShare && (
                      <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                        <Share2 className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          اشتراک زنده ({formatNumberFa(folderShare.shares.length)}{' '}
                          نفر)
                        </span>
                      </div>
                    )}
                    {item.description && (
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600">
                        {item.description}
                      </p>
                    )}
                    {locationNote && (
                      <div className="mt-1 truncate text-[11px] text-sky-800">
                        مسیر: {locationNote}
                      </div>
                    )}
                  </div>

                  {/* Clean Metadata Row (zero static pill capsules) */}
                  <div className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500 tabular-nums">
                    <span>{formatJalaliDisplay(item.dateJalali)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {item.kind === 'folder'
                        ? `${formatNumberFa(childCount)} مورد`
                        : formatFileSizeFa(item.sizeBytes)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {item.kind === 'folder'
                        ? 'پوشه'
                        : item.extension
                          ? item.extension.toUpperCase()
                          : getMediaCategoryLabel(item.fileCategory)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List / Table View */
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {displayedItems.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            const childCount =
              item.kind === 'folder' ? (folderChildCounts.get(item.id) ?? 0) : 0;
            const folderShare =
              item.kind === 'folder'
                ? getShareForFolder(item.projectId, item.id)
                : undefined;
            const locationNote =
              searchQuery.trim() && searchAllFolders
                ? getFolderPathLabel(items, item.parentFolderId)
                : null;

            return (
              <div
                key={item.id}
                onClick={() => handleItemClick(item)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openContextPanel(item, e.clientX, e.clientY);
                }}
                onPointerDown={(e) => handlePointerDownItem(item, e)}
                onPointerMove={handlePointerMoveItem}
                onPointerUp={clearLongPress}
                onPointerCancel={clearLongPress}
                className={`flex cursor-pointer select-none items-center justify-between gap-3 px-3 py-2.5 transition-colors sm:px-4 ${
                  isSelected ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {selectionMode && (
                    <button
                      type="button"
                      aria-label={isSelected ? 'لغو انتخاب' : 'انتخاب آیتم'}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectItem(item.id);
                      }}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 shrink-0"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-sky-700" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-400" />
                      )}
                    </button>
                  )}

                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    {item.kind === 'file' && item.fileCategory === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`/api/projects/${item.projectId}/media/${item.id}/file`}
                        alt={item.name}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <MediaTypeIcon
                        category={item.fileCategory}
                        className="h-5 w-5"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate text-xs font-bold text-slate-900 sm:text-sm">
                        {item.name}
                      </span>
                      {folderShare && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 shrink-0">
                          <Share2 className="h-3 w-3" />
                          اشتراک زنده ({formatNumberFa(folderShare.shares.length)})
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 tabular-nums">
                      <span>{formatJalaliDisplay(item.dateJalali)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.kind === 'folder'
                          ? `${formatNumberFa(childCount)} مورد`
                          : formatFileSizeFa(item.sizeBytes)}
                      </span>
                      {item.extension && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="uppercase">{item.extension}</span>
                        </>
                      )}
                      {locationNote && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-800">{locationNote}</span>
                        </>
                      )}
                    </div>
                    {item.description && (
                      <div className="mt-0.5 truncate text-[11px] text-slate-600">
                        {item.description}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {item.kind === 'file' && (
                    <button
                      type="button"
                      aria-label={`دانلود ${item.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownload(item);
                      }}
                      className="hidden min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 sm:inline-flex"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`گزینه‌های ${item.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      openContextPanel(item, rect.left, rect.bottom + 4);
                    }}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Context Action Menu (Desktop floating + Mobile bottom sheet) */}
      {contextMenu && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/35 sm:bg-transparent"
          onClick={() => setContextMenu(null)}
        >
          <div
            role="menu"
            aria-label={`عملیات ${contextMenu.item.name}`}
            onClick={(e) => e.stopPropagation()}
            style={
              typeof window !== 'undefined' && window.innerWidth >= 640
                ? { top: contextMenu.y, left: contextMenu.x }
                : undefined
            }
            className="fixed inset-x-0 bottom-0 rounded-t-3xl border-t border-slate-200 bg-white p-3 pb-6 shadow-2xl sm:inset-auto sm:w-60 sm:rounded-xl sm:border sm:p-1.5"
          >
            {/* Mobile grab handle & title */}
            <div className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />
            <div className="mb-1.5 border-b border-slate-100 px-3 py-2 sm:py-1.5">
              <div className="truncate text-xs font-bold text-slate-900">
                {contextMenu.item.name}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                {getMediaCategoryLabel(contextMenu.item.fileCategory)}
                {contextMenu.item.kind === 'file'
                  ? ` · ${formatFileSizeFa(contextMenu.item.sizeBytes)}`
                  : ''}
              </div>
            </div>

            <div className="space-y-0.5 text-xs">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setSelectionMode(true);
                  setSelectedIds((prev) =>
                    prev.includes(target.id) ? prev : [...prev, target.id]
                  );
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
              >
                <CheckSquare className="h-4 w-4 text-sky-700" />
                انتخاب
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  if (target.kind === 'folder') {
                    setCurrentFolderId(target.id);
                    setSearchQuery('');
                  } else {
                    setPreviewItem(target);
                  }
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
              >
                <FolderOpen className="h-4 w-4 text-slate-600" />
                {contextMenu.item.kind === 'folder'
                  ? 'باز کردن پوشه'
                  : 'پیش‌نمایش فایل'}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  handleCopyMediaItems([target]);
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
              >
                <Copy className="h-4 w-4 text-sky-700" />
                کپی
              </button>

              {contextMenu.item.kind === 'folder' && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const target = contextMenu.item;
                      setContextMenu(null);
                      setShareTargetFolder(target);
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
                  >
                    <Share2 className="h-4 w-4 text-emerald-700" />
                    {getShareForFolder(
                      contextMenu.item.projectId,
                      contextMenu.item.id
                    )
                      ? 'تنظیمات اشتراک زنده پوشه'
                      : 'اشتراک‌گذاری پوشه'}
                  </button>
                  {(() => {
                    const existing = getShareForFolder(
                      contextMenu.item.projectId,
                      contextMenu.item.id
                    );
                    if (!existing) return null;
                    return (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setContextMenu(null);
                          openShareWindow(existing.id, existing.title);
                        }}
                        className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
                      >
                        <ExternalLink className="h-4 w-4 text-sky-700" />
                        باز کردن در پنجره اشتراکی
                      </button>
                    );
                  })()}
                </>
              )}

              {contextMenu.item.kind === 'file' && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const target = contextMenu.item;
                      setContextMenu(null);
                      handleDownload(target);
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
                  >
                    <Download className="h-4 w-4 text-slate-600" />
                    دانلود
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const target = contextMenu.item;
                      setContextMenu(null);
                      void handleShare(target);
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
                  >
                    <Share2 className="h-4 w-4 text-slate-600" />
                    اشتراک‌گذاری فایل
                  </button>
                </>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  openEditModal(target);
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
              >
                <Edit3 className="h-4 w-4 text-slate-600" />
                ویرایش نام و توضیحات
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  openMoveModal([target.id]);
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-medium text-slate-800 hover:bg-slate-100"
              >
                <FolderInput className="h-4 w-4 text-slate-600" />
                انتقال به پوشه
              </button>

              <div className="my-1 border-t border-slate-100" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setDeleteTargetIds([target.id]);
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right font-semibold text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" />
                حذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Folder Modal */}
      {folderModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-950/50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-folder-title"
          onClick={() => setFolderModalOpen(false)}
        >
          <form
            onSubmit={handleCreateFolder}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2
                id="create-folder-title"
                className="text-sm font-extrabold text-slate-900"
              >
                ایجاد پوشهٔ جدید
              </h2>
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                aria-label="بستن"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {folderError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {folderError}
              </div>
            )}

            <div>
              <label
                htmlFor="folder-name-input"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                نام پوشه <span className="text-red-600">*</span>
              </label>
              <input
                id="folder-name-input"
                type="text"
                required
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder="مثلاً: نقشه‌های معماری یا فاکتورهای اسکلت"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <JalaliDatePicker
                id="folder-date-picker"
                label="تاریخ"
                value={folderDate}
                onChange={setFolderDate}
              />
            </div>

            <div>
              <label
                htmlFor="folder-desc-input"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                توضیحات (اختیاری)
              </label>
              <textarea
                id="folder-desc-input"
                rows={3}
                value={folderDesc}
                onChange={(e) => setFolderDesc(e.target.value)}
                placeholder="توضیح مختصر دربارهٔ محتوای این پوشه..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={folderSaving}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {folderSaving ? 'در حال ایجاد...' : 'ایجاد پوشه'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create File In-App Modal (TXT / XLSX) */}
      {createFileModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-950/50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-file-title"
          onClick={() => setCreateFileModalOpen(false)}
        >
          <form
            onSubmit={handleCreateInAppFile}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-5 sm:py-3.5">
              <h2
                id="create-file-title"
                className="text-sm font-extrabold text-slate-900"
              >
                ایجاد فایل جدید و ثبت اطلاعات
              </h2>
              <button
                type="button"
                onClick={() => setCreateFileModalOpen(false)}
                aria-label="بستن"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {createFileError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {createFileError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCreateFileType('text')}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-bold ${
                    createFileType === 'text'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <FileText className="h-4 w-4" />
                  فایل متنی / یادداشت (.txt)
                </button>
                <button
                  type="button"
                  onClick={() => setCreateFileType('sheet')}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-bold ${
                    createFileType === 'sheet'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  جدول اکسل (.xlsx)
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="create-file-name"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    نام فایل <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="create-file-name"
                    type="text"
                    required
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder={
                      createFileType === 'text'
                        ? 'مثلاً: صورت‌جلسه تحویل کارگاه'
                        : 'مثلاً: لیست مصالح مورد نیاز'
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>

                <div>
                  <JalaliDatePicker
                    id="create-file-date"
                    label="تاریخ"
                    value={newFileDate}
                    onChange={setNewFileDate}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="create-file-desc"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  توضیحات (اختیاری)
                </label>
                <input
                  id="create-file-desc"
                  type="text"
                  value={newFileDesc}
                  onChange={(e) => setNewFileDesc(e.target.value)}
                  placeholder="توضیح مختصر برای جستجوی سریع‌تر..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              {createFileType === 'text' ? (
                <div>
                  <label
                    htmlFor="create-file-text-body"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    محتوای فایل <span className="text-red-600">*</span>
                  </label>
                  <textarea
                    id="create-file-text-body"
                    rows={8}
                    value={newTextContent}
                    onChange={(e) => setNewTextContent(e.target.value)}
                    placeholder="متن گزارش، صورت‌جلسه یا یادداشت خود را بنویسید..."
                    className="w-full rounded-lg border border-slate-300 p-3 text-xs leading-6 text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      داده‌های جدول اکسل
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSheetRows((prev) => [
                          ...prev,
                          new Array(prev[0]?.length || 4).fill(''),
                        ])
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      + افزودن ردیف
                    </button>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="min-w-full border-collapse text-xs">
                      <tbody>
                        {sheetRows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={rIdx === 0 ? 'bg-slate-100' : 'bg-white'}
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="border-b border-l border-slate-200 p-1"
                              >
                                <input
                                  type="text"
                                  value={cell}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSheetRows((prev) =>
                                      prev.map((r, ri) =>
                                        ri === rIdx
                                          ? r.map((c, ci) =>
                                              ci === cIdx ? val : c
                                            )
                                          : r
                                      )
                                    );
                                  }}
                                  placeholder={
                                    rIdx === 0 ? `ستون ${formatNumberFa(cIdx + 1)}` : ''
                                  }
                                  className={`w-full min-w-[90px] rounded px-2 py-1 text-xs focus:bg-sky-50 focus:outline-none ${
                                    rIdx === 0
                                      ? 'font-bold text-slate-900'
                                      : 'text-slate-800'
                                  }`}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => setCreateFileModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={createFileSaving}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {createFileSaving ? 'در حال ذخیره...' : 'ایجاد و ذخیره فایل'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload Files Modal */}
      {uploadModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-950/50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="upload-media-title"
          onClick={() => setUploadModalOpen(false)}
        >
          <form
            onSubmit={handleUploadSubmit}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-5 sm:py-3.5">
              <h2
                id="upload-media-title"
                className="text-sm font-extrabold text-slate-900"
              >
                آپلود فایل به پروژه
              </h2>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                aria-label="بستن"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {uploadError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {uploadError}
                </div>
              )}

              <div>
                <label
                  htmlFor="media-file-input"
                  className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition-colors hover:border-sky-600 hover:bg-sky-50/40"
                >
                  <Upload className="h-7 w-7 text-slate-500" />
                  <span className="text-xs font-bold text-slate-800">
                    برای انتخاب فایل(ها) کلیک کنید
                  </span>
                  <span className="text-[11px] text-slate-500">
                    پشتیبانی از تصویر (JPG, PNG, WebP, GIF)، PDF، اکسل (XLSX, XLS, CSV)، ورد، متن، صوت، ویدئو، ZIP و CAD (حداکثر ۱۲ مگابایت)
                  </span>
                  <input
                    id="media-file-input"
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.xlsx,.xls,.csv,.txt,.doc,.docx,.rtf,.odt,.mp3,.m4a,.wav,.ogg,.aac,.flac,.webm,.mp4,.mov,.m4v,.zip,.rar,.7z,.dwg,.dxf,.ppt,.pptx"
                    className="sr-only"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length > 0) {
                        setQueuedFiles(picked);
                        if (picked.length === 1 && !uploadName.trim()) {
                          setUploadName(stripFileExtension(picked[0].name));
                        }
                      }
                    }}
                  />
                </label>
              </div>

              {queuedFiles.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-bold text-slate-700 tabular-nums">
                    {formatNumberFa(queuedFiles.length)} فایل انتخاب شده:
                  </div>
                  <div className="max-h-28 space-y-1 overflow-y-auto">
                    {queuedFiles.map((f, idx) => (
                      <div
                        key={`${f.name}-${idx}`}
                        className="flex items-center justify-between gap-2 text-xs text-slate-700"
                      >
                        <span className="truncate">{f.name}</span>
                        <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">
                          {formatFileSizeFa(f.size)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {queuedFiles.length <= 1 && (
                <div>
                  <label
                    htmlFor="upload-name-input"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    نام نمایشی فایل (اختیاری — پیش‌فرض نام فایل)
                  </label>
                  <input
                    id="upload-name-input"
                    type="text"
                    value={uploadName}
                    onChange={(e) => setUploadName(e.target.value)}
                    placeholder="مثلاً: نقشه فاز ۲ برق"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <JalaliDatePicker
                  id="upload-date-picker"
                  label="تاریخ فایل"
                  value={uploadDate}
                  onChange={setUploadDate}
                />
              </div>

              <div>
                <label
                  htmlFor="upload-desc-input"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  توضیحات (اختیاری)
                </label>
                <textarea
                  id="upload-desc-input"
                  rows={2}
                  value={uploadDesc}
                  onChange={(e) => setUploadDesc(e.target.value)}
                  placeholder="توضیحات، شماره قرارداد یا نکات مرتبط برای جستجو..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={uploadSaving || queuedFiles.length === 0}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {uploadSaving ? 'در حال آپلود...' : 'شروع آپلود'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Metadata Modal */}
      {editItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-950/50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-media-title"
          onClick={() => setEditItem(null)}
        >
          <form
            onSubmit={handleSaveEditMetadata}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2
                id="edit-media-title"
                className="text-sm font-extrabold text-slate-900"
              >
                ویرایش مشخصات {editItem.kind === 'folder' ? 'پوشه' : 'فایل'}
              </h2>
              <button
                type="button"
                onClick={() => setEditItem(null)}
                aria-label="بستن"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {editError}
              </div>
            )}

            <div>
              <label
                htmlFor="edit-media-name"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                نام <span className="text-red-600">*</span>
              </label>
              <input
                id="edit-media-name"
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <JalaliDatePicker
                id="edit-media-date"
                label="تاریخ"
                value={editDate}
                onChange={setEditDate}
              />
            </div>

            <div>
              <label
                htmlFor="edit-media-desc"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                توضیحات
              </label>
              <textarea
                id="edit-media-desc"
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {editSaving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move to Folder Modal */}
      {moveTargetIds.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-950/50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-media-title"
          onClick={() => setMoveTargetIds([])}
        >
          <form
            onSubmit={handleConfirmMove}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2
                id="move-media-title"
                className="text-sm font-extrabold text-slate-900"
              >
                انتقال به پوشه ({formatNumberFa(moveTargetIds.length)} مورد)
              </h2>
              <button
                type="button"
                onClick={() => setMoveTargetIds([])}
                aria-label="بستن"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {moveError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {moveError}
              </div>
            )}

            <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
              <button
                type="button"
                onClick={() => setMoveDestFolderId(null)}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-right text-xs font-semibold ${
                  moveDestFolderId === null
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FolderOpen className="h-4 w-4" />
                ریشهٔ پروژه
              </button>

              {allFolders.map((folder) => {
                const invalidTarget = moveTargetIds.some((id) => {
                  const moving = items.find((i) => i.id === id);
                  return (
                    moving?.kind === 'folder' &&
                    isDescendantOrSelfFolder(items, folder.id, moving.id)
                  );
                });
                return (
                  <button
                    key={folder.id}
                    type="button"
                    disabled={invalidTarget}
                    onClick={() => setMoveDestFolderId(folder.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-right text-xs font-semibold disabled:opacity-40 ${
                      moveDestFolderId === folder.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                      <span className="truncate">{folder.name}</span>
                    </span>
                    <span className="truncate text-[10px] opacity-70">
                      {getFolderPathLabel(items, folder.parentFolderId)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveTargetIds([])}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={moveSaving}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {moveSaving ? 'در حال انتقال...' : 'انتقال به اینجا'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Preview Modal */}
      <MediaPreviewModal
        open={Boolean(previewItem)}
        item={previewItem}
        previewSiblings={previewableSiblings}
        authHeaders={getAuthHeaders()}
        onSelectSibling={setPreviewItem}
        onClose={() => setPreviewItem(null)}
        onDownload={handleDownload}
        onShare={(item) => void handleShare(item)}
        onEditMetadata={openEditModal}
        onSaveTextContent={handleSaveInlineTextContent}
      />

      {/* Live Folder Sharing Modal */}
      <ShareFolderModal
        open={Boolean(shareTargetFolder)}
        projectId={activeProjectId}
        projectName={activeProject.name}
        folderId={shareTargetFolder?.id ?? null}
        folderName={shareTargetFolder?.name ?? ''}
        existingShare={
          shareTargetFolder
            ? (getShareForFolder(
                shareTargetFolder.projectId,
                shareTargetFolder.id
              ) ?? null)
            : null
        }
        onClose={() => setShareTargetFolder(null)}
        onSaved={() => {
          void refreshShares();
          showToast('تنظیمات اشتراک‌گذاری زنده پوشه ذخیره شد.');
        }}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={deleteTargetIds.length > 0}
        title="تأیید حذف"
        description={
          deletingHasFolder
            ? `آیا از حذف ${formatNumberFa(deleteTargetIds.length)} مورد انتخاب‌شده اطمینان دارید؟ توجه کنید که با حذف پوشه، تمامی فایل‌ها و زیرپوشه‌های داخل آن نیز برای همیشه پاک می‌شوند.`
            : `آیا از حذف ${formatNumberFa(deleteTargetIds.length)} مورد انتخاب‌شده اطمینان دارید؟ این عملیات قابل بازگشت نیست.`
        }
        confirmLabel={deleteBusy ? 'در حال حذف...' : 'بله، حذف شود'}
        tone="danger"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleteBusy) setDeleteTargetIds([]);
        }}
      />
    </div>
  );
}
