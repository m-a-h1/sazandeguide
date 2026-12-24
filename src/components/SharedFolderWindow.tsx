'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  MoreVertical,
  Radio,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  useSharedFolders,
  type OpenSharedWindowState,
} from '../context/SharedFoldersContext';
import type {
  MediaClipboardItem,
  MediaFileCategory,
  ProjectMediaItem,
  SharedFolderSummary,
} from '../types/app';
import { formatJalaliDisplay, getTodayJalali } from '../utils/jalali';
import { formatNumberFa } from '../utils/pricing';
import {
  collectSubtreeIds,
  filterAndSortMediaItems,
  formatFileSizeFa,
  getFolderBreadcrumbs,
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

const TYPE_FILTER_OPTIONS: Array<{ id: MediaTypeFilter; label: string }> = [
  { id: 'all', label: 'همه' },
  { id: 'folder', label: 'پوشه‌ها' },
  { id: 'image', label: 'تصاویر' },
  { id: 'pdf', label: 'PDF' },
  { id: 'spreadsheet', label: 'اکسل و جدول' },
  { id: 'document', label: 'اسناد متنی' },
  { id: 'other', label: 'سایر' },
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

function toClipboardItem(
  shareId: number,
  item: ProjectMediaItem
): MediaClipboardItem {
  return {
    sourceKind: 'shared',
    sourceProjectId: item.projectId,
    sourceShareId: shareId,
    itemId: item.id,
    kind: item.kind,
    name: item.name,
    fileCategory: item.fileCategory,
    extension: item.extension,
    sizeBytes: item.sizeBytes,
  };
}

interface SharedFolderWindowItemProps {
  win: OpenSharedWindowState;
  windowIndex: number;
}

function SharedFolderWindowItem({
  win,
  windowIndex,
}: SharedFolderWindowItemProps) {
  const { getAuthHeaders } = useAuth();
  const {
    activeWindowId,
    closeShareWindow,
    toggleMinimizeShareWindow,
    toggleMaximizeShareWindow,
    focusShareWindow,
    clipboardItems,
    copyItems,
    pasteInto,
    subscribeToShare,
    liveConnected,
  } = useSharedFolders();

  const { shareId } = win;
  const isFocused = activeWindowId === shareId && !win.minimized;

  // Data state
  const [share, setShare] = useState<SharedFolderSummary | null>(null);
  const [rootFolderId, setRootFolderId] = useState<number | null>(null);
  const [items, setItems] = useState<ProjectMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [revokedNotice, setRevokedNotice] = useState<string | null>(null);
  const [liveSyncNotice, setLiveSyncNotice] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Navigation & filter state
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<MediaTypeFilter>('all');
  const [sortBy, setSortBy] = useState<MediaSortBy>('date_desc');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Selection
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Drag & Drop upload
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Window position (desktop floating offset)
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({
    x: (windowIndex % 4) * 24,
    y: (windowIndex % 4) * 20,
  });
  const dragStartRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  // Preview modal
  const [previewItem, setPreviewItem] = useState<ProjectMediaItem | null>(null);

  // Context menu
  const [contextMenu, setContextMenu] = useState<{
    item: ProjectMediaItem;
    x: number;
    y: number;
  } | null>(null);

  // Create Folder Modal
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderDesc, setFolderDesc] = useState('');
  const [folderDate, setFolderDate] = useState(() => getTodayJalali());
  const [folderSaving, setFolderSaving] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  // Create File Modal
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

  // Edit Item Modal
  const [editItem, setEditItem] = useState<ProjectMediaItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDate, setEditDate] = useState(() => getTodayJalali());
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Move Item Modal
  const [moveTargetIds, setMoveTargetIds] = useState<number[]>([]);
  const [moveDestFolderId, setMoveDestFolderId] = useState<number | null>(null);
  const [moveSaving, setMoveSaving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  // Confirm Delete Modal
  const [deleteTargetIds, setDeleteTargetIds] = useState<number[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [pasting, setPasting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    if (!liveSyncNotice) return;
    const t = window.setTimeout(() => setLiveSyncNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [liveSyncNotice]);

  const loadContents = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch(`/api/shared-folders/${shareId}`, {
          credentials: 'include',
          cache: 'no-store',
          headers: getAuthHeaders(),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          if (res.status === 404 || res.status === 403) {
            setRevokedNotice(
              data?.error || 'دسترسی به این پوشه اشتراکی لغو یا حذف شده است.'
            );
          } else {
            setLoadError(data?.error || 'خطا در بارگذاری پوشه اشتراکی.');
          }
          return;
        }
        setRevokedNotice(null);
        setShare(data.share as SharedFolderSummary);
        const loadedRoot = Number(
          data.rootFolderId ?? data.share?.sourceFolderId
        );
        setRootFolderId(loadedRoot);
        const loadedItems = Array.isArray(data.items)
          ? (data.items as ProjectMediaItem[])
          : [];
        setItems(loadedItems);

        setCurrentFolderId((prev) => {
          if (prev === null || prev === loadedRoot) return loadedRoot;
          const stillExists = loadedItems.some(
            (i) => i.id === prev && i.kind === 'folder'
          );
          return stillExists ? prev : loadedRoot;
        });

        setPreviewItem((prev) => {
          if (!prev) return null;
          return loadedItems.find((i) => i.id === prev.id) ?? null;
        });
      } catch {
        setLoadError('ارتباط با سرور برقرار نشد.');
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [shareId, getAuthHeaders]
  );

  useEffect(() => {
    void loadContents();
  }, [loadContents]);

  // Live bidirectional SSE subscription
  useEffect(() => {
    return subscribeToShare(shareId, (ev) => {
      if (ev.reason === 'unshared' || ev.reason === 'source_deleted') {
        setRevokedNotice(
          ev.reason === 'source_deleted'
            ? 'پوشه اصلی توسط مالک حذف شد.'
            : 'اشتراک‌گذاری این پوشه توسط مالک لغو شد.'
        );
        return;
      }
      setLiveSyncNotice(
        ev.actorName
          ? `همگام‌سازی زنده (${ev.actorName})`
          : 'همگام‌سازی زنده انجام شد'
      );
      void loadContents({ silent: true });
    });
  }, [shareId, subscribeToShare, loadContents]);

  // Desktop Window Dragging
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      setDragOffset({
        x: start.origX + (e.clientX - start.startX),
        y: start.origY + (e.clientY - start.startY),
      });
    };
    const onUp = () => {
      dragStartRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const canEdit = Boolean(
    share && (share.myPermission === 'owner' || share.myPermission === 'edit')
  );

  const activeParentId = currentFolderId ?? rootFolderId;

  const breadcrumbs = useMemo(() => {
    if (!rootFolderId) return [];
    const subCrumbs =
      activeParentId && activeParentId !== rootFolderId
        ? getFolderBreadcrumbs(items, activeParentId)
        : [];
    return [
      { id: rootFolderId, name: share?.title || win.title || 'ریشه اشتراک' },
      ...subCrumbs,
    ];
  }, [rootFolderId, activeParentId, items, share?.title, win.title]);

  const displayedItems = useMemo(() => {
    if (!activeParentId) return [];
    return filterAndSortMediaItems({
      items,
      currentFolderId: activeParentId,
      searchQuery,
      searchAllFolders: true,
      typeFilter,
      sortBy,
    });
  }, [items, activeParentId, searchQuery, typeFilter, sortBy]);

  const previewSiblings = useMemo(
    () => displayedItems.filter((i) => i.kind === 'file'),
    [displayedItems]
  );

  const selectedItems = useMemo(
    () => items.filter((i) => selectedIds.includes(i.id)),
    [items, selectedIds]
  );

  const toggleSelectId = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const navigateUp = () => {
    if (!rootFolderId || !activeParentId || activeParentId === rootFolderId) {
      return;
    }
    const cur = items.find((i) => i.id === activeParentId && i.kind === 'folder');
    if (cur && cur.parentFolderId) {
      const parentInSubtree =
        cur.parentFolderId === rootFolderId ||
        items.some((i) => i.id === cur.parentFolderId && i.kind === 'folder');
      setCurrentFolderId(parentInSubtree ? cur.parentFolderId : rootFolderId);
    } else {
      setCurrentFolderId(rootFolderId);
    }
    setSelectedIds([]);
  };

  const handleCopySingle = (item: ProjectMediaItem) => {
    copyItems([toClipboardItem(shareId, item)]);
    showToast(`«${item.name}» کپی شد. می‌توانید در پوشه دلخواه بچسبانید.`);
  };

  const handleCopySelected = useCallback(() => {
    if (selectedItems.length === 0) return;
    copyItems(selectedItems.map((i) => toClipboardItem(shareId, i)));
    showToast(
      `${formatNumberFa(selectedItems.length)} مورد کپی شد. آماده چسباندن در پوشه‌ها.`
    );
  }, [selectedItems, copyItems, shareId, showToast]);

  const handlePasteHere = useCallback(async () => {
    if (!canEdit || !activeParentId || clipboardItems.length === 0) return;
    setPasting(true);
    const res = await pasteInto({
      destKind: 'shared',
      destProjectId: share?.sourceProjectId ?? null,
      destShareId: shareId,
      destParentFolderId: activeParentId,
    });
    setPasting(false);
    if (!res.ok) {
      showToast(res.error || 'چسباندن فایل‌ها انجام نشد.');
      return;
    }
    await loadContents({ silent: true });
    showToast('فایل‌های کپی‌شده با موفقیت چسبانده شدند.');
  }, [
    canEdit,
    activeParentId,
    clipboardItems.length,
    pasteInto,
    share?.sourceProjectId,
    shareId,
    loadContents,
    showToast,
  ]);

  // Keyboard shortcuts for active window (Ctrl+C, Ctrl+V, Delete)
  useEffect(() => {
    if (!isFocused || revokedNotice) return;
    const anyModalOpen =
      Boolean(previewItem) ||
      folderModalOpen ||
      createFileModalOpen ||
      uploadModalOpen ||
      Boolean(editItem) ||
      moveTargetIds.length > 0 ||
      deleteTargetIds.length > 0;
    if (anyModalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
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

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (selectedItems.length > 0) {
          e.preventDefault();
          handleCopySelected();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (canEdit && clipboardItems.length > 0) {
          e.preventDefault();
          void handlePasteHere();
        }
      } else if (e.key === 'Delete' && canEdit && selectedIds.length > 0) {
        e.preventDefault();
        setDeleteTargetIds(selectedIds);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isFocused,
    revokedNotice,
    previewItem,
    folderModalOpen,
    createFileModalOpen,
    uploadModalOpen,
    editItem,
    moveTargetIds.length,
    deleteTargetIds.length,
    selectedItems.length,
    selectedIds,
    canEdit,
    clipboardItems.length,
    handleCopySelected,
    handlePasteHere,
  ]);

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu]);

  const handleDownload = (item: ProjectMediaItem) => {
    if (item.kind !== 'file') return;
    const url = `/api/shared-folders/${shareId}/items/${item.id}/file?download=1`;
    const link = document.createElement('a');
    link.href = url;
    link.download = item.fileName || item.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !activeParentId) return;
    if (!folderName.trim()) {
      setFolderError('نام پوشه را وارد کنید.');
      return;
    }
    setFolderSaving(true);
    setFolderError(null);
    try {
      const res = await fetch(`/api/shared-folders/${shareId}/items`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          action: 'folder',
          parentFolderId: activeParentId,
          name: folderName.trim(),
          description: folderDesc.trim(),
          dateJalali: folderDate,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFolderError(data?.error || 'ایجاد پوشه انجام نشد.');
        return;
      }
      setFolderModalOpen(false);
      setFolderName('');
      setFolderDesc('');
      await loadContents({ silent: true });
      showToast('پوشه جدید ایجاد و همگام‌سازی شد.');
    } catch {
      setFolderError('خطا در ارتباط با سرور.');
    } finally {
      setFolderSaving(false);
    }
  };

  const handleCreateInAppFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !activeParentId) return;
    if (!newFileName.trim()) {
      setCreateFileError('نام فایل را وارد کنید.');
      return;
    }
    setCreateFileSaving(true);
    setCreateFileError(null);
    try {
      const payload =
        createFileType === 'text'
          ? {
              action: 'create_text',
              parentFolderId: activeParentId,
              name: newFileName.trim(),
              description: newFileDesc.trim(),
              dateJalali: newFileDate,
              content: newTextContent,
            }
          : {
              action: 'create_sheet',
              parentFolderId: activeParentId,
              name: newFileName.trim(),
              description: newFileDesc.trim(),
              dateJalali: newFileDate,
              rows: sheetRows,
            };
      const res = await fetch(`/api/shared-folders/${shareId}/items`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCreateFileError(data?.error || 'ثبت فایل انجام نشد.');
        return;
      }
      setCreateFileModalOpen(false);
      setNewFileName('');
      setNewFileDesc('');
      setNewTextContent('');
      await loadContents({ silent: true });
      showToast('فایل جدید ایجاد و همگام‌سازی شد.');
    } catch {
      setCreateFileError('خطا در ارتباط با سرور.');
    } finally {
      setCreateFileSaving(false);
    }
  };

  const openUploadModalForFiles = (files: File[]) => {
    if (!canEdit || files.length === 0) return;
    const validSized = files.filter((f) => f.size <= MAX_PROJECT_MEDIA_BYTES);
    if (validSized.length === 0) {
      showToast('حجم فایل انتخابی نباید بیشتر از ۱۲ مگابایت باشد.');
      return;
    }
    setQueuedFiles(validSized);
    setUploadName(
      validSized.length === 1 ? stripFileExtension(validSized[0].name) : ''
    );
    setUploadDesc('');
    setUploadDate(getTodayJalali());
    setUploadError(null);
    setUploadModalOpen(true);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !activeParentId || queuedFiles.length === 0) return;
    setUploadSaving(true);
    setUploadError(null);
    try {
      for (let i = 0; i < queuedFiles.length; i += 1) {
        const f = queuedFiles[i];
        const fd = new FormData();
        fd.append('file', f);
        fd.append('parentFolderId', String(activeParentId));
        fd.append(
          'name',
          queuedFiles.length === 1 && uploadName.trim()
            ? uploadName.trim()
            : stripFileExtension(f.name)
        );
        fd.append('description', uploadDesc.trim());
        fd.append('dateJalali', uploadDate);

        const res = await fetch(`/api/shared-folders/${shareId}/items`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: getAuthHeaders(),
          body: fd,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setUploadError(data?.error || `خطا در آپلود ${f.name}`);
          setUploadSaving(false);
          return;
        }
      }
      setUploadModalOpen(false);
      setQueuedFiles([]);
      await loadContents({ silent: true });
      showToast('فایل‌ها با موفقیت آپلود و در منبع اصلی ذخیره شدند.');
    } catch {
      setUploadError('خطا در ارتباط با سرور.');
    } finally {
      setUploadSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !editItem) return;
    if (!editName.trim()) {
      setEditError('نام آیتم نمی‌تواند خالی باشد.');
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      const res = await fetch(
        `/api/shared-folders/${shareId}/items/${editItem.id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          cache: 'no-store',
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
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setEditError(data?.error || 'ویرایش اطلاعات انجام نشد.');
        return;
      }
      setEditItem(null);
      await loadContents({ silent: true });
      showToast('تغییرات با موفقیت ثبت شد.');
    } catch {
      setEditError('خطا در ارتباط با سرور.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleSaveTextContent = async (
    targetItem: ProjectMediaItem,
    nextContent: string
  ): Promise<boolean> => {
    if (!canEdit) return false;
    try {
      const res = await fetch(
        `/api/shared-folders/${shareId}/items/${targetItem.id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({ textContent: nextContent }),
        }
      );
      if (!res.ok) return false;
      await loadContents({ silent: true });
      showToast('محتوای فایل متنی در منبع اصلی به‌روزرسانی شد.');
      return true;
    } catch {
      return false;
    }
  };

  const handleMoveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !rootFolderId || moveTargetIds.length === 0) return;
    setMoveSaving(true);
    setMoveError(null);
    const dest = moveDestFolderId ?? rootFolderId;
    try {
      for (const targetId of moveTargetIds) {
        const res = await fetch(
          `/api/shared-folders/${shareId}/items/${targetId}`,
          {
            method: 'PATCH',
            credentials: 'include',
            cache: 'no-store',
            headers: {
              'Content-Type': 'application/json',
              ...getAuthHeaders(),
            },
            body: JSON.stringify({ parentFolderId: dest }),
          }
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setMoveError(data?.error || 'انتقال انجام نشد.');
          setMoveSaving(false);
          return;
        }
      }
      setMoveTargetIds([]);
      setSelectedIds([]);
      await loadContents({ silent: true });
      showToast('آیتم‌ها با موفقیت منتقل شدند.');
    } catch {
      setMoveError('خطا در ارتباط با سرور.');
    } finally {
      setMoveSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!canEdit || deleteTargetIds.length === 0) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/shared-folders/${shareId}/items`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          action: 'bulk_delete',
          ids: deleteTargetIds,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || 'حذف آیتم انجام نشد.');
        return;
      }
      setDeleteTargetIds([]);
      setSelectedIds([]);
      setSelectionMode(false);
      await loadContents({ silent: true });
      showToast('آیتم‌های انتخاب‌شده از پوشه و منبع اصلی حذف شدند.');
    } catch {
      showToast('خطا در ارتباط با سرور.');
    } finally {
      setDeleting(false);
    }
  };

  const movableFolders = useMemo(() => {
    if (!rootFolderId) return [];
    const subFolders = items.filter((i) => i.kind === 'folder');
    const movingFolderIds = moveTargetIds.filter((id) =>
      items.some((i) => i.id === id && i.kind === 'folder')
    );
    return subFolders.filter(
      (f) =>
        !movingFolderIds.some((mid) => isDescendantOrSelfFolder(items, f.id, mid))
    );
  }, [items, moveTargetIds, rootFolderId]);

  if (win.minimized) return null;

  const isMaximized = win.maximized;

  return (
    <>
    <div
      style={
        isMaximized
          ? { zIndex: win.zIndex }
          : {
              zIndex: win.zIndex,
              transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
            }
      }
      onMouseDown={() => focusShareWindow(shareId)}
      role="dialog"
      aria-label={`پنجره فایل: ${share?.title || win.title}`}
      className={`fixed flex flex-col overflow-hidden bg-white shadow-2xl border border-slate-300 ${
        isMaximized
          ? 'inset-2 sm:inset-4 rounded-2xl'
          : 'inset-2 sm:inset-auto sm:top-12 sm:right-1/2 sm:translate-x-1/2 sm:h-[78vh] sm:w-[92vw] sm:max-w-5xl rounded-2xl'
      }`}
    >
      {/* Window OS Title Bar (Draggable on desktop) */}
      <div
        onPointerDown={(e) => {
          if (isMaximized) return;
          if ((e.target as HTMLElement).closest('button')) return;
          if (window.innerWidth < 640) return;
          focusShareWindow(shareId);
          dragStartRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: dragOffset.x,
            origY: dragOffset.y,
          };
        }}
        className={`flex items-center justify-between gap-2 border-b border-slate-700 bg-slate-900 px-3.5 py-2.5 text-white select-none ${
          isMaximized ? '' : 'sm:cursor-move'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <FolderOpen className="h-4 w-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-xs sm:text-sm font-bold">
                {share?.title || win.title}
              </span>
              {share && (
                <span
                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${
                    canEdit
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                      : 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                  }`}
                >
                  {share.isOwner
                    ? 'مالک پوشه'
                    : canEdit
                    ? 'ویرایش و همگام‌سازی زنده'
                    : 'مشاهده و کپی'}
                </span>
              )}
            </div>
            {share && (
              <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-300 truncate">
                <span>پروژه: {share.sourceProjectName}</span>
                <span>·</span>
                <span>مالک: {share.createdByName}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            title={
              liveConnected
                ? 'اتصال زنده به منبع اصلی فعال است'
                : 'در حال برقراری اتصال زنده'
            }
            className={`hidden sm:inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium ${
              liveSyncNotice
                ? 'bg-emerald-500 text-slate-950'
                : liveConnected
                ? 'bg-slate-800 text-emerald-300'
                : 'bg-slate-800 text-amber-300'
            }`}
          >
            <Radio className="h-3 w-3" />
            <span>{liveSyncNotice || (liveConnected ? 'زنده' : 'در حال اتصال')}</span>
          </span>

          <button
            type="button"
            onClick={() => void loadContents({ silent: true })}
            title="بروزرسانی دستی"
            aria-label="بروزرسانی"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => toggleMinimizeShareWindow(shareId)}
            title="کوچک کردن پنجره"
            aria-label="کوچک کردن پنجره"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => toggleMaximizeShareWindow(shareId)}
            title={isMaximized ? 'حالت عادی' : 'بزرگنمایی پنجره'}
            aria-label={isMaximized ? 'حالت عادی' : 'بزرگنمایی پنجره'}
            className="hidden sm:inline-flex rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            {isMaximized ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => closeShareWindow(shareId)}
            title="بستن پنجره"
            aria-label="بستن پنجره"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-red-600 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Window Body */}
      {revokedNotice ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <Folder className="h-12 w-12 text-slate-300" />
          <div className="text-sm font-bold text-slate-800">{revokedNotice}</div>
          <button
            type="button"
            onClick={() => closeShareWindow(shareId)}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            بستن پنجره
          </button>
        </div>
      ) : (
        <div
          className="relative flex flex-1 min-h-0 flex-col bg-slate-50/70"
          onDragOver={(e) => {
            if (!canEdit) return;
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            if (!canEdit) return;
            e.preventDefault();
            setIsDraggingOver(false);
            const dropped = Array.from(e.dataTransfer.files || []);
            if (dropped.length > 0) {
              openUploadModalForFiles(dropped);
            }
          }}
        >
          {isDraggingOver && (
            <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-sky-600 bg-sky-50/90 text-sky-900">
              <Upload className="h-9 w-9 text-sky-700" />
              <div className="mt-2 text-sm font-bold">
                فایل‌ها را اینجا رها کنید تا در پوشه منبع بارگذاری شوند
              </div>
            </div>
          )}

          {/* Explorer Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    آپلود فایل
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      if (files.length > 0) openUploadModalForFiles(files);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setFolderName('');
                      setFolderDesc('');
                      setFolderDate(getTodayJalali());
                      setFolderError(null);
                      setFolderModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    پوشه جدید
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreateFileType('text');
                      setNewFileName('');
                      setNewFileDesc('');
                      setNewFileDate(getTodayJalali());
                      setNewTextContent('');
                      setCreateFileError(null);
                      setCreateFileModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    ساخت فایل
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectionMode((prev) => !prev);
                  setSelectedIds([]);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  selectionMode
                    ? 'border-sky-700 bg-sky-50 text-sky-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {selectionMode ? (
                  <CheckSquare className="h-3.5 w-3.5" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                انتخاب چندتایی
              </button>

              {selectedItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopySelected}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  <Copy className="h-3.5 w-3.5" />
                  کپی ({formatNumberFa(selectedItems.length)})
                </button>
              )}

              {canEdit && clipboardItems.length > 0 && (
                <button
                  type="button"
                  disabled={pasting}
                  onClick={() => void handlePasteHere()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {pasting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ClipboardPaste className="h-3.5 w-3.5" />
                  )}
                  چسباندن اینجا ({formatNumberFa(clipboardItems.length)})
                </button>
              )}

              {canEdit && selectedIds.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMoveTargetIds(selectedIds);
                      setMoveDestFolderId(rootFolderId);
                      setMoveError(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FolderInput className="h-3.5 w-3.5" />
                    انتقال
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTargetIds(selectedIds)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف ({formatNumberFa(selectedIds.length)})
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجو..."
                  className="w-36 sm:w-44 rounded-lg border border-slate-300 bg-slate-50 py-1.5 pr-8 pl-2.5 text-xs text-slate-900 focus:border-sky-700 focus:bg-white focus:outline-none"
                />
              </div>
              <select
                value={sortBy}
                aria-label="مرتب‌سازی"
                onChange={(e) => setSortBy(e.target.value as MediaSortBy)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 focus:outline-none"
              >
                <option value="date_desc">جدیدترین تاریخ</option>
                <option value="newest">آخرین ثبت</option>
                <option value="name_asc">نام (الفبا)</option>
                <option value="size_desc">حجم</option>
              </select>
              <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="نمای شبکه‌ای"
                  className={`rounded-md p-1 ${
                    viewMode === 'grid'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="نمای لیستی"
                  className={`rounded-md p-1 ${
                    viewMode === 'list'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Breadcrumbs + Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/70 px-3.5 py-2">
            <div className="flex items-center gap-1 text-xs min-w-0 overflow-x-auto">
              <button
                type="button"
                disabled={!rootFolderId || activeParentId === rootFolderId}
                onClick={navigateUp}
                aria-label="بازگشت به پوشه قبل"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.id}>
                  {idx > 0 && (
                    <ChevronLeft className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentFolderId(crumb.id);
                      setSelectedIds([]);
                    }}
                    className={`rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap ${
                      crumb.id === activeParentId
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {TYPE_FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTypeFilter(opt.id)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                    typeFilter === opt.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* File Canvas */}
          <div className="flex-1 overflow-y-auto p-3.5">
            {loading ? (
              <div className="flex h-full min-h-[240px] items-center justify-center gap-2 text-xs text-slate-600">
                <Loader2 className="h-5 w-5 animate-spin text-slate-700" />
                <span>در حال بارگذاری محتوای پوشه اشتراکی...</span>
              </div>
            ) : loadError ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-xs text-red-700">
                {loadError}
              </div>
            ) : displayedItems.length === 0 ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
                <Folder className="h-10 w-10 text-slate-300" />
                <div className="mt-2 text-sm font-bold text-slate-700">
                  این پوشه خالی است
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {canEdit
                    ? 'می‌توانید فایل آپلود کنید، پوشه بسازید یا فایل‌های کپی‌شده را اینجا بچسبانید.'
                    : 'فایلی مطابق فیلتر شما در این پوشه وجود ندارد.'}
                </p>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                {displayedItems.map((item) => {
                  const isSelected = selectedIds.includes(item.id);
                  const folderItemCount =
                    item.kind === 'folder'
                      ? items.filter((c) => c.parentFolderId === item.id).length
                      : 0;
                  return (
                    <div
                      key={item.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({
                          item,
                          x: Math.min(e.clientX, window.innerWidth - 210),
                          y: Math.min(e.clientY, window.innerHeight - 260),
                        });
                      }}
                      onClick={() => {
                        if (selectionMode) {
                          toggleSelectId(item.id);
                          return;
                        }
                        if (item.kind === 'folder') {
                          setCurrentFolderId(item.id);
                          setSelectedIds([]);
                        } else {
                          setPreviewItem(item);
                        }
                      }}
                      className={`group relative flex cursor-pointer flex-col justify-between rounded-xl border p-3 transition-all ${
                        isSelected
                          ? 'border-sky-700 bg-sky-50/70 ring-1 ring-sky-700'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            aria-label={`انتخاب ${item.name}`}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => {
                              if (!selectionMode) setSelectionMode(true);
                              toggleSelectId(item.id);
                            }}
                            className={`h-4 w-4 rounded border-slate-300 accent-slate-900 ${
                              selectionMode || isSelected
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100'
                            }`}
                          />
                          <MediaTypeIcon
                            category={item.fileCategory}
                            className="h-8 w-8"
                          />
                        </div>
                        <button
                          type="button"
                          aria-label="عملیات"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setContextMenu({
                              item,
                              x: Math.min(rect.left, window.innerWidth - 210),
                              y: Math.min(rect.bottom + 4, window.innerHeight - 260),
                            });
                          }}
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-2.5 min-w-0">
                        <div className="truncate text-xs font-bold text-slate-900">
                          {item.name}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                          <span>
                            {item.kind === 'folder'
                              ? `${formatNumberFa(folderItemCount)} مورد`
                              : formatFileSizeFa(item.sizeBytes)}
                          </span>
                          <span>{formatJalaliDisplay(item.dateJalali)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <table className="min-w-full divide-y divide-slate-100 text-right text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="w-9 px-3 py-2.5"></th>
                      <th className="px-3 py-2.5 font-semibold">نام</th>
                      <th className="px-3 py-2.5 font-semibold">نوع</th>
                      <th className="px-3 py-2.5 font-semibold">حجم</th>
                      <th className="px-3 py-2.5 font-semibold">تاریخ</th>
                      <th className="px-3 py-2.5 text-left font-semibold">
                        عملیات
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedItems.map((item) => {
                      const isSelected = selectedIds.includes(item.id);
                      return (
                        <tr
                          key={item.id}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({
                              item,
                              x: Math.min(e.clientX, window.innerWidth - 210),
                              y: Math.min(e.clientY, window.innerHeight - 260),
                            });
                          }}
                          onClick={() => {
                            if (selectionMode) {
                              toggleSelectId(item.id);
                              return;
                            }
                            if (item.kind === 'folder') {
                              setCurrentFolderId(item.id);
                              setSelectedIds([]);
                            } else {
                              setPreviewItem(item);
                            }
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-sky-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td
                            className="px-3 py-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {
                                if (!selectionMode) setSelectionMode(true);
                                toggleSelectId(item.id);
                              }}
                              className="h-4 w-4 rounded border-slate-300 accent-slate-900"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2 font-bold text-slate-900">
                              <MediaTypeIcon
                                category={item.fileCategory}
                                className="h-4 w-4 shrink-0"
                              />
                              <span className="truncate max-w-[200px]">
                                {item.name}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {getMediaCategoryLabel(item.fileCategory)}
                          </td>
                          <td className="px-3 py-2 text-slate-600 tabular-nums">
                            {item.kind === 'folder'
                              ? '—'
                              : formatFileSizeFa(item.sizeBytes)}
                          </td>
                          <td className="px-3 py-2 text-slate-600 tabular-nums">
                            {formatJalaliDisplay(item.dateJalali)}
                          </td>
                          <td
                            className="px-3 py-2 text-left"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="کپی"
                                onClick={() => handleCopySingle(item)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              {item.kind === 'file' && (
                                <button
                                  type="button"
                                  title="دانلود"
                                  onClick={() => handleDownload(item)}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  title="حذف"
                                  onClick={() => setDeleteTargetIds([item.id])}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Window Status Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-3.5 py-2 text-[11px] text-slate-500 tabular-nums">
            <div className="flex items-center gap-3">
              <span>تعداد کل آیتم‌ها: {formatNumberFa(items.length)}</span>
              {share && (
                <span>
                  حجم کل:{' '}
                  {formatFileSizeFa(
                    items.reduce(
                      (acc, i) => acc + (i.kind === 'file' ? i.sizeBytes : 0),
                      0
                    )
                  )}
                </span>
              )}
            </div>
            {toastMsg && (
              <div className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                {toastMsg}
              </div>
            )}
          </div>
        </div>
      )}
    </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-[110] w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-xs shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const target = contextMenu.item;
              setContextMenu(null);
              if (target.kind === 'folder') {
                setCurrentFolderId(target.id);
              } else {
                setPreviewItem(target);
              }
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-right font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-slate-500" />
            {contextMenu.item.kind === 'folder' ? 'باز کردن پوشه' : 'مشاهده / پیش‌نمایش'}
          </button>

          <button
            type="button"
            onClick={() => {
              const target = contextMenu.item;
              setContextMenu(null);
              handleCopySingle(target);
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-right font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            <Copy className="h-3.5 w-3.5" />
            کپی
          </button>

          {contextMenu.item.kind === 'file' && (
            <button
              type="button"
              onClick={() => {
                const target = contextMenu.item;
                setContextMenu(null);
                handleDownload(target);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-right font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              دانلود فایل
            </button>
          )}

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setEditItem(target);
                  setEditName(target.name);
                  setEditDesc(target.description);
                  setEditDate(target.dateJalali);
                  setEditError(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-right font-medium text-slate-700 hover:bg-slate-50"
              >
                <Edit3 className="h-3.5 w-3.5 text-slate-500" />
                ویرایش نام و توضیحات
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setMoveTargetIds([target.id]);
                  setMoveDestFolderId(rootFolderId);
                  setMoveError(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-right font-medium text-slate-700 hover:bg-slate-50"
              >
                <FolderInput className="h-3.5 w-3.5 text-slate-500" />
                انتقال به پوشه دیگر
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setDeleteTargetIds([target.id]);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-right font-semibold text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                حذف از پوشه
              </button>
            </>
          )}
        </div>
      )}

      {/* Preview Modal */}
      <MediaPreviewModal
        open={Boolean(previewItem)}
        item={previewItem}
        previewSiblings={previewSiblings}
        onSelectSibling={setPreviewItem}
        onClose={() => setPreviewItem(null)}
        onDownload={handleDownload}
        onShare={() => {}}
        showShareButton={false}
        canEdit={canEdit}
        authHeaders={getAuthHeaders()}
        buildFileUrl={(it) => `/api/shared-folders/${shareId}/items/${it.id}/file`}
        onEditMetadata={(it) => {
          setPreviewItem(null);
          setEditItem(it);
          setEditName(it.name);
          setEditDesc(it.description);
          setEditDate(it.dateJalali);
          setEditError(null);
        }}
        onSaveTextContent={handleSaveTextContent}
      />

      {/* Create Folder Modal */}
      {folderModalOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-950/60 p-2.5 sm:p-3"
          onClick={() => setFolderModalOpen(false)}
        >
          <form
            onSubmit={handleCreateFolder}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                ایجاد پوشه جدید در پوشه اشتراکی
              </h4>
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {folderError && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                {folderError}
              </div>
            )}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  نام پوشه
                </label>
                <input
                  type="text"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                  placeholder="مثلاً: نقشه‌های اصلاح‌شده"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  تاریخ
                </label>
                <JalaliDatePicker
                  value={folderDate}
                  onChange={setFolderDate}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  توضیحات (اختیاری)
                </label>
                <textarea
                  rows={2}
                  value={folderDesc}
                  onChange={(e) => setFolderDesc(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={folderSaving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {folderSaving ? 'در حال ثبت...' : 'ایجاد پوشه'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload Modal */}
      {uploadModalOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-950/60 p-2.5 sm:p-3"
          onClick={() => setUploadModalOpen(false)}
        >
          <form
            onSubmit={handleUploadSubmit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                بارگذاری فایل ({formatNumberFa(queuedFiles.length)} فایل)
              </h4>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {uploadError && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                {uploadError}
              </div>
            )}
            <div className="space-y-3">
              {queuedFiles.length === 1 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    نام نمایشی فایل
                  </label>
                  <input
                    type="text"
                    value={uploadName}
                    onChange={(e) => setUploadName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  تاریخ
                </label>
                <JalaliDatePicker value={uploadDate} onChange={setUploadDate} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  توضیحات (اختیاری)
                </label>
                <textarea
                  rows={2}
                  value={uploadDesc}
                  onChange={(e) => setUploadDesc(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={uploadSaving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {uploadSaving ? 'در حال بارگذاری...' : 'آپلود و ذخیره زنده'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create In-App File Modal */}
      {createFileModalOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-950/60 p-2.5 sm:p-3"
          onClick={() => setCreateFileModalOpen(false)}
        >
          <form
            onSubmit={handleCreateInAppFile}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                ساخت فایل جدید در پوشه اشتراکی
              </h4>
              <button
                type="button"
                onClick={() => setCreateFileModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCreateFileType('text')}
                className={`flex-1 rounded-xl border py-2 text-xs font-semibold ${
                  createFileType === 'text'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                یادداشت / سند متنی (.txt)
              </button>
              <button
                type="button"
                onClick={() => setCreateFileType('sheet')}
                className={`flex-1 rounded-xl border py-2 text-xs font-semibold ${
                  createFileType === 'sheet'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                فایل جدول اکسل (.xlsx)
              </button>
            </div>
            {createFileError && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                {createFileError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  نام فایل
                </label>
                <input
                  type="text"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  تاریخ
                </label>
                <JalaliDatePicker
                  value={newFileDate}
                  onChange={setNewFileDate}
                />
              </div>
            </div>
            {createFileType === 'text' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  متن سند
                </label>
                <textarea
                  rows={5}
                  value={newTextContent}
                  onChange={(e) => setNewTextContent(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-3 text-xs leading-6 focus:border-sky-700 focus:outline-none"
                />
              </div>
            ) : (
              <div className="max-h-44 overflow-auto rounded-xl border border-slate-200">
                <table className="min-w-full border-collapse text-xs">
                  <tbody>
                    {sheetRows.map((row, rIdx) => (
                      <tr key={rIdx} className="border-b border-slate-100">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="border-l border-slate-100 p-1">
                            <input
                              type="text"
                              value={cell}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSheetRows((prev) =>
                                  prev.map((r, ri) =>
                                    ri === rIdx
                                      ? r.map((c, ci) => (ci === cIdx ? val : c))
                                      : r
                                  )
                                );
                              }}
                              className="w-full rounded px-1.5 py-1 text-xs focus:bg-sky-50 focus:outline-none"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateFileModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={createFileSaving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {createFileSaving ? 'در حال ثبت...' : 'ایجاد فایل'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Metadata Modal */}
      {editItem && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-950/60 p-2.5 sm:p-3"
          onClick={() => setEditItem(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                ویرایش مشخصات
              </h4>
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {editError && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                {editError}
              </div>
            )}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  نام
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  تاریخ
                </label>
                <JalaliDatePicker value={editDate} onChange={setEditDate} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  توضیحات
                </label>
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {editSaving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Modal */}
      {moveTargetIds.length > 0 && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-950/60 p-2.5 sm:p-3"
          onClick={() => setMoveTargetIds([])}
        >
          <form
            onSubmit={handleMoveSubmit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                انتقال به پوشه دیگر
              </h4>
              <button
                type="button"
                onClick={() => setMoveTargetIds([])}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {moveError && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                {moveError}
              </div>
            )}
            <select
              value={moveDestFolderId ?? rootFolderId ?? ''}
              onChange={(e) => setMoveDestFolderId(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-sky-700 focus:outline-none"
            >
              <option value={rootFolderId ?? ''}>
                ریشه پوشه اشتراکی ({share?.title || win.title})
              </option>
              {movableFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveTargetIds([])}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={moveSaving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {moveSaving ? 'در حال انتقال...' : 'انتقال'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete */}
      <ConfirmModal
        open={deleteTargetIds.length > 0}
        title="حذف از پوشه اشتراکی"
        description={
          deleteTargetIds.length === 1
            ? 'آیا مطمئن هستید که می‌خواهید این مورد را حذف کنید؟ این حذف به‌صورت زنده در پوشه اصلی نیز اعمال می‌شود.'
            : `آیا مطمئن هستید که می‌خواهید ${formatNumberFa(
                collectSubtreeIds(items, deleteTargetIds).length
              )} مورد انتخاب‌شده را حذف کنید؟`
        }
        confirmLabel={deleting ? 'در حال حذف...' : 'بله، حذف شود'}
        cancelLabel="انصراف"
        tone="danger"
        onCancel={() => setDeleteTargetIds([])}
        onConfirm={() => void handleConfirmDelete()}
      />
    </>
  );
}

export function SharedFolderWindowHost() {
  const {
    openWindows,
    focusShareWindow,
    closeShareWindow,
    toggleMinimizeShareWindow,
  } = useSharedFolders();

  if (openWindows.length === 0) return null;

  const minimizedWindows = openWindows.filter((w) => w.minimized);

  return (
    <>
      {openWindows.map((win, idx) => (
        <SharedFolderWindowItem
          key={win.shareId}
          win={win}
          windowIndex={idx}
        />
      ))}

      {minimizedWindows.length > 0 && (
        <div
          aria-label="پنجره‌های کوچک‌شده"
          className="fixed bottom-3 left-3 z-[75] flex flex-wrap items-center gap-2"
        >
          {minimizedWindows.map((w) => (
            <div
              key={w.shareId}
              className="flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-xl"
            >
              <button
                type="button"
                onClick={() => focusShareWindow(w.shareId)}
                className="flex items-center gap-1.5 hover:text-amber-300"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                <span className="max-w-[140px] truncate">{w.title}</span>
              </button>
              <button
                type="button"
                aria-label="بازکردن پنجره"
                onClick={() => toggleMinimizeShareWindow(w.shareId)}
                className="rounded p-0.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label="بستن"
                onClick={() => closeShareWindow(w.shareId)}
                className="rounded p-0.5 text-slate-300 hover:bg-red-600 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
