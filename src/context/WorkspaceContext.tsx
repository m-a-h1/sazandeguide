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
import { useAuth } from './AuthContext';
import type {
  AppSection,
  BankAccount,
  CategoryItem,
  CategoryNode,
  CheckDirection,
  CheckStatus,
  Counterparty,
  CounterpartyCategory,
  ExpenseImageAttachment,
  ExpenseItem,
  ExpenseTag,
  PaymentMethod,
  PricingVersion,
  Project,
  ProjectCurrency,
  ProjectStatus,
  ProjectValuation,
  TeamRole,
  TeamUser,
  TreasuryCheck,
  TreasuryInvoice,
} from '../types/app';
import {
  ALL_BUILDER_SECTIONS,
  sanitizeAllowedSections,
} from '../utils/rbac';
import {
  computeCategoryTreeRollup,
  getExpenseCategoryPath,
  remapCategoryRateKeysForRename,
} from '../utils/categoryTree';
import {
  buildVersionPayload,
  calculateProjectValuation,
  computePartnershipMetrics,
  computePerSqm,
} from '../utils/pricing';

export type StorageMode = 'cloud' | 'loading' | 'error';

export interface CheckFormPayload {
  direction: CheckDirection;
  checkNumber: string;
  sayadId: string;
  bankName: string;
  branch: string;
  bankAccountId: number | null;
  bankAccountName: string;
  amount: number;
  issueDateJalali: string;
  dueDateJalali: string;
  settlementDateJalali: string;
  partyId: number | null;
  partyName: string;
  projectId: number | null;
  categoryName: string;
  status: CheckStatus;
  transferredTo: string;
  description: string;
  alarmDaysBefore?: number;
  linkedOrderId?: number | null;
  linkedStepId?: number | null;
  sourceType?: 'manual' | 'project_sale_step';
}

export interface InvoiceFormPayload {
  invoiceNumber: string;
  title: string;
  supplierId: number | null;
  supplierName: string;
  totalAmount: number;
  issueDateJalali: string;
  dueDateJalali: string;
  projectId: number | null;
  constructionStage: string;
  description: string;
  images: ExpenseImageAttachment[];
}

export interface InvoicePaymentPayload {
  dateJalali: string;
  amount: number;
  method: PaymentMethod;
  checkId: number | null;
  bankAccountId: number | null;
  bankAccountName: string;
  referenceNumber: string;
  note: string;
  deductedFromCash: boolean;
}

export interface BankAccountFormPayload {
  title: string;
  bankName: string;
  branch: string;
  accountNumber: string;
  cardNumber: string;
  sheba: string;
  balance: number;
  description: string;
}

export interface TeamRoleFormPayload {
  name: string;
  description: string;
  allowedSections: AppSection[];
}

export interface TeamUserFormPayload {
  displayName: string;
  username: string;
  password?: string;
  roleId: number | null;
  roleName: string;
  useRolePermissions: boolean;
  customSections: AppSection[];
  isActive: boolean;
}

interface WorkspaceContextValue {
  projects: Project[];
  activeProject: Project | null;
  activeProjectId: number | null;
  setActiveProjectId: (id: number) => void;
  projectCategories: CategoryItem[];
  projectExpenses: ExpenseItem[];
  projectTags: ExpenseTag[];
  tagRatesById: Record<number, number>;
  projectVersions: PricingVersion[];
  selectedVersionId: number | 'draft';
  setSelectedVersionId: (id: number | 'draft') => void;
  activeVersion: PricingVersion | null;
  draftValuation: ProjectValuation;
  displayedValuation: ProjectValuation;
  cashBalance: number;
  bankAccounts: BankAccount[];
  checks: TreasuryCheck[];
  invoices: TreasuryInvoice[];
  counterpartyCategories: CounterpartyCategory[];
  counterparties: Counterparty[];
  teamRoles: TeamRole[];
  teamUsers: TeamUser[];
  unreadReportsCount: number;
  setUnreadReportsCount: React.Dispatch<React.SetStateAction<number>>;
  isWorkspaceAdmin: boolean;
  allowedSections: AppSection[];
  builderCurrency: ProjectCurrency;
  storageMode: StorageMode;
  storageError: string | null;
  clearStorageError: () => void;

  createProject: (input: {
    name: string;
    address: string;
    description: string;
    areaSqm: number | null;
    usefulAreaSqm: number | null;
    floors: number | null;
    units: number | null;
    startDateJalali: string;
    endDateJalali: string;
    status: ProjectStatus;
    currency: ProjectCurrency;
    taxPercent: number;
    landPrice: number;
    partnershipPercent: number | null;
  }) => Promise<boolean>;
  updateProject: (
    projectId: number,
    updates: Partial<Omit<Project, 'id'>>
  ) => Promise<boolean>;
  deleteProject: (projectId: number) => Promise<boolean>;

  updateDraftCategoryRate: (
    rateKey: string,
    percent: number | null
  ) => Promise<void>;

  addExpenses: (
    items: Array<{
      categoryName: string;
      subcategory: string;
      categoryPath?: string[];
      tagId?: number | null;
      processStepKey?: string | null;
      processStepTitle?: string;
      dateJalali: string;
      title: string;
      baseAmount: number;
      overridePercent?: number | null;
      source: 'دستی' | 'اکسل' | 'نمونه' | 'جزئیات';
      entryMode?: 'general' | 'detailed';
      unitType?: 'weight' | 'count' | 'meter' | 'service' | null;
      quantity?: number | null;
      itemCount?: number | null;
      weightUnit?: 'kg' | 'ton' | null;
      unitPrice?: number | null;
      description?: string;
      images?: Array<{
        key: string;
        url: string;
        fileName: string;
        contentType: string;
        size: number;
        uploadedAt: string;
      }>;
    }>,
    mode?: 'append' | 'replace'
  ) => Promise<boolean>;
  updateExpense: (
    expenseId: number,
    updates: Partial<Omit<ExpenseItem, 'id' | 'projectId'>>
  ) => Promise<boolean>;
  setSubcategoryOverride: (
    categoryName: string,
    subcategory: string,
    overridePercent: number | null,
    categoryPath?: string[]
  ) => Promise<boolean>;
  deleteExpense: (expenseId: number) => Promise<boolean>;

  createTag: (name: string, percentAdjustment?: number) => Promise<ExpenseTag | null>;
  updateTag: (
    tagId: number,
    updates: Partial<Pick<ExpenseTag, 'name' | 'percentAdjustment'>>
  ) => Promise<boolean>;
  deleteTag: (tagId: number) => Promise<boolean>;

  createCategory: (
    name: string,
    subcategories: string[],
    children?: CategoryNode[]
  ) => Promise<boolean>;
  updateCategory: (
    categoryId: number,
    updates: Partial<Pick<CategoryItem, 'name' | 'subcategories' | 'children' | 'sortOrder'>>
  ) => Promise<boolean>;
  reorderCategories: (orderedIds: number[]) => Promise<void>;
  deleteCategory: (
    categoryId: number,
    targetCategoryId: number | null
  ) => Promise<boolean>;
  resetCategoriesToDefault: () => Promise<boolean>;

  createPricingVersion: (input: {
    name: string;
    versionDateJalali: string;
    description: string;
    referenceVersionId: number | null;
  }) => Promise<PricingVersion | null>;
  updatePricingVersionMeta: (
    versionId: number,
    data: { name: string; versionDateJalali: string; description: string }
  ) => Promise<boolean>;
  deletePricingVersion: (versionId: number) => Promise<boolean>;

  updateCashBalance: (
    mode: 'set' | 'adjust',
    amount: number,
    bankAccountId?: number | null
  ) => Promise<boolean>;
  createBankAccount: (input: BankAccountFormPayload) => Promise<BankAccount | null>;
  updateBankAccount: (
    accountId: number,
    input: BankAccountFormPayload
  ) => Promise<boolean>;
  deleteBankAccount: (accountId: number) => Promise<boolean>;

  createCounterpartyCategory: (input: {
    name: string;
    description: string;
  }) => Promise<CounterpartyCategory | null>;
  updateCounterpartyCategory: (
    categoryId: number,
    input: { name: string; description: string }
  ) => Promise<boolean>;
  deleteCounterpartyCategory: (
    categoryId: number,
    targetCategoryId?: number | null
  ) => Promise<boolean>;

  refreshCounterpartiesData: () => Promise<void>;
  createCounterparty: (input: {
    fullName: string;
    categoryId: number;
    phone: string;
    birthdayJalali?: string;
    address?: string;
    nationalId?: string;
    description: string;
  }) => Promise<Counterparty | null>;
  updateCounterparty: (
    counterpartyId: number,
    input: {
      fullName: string;
      categoryId: number;
      phone: string;
      birthdayJalali?: string;
      address?: string;
      nationalId?: string;
      description: string;
    }
  ) => Promise<boolean>;
  deleteCounterparty: (counterpartyId: number) => Promise<boolean>;

  createCheck: (input: CheckFormPayload) => Promise<TreasuryCheck | null>;
  updateCheck: (
    checkId: number,
    updates: Partial<CheckFormPayload>
  ) => Promise<boolean>;
  deleteCheck: (checkId: number) => Promise<boolean>;
  createInvoice: (input: InvoiceFormPayload) => Promise<TreasuryInvoice | null>;
  updateInvoice: (
    invoiceId: number,
    updates: InvoiceFormPayload
  ) => Promise<boolean>;
  deleteInvoice: (invoiceId: number) => Promise<boolean>;
  addInvoicePayment: (
    invoiceId: number,
    input: InvoicePaymentPayload
  ) => Promise<boolean>;
  deleteInvoicePayment: (
    invoiceId: number,
    paymentId: number
  ) => Promise<boolean>;

  createTeamRole: (input: TeamRoleFormPayload) => Promise<TeamRole | null>;
  updateTeamRole: (
    roleId: number,
    input: TeamRoleFormPayload
  ) => Promise<boolean>;
  deleteTeamRole: (roleId: number) => Promise<boolean>;
  createTeamUser: (input: TeamUserFormPayload) => Promise<TeamUser | null>;
  updateTeamUser: (
    userId: number,
    input: TeamUserFormPayload
  ) => Promise<boolean>;
  deleteTeamUser: (userId: number) => Promise<boolean>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading, getAuthHeaders } = useAuth();

  const [projects, setProjects] = useState<Project[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [tags, setTags] = useState<ExpenseTag[]>([]);
  const [versions, setVersions] = useState<PricingVersion[]>([]);
  const [cashBalance, setCashBalance] = useState<number>(0);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [checks, setChecks] = useState<TreasuryCheck[]>([]);
  const [invoices, setInvoices] = useState<TreasuryInvoice[]>([]);
  const [counterpartyCategories, setCounterpartyCategories] = useState<
    CounterpartyCategory[]
  >([]);
  const [counterparties, setCounterparties] = useState<Counterparty[]>([]);
  const [teamRoles, setTeamRoles] = useState<TeamRole[]>([]);
  const [teamUsers, setTeamUsers] = useState<TeamUser[]>([]);
  const [unreadReportsCount, setUnreadReportsCount] = useState<number>(0);
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<number | 'draft'>(
    'draft'
  );
  const [storageMode, setStorageMode] = useState<StorageMode>('loading');
  const [storageError, setStorageError] = useState<string | null>(null);

  const isWorkspaceAdmin = Boolean(
    user && user.role === 'builder' && user.isWorkspaceAdmin === true
  );

  const allowedSections: AppSection[] = useMemo(() => {
    if (!user || user.role !== 'builder') return [];
    if (user.isWorkspaceAdmin === true) return [...ALL_BUILDER_SECTIONS];
    return sanitizeAllowedSections(user.allowedSections ?? [], {
      allowAdminSections: false,
    });
  }, [user]);

  const authFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const res = await fetch(url, {
        ...init,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
          ...(init?.headers ?? {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'خطا در ارتباط با سرور.');
      }
      return data;
    },
    [getAuthHeaders]
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'builder') {
      setProjects([]);
      setCategories([]);
      setExpenses([]);
      setTags([]);
      setVersions([]);
      setCashBalance(0);
      setBankAccounts([]);
      setChecks([]);
      setInvoices([]);
      setCounterpartyCategories([]);
      setCounterparties([]);
      setTeamRoles([]);
      setTeamUsers([]);
      setUnreadReportsCount(0);
      setActiveProjectId(null);
      setStorageMode('loading');
      return;
    }

    let cancelled = false;
    setStorageMode('loading');
    setStorageError(null);

    authFetch('/api/workspace')
      .then((data) => {
        if (cancelled) return;
        const loadedProjects: Project[] = (data.projects ?? []).map(
          (p: Project) => ({
            ...p,
            usefulAreaSqm:
              typeof p.usefulAreaSqm === 'number' ? p.usefulAreaSqm : null,
            taxPercent: typeof p.taxPercent === 'number' ? p.taxPercent : 0,
            landPrice: typeof p.landPrice === 'number' ? p.landPrice : 0,
            partnershipPercent:
              typeof p.partnershipPercent === 'number'
                ? p.partnershipPercent
                : null,
          })
        );
        const loadedVersions: PricingVersion[] = (data.versions ?? []).map(
          (v: PricingVersion) => ({
            ...v,
            taxPercentSnapshot:
              typeof v.taxPercentSnapshot === 'number'
                ? v.taxPercentSnapshot
                : 0,
            landPriceSnapshot:
              typeof v.landPriceSnapshot === 'number' ? v.landPriceSnapshot : 0,
            partnershipPercentSnapshot:
              typeof v.partnershipPercentSnapshot === 'number'
                ? v.partnershipPercentSnapshot
                : null,
          })
        );
        setProjects(loadedProjects);
        setCategories(data.categories ?? []);
        setExpenses(data.expenses ?? []);
        setTags(data.tags ?? []);
        setVersions(loadedVersions);
        setCashBalance(
          typeof data.cashBalance === 'number' ? data.cashBalance : 0
        );
        setBankAccounts(
          Array.isArray(data.bankAccounts) ? data.bankAccounts : []
        );
        setChecks(Array.isArray(data.checks) ? data.checks : []);
        setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
        setCounterpartyCategories(
          Array.isArray(data.counterpartyCategories)
            ? data.counterpartyCategories
            : []
        );
        setCounterparties(
          Array.isArray(data.counterparties) ? data.counterparties : []
        );
        setTeamRoles(Array.isArray(data.teamRoles) ? data.teamRoles : []);
        setTeamUsers(Array.isArray(data.teamUsers) ? data.teamUsers : []);
        setUnreadReportsCount(
          typeof data.unreadReportsCount === 'number'
            ? data.unreadReportsCount
            : 0
        );
        setActiveProjectId((prev) =>
          prev && loadedProjects.some((p) => p.id === prev)
            ? prev
            : (loadedProjects[0]?.id ?? null)
        );
        setSelectedVersionId('draft');
        setStorageMode('cloud');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error('Failed to load workspace:', err);
        setStorageMode('error');
        setStorageError(
          err instanceof Error
            ? err.message
            : 'بارگذاری اطلاعات از پایگاه داده با خطا روبه‌رو شد.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, user, authFetch]);

  useEffect(() => {
    if (!user || user.role !== 'builder') return;
    const handleTreasurySync = () => {
      authFetch('/api/treasury/checks')
        .then(async (res) => {
          if (!res.ok) return null;
          return res.json();
        })
        .then((data) => {
          if (!data) return;
          if (typeof data.cashBalance === 'number') {
            setCashBalance(data.cashBalance);
          }
          if (Array.isArray(data.bankAccounts)) {
            setBankAccounts(data.bankAccounts);
          }
          if (Array.isArray(data.checks)) {
            setChecks(data.checks);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('treasury:sync', handleTreasurySync);
    return () => {
      window.removeEventListener('treasury:sync', handleTreasurySync);
    };
  }, [user, authFetch]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const builderCurrency: ProjectCurrency = useMemo(() => {
    if (activeProject?.currency && activeProject.currency !== 'تعیین‌نشده') {
      return activeProject.currency;
    }
    const configured = projects.find(
      (p) => p.currency && p.currency !== 'تعیین‌نشده'
    );
    return configured?.currency ?? 'تومان';
  }, [activeProject, projects]);

  const projectCategories = useMemo(
    () =>
      categories
        .filter((c) => c.projectId === activeProjectId)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
    [categories, activeProjectId]
  );

  const projectExpenses = useMemo(
    () =>
      expenses
        .filter((e) => e.projectId === activeProjectId)
        .sort((a, b) => a.id - b.id),
    [expenses, activeProjectId]
  );

  const projectTags = useMemo(
    () =>
      tags
        .filter((t) => t.projectId === activeProjectId)
        .sort((a, b) => a.id - b.id),
    [tags, activeProjectId]
  );

  const tagRatesById = useMemo(() => {
    const map: Record<number, number> = {};
    for (const tag of projectTags) {
      map[tag.id] = tag.percentAdjustment;
    }
    return map;
  }, [projectTags]);

  const projectVersions = useMemo(
    () =>
      versions
        .filter((v) => v.projectId === activeProjectId)
        .sort((a, b) => b.id - a.id),
    [versions, activeProjectId]
  );

  const activeVersion = useMemo(() => {
    if (selectedVersionId === 'draft') return null;
    return projectVersions.find((v) => v.id === selectedVersionId) ?? null;
  }, [projectVersions, selectedVersionId]);

  const draftValuation = useMemo(() => {
    return calculateProjectValuation({
      expenses: projectExpenses,
      categories: projectCategories,
      categoryRates: activeProject?.draftCategoryRates ?? {},
      tagRatesById,
      areaSqm: activeProject?.areaSqm ?? null,
      usefulAreaSqm: activeProject?.usefulAreaSqm ?? null,
      taxPercent: activeProject?.taxPercent ?? 0,
      landPrice: activeProject?.landPrice ?? 0,
      partnershipPercent: activeProject?.partnershipPercent ?? null,
    });
  }, [projectExpenses, projectCategories, activeProject, tagRatesById]);

  const displayedValuation = useMemo((): ProjectValuation => {
    if (!activeVersion) return draftValuation;

    const area = activeProject?.areaSqm ?? null;
    const usefulArea = activeProject?.usefulAreaSqm ?? null;
    const taxPercent = activeVersion.taxPercentSnapshot ?? 0;
    const baseTaxAmount = activeVersion.totalBaseAmount * (taxPercent / 100);
    const totalBaseWithTax = activeVersion.totalBaseAmount + baseTaxAmount;
    const estimatedTaxAmount =
      activeVersion.totalEstimatedAmount * (taxPercent / 100);
    const totalEstimatedWithTax =
      activeVersion.totalEstimatedAmount + estimatedTaxAmount;

    const catTotals = new Map<
      string,
      { baseAmount: number; estimatedAmount: number; itemCount: number }
    >();

    for (const item of activeVersion.itemsSnapshot) {
      const existing = catTotals.get(item.categoryName) ?? {
        baseAmount: 0,
        estimatedAmount: 0,
        itemCount: 0,
      };
      existing.baseAmount += item.baseAmount;
      existing.estimatedAmount += item.estimatedAmount;
      existing.itemCount += 1;
      catTotals.set(item.categoryName, existing);
    }

    const categoryBreakdown = Array.from(catTotals.entries())
      .map(([categoryName, data]) => ({
        categoryName,
        baseAmount: data.baseAmount,
        estimatedAmount: data.estimatedAmount,
        shareOfBasePercent:
          activeVersion.totalBaseAmount > 0
            ? (data.baseAmount / activeVersion.totalBaseAmount) * 100
            : 0,
        shareOfEstimatedPercent:
          activeVersion.totalEstimatedAmount > 0
            ? (data.estimatedAmount / activeVersion.totalEstimatedAmount) * 100
            : 0,
        itemCount: data.itemCount,
      }))
      .sort((a, b) => b.estimatedAmount - a.estimatedAmount);

    const treeRollup = computeCategoryTreeRollup(
      projectCategories,
      activeVersion.itemsSnapshot
    );
    const enrichedItems = activeVersion.itemsSnapshot.map((item) => {
      const share = treeRollup.itemSharesByExpenseId.get(item.expenseId);
      return {
        ...item,
        categoryPath: getExpenseCategoryPath(item),
        shareOfDirectParentBasePercent:
          share?.shareOfDirectParentBasePercent ??
          item.shareOfDirectParentBasePercent ??
          0,
        shareOfDirectParentEstimatedPercent:
          share?.shareOfDirectParentEstimatedPercent ??
          item.shareOfDirectParentEstimatedPercent ??
          0,
        shareOfProjectBasePercent:
          share?.shareOfProjectBasePercent ??
          item.shareOfProjectBasePercent ??
          0,
        shareOfProjectEstimatedPercent:
          share?.shareOfProjectEstimatedPercent ??
          item.shareOfProjectEstimatedPercent ??
          0,
      };
    });

    return {
      items: enrichedItems,
      totalBaseAmount: activeVersion.totalBaseAmount,
      totalReferenceAmount: activeVersion.totalReferenceAmount,
      totalEstimatedAmount: activeVersion.totalEstimatedAmount,
      taxPercent,
      baseTaxAmount,
      totalBaseWithTax,
      estimatedTaxAmount,
      totalEstimatedWithTax,
      diffFromBaseAmount: activeVersion.diffFromBaseAmount,
      diffFromBasePercent: activeVersion.diffFromBasePercent,
      basePerSqm: computePerSqm(activeVersion.totalBaseAmount, area),
      estimatedPerSqm: computePerSqm(activeVersion.totalEstimatedAmount, area),
      basePerUsefulSqm: computePerSqm(activeVersion.totalBaseAmount, usefulArea),
      estimatedPerUsefulSqm: computePerSqm(
        activeVersion.totalEstimatedAmount,
        usefulArea
      ),
      partnership: computePartnershipMetrics({
        pureBaseAmount: activeVersion.totalBaseAmount,
        pureEstimatedAmount: activeVersion.totalEstimatedAmount,
        taxPercent,
        landPrice: activeVersion.landPriceSnapshot ?? 0,
        areaSqm: area,
        usefulAreaSqm: usefulArea,
        partnershipPercent: activeVersion.partnershipPercentSnapshot ?? null,
      }),
      categoryBreakdown,
      categoryTreeBreakdown: treeRollup.tree,
    };
  }, [
    activeVersion,
    draftValuation,
    projectCategories,
    activeProject?.areaSqm,
    activeProject?.usefulAreaSqm,
  ]);

  const createProject: WorkspaceContextValue['createProject'] = async (
    input
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setProjects((prev) => [...prev, res.project]);
      setCategories((prev) => [...prev, ...(res.categories ?? [])]);
      setActiveProjectId(res.project.id);
      setSelectedVersionId('draft');
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ایجاد پروژه انجام نشد.'
      );
      return false;
    }
  };

  const updateProject: WorkspaceContextValue['updateProject'] = async (
    projectId,
    updates
  ) => {
    setStorageError(null);
    try {
      const updated = await authFetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? updated : p))
      );
      if (updates.name) {
        setChecks((prev) =>
          prev.map((c) =>
            c.projectId === projectId ? { ...c, projectName: updated.name } : c
          )
        );
        setInvoices((prev) =>
          prev.map((inv) =>
            inv.projectId === projectId
              ? { ...inv, projectName: updated.name }
              : inv
          )
        );
      }
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش پروژه انجام نشد.'
      );
      return false;
    }
  };

  const deleteProject: WorkspaceContextValue['deleteProject'] = async (
    projectId
  ) => {
    setStorageError(null);
    try {
      await authFetch(`/api/projects/${projectId}`, { method: 'DELETE' });
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف پروژه انجام نشد.'
      );
      return false;
    }

    const nextProjects = projects.filter((p) => p.id !== projectId);
    setProjects(nextProjects);
    setCategories((prev) => prev.filter((c) => c.projectId !== projectId));
    setExpenses((prev) => prev.filter((e) => e.projectId !== projectId));
    setTags((prev) => prev.filter((t) => t.projectId !== projectId));
    setVersions((prev) => prev.filter((v) => v.projectId !== projectId));
    setChecks((prev) =>
      prev.map((c) =>
        c.projectId === projectId ? { ...c, projectId: null } : c
      )
    );
    setInvoices((prev) =>
      prev.map((inv) =>
        inv.projectId === projectId ? { ...inv, projectId: null } : inv
      )
    );
    if (activeProjectId === projectId) {
      setActiveProjectId(nextProjects[0]?.id ?? null);
      setSelectedVersionId('draft');
    }
    return true;
  };

  const rateUpdateSeqRef = useRef<Record<number, number>>({});

  const updateDraftCategoryRate: WorkspaceContextValue['updateDraftCategoryRate'] =
    async (rateKey, percent) => {
      if (!activeProject) return;
      const targetProjectId = activeProject.id;
      const previousRates = { ...(activeProject.draftCategoryRates ?? {}) };
      const nextRates = { ...previousRates };
      if (percent === null) {
        delete nextRates[rateKey];
      } else {
        nextRates[rateKey] = Number.isFinite(percent) ? percent : 0;
      }

      const seq = (rateUpdateSeqRef.current[targetProjectId] ?? 0) + 1;
      rateUpdateSeqRef.current[targetProjectId] = seq;

      setProjects((prev) =>
        prev.map((p) =>
          p.id === targetProjectId ? { ...p, draftCategoryRates: nextRates } : p
        )
      );

      setStorageError(null);
      try {
        const updated = await authFetch(`/api/projects/${targetProjectId}`, {
          method: 'PATCH',
          body: JSON.stringify({ draftCategoryRates: nextRates }),
        });
        if (rateUpdateSeqRef.current[targetProjectId] === seq) {
          setProjects((prev) =>
            prev.map((p) => (p.id === targetProjectId ? updated : p))
          );
        }
      } catch (err: unknown) {
        if (rateUpdateSeqRef.current[targetProjectId] === seq) {
          setProjects((prev) =>
            prev.map((p) =>
              p.id === targetProjectId
                ? { ...p, draftCategoryRates: previousRates }
                : p
            )
          );
        }
        setStorageError(
          err instanceof Error ? err.message : 'به‌روزرسانی نرخ دسته انجام نشد.'
        );
      }
    };

  const addExpenses: WorkspaceContextValue['addExpenses'] = async (
    items,
    mode = 'append'
  ) => {
    if (!activeProjectId) return false;
    setStorageError(null);

    try {
      const res = await authFetch(
        `/api/projects/${activeProjectId}/expenses`,
        {
          method: 'POST',
          body: JSON.stringify({ items, mode }),
        }
      );
      setExpenses((prev) => {
        const base =
          mode === 'replace'
            ? prev.filter((e) => e.projectId !== activeProjectId)
            : prev;
        return [...base, ...(res.inserted ?? [])];
      });
      if (Array.isArray(res.categories)) {
        setCategories((prev) => [
          ...prev.filter((c) => c.projectId !== activeProjectId),
          ...res.categories,
        ]);
      }
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ثبت هزینه‌ها انجام نشد.'
      );
      return false;
    }
  };

  const updateExpense: WorkspaceContextValue['updateExpense'] = async (
    expenseId,
    updates
  ) => {
    if (!activeProjectId) return false;
    setStorageError(null);

    try {
      const res = await authFetch(
        `/api/projects/${activeProjectId}/expenses/${expenseId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(updates),
        }
      );
      const updated = (res?.expense ?? res) as ExpenseItem;
      setExpenses((prev) =>
        prev.map((e) => (e.id === expenseId ? updated : e))
      );
      if (Array.isArray(res?.categories)) {
        setCategories((prev) => [
          ...prev.filter((c) => c.projectId !== activeProjectId),
          ...res.categories,
        ]);
      }
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش هزینه انجام نشد.'
      );
      return false;
    }
  };

  const setSubcategoryOverride: WorkspaceContextValue['setSubcategoryOverride'] =
    async (categoryName, subcategory, overridePercent, categoryPath) => {
      if (!activeProjectId) return false;
      setStorageError(null);

      try {
        await authFetch(
          `/api/projects/${activeProjectId}/expenses/subcategory-override`,
          {
            method: 'POST',
            body: JSON.stringify({
              categoryName,
              subcategory,
              categoryPath,
              overridePercent,
            }),
          }
        );
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'تغییر درصد زیردسته انجام نشد.'
        );
        return false;
      }

      setExpenses((prev) =>
        prev.map((e) => {
          if (e.projectId !== activeProjectId) return e;
          if (Array.isArray(categoryPath) && categoryPath.length > 0) {
            const expPath = getExpenseCategoryPath(e);
            const matchesPrefix =
              expPath.length >= categoryPath.length &&
              categoryPath.every((seg, idx) => expPath[idx] === seg);
            return matchesPrefix ? { ...e, overridePercent } : e;
          }
          return e.categoryName === categoryName && e.subcategory === subcategory
            ? { ...e, overridePercent }
            : e;
        })
      );
      return true;
    };

  const deleteExpense: WorkspaceContextValue['deleteExpense'] = async (
    expenseId
  ) => {
    if (!activeProjectId) return false;
    setStorageError(null);
    try {
      await authFetch(
        `/api/projects/${activeProjectId}/expenses/${expenseId}`,
        { method: 'DELETE' }
      );
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف هزینه انجام نشد.'
      );
      return false;
    }
    setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
    return true;
  };

  const createTag: WorkspaceContextValue['createTag'] = async (
    name,
    percentAdjustment = 0
  ) => {
    if (!activeProjectId) return null;
    setStorageError(null);
    try {
      const created = (await authFetch(
        `/api/projects/${activeProjectId}/tags`,
        {
          method: 'POST',
          body: JSON.stringify({ name, percentAdjustment }),
        }
      )) as ExpenseTag;
      setTags((prev) => [...prev, created]);
      return created;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ایجاد برچسب انجام نشد.'
      );
      return null;
    }
  };

  const updateTag: WorkspaceContextValue['updateTag'] = async (
    tagId,
    updates
  ) => {
    if (!activeProjectId) return false;
    setStorageError(null);
    const previousTag = tags.find((t) => t.id === tagId);
    if (updates.percentAdjustment !== undefined && previousTag) {
      setTags((prev) =>
        prev.map((t) =>
          t.id === tagId
            ? { ...t, percentAdjustment: updates.percentAdjustment! }
            : t
        )
      );
    }
    try {
      const updated = (await authFetch(
        `/api/projects/${activeProjectId}/tags/${tagId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(updates),
        }
      )) as ExpenseTag;
      setTags((prev) => prev.map((t) => (t.id === tagId ? updated : t)));
      if (updates.name) {
        setExpenses((prev) =>
          prev.map((e) =>
            e.projectId === activeProjectId && e.tagId === tagId
              ? { ...e, tagName: updated.name }
              : e
          )
        );
      }
      return true;
    } catch (err: unknown) {
      if (updates.percentAdjustment !== undefined && previousTag) {
        setTags((prev) =>
          prev.map((t) => (t.id === tagId ? previousTag : t))
        );
      }
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش برچسب انجام نشد.'
      );
      return false;
    }
  };

  const deleteTag: WorkspaceContextValue['deleteTag'] = async (tagId) => {
    if (!activeProjectId) return false;
    setStorageError(null);
    try {
      await authFetch(`/api/projects/${activeProjectId}/tags/${tagId}`, {
        method: 'DELETE',
      });
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف برچسب انجام نشد.'
      );
      return false;
    }
    setTags((prev) => prev.filter((t) => t.id !== tagId));
    setExpenses((prev) =>
      prev.map((e) =>
        e.projectId === activeProjectId && e.tagId === tagId
          ? { ...e, tagId: null, tagName: '' }
          : e
      )
    );
    return true;
  };

  const createCategory: WorkspaceContextValue['createCategory'] = async (
    name,
    subcategories,
    children
  ) => {
    if (!activeProjectId) return false;
    setStorageError(null);
    try {
      const created = await authFetch(
        `/api/projects/${activeProjectId}/categories`,
        {
          method: 'POST',
          body: JSON.stringify({ name, subcategories, children }),
        }
      );
      setCategories((prev) => [...prev, created]);
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ایجاد دسته انجام نشد.'
      );
      return false;
    }
  };

  const updateCategory: WorkspaceContextValue['updateCategory'] = async (
    categoryId,
    updates
  ) => {
    if (!activeProjectId) return false;
    setStorageError(null);
    const oldCat = categories.find((c) => c.id === categoryId);
    if (!oldCat) return false;

    try {
      const updated = await authFetch(
        `/api/projects/${activeProjectId}/categories/${categoryId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(updates),
        }
      );
      setCategories((prev) =>
        prev.map((c) => (c.id === categoryId ? updated : c))
      );
      if (updates.name && updates.name !== oldCat.name) {
        setExpenses((prev) =>
          prev.map((e) => {
            if (e.projectId !== activeProjectId || e.categoryId !== categoryId) {
              return e;
            }
            const nextPath = getExpenseCategoryPath(e);
            nextPath[0] = updates.name!;
            return {
              ...e,
              categoryName: updates.name!,
              categoryPath: nextPath,
            };
          })
        );
        if (activeProject) {
          const nextRates = remapCategoryRateKeysForRename(
            activeProject.draftCategoryRates ?? {},
            [oldCat.name],
            updates.name
          );
          setProjects((prev) =>
            prev.map((p) =>
              p.id === activeProject.id
                ? { ...p, draftCategoryRates: nextRates }
                : p
            )
          );
        }
      }
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش دسته انجام نشد.'
      );
      return false;
    }
  };

  const reorderCategories = async (orderedIds: number[]) => {
    if (!activeProjectId) return;
    await authFetch(`/api/projects/${activeProjectId}/categories/reorder`, {
      method: 'PATCH',
      body: JSON.stringify({ orderedIds }),
    }).catch((e) => console.error(e));

    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
    setCategories((prev) =>
      prev.map((c) =>
        c.projectId === activeProjectId && orderMap.has(c.id)
          ? { ...c, sortOrder: orderMap.get(c.id)! }
          : c
      )
    );
  };

  const deleteCategory: WorkspaceContextValue['deleteCategory'] = async (
    categoryId,
    targetCategoryId
  ) => {
    if (!activeProjectId) return false;
    setStorageError(null);
    try {
      await authFetch(
        `/api/projects/${activeProjectId}/categories/${categoryId}`,
        {
          method: 'DELETE',
          body: JSON.stringify({ targetCategoryId }),
        }
      );
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف دسته انجام نشد.'
      );
      return false;
    }

    const targetCat = targetCategoryId
      ? categories.find((c) => c.id === targetCategoryId)
      : null;

    setCategories((prev) => prev.filter((c) => c.id !== categoryId));
    setExpenses((prev) =>
      prev.map((e) => {
        if (e.projectId === activeProjectId && e.categoryId === categoryId) {
          if (targetCat) {
            return {
              ...e,
              categoryId: targetCat.id,
              categoryName: targetCat.name,
            };
          }
          return { ...e, categoryId: null };
        }
        return e;
      })
    );
    return true;
  };

  const resetCategoriesToDefault: WorkspaceContextValue['resetCategoriesToDefault'] =
    async () => {
      if (!activeProjectId) return false;
      setStorageError(null);
      try {
        const res = await authFetch(
          `/api/projects/${activeProjectId}/categories/reset-default`,
          { method: 'POST' }
        );
        if (Array.isArray(res?.categories)) {
          const nextProjectCats = res.categories as CategoryItem[];
          setCategories((prev) => [
            ...prev.filter((c) => c.projectId !== activeProjectId),
            ...nextProjectCats,
          ]);
          if (Array.isArray(res?.expenses)) {
            const nextProjectExps = res.expenses as ExpenseItem[];
            setExpenses((prev) => [
              ...prev.filter((e) => e.projectId !== activeProjectId),
              ...nextProjectExps,
            ]);
          } else {
            const byName = new Map(nextProjectCats.map((c) => [c.name, c.id]));
            setExpenses((prev) =>
              prev.map((e) =>
                e.projectId === activeProjectId && byName.has(e.categoryName)
                  ? { ...e, categoryId: byName.get(e.categoryName)! }
                  : e
              )
            );
          }
          setProjects((prev) =>
            prev.map((p) =>
              p.id === activeProjectId ? { ...p, draftCategoryRates: {} } : p
            )
          );
        }
        return true;
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error
            ? err.message
            : 'بازنشانی دسته‌بندی‌ها به ساختار پیش‌فرض انجام نشد.'
        );
        return false;
      }
    };

  const createPricingVersion: WorkspaceContextValue['createPricingVersion'] =
    async (input) => {
      if (!activeProject) return null;
      setStorageError(null);
      const refVersion = input.referenceVersionId
        ? projectVersions.find((v) => v.id === input.referenceVersionId) ?? null
        : null;

      const payload = buildVersionPayload({
        projectId: activeProject.id,
        name: input.name,
        versionDateJalali: input.versionDateJalali,
        description: input.description,
        expenses: projectExpenses,
        categories: projectCategories,
        categoryRates: activeProject.draftCategoryRates ?? {},
        tagRatesById,
        taxPercent: activeProject.taxPercent ?? 0,
        landPrice: activeProject.landPrice ?? 0,
        partnershipPercent: activeProject.partnershipPercent ?? null,
        referenceVersion: refVersion,
      });

      try {
        const created = (await authFetch(
          `/api/projects/${activeProject.id}/versions`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        )) as PricingVersion;
        setVersions((prev) => [created, ...prev]);
        setSelectedVersionId(created.id);
        return created;
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'ثبت نسخه انجام نشد.'
        );
        return null;
      }
    };

  const updatePricingVersionMeta: WorkspaceContextValue['updatePricingVersionMeta'] =
    async (versionId, data) => {
      if (!activeProjectId) return false;
      setStorageError(null);
      try {
        const updated = await authFetch(
          `/api/projects/${activeProjectId}/versions/${versionId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(data),
          }
        );
        setVersions((prev) =>
          prev.map((v) => (v.id === versionId ? updated : v))
        );
        return true;
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'ویرایش نسخه انجام نشد.'
        );
        return false;
      }
    };

  const deletePricingVersion: WorkspaceContextValue['deletePricingVersion'] =
    async (versionId) => {
      if (!activeProjectId) return false;
      setStorageError(null);
      try {
        await authFetch(
          `/api/projects/${activeProjectId}/versions/${versionId}`,
          { method: 'DELETE' }
        );
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'حذف نسخه انجام نشد.'
        );
        return false;
      }
      setVersions((prev) => prev.filter((v) => v.id !== versionId));
      if (selectedVersionId === versionId) {
        setSelectedVersionId('draft');
      }
      return true;
    };

  const applyTreasuryBalancesFromResponse = (res: {
    cashBalance?: unknown;
    bankAccounts?: unknown;
  }) => {
    if (typeof res.cashBalance === 'number') {
      setCashBalance(res.cashBalance);
    }
    if (Array.isArray(res.bankAccounts)) {
      setBankAccounts(res.bankAccounts as BankAccount[]);
    }
  };

  const updateCashBalance: WorkspaceContextValue['updateCashBalance'] = async (
    mode,
    amount,
    bankAccountId
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch('/api/treasury/cash-balance', {
        method: 'PATCH',
        body: JSON.stringify({
          mode,
          amount,
          ...(bankAccountId ? { bankAccountId } : {}),
        }),
      });
      applyTreasuryBalancesFromResponse(res);
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'به‌روزرسانی موجودی نقدی انجام نشد.'
      );
      return false;
    }
  };

  const createBankAccount: WorkspaceContextValue['createBankAccount'] = async (
    input
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch('/api/treasury/accounts', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      applyTreasuryBalancesFromResponse(res);
      return (res.bankAccount as BankAccount) ?? null;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ثبت حساب بانکی انجام نشد.'
      );
      return null;
    }
  };

  const updateBankAccount: WorkspaceContextValue['updateBankAccount'] = async (
    accountId,
    input
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch(`/api/treasury/accounts/${accountId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      applyTreasuryBalancesFromResponse(res);
      const updatedAcc = res.bankAccount as BankAccount | undefined;
      if (updatedAcc) {
        const label =
          updatedAcc.bankName && !updatedAcc.title.includes(updatedAcc.bankName)
            ? `${updatedAcc.title} (${updatedAcc.bankName})`
            : updatedAcc.title;
        setChecks((prev) =>
          prev.map((c) =>
            c.bankAccountId === accountId ? { ...c, bankAccountName: label } : c
          )
        );
        setInvoices((prev) =>
          prev.map((inv) => ({
            ...inv,
            payments: inv.payments.map((p) =>
              p.bankAccountId === accountId ? { ...p, bankAccountName: label } : p
            ),
          }))
        );
      }
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش حساب بانکی انجام نشد.'
      );
      return false;
    }
  };

  const deleteBankAccount: WorkspaceContextValue['deleteBankAccount'] = async (
    accountId
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch(`/api/treasury/accounts/${accountId}`, {
        method: 'DELETE',
      });
      applyTreasuryBalancesFromResponse(res);
      setChecks((prev) =>
        prev.map((c) =>
          c.bankAccountId === accountId ? { ...c, bankAccountId: null } : c
        )
      );
      setInvoices((prev) =>
        prev.map((inv) => ({
          ...inv,
          payments: inv.payments.map((p) =>
            p.bankAccountId === accountId ? { ...p, bankAccountId: null } : p
          ),
        }))
      );
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف حساب بانکی انجام نشد.'
      );
      return false;
    }
  };

  const refreshCounterpartiesData = async () => {
    const res = await authFetch('/api/counterparties');
    if (Array.isArray(res.categories)) {
      setCounterpartyCategories(res.categories as CounterpartyCategory[]);
    }
    if (Array.isArray(res.counterparties)) {
      setCounterparties(res.counterparties as Counterparty[]);
    }
  };

  const createCounterpartyCategory: WorkspaceContextValue['createCounterpartyCategory'] =
    async (input) => {
      setStorageError(null);
      try {
        const res = await authFetch('/api/counterparties/categories', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        const created = res.category as CounterpartyCategory | undefined;
        if (created) {
          await refreshCounterpartiesData();
          return created;
        }
        return null;
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'ایجاد دسته‌بندی انجام نشد.'
        );
        return null;
      }
    };

  const updateCounterpartyCategory: WorkspaceContextValue['updateCounterpartyCategory'] =
    async (categoryId, input) => {
      setStorageError(null);
      try {
        await authFetch(`/api/counterparties/categories/${categoryId}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        });
        await refreshCounterpartiesData();
        return true;
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'ویرایش دسته‌بندی انجام نشد.'
        );
        return false;
      }
    };

  const deleteCounterpartyCategory: WorkspaceContextValue['deleteCounterpartyCategory'] =
    async (categoryId, targetCategoryId = null) => {
      setStorageError(null);
      try {
        await authFetch(`/api/counterparties/categories/${categoryId}`, {
          method: 'DELETE',
          body: JSON.stringify(
            targetCategoryId ? { targetCategoryId } : {}
          ),
        });
        await refreshCounterpartiesData();
        return true;
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'حذف دسته‌بندی انجام نشد.'
        );
        return false;
      }
    };

  const createCounterparty: WorkspaceContextValue['createCounterparty'] = async (
    input
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch('/api/counterparties', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      const created = res.counterparty as Counterparty | undefined;
      if (created) {
        await refreshCounterpartiesData();
        return created;
      }
      return null;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ثبت طرف‌حساب انجام نشد.'
      );
      return null;
    }
  };

  const updateCounterparty: WorkspaceContextValue['updateCounterparty'] = async (
    counterpartyId,
    input
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch(`/api/counterparties/${counterpartyId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      const updated = res.counterparty as Counterparty | undefined;
      await refreshCounterpartiesData();
      if (updated) {
        setChecks((prev) =>
          prev.map((c) =>
            c.partyId === counterpartyId
              ? { ...c, partyName: updated.fullName }
              : c
          )
        );
        setInvoices((prev) =>
          prev.map((inv) =>
            inv.supplierId === counterpartyId
              ? { ...inv, supplierName: updated.fullName }
              : inv
          )
        );
      }
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش طرف‌حساب انجام نشد.'
      );
      return false;
    }
  };

  const deleteCounterparty: WorkspaceContextValue['deleteCounterparty'] = async (
    counterpartyId
  ) => {
    setStorageError(null);
    try {
      await authFetch(`/api/counterparties/${counterpartyId}`, {
        method: 'DELETE',
      });
      await refreshCounterpartiesData();
      setChecks((prev) =>
        prev.map((c) =>
          c.partyId === counterpartyId ? { ...c, partyId: null } : c
        )
      );
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.supplierId === counterpartyId
            ? { ...inv, supplierId: null }
            : inv
        )
      );
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف طرف‌حساب انجام نشد.'
      );
      return false;
    }
  };

  const createCheck: WorkspaceContextValue['createCheck'] = async (input) => {
    setStorageError(null);
    try {
      const res = await authFetch('/api/treasury/checks', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      if (res.check) {
        setChecks((prev) => [res.check as TreasuryCheck, ...prev]);
      }
      applyTreasuryBalancesFromResponse(res);
      return (res.check as TreasuryCheck) ?? null;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ثبت چک انجام نشد.'
      );
      return null;
    }
  };

  const updateCheck: WorkspaceContextValue['updateCheck'] = async (
    checkId,
    updates
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch(`/api/treasury/checks/${checkId}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      if (res.check) {
        setChecks((prev) =>
          prev.map((c) => (c.id === checkId ? (res.check as TreasuryCheck) : c))
        );
      }
      applyTreasuryBalancesFromResponse(res);
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش چک انجام نشد.'
      );
      return false;
    }
  };

  const deleteCheck: WorkspaceContextValue['deleteCheck'] = async (checkId) => {
    setStorageError(null);
    try {
      const res = await authFetch(`/api/treasury/checks/${checkId}`, {
        method: 'DELETE',
      });
      setChecks((prev) => prev.filter((c) => c.id !== checkId));
      setInvoices((prev) =>
        prev.map((inv) => ({
          ...inv,
          payments: inv.payments.map((p) =>
            p.checkId === checkId ? { ...p, checkId: null } : p
          ),
        }))
      );
      applyTreasuryBalancesFromResponse(res);
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف چک انجام نشد.'
      );
      return false;
    }
  };

  const createInvoice: WorkspaceContextValue['createInvoice'] = async (
    input
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch('/api/treasury/invoices', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      if (res.invoice) {
        setInvoices((prev) => [res.invoice as TreasuryInvoice, ...prev]);
      }
      return (res.invoice as TreasuryInvoice) ?? null;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ثبت فاکتور یا قرارداد انجام نشد.'
      );
      return null;
    }
  };

  const updateInvoice: WorkspaceContextValue['updateInvoice'] = async (
    invoiceId,
    updates
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch(`/api/treasury/invoices/${invoiceId}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      if (res.invoice) {
        setInvoices((prev) =>
          prev.map((inv) =>
            inv.id === invoiceId ? (res.invoice as TreasuryInvoice) : inv
          )
        );
      }
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش فاکتور انجام نشد.'
      );
      return false;
    }
  };

  const deleteInvoice: WorkspaceContextValue['deleteInvoice'] = async (
    invoiceId
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch(`/api/treasury/invoices/${invoiceId}`, {
        method: 'DELETE',
      });
      setInvoices((prev) => prev.filter((inv) => inv.id !== invoiceId));
      applyTreasuryBalancesFromResponse(res);
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف فاکتور انجام نشد.'
      );
      return false;
    }
  };

  const addInvoicePayment: WorkspaceContextValue['addInvoicePayment'] =
    async (invoiceId, input) => {
      setStorageError(null);
      try {
        const res = await authFetch(
          `/api/treasury/invoices/${invoiceId}/payments`,
          {
            method: 'POST',
            body: JSON.stringify(input),
          }
        );
        if (res.invoice) {
          setInvoices((prev) =>
            prev.map((inv) =>
              inv.id === invoiceId ? (res.invoice as TreasuryInvoice) : inv
            )
          );
        }
        applyTreasuryBalancesFromResponse(res);
        return true;
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'ثبت پرداخت مرحله‌ای انجام نشد.'
        );
        return false;
      }
    };

  const deleteInvoicePayment: WorkspaceContextValue['deleteInvoicePayment'] =
    async (invoiceId, paymentId) => {
      setStorageError(null);
      try {
        const res = await authFetch(
          `/api/treasury/invoices/${invoiceId}/payments/${paymentId}`,
          { method: 'DELETE' }
        );
        if (res.invoice) {
          setInvoices((prev) =>
            prev.map((inv) =>
              inv.id === invoiceId ? (res.invoice as TreasuryInvoice) : inv
            )
          );
        }
        applyTreasuryBalancesFromResponse(res);
        return true;
      } catch (err: unknown) {
        setStorageError(
          err instanceof Error ? err.message : 'حذف ردیف پرداخت انجام نشد.'
        );
        return false;
      }
    };

  const refreshTeamData = async () => {
    const res = await authFetch('/api/team');
    if (Array.isArray(res.roles)) setTeamRoles(res.roles as TeamRole[]);
    if (Array.isArray(res.users)) setTeamUsers(res.users as TeamUser[]);
  };

  const createTeamRole: WorkspaceContextValue['createTeamRole'] = async (
    input
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch('/api/team/roles', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      const created = res.role as TeamRole | undefined;
      if (created) {
        setTeamRoles((prev) => [created, ...prev]);
        return created;
      }
      return null;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ایجاد نقش شغلی انجام نشد.'
      );
      return null;
    }
  };

  const updateTeamRole: WorkspaceContextValue['updateTeamRole'] = async (
    roleId,
    input
  ) => {
    setStorageError(null);
    try {
      await authFetch(`/api/team/roles/${roleId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      await refreshTeamData();
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش نقش شغلی انجام نشد.'
      );
      return false;
    }
  };

  const deleteTeamRole: WorkspaceContextValue['deleteTeamRole'] = async (
    roleId
  ) => {
    setStorageError(null);
    try {
      await authFetch(`/api/team/roles/${roleId}`, { method: 'DELETE' });
      await refreshTeamData();
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف نقش شغلی انجام نشد.'
      );
      return false;
    }
  };

  const createTeamUser: WorkspaceContextValue['createTeamUser'] = async (
    input
  ) => {
    setStorageError(null);
    try {
      const res = await authFetch('/api/team/users', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      const created = res.user as TeamUser | undefined;
      if (created) {
        await refreshTeamData();
        return created;
      }
      return null;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ایجاد کاربر جدید انجام نشد.'
      );
      return null;
    }
  };

  const updateTeamUser: WorkspaceContextValue['updateTeamUser'] = async (
    userId,
    input
  ) => {
    setStorageError(null);
    try {
      await authFetch(`/api/team/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      await refreshTeamData();
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'ویرایش کاربر انجام نشد.'
      );
      return false;
    }
  };

  const deleteTeamUser: WorkspaceContextValue['deleteTeamUser'] = async (
    userId
  ) => {
    setStorageError(null);
    try {
      await authFetch(`/api/team/users/${userId}`, { method: 'DELETE' });
      await refreshTeamData();
      return true;
    } catch (err: unknown) {
      setStorageError(
        err instanceof Error ? err.message : 'حذف کاربر انجام نشد.'
      );
      return false;
    }
  };

  return (
    <WorkspaceContext.Provider
      value={{
        projects,
        activeProject,
        activeProjectId,
        setActiveProjectId: (id) => {
          setActiveProjectId(id);
          setSelectedVersionId('draft');
        },
        projectCategories,
        projectExpenses,
        projectTags,
        tagRatesById,
        projectVersions,
        selectedVersionId,
        setSelectedVersionId,
        activeVersion,
        draftValuation,
        displayedValuation,
        cashBalance,
        bankAccounts,
        checks,
        invoices,
        counterpartyCategories,
        counterparties,
        teamRoles,
        teamUsers,
        unreadReportsCount,
        setUnreadReportsCount,
        isWorkspaceAdmin,
        allowedSections,
        builderCurrency,
        storageMode,
        storageError,
        clearStorageError: () => setStorageError(null),
        createProject,
        updateProject,
        deleteProject,
        updateDraftCategoryRate,
        addExpenses,
        updateExpense,
        setSubcategoryOverride,
        deleteExpense,
        createTag,
        updateTag,
        deleteTag,
        createCategory,
        updateCategory,
        reorderCategories,
        deleteCategory,
        resetCategoriesToDefault,
        createPricingVersion,
        updatePricingVersionMeta,
        deletePricingVersion,
        updateCashBalance,
        createBankAccount,
        updateBankAccount,
        deleteBankAccount,
        createCounterpartyCategory,
        updateCounterpartyCategory,
        deleteCounterpartyCategory,
        refreshCounterpartiesData,
        createCounterparty,
        updateCounterparty,
        deleteCounterparty,
        createCheck,
        updateCheck,
        deleteCheck,
        createInvoice,
        updateInvoice,
        deleteInvoice,
        addInvoicePayment,
        deleteInvoicePayment,
        createTeamRole,
        updateTeamRole,
        deleteTeamRole,
        createTeamUser,
        updateTeamUser,
        deleteTeamUser,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
