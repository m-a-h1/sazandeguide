'use client';

import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Contact,
  FolderKanban,
  FolderOpen,
  GitCompare,
  GitFork,
  HardDrive,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  PieChart,
  Plus,
  ReceiptText,
  Scale,
  Share2,
  ShieldAlert,
  Sliders,
  Upload,
  UserCog,
  Warehouse,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth, type AuthUser } from './context/AuthContext';
import {
  SharedFoldersProvider,
  useSharedFolders,
} from './context/SharedFoldersContext';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import type { AppSection, ExpenseItem, Project } from './types/app';
import { isDetailedExpense } from './utils/detailedExpense';
import { toPersianDigits } from './utils/jalali';
import { getDefaultLandingSection } from './utils/rbac';
import { DashboardView } from './components/DashboardView';
import { DetailedExpensesView } from './components/DetailedExpensesView';
import { ExpensesRatesView } from './components/ExpensesRatesView';
import { TreasuryView } from './components/TreasuryView';
import { CounterpartiesView } from './components/CounterpartiesView';
import { VersionsView } from './components/VersionsView';
import { CategoriesView } from './components/CategoriesView';
import { ProjectsView } from './components/ProjectsView';
import { TeamManagementView } from './components/TeamManagementView';
import { UserReportsView } from './components/UserReportsView';
import { AdminReportsView } from './components/AdminReportsView';
import { MediaView } from './components/MediaView';
import { SharedFoldersView } from './components/SharedFoldersView';
import { SharedFolderWindowHost } from './components/SharedFolderWindow';
import { ProjectFormModal } from './components/ProjectFormModal';
import { ManualExpenseModal } from './components/ManualExpenseModal';
import { DetailedExpenseModal } from './components/DetailedExpenseModal';
import { ExcelImportModal } from './components/ExcelImportModal';
import { NewVersionModal } from './components/NewVersionModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { ProjectSalesView } from './components/ProjectSalesView';
import { PropertiesView } from './components/PropertiesView';
import { PropertyDecisionChatView } from './components/PropertyDecisionChatView';
import { SettingsView } from './components/SettingsView';
import { AdminPushPromptHost } from './components/ReportPushNotificationControl';
import { ExecutiveAssistantWidget } from './components/ExecutiveAssistantWidget';
import { BuildProcessAssistantView } from './components/BuildProcessAssistantView';
import { WarehousingView } from './components/WarehousingView';

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'داشبورد و گزارش‌ها', icon: LayoutDashboard },
  { id: 'detailed', label: 'ثبت و گزارش جزئیات', icon: ClipboardList },
  { id: 'expenses', label: 'هزینه‌ها و نرخ‌ها', icon: ReceiptText },
  { id: 'treasury', label: 'خزانه‌داری و جریان نقد', icon: Landmark },
  { id: 'counterparties', label: 'طرف‌حساب‌ها و همکاران', icon: Contact },
  { id: 'versions', label: 'نسخه‌های قیمت‌گذاری', icon: GitCompare },
  { id: 'categories', label: 'دسته‌بندی هزینه‌ها', icon: FolderKanban },
  { id: 'media', label: 'فایل‌ها و رسانه', icon: FolderOpen },
  { id: 'shared_folders', label: 'پوشه‌های اشتراکی', icon: Share2 },
  { id: 'projects', label: 'مدیریت پروژه‌ها', icon: Building2 },
  { id: 'build_process', label: 'نقشه فرایند ساخت (۰ تا ۱۰۰)', icon: GitFork },
  { id: 'warehousing', label: 'انبارداری و مصالح', icon: Warehouse },
  { id: 'project_sales', label: 'فروش پروژه و سهام', icon: PieChart },
  { id: 'properties', label: 'املاک و دارایی‌ها', icon: Briefcase },
  { id: 'decision_chat', label: 'مشاوره نقدینگی و تورم', icon: Scale },
  { id: 'reports', label: 'گزارش روزانه', icon: Mic },
  { id: 'admin_reports', label: 'گزارش‌های کاربران', icon: ClipboardCheck },
  { id: 'team', label: 'کاربران و نقش‌ها', icon: UserCog },
  { id: 'settings', label: 'تنظیمات', icon: Sliders },
];

function MainWorkspaceShell() {
  const { user, authError, logout, clearAuthError } = useAuth();
  const { sharedWithMe } = useSharedFolders();
  const [loggingOut, setLoggingOut] = useState(false);
  const {
    projects,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    projectCategories,
    projectExpenses,
    setSelectedVersionId,
    unreadReportsCount,
    isWorkspaceAdmin,
    allowedSections,
    storageMode,
    storageError,
    clearStorageError,
    createProject,
    updateProject,
    addExpenses,
    updateExpense,
  } = useWorkspace();

  const [section, setSection] = useState<AppSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(
    null
  );

  const [detailedModalOpen, setDetailedModalOpen] = useState(false);
  const [editingDetailedExpense, setEditingDetailedExpense] =
    useState<ExpenseItem | null>(null);
  const [defaultDetailedTagId, setDefaultDetailedTagId] = useState<
    number | null
  >(null);

  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [newVersionModalOpen, setNewVersionModalOpen] = useState(false);
  const [treasuryCheckNonce, setTreasuryCheckNonce] = useState(0);
  const [treasuryInvoiceNonce, setTreasuryInvoiceNonce] = useState(0);
  const [counterpartyModalNonce, setCounterpartyModalNonce] = useState(0);
  const [teamUserModalNonce, setTeamUserModalNonce] = useState(0);
  const [mediaUploadNonce, setMediaUploadNonce] = useState(0);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const canAccessSharedFolders =
    allowedSections.includes('shared_folders') ||
    allowedSections.includes('media');

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    item.id === 'shared_folders'
      ? canAccessSharedFolders
      : allowedSections.includes(item.id)
  );

  useEffect(() => {
    const landing = getDefaultLandingSection(
      canAccessSharedFolders && !allowedSections.includes('shared_folders')
        ? [...allowedSections, 'shared_folders']
        : allowedSections,
      section
    );
    if (landing && landing !== section) {
      setSection(landing);
    }
  }, [allowedSections, canAccessSharedFolders, section]);

  useEffect(() => {
    if (!user) return;
    try {
      const stored = localStorage.getItem(`builder_app_font_scale_${user.username}`);
      if (stored) {
        const parsed = parseFloat(stored);
        if (Number.isFinite(parsed) && parsed >= 0.8 && parsed <= 1.5) {
          document.documentElement.style.fontSize = `${parsed * 16}px`;
        }
      }
    } catch {}
  }, [user]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const requested = params.get('section') as AppSection | null;
      if (requested && allowedSections.includes(requested)) {
        setSection(requested);
        params.delete('section');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {}

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data;
      if (
        data &&
        typeof data === 'object' &&
        data.type === 'OPEN_SECTION' &&
        typeof data.section === 'string' &&
        allowedSections.includes(data.section as AppSection)
      ) {
        setSection(data.section as AppSection);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [allowedSections]);

  const handleNavClick = (target: AppSection) => {
    if (
      target === 'shared_folders'
        ? !canAccessSharedFolders
        : !allowedSections.includes(target)
    ) {
      return;
    }
    setSection(target);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* RTL Sidebar (Non-scrolling fixed viewport rail on desktop) */}
      <aside
        className={`fixed inset-y-0 right-0 z-40 flex w-68 max-w-[85vw] flex-col overflow-y-auto border-l border-slate-200 bg-white transition-[transform,visibility] duration-200 lg:sticky lg:top-0 lg:h-dvh lg:max-w-none lg:shrink-0 lg:overflow-hidden lg:translate-x-0 lg:visible lg:pointer-events-auto ${
          mobileMenuOpen
            ? 'translate-x-0 visible pointer-events-auto'
            : 'translate-x-full invisible pointer-events-none'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3.5">
          <div className="text-base font-extrabold text-slate-900 whitespace-nowrap">
            سامانه برآورد ساخت
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="بستن منو"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Active Project Selector */}
        <div className="shrink-0 border-b border-slate-200 px-3.5 py-3">
          <label
            htmlFor="sidebar-project-select"
            className="block text-[11px] font-semibold text-slate-500"
          >
            پروژهٔ فعال
          </label>
          <select
            id="sidebar-project-select"
            value={activeProjectId ?? ''}
            onChange={(e) => {
              if (e.target.value) setActiveProjectId(Number(e.target.value));
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-sky-700 focus:outline-none"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {allowedSections.includes('projects') && (
            <button
              type="button"
              onClick={() => {
                setEditingProject(null);
                setProjectModalOpen(true);
                setMobileMenuOpen(false);
              }}
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-sky-800 hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              ایجاد پروژهٔ جدید
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav
          aria-label="منوی اصلی"
          className="flex-1 min-h-0 overflow-y-auto space-y-0.5 p-2"
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const badgeCount =
              item.id === 'admin_reports' && unreadReportsCount > 0
                ? unreadReportsCount
                : item.id === 'shared_folders' && sharedWithMe.length > 0
                  ? sharedWithMe.length
                  : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3.5 py-1 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount > 0 && (
                  <span
                    aria-label={
                      item.id === 'shared_folders'
                        ? `${toPersianDigits(badgeCount)} پوشه اشتراکی دریافت‌شده`
                        : `${toPersianDigits(badgeCount)} گزارش خوانده‌نشده`
                    }
                    className={`inline-flex min-w-5 items-center justify-center rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums shrink-0 ${
                      active
                        ? 'bg-amber-400 text-slate-950'
                        : item.id === 'shared_folders'
                          ? 'bg-sky-600 text-white'
                          : 'bg-red-600 text-white'
                    }`}
                  >
                    {toPersianDigits(badgeCount)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Storage Status & Builder Account */}
        <div className="shrink-0 border-t border-slate-200 p-3 space-y-2.5 text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <HardDrive className="h-3.5 w-3.5 text-slate-600" />
              <span>وضعیت ذخیره‌سازی</span>
            </div>
            {storageMode === 'cloud' && (
              <p className="text-[11px] leading-4 text-emerald-800">
                متصل به پایگاه داده؛ همهٔ اطلاعات خودکار ذخیره می‌شوند.
              </p>
            )}
            {storageMode === 'loading' && (
              <p className="text-[11px] leading-4 text-slate-600">
                در حال بارگذاری اطلاعات پروژه...
              </p>
            )}
            {storageMode === 'error' && (
              <p className="text-[11px] leading-4 text-red-700">
                دسترسی به پایگاه داده با خطا روبه‌رو شد.
              </p>
            )}
          </div>

          <PWAInstallButton variant="sidebar" />

          {user && (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-semibold text-slate-800">
                  {user.displayName}
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  {user.isWorkspaceAdmin
                    ? 'مدیر مجموعه (ادمین)'
                    : user.jobTitle || 'کاربر تیم'}{' '}
                  ({user.username})
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {user.isWorkspaceAdmin && user.actorType === 'builder_admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setPasswordModalOpen(true);
                      setMobileMenuOpen(false);
                    }}
                    title="تغییر رمز عبور ادمین"
                    aria-label="تغییر رمز عبور ادمین"
                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50 shrink-0"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={async () => {
                    if (loggingOut) return;
                    setLoggingOut(true);
                    await logout();
                    window.location.replace('/');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {loggingOut ? 'در حال خروج...' : 'خروج'}
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:flex-nowrap sm:gap-4 sm:px-6 sm:py-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="باز کردن منوی ناوبری"
              className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 truncate text-sm font-bold text-slate-900">
              {section === 'treasury'
                ? 'خزانه‌داری و جریان نقد (کل سازنده)'
                : section === 'counterparties'
                  ? 'طرف‌حساب‌ها و همکاران'
                  : section === 'team'
                    ? 'مدیریت کاربران و نقش‌های مجموعه'
                    : section === 'reports'
                      ? 'گزارش کار روزانه'
                      : section === 'admin_reports'
                        ? 'بررسی گزارش‌های کاربران'
                        : section === 'properties'
                          ? 'املاک و دارایی‌ها (محرمانه)'
                          : section === 'decision_chat'
                            ? 'مشاوره نقدینگی، زمان فروش و تورم'
                            : section === 'project_sales'
                            ? 'فروش پروژه، سهام و لیست انتظار'
                            : section === 'shared_folders'
                              ? 'پوشه‌های اشتراکی و همگام‌سازی زنده'
                                : section === 'build_process'
                                  ? `${activeProject ? `${activeProject.name} — ` : ''}نقشه فرایند ساخت (۰ تا ۱۰۰)`
                                  : section === 'warehousing'
                                    ? 'انبارداری و مصالح پروژه‌ها'
                                    : section === 'media'
                                ? `${activeProject ? `${activeProject.name} — ` : ''}فایل‌ها و رسانه`
                                : section === 'settings'
                                  ? 'تنظیمات'
                                  : activeProject
                                    ? activeProject.name
                                    : 'سامانه برآورد ساخت'}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:flex-nowrap sm:gap-2 sm:shrink-0">
            <PWAInstallButton variant="header" />
            {section === 'team' && isWorkspaceAdmin ? (
              <button
                type="button"
                onClick={() => setTeamUserModalNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                ایجاد کاربر جدید
              </button>
            ) : section === 'counterparties' &&
              allowedSections.includes('counterparties') ? (
              <button
                type="button"
                onClick={() => setCounterpartyModalNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                ثبت طرف‌حساب جدید
              </button>
            ) : section === 'treasury' && allowedSections.includes('treasury') ? (
              <>
                <button
                  type="button"
                  onClick={() => setTreasuryInvoiceNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  فاکتور جدید
                </button>
                <button
                  type="button"
                  onClick={() => setTreasuryCheckNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  ثبت چک
                </button>
              </>
            ) : section === 'media' && allowedSections.includes('media') ? (
              <button
                type="button"
                onClick={() => setMediaUploadNonce((n) => n + 1)}
                disabled={!activeProject}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" />
                آپلود فایل
              </button>
            ) : section === 'reports' ||
              section === 'admin_reports' ||
              section === 'properties' ||
              section === 'decision_chat' ||
              section === 'project_sales' ||
              section === 'settings' ||
              section === 'build_process' ||
              section === 'warehousing' ||
              section === 'shared_folders' ? null : (section === 'detailed' || !allowedSections.includes('expenses')) &&
              allowedSections.includes('detailed') ? (
              <button
                type="button"
                onClick={() => {
                  setEditingDetailedExpense(null);
                  setDefaultDetailedTagId(null);
                  setDetailedModalOpen(true);
                }}
                disabled={!activeProject}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                ثبت هزینهٔ جزئی
              </button>
            ) : allowedSections.includes('expenses') ? (
              <button
                type="button"
                onClick={() => {
                  setEditingExpense(null);
                  setManualModalOpen(true);
                }}
                disabled={!activeProject}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                ثبت هزینه
              </button>
            ) : null}
          </div>
        </header>

        {(storageError || authError) && (
          <div className="mx-4 mt-4 space-y-2 sm:mx-6">
            {storageError && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900">
                <span>{storageError}</span>
                <button
                  type="button"
                  onClick={clearStorageError}
                  className="font-semibold underline whitespace-nowrap"
                >
                  بستن
                </button>
              </div>
            )}
            {authError && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                <span>{authError}</span>
                <button
                  type="button"
                  onClick={clearAuthError}
                  className="font-semibold underline whitespace-nowrap"
                >
                  بستن
                </button>
              </div>
            )}
          </div>
        )}

        <main className="mx-auto w-full min-w-0 max-w-[1320px] flex-1 p-3 sm:p-6">
          {allowedSections.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-white p-10 text-center">
              <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" />
              <h2 className="mt-3 text-base font-bold text-slate-900">
                هنوز بخشی برای حساب شما فعال نشده است
              </h2>
              <p className="mt-1 text-xs leading-6 text-slate-500">
                لطفاً از مدیر مجموعه بخواهید منوها و بخش‌های مجاز حساب کاربری شما را تنظیم کند.
              </p>
            </div>
          ) : (
            <>
              {section === 'dashboard' && allowedSections.includes('dashboard') && (
                <DashboardView
                  onNavigate={handleNavClick}
                  onOpenEditProject={() => {
                    if (!activeProject || !allowedSections.includes('projects')) return;
                    setEditingProject(activeProject);
                    setProjectModalOpen(true);
                  }}
                  onOpenNewVersion={() => setNewVersionModalOpen(true)}
                />
              )}

              {section === 'detailed' && allowedSections.includes('detailed') && (
                <DetailedExpensesView
                  onOpenDetailedAdd={(tagId) => {
                    setEditingDetailedExpense(null);
                    setDefaultDetailedTagId(typeof tagId === 'number' ? tagId : null);
                    setDetailedModalOpen(true);
                  }}
                  onOpenDetailedEdit={(exp) => {
                    setEditingDetailedExpense(exp);
                    setDefaultDetailedTagId(null);
                    setDetailedModalOpen(true);
                  }}
                  onNavigate={handleNavClick}
                />
              )}

              {section === 'expenses' && allowedSections.includes('expenses') && (
                <ExpensesRatesView
                  onOpenDetailedAdd={() => {
                    setEditingDetailedExpense(null);
                    setDefaultDetailedTagId(null);
                    setDetailedModalOpen(true);
                  }}
                  onOpenManualAdd={() => {
                    setEditingExpense(null);
                    setManualModalOpen(true);
                  }}
                  onOpenManualEdit={(exp) => {
                    if (isDetailedExpense(exp)) {
                      setEditingDetailedExpense(exp);
                      setDefaultDetailedTagId(null);
                      setDetailedModalOpen(true);
                    } else {
                      setEditingExpense(exp);
                      setManualModalOpen(true);
                    }
                  }}
                  onOpenExcelImport={() => setExcelModalOpen(true)}
                  onOpenNewVersion={() => setNewVersionModalOpen(true)}
                />
              )}

              {section === 'treasury' && allowedSections.includes('treasury') && (
                <TreasuryView
                  externalCheckModalNonce={treasuryCheckNonce}
                  externalInvoiceModalNonce={treasuryInvoiceNonce}
                />
              )}

              {section === 'counterparties' &&
                allowedSections.includes('counterparties') && (
                  <CounterpartiesView
                    externalCreateNonce={counterpartyModalNonce}
                  />
                )}

              {section === 'versions' && allowedSections.includes('versions') && (
                <VersionsView
                  onOpenNewVersion={() => setNewVersionModalOpen(true)}
                  onInspectInLedger={(versionId) => {
                    if (!allowedSections.includes('expenses')) return;
                    setSelectedVersionId(versionId);
                    setSection('expenses');
                  }}
                />
              )}

              {section === 'categories' && allowedSections.includes('categories') && (
                <CategoriesView />
              )}

              {section === 'media' && allowedSections.includes('media') && (
                <MediaView externalUploadNonce={mediaUploadNonce} />
              )}

              {section === 'shared_folders' && canAccessSharedFolders && (
                <SharedFoldersView />
              )}

              {section === 'projects' && allowedSections.includes('projects') && (
                <ProjectsView
                  onOpenNewProject={() => {
                    setEditingProject(null);
                    setProjectModalOpen(true);
                  }}
                  onOpenEditProject={(proj) => {
                    setEditingProject(proj);
                    setProjectModalOpen(true);
                  }}
                  onSelectAndOpenDashboard={(id) => {
                    setActiveProjectId(id);
                    if (allowedSections.includes('dashboard')) {
                      setSection('dashboard');
                    }
                  }}
                  onSelectAndOpenDetailed={(id) => {
                    setActiveProjectId(id);
                    if (allowedSections.includes('detailed')) {
                      setSection('detailed');
                    }
                  }}
                />
              )}

              {section === 'build_process' &&
                allowedSections.includes('build_process') && (
                  <BuildProcessAssistantView />
                )}

              {section === 'warehousing' &&
                allowedSections.includes('warehousing') && <WarehousingView />}

              {section === 'project_sales' &&
                allowedSections.includes('project_sales') && (
                  <ProjectSalesView />
                )}

              {section === 'properties' &&
                allowedSections.includes('properties') && <PropertiesView />}

              {section === 'decision_chat' && isWorkspaceAdmin && (
                <PropertyDecisionChatView
                  onOpenPropertiesVault={() => handleNavClick('properties')}
                />
              )}

              {section === 'reports' && allowedSections.includes('reports') && (
                <UserReportsView />
              )}

              {section === 'admin_reports' && isWorkspaceAdmin && (
                <AdminReportsView />
              )}

              {section === 'team' && isWorkspaceAdmin && (
                <TeamManagementView
                  externalUserModalNonce={teamUserModalNonce}
                />
              )}

              {section === 'settings' && <SettingsView />}
            </>
          )}
        </main>
      </div>

      <ProjectFormModal
        open={projectModalOpen}
        initialProject={editingProject}
        onClose={() => {
          setProjectModalOpen(false);
          setEditingProject(null);
        }}
        onSave={async (data) => {
          if (editingProject) {
            return updateProject(editingProject.id, data);
          }
          return createProject(data);
        }}
      />

      <ManualExpenseModal
        open={manualModalOpen}
        categories={projectCategories}
        currency={activeProject?.currency ?? 'تعیین‌نشده'}
        initialExpense={editingExpense}
        onClose={() => {
          setManualModalOpen(false);
          setEditingExpense(null);
        }}
        onSave={async (data) => {
          if (editingExpense) {
            const matchedCat = projectCategories.find(
              (c) => c.name === data.categoryName
            );
            return updateExpense(editingExpense.id, {
              ...data,
              categoryId: matchedCat?.id ?? null,
            });
          }
          return addExpenses([{ ...data, source: 'دستی' }], 'append');
        }}
      />

      <DetailedExpenseModal
        open={detailedModalOpen}
        projectId={activeProjectId}
        categories={projectCategories}
        currency={activeProject?.currency ?? 'تعیین‌نشده'}
        initialExpense={editingDetailedExpense}
        initialTagId={defaultDetailedTagId}
        onClose={() => {
          setDetailedModalOpen(false);
          setEditingDetailedExpense(null);
          setDefaultDetailedTagId(null);
        }}
        onSave={async (data) => {
          if (editingDetailedExpense) {
            const matchedCat = projectCategories.find(
              (c) => c.name === data.categoryName
            );
            return updateExpense(editingDetailedExpense.id, {
              ...data,
              categoryId: matchedCat?.id ?? null,
            });
          }
          return addExpenses([{ ...data, source: 'جزئیات' }], 'append');
        }}
      />

      <ExcelImportModal
        open={excelModalOpen}
        existingCount={projectExpenses.length}
        currency={activeProject?.currency ?? 'تعیین‌نشده'}
        onClose={() => setExcelModalOpen(false)}
        onImport={async (items, mode) => addExpenses(items, mode)}
      />

      <NewVersionModal
        open={newVersionModalOpen}
        onClose={() => setNewVersionModalOpen(false)}
      />

      <ChangePasswordModal
        open={passwordModalOpen}
        username={user?.username}
        displayName={user?.displayName}
        onClose={() => setPasswordModalOpen(false)}
      />

      <SharedFolderWindowHost />

      {isWorkspaceAdmin && user?.actorType === 'builder_admin' && (
        <AdminPushPromptHost />
      )}

      {(allowedSections.includes('build_process') ||
        allowedSections.includes('treasury')) &&
        user?.actorType !== 'superadmin' && (
          <ExecutiveAssistantWidget
            activeProjectId={activeProjectId}
            projects={projects}
            onOpenBuildProcessPage={() =>
              handleNavClick(
                allowedSections.includes('build_process')
                  ? 'build_process'
                  : 'treasury'
              )
            }
          />
        )}
    </div>
  );
}

function BuilderDashboardGate() {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading && (!user || user.role !== 'builder')) {
      window.location.replace('/');
    }
  }, [loading, user]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
          در حال بررسی وضعیت نشست کاربری...
        </div>
      </div>
    );
  }

  if (!user || user.role !== 'builder') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
          در حال انتقال به صفحه ورود...
        </div>
      </div>
    );
  }

  return (
    <SharedFoldersProvider>
      <WorkspaceProvider>
        <MainWorkspaceShell />
      </WorkspaceProvider>
    </SharedFoldersProvider>
  );
}

export function BuilderDashboardApp({
  initialUser = null,
}: {
  initialUser?: AuthUser | null;
}) {
  return (
    <AuthProvider
      initialUser={initialUser}
      initialResolved={Boolean(initialUser)}
    >
      <BuilderDashboardGate />
    </AuthProvider>
  );
}

export default BuilderDashboardApp;
