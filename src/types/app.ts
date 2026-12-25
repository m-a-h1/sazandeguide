export type ProjectStatus = 'در حال ساخت' | 'تکمیل‌شده' | 'متوقف‌شده';

export type ProjectCurrency = 'تعیین‌نشده' | 'تومان' | 'ریال';

export interface Project {
  id: number;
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
  pdfAuditNote: string;
  draftCategoryRates: Record<string, number>;
  createdAt?: string;
  updatedAt?: string;
}

export interface CategoryNode {
  id: string;
  name: string;
  children: CategoryNode[];
}

export interface CategoryItem {
  id: number;
  projectId: number;
  name: string;
  sortOrder: number;
  subcategories: string[];
  children: CategoryNode[];
}

export type ExpenseEntryMode = 'general' | 'detailed';

export type ExpenseUnitType = 'weight' | 'count' | 'meter' | 'service';

export type WeightUnit = 'kg' | 'ton';

export interface ExpenseImageAttachment {
  key: string;
  url: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedAt: string;
}

export interface ExpenseTag {
  id: number;
  projectId: number;
  name: string;
  percentAdjustment: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ExpenseItem {
  id: number;
  projectId: number;
  categoryId: number | null;
  categoryName: string;
  subcategory: string;
  categoryPath?: string[];
  dateJalali: string;
  title: string;
  baseAmount: number;
  overridePercent: number | null;
  source: 'دستی' | 'اکسل' | 'نمونه' | 'جزئیات';
  entryMode?: ExpenseEntryMode;
  unitType?: ExpenseUnitType | null;
  quantity?: number | null;
  itemCount?: number | null;
  weightUnit?: WeightUnit | null;
  unitPrice?: number | null;
  description?: string;
  images?: ExpenseImageAttachment[];
  tagId?: number | null;
  tagName?: string;
  processStepKey?: string | null;
  processStepTitle?: string;
}

export interface VersionItemSnapshot {
  expenseId: number;
  title: string;
  categoryName: string;
  subcategory: string;
  categoryPath?: string[];
  dateJalali: string;
  baseAmount: number;
  referenceAmount: number;
  categoryRateApplied: number;
  overridePercent: number | null;
  effectivePercent: number;
  rateSource: 'CATEGORY' | 'TAG' | 'INDEPENDENT';
  tagId?: number | null;
  tagName?: string;
  estimatedAmount: number;
  diffFromBaseAmount: number;
  diffFromBasePercent: number;
  shareOfDirectParentBasePercent?: number;
  shareOfDirectParentEstimatedPercent?: number;
  shareOfProjectBasePercent?: number;
  shareOfProjectEstimatedPercent?: number;
}

export interface PricingVersion {
  id: number;
  projectId: number;
  name: string;
  versionDateJalali: string;
  description: string;
  baseReferenceType: 'BASE' | 'VERSION';
  parentVersionId: number | null;
  parentVersionName: string | null;
  categoryRatesSnapshot: Record<string, number>;
  taxPercentSnapshot: number;
  landPriceSnapshot: number;
  partnershipPercentSnapshot: number | null;
  totalBaseAmount: number;
  totalReferenceAmount: number;
  totalEstimatedAmount: number;
  diffFromBaseAmount: number;
  diffFromBasePercent: number;
  itemsSnapshot: VersionItemSnapshot[];
  createdAt?: string;
}

export interface CategoryBreakdownItem {
  categoryName: string;
  baseAmount: number;
  estimatedAmount: number;
  shareOfBasePercent: number;
  shareOfEstimatedPercent: number;
  itemCount: number;
}

export interface CategoryTreeSummaryNode {
  nodeId: string;
  name: string;
  path: string[];
  rateKey: string;
  directBaseAmount: number;
  directEstimatedAmount: number;
  directItemCount: number;
  totalBaseAmount: number;
  totalEstimatedAmount: number;
  totalItemCount: number;
  shareOfParentBasePercent: number;
  shareOfParentEstimatedPercent: number;
  shareOfProjectBasePercent: number;
  shareOfProjectEstimatedPercent: number;
  children: CategoryTreeSummaryNode[];
}

export interface PartnershipValuationMetrics {
  landPrice: number;
  partnershipPercent: number | null;
  builderUsefulAreaSqm: number | null;
  totalBaseWithLand: number;
  totalEstimatedWithLand: number;
  totalEstimatedWithLandAndTax: number;
  basePerTotalSqmWithLand: number | null;
  estimatedPerTotalSqmWithLand: number | null;
  basePerUsefulSqmWithLand: number | null;
  estimatedPerUsefulSqmWithLand: number | null;
  partnershipCostPerBuilderUsefulSqm: number | null;
  partnershipCostWithTaxPerBuilderUsefulSqm: number | null;
  partnershipPureCostPerBuilderUsefulSqm: number | null;
}

export interface ProjectValuation {
  items: VersionItemSnapshot[];
  totalBaseAmount: number;
  totalReferenceAmount: number;
  totalEstimatedAmount: number;
  taxPercent: number;
  baseTaxAmount: number;
  totalBaseWithTax: number;
  estimatedTaxAmount: number;
  totalEstimatedWithTax: number;
  diffFromBaseAmount: number;
  diffFromBasePercent: number;
  basePerSqm: number | null;
  estimatedPerSqm: number | null;
  basePerUsefulSqm: number | null;
  estimatedPerUsefulSqm: number | null;
  partnership: PartnershipValuationMetrics;
  categoryBreakdown: CategoryBreakdownItem[];
  categoryTreeBreakdown?: CategoryTreeSummaryNode[];
}

export interface AiCostAnalysis {
  summary: string;
  keyDrivers: string[];
  riskWarnings: string[];
  recommendations: string[];
}

export type AppSection =
  | 'dashboard'
  | 'treasury'
  | 'counterparties'
  | 'detailed'
  | 'expenses'
  | 'versions'
  | 'categories'
  | 'media'
  | 'shared_folders'
  | 'projects'
  | 'build_process'
  | 'warehousing'
  | 'project_sales'
  | 'properties'
  | 'decision_chat'
  | 'reports'
  | 'admin_reports'
  | 'team'
  | 'settings';

export type MediaItemKind = 'folder' | 'file';

export type MediaFileCategory =
  | 'folder'
  | 'image'
  | 'pdf'
  | 'spreadsheet'
  | 'document'
  | 'audio'
  | 'video'
  | 'archive'
  | 'other';

export interface ProjectMediaItem {
  id: number;
  projectId: number;
  userId: number;
  kind: MediaItemKind;
  parentFolderId: number | null;
  name: string;
  description: string;
  dateJalali: string;
  fileName: string;
  mimeType: string;
  extension: string;
  fileCategory: MediaFileCategory;
  sizeBytes: number;
  storage: 'none' | 's3' | 'db';
  uploadedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CounterpartyCategory {
  id: number;
  userId: number;
  name: string;
  description: string;
  counterpartyCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Counterparty {
  id: number;
  userId: number;
  fullName: string;
  phone: string;
  birthdayJalali: string;
  address: string;
  nationalId?: string;
  description: string;
  categoryId: number | null;
  categoryName: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BankAccount {
  id: number;
  userId: number;
  title: string;
  bankName: string;
  branch: string;
  accountNumber: string;
  cardNumber: string;
  sheba: string;
  balance: number;
  description: string;
  createdAt?: string;
  updatedAt?: string;
}

export type CheckDirection = 'issued' | 'received';

export type CheckStatus =
  | 'pending'
  | 'cleared'
  | 'bounced'
  | 'transferred'
  | 'canceled';

export interface TreasuryCheck {
  id: number;
  userId: number;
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
  projectName: string;
  categoryName: string;
  status: CheckStatus;
  transferredTo: string;
  description: string;
  alarmDaysBefore?: number;
  linkedOrderId?: number | null;
  linkedStepId?: number | null;
  sourceType?: 'manual' | 'project_sale_step';
  createdAt?: string;
  updatedAt?: string;
}

export type PaymentMethod = 'cash' | 'bank_transfer' | 'check';

export interface InvoicePayment {
  id: number;
  dateJalali: string;
  amount: number;
  method: PaymentMethod;
  checkId: number | null;
  bankAccountId: number | null;
  bankAccountName: string;
  referenceNumber: string;
  note: string;
  deductedFromCash: boolean;
  createdAt?: string;
}

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overdue';

export interface TreasuryInvoice {
  id: number;
  userId: number;
  invoiceNumber: string;
  title: string;
  supplierId: number | null;
  supplierName: string;
  totalAmount: number;
  issueDateJalali: string;
  dueDateJalali: string;
  projectId: number | null;
  projectName: string;
  constructionStage: string;
  description: string;
  images: ExpenseImageAttachment[];
  payments: InvoicePayment[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ComputedInvoiceSummary {
  paidAmount: number;
  remainingBalance: number;
  progressPercent: number;
  status: InvoiceStatus;
  isOverdue: boolean;
  activePaymentsCount: number;
  bouncedOrCanceledPaymentsCount: number;
}

export type ObligationTimeframe =
  | 'overdue'
  | 'today'
  | 'next7'
  | 'next30'
  | 'later';

export interface UpcomingObligation {
  uid: string;
  kind: 'check' | 'invoice';
  direction: 'outflow' | 'inflow';
  title: string;
  subtitle: string;
  partyId?: number | null;
  partyName: string;
  projectId: number | null;
  projectName: string;
  dueDateJalali: string;
  daysUntilDue: number;
  timeframe: ObligationTimeframe;
  isUrgent3Days: boolean;
  amount: number;
  checkId?: number;
  invoiceId?: number;
}

export interface MoneyTrailEntry {
  uid: string;
  dateJalali: string;
  partyId?: number | null;
  partyName: string;
  projectId: number | null;
  projectName: string;
  sourceType: 'invoice_payment' | 'standalone_check';
  direction: 'outflow' | 'inflow';
  amount: number;
  method: PaymentMethod | 'check';
  methodLabel: string;
  bankAccountId?: number | null;
  bankAccountName?: string;
  invoiceId?: number;
  invoiceTitle?: string;
  checkId?: number;
  checkNumber?: string;
  sayadId?: string;
  checkStatus?: CheckStatus;
  referenceNumber: string;
  note: string;
}

export interface SupplierLedgerSummary {
  partyId?: number | null;
  partyName: string;
  invoiceCount: number;
  totalInvoiced: number;
  totalPaidOnInvoices: number;
  totalRemainingOnInvoices: number;
  issuedChecksPending: number;
  issuedChecksCleared: number;
  receivedChecksPending: number;
  receivedChecksCleared: number;
  lastActivityDate: string;
  trail: MoneyTrailEntry[];
}

export type ActorType = 'superadmin' | 'builder_admin' | 'team_user';

export interface TeamRole {
  id: number;
  builderId: number;
  name: string;
  description: string;
  allowedSections: AppSection[];
  userCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface TeamUser {
  id: number;
  builderId: number;
  displayName: string;
  username: string;
  roleId: number | null;
  roleName: string;
  useRolePermissions: boolean;
  customSections: AppSection[];
  effectiveSections: AppSection[];
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type ReportTranscriptionStatus =
  | 'none'
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed';

export interface DailyReport {
  id: number;
  builderId: number;
  authorActorType: 'builder_admin' | 'team_user';
  authorActorId: number;
  authorKey: string;
  authorName: string;
  authorUsername: string;
  authorJobTitle: string;
  title: string;
  reportDateJalali: string;
  notes: string;
  hasAudio: boolean;
  audioStorage: 'none' | 's3' | 'db';
  audioKey: string;
  audioUrl: string;
  audioMimeType: string;
  audioDurationSec: number | null;
  transcript: string;
  summary: string;
  transcriptionStatus: ReportTranscriptionStatus;
  transcriptionError: string;
  isRead: boolean;
  readAt: string | null;
  readByName: string;
  projectId: number | null;
  projectName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReportAuthorSummary {
  authorKey: string;
  authorActorType: 'builder_admin' | 'team_user';
  authorActorId: number;
  authorName: string;
  authorUsername: string;
  authorJobTitle: string;
  isActive: boolean;
  unreadCount: number;
  totalCount: number;
  latestReportDateJalali: string;
}

export type PropertyAssetType =
  | 'land'
  | 'building'
  | 'unit'
  | 'commercial'
  | 'gold'
  | 'dollar'
  | 'other';

export interface PropertyAsset {
  id: number;
  builderId: number;
  type: PropertyAssetType;
  title: string;
  estimatedTotalValue: number;
  purchaseValue: number | null;
  areaSqm: number | null;
  usefulAreaSqm: number | null;
  weightGrams: number | null;
  karat: number | null;
  coinCount: number | null;
  currencyAmount: number | null;
  quantity: number | null;
  unitLabel: string;
  unitPrice: number | null;
  floorsOrUnitNo: string;
  documentStatus: string;
  locationOrHolder: string;
  acquisitionDateJalali: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface PropertyPortfolioBreakdownItem {
  type: PropertyAssetType;
  label: string;
  count: number;
  totalValue: number;
  sharePercent: number;
  totalAreaSqm: number;
  totalWeightGrams: number;
  totalCurrencyAmount: number;
}

export interface PropertyPortfolioSummary {
  totalValue: number;
  totalPurchaseValue: number;
  totalCount: number;
  totalRealEstateSqm: number;
  totalGoldGrams: number;
  totalDollarAmount: number;
  breakdownByType: PropertyPortfolioBreakdownItem[];
}

export type SharedFolderPermission = 'edit' | 'view';

export interface SharedFolderRecipient {
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  builderId: number;
  displayName: string;
  username: string;
  permission: SharedFolderPermission;
  addedAt: string;
}

export interface WorkspaceShareCandidate {
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  builderId: number;
  displayName: string;
  username: string;
  roleName: string;
}

export interface SharedFolderSummary {
  id: number;
  ownerBuilderId: number;
  sourceProjectId: number;
  sourceProjectName: string;
  sourceFolderId: number;
  title: string;
  description: string;
  dateJalali: string;
  createdByActorType: 'builder_admin' | 'team_user';
  createdByActorId: number;
  createdByName: string;
  createdByUsername: string;
  shares: SharedFolderRecipient[];
  syncVersion: number;
  itemCount: number;
  totalBytes: number;
  myPermission: 'owner' | SharedFolderPermission;
  isOwner: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediaClipboardItem {
  sourceKind: 'project' | 'shared';
  sourceProjectId: number;
  sourceShareId: number | null;
  itemId: number;
  kind: MediaItemKind;
  name: string;
  fileCategory: MediaFileCategory;
  extension: string;
  sizeBytes: number;
}

export type SharedFolderRealtimeEvent =
  | {
      type: 'shared_folder:sync';
      shareId: number;
      sourceProjectId: number;
      sourceFolderId: number;
      syncVersion: number;
      reason: string;
      actorName: string;
      actorKey: string;
      timestamp: string;
    }
  | {
      type: 'shared_list:updated';
      shareId: number;
      sourceProjectId: number;
      sourceFolderId: number;
      ownerBuilderId: number;
      recipientKeys: string[];
      reason: string;
      timestamp: string;
    }
  | {
      type: 'project_media:sync';
      projectId: number;
      builderId: number;
      reason: string;
      actorName: string;
      actorKey: string;
      timestamp: string;
    };

export interface ProjectFloorPriceConfig {
  floorNumber: number;
  label: string;
  pricePerSqm: number;
  isCustomPrice?: boolean;
  notes: string;
}

export interface ProjectSaleConfig {
  id?: number;
  builderId: number;
  projectId: number;
  salesEnabled: boolean;
  totalShares: number;
  shareUnitPrice: number;
  interestPercent: number;
  followLatestVersion?: boolean;
  defaultUnitAreaSqm: number;
  floorPrices: ProjectFloorPriceConfig[];
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ProjectSaleUnitStatus = 'available' | 'reserved' | 'sold';

export interface ProjectSaleUnit {
  id: number;
  builderId: number;
  projectId: number;
  unitCode: string;
  title: string;
  floorNumber: number;
  areaSqm: number;
  shareEquivalent: number;
  fixedPrice: number;
  autoPriceFromVersion?: boolean;
  status: ProjectSaleUnitStatus;
  buyerId: number | null;
  soldDateJalali: string;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProjectBuyerAccount {
  id: number;
  builderId: number;
  counterpartyId?: number | null;
  fullName: string;
  phone: string;
  birthdayJalali?: string;
  address?: string;
  nationalId: string;
  notes: string;
  categoryId?: number | null;
  categoryName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ProjectSaleOrderType = 'share' | 'unit';
export type ProjectSaleOrderStatus = 'active' | 'canceled';
export type ProjectSalePaymentStatus = 'paid' | 'partial' | 'pending';
export type ProjectSalePaymentStepStatus = 'pending' | 'paid';

export interface ProjectSalePaymentStep {
  id: number;
  stepNumber: number;
  title: string;
  amount: number;
  dueDateJalali: string;
  status: ProjectSalePaymentStepStatus;
  paidDateJalali: string;
  paidAmount: number;
  notes: string;
  bankAccountId?: number | null;
  bankAccountName?: string;
  treasuryTransactionId?: number | null;
  treasurySyncedAmount?: number;
  paymentMethod?: PaymentMethod;
  checkNumber?: string;
  linkedCheckId?: number | null;
}

export interface ProjectSaleOrder {
  id: number;
  builderId: number;
  projectId: number;
  buyerId: number;
  buyerName: string;
  buyerPhone: string;
  saleType: ProjectSaleOrderType;
  sharesCount: number;
  unitId: number | null;
  unitTitle: string;
  floorNumber: number | null;
  unitPriceApplied: number;
  totalAmount: number;
  paidAmount: number;
  paymentStatus: ProjectSalePaymentStatus;
  paymentSteps?: ProjectSalePaymentStep[];
  bankAccountId?: number | null;
  bankAccountName?: string;
  treasurySyncedAmount?: number;
  treasuryTransactionId?: number | null;
  saleDateJalali: string;
  buybackCommitmentDateJalali?: string;
  buybackAlarmDaysBefore?: number;
  status: ProjectSaleOrderStatus;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ProjectWaitlistInterestType = 'share' | 'unit' | 'either';
export type ProjectWaitlistStatus =
  | 'waiting'
  | 'contacted'
  | 'converted'
  | 'canceled';

export interface ProjectWaitlistEntry {
  id: number;
  builderId: number;
  projectId: number;
  buyerId: number;
  buyerName: string;
  buyerPhone: string;
  interestType: ProjectWaitlistInterestType;
  requestedShares: number | null;
  preferredFloor: number | null;
  preferredUnitId: number | null;
  preferredUnitTitle: string;
  maxBudget: number | null;
  status: ProjectWaitlistStatus;
  convertedOrderId: number | null;
  requestedDateJalali: string;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ProjectSellQueueStatus =
  | 'waiting'
  | 'matched'
  | 'sold'
  | 'canceled';

export interface ProjectSellQueueEntry {
  id: number;
  builderId: number;
  projectId: number;
  sellerId: number;
  sellerName: string;
  sellerPhone: string;
  sourceOrderId: number | null;
  unitId: number | null;
  unitTitle: string;
  sharesCount: number;
  askingPricePerSqm: number;
  askingTotalPrice: number;
  commitmentDateJalali: string;
  alarmDaysBefore: number;
  status: ProjectSellQueueStatus;
  requestedDateJalali: string;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProjectShareholderHolding {
  buyerId: number;
  fullName: string;
  phone: string;
  directShares: number;
  unitShares: number;
  totalEquivalentShares: number;
  ownershipPercent: number;
  ownedUnitIds: number[];
  ownedUnitTitles: string[];
  totalContractValue: number;
  totalPaidAmount: number;
  ordersCount: number;
}

export interface ProjectUnitSalesBreakdown {
  unitId: number;
  directSharesSold: number;
  unitOrderSharesSold: number;
  totalSharesSold: number;
  remainingShares: number;
  isWholeSold: boolean;
  hasPartialShareSales: boolean;
  canSellWholeUnit: boolean;
  canSellShares: boolean;
  shareholderNames: Array<{
    buyerId: number;
    fullName: string;
    sharesCount: number;
  }>;
}

export interface ProjectFloorSalesSummary {
  floorNumber: number;
  label: string;
  pricePerSqm: number;
  salePricePerSqm: number;
  isCustomPrice?: boolean;
  totalUnits: number;
  availableUnits: number;
  partialShareUnits: number;
  soldUnits: number;
  reservedUnits: number;
  totalAreaSqm: number;
  totalSharesEquivalent: number;
}

export interface ComputedProjectSalesSummary {
  projectId: number;
  projectName: string;
  currency: ProjectCurrency;
  projectFloors: number;
  projectPlannedUnits: number;
  projectAreaSqm: number | null;
  projectUsefulAreaSqm: number | null;
  salesEnabled: boolean;
  interestPercent: number;
  followLatestVersion: boolean;
  shareUnitPrice: number;
  shareSaleUnitPrice: number;
  latestVersionId: number | null;
  latestVersionName: string;
  latestVersionDateJalali: string;
  versionTotalCost: number;
  versionCostPerSqm: number;
  versionCostPerShare: number;
  totalShares: number;
  directSharesSold: number;
  unallocatedDirectSharesSold: number;
  unitSharesSold: number;
  totalSharesSold: number;
  remainingShares: number;
  soldPercent: number;
  totalConfiguredUnits: number;
  soldUnitsCount: number;
  partialShareUnitsCount: number;
  reservedUnitsCount: number;
  availableUnitsCount: number;
  activeWaitlistCount: number;
  totalWaitlistRequestedShares: number;
  shareholdersCount: number;
  directSharesRevenue: number;
  unitsRevenue: number;
  totalRevenue: number;
  totalPaidAmount: number;
  shareholders: ProjectShareholderHolding[];
  floorSummaries: ProjectFloorSalesSummary[];
  unitBreakdowns: Record<number, ProjectUnitSalesBreakdown>;
}

export interface ProjectSalesWorkspacePayload {
  configs: ProjectSaleConfig[];
  units: ProjectSaleUnit[];
  buyers: ProjectBuyerAccount[];
  counterparties?: Counterparty[];
  counterpartyCategories?: CounterpartyCategory[];
  orders: ProjectSaleOrder[];
  waitlist: ProjectWaitlistEntry[];
  sellQueue?: ProjectSellQueueEntry[];
  latestVersions?: PricingVersion[];
}

export interface TreasuryTransaction {
  id: number;
  userId: number;
  sourceType: 'project_sale_order' | 'project_sale_step';
  sourceKey: string;
  projectId: number | null;
  projectName: string;
  orderId: number;
  stepId: number | null;
  buyerId: number | null;
  buyerName: string;
  bankAccountId: number | null;
  bankAccountName: string;
  direction: 'inflow' | 'reversal';
  amount: number;
  currency: ProjectCurrency;
  dateJalali: string;
  description: string;
  createdAt?: string;
  updatedAt?: string;
}

export type BalanceLogSource =
  | 'project_sale'
  | 'project_sale_reversal'
  | 'check_cleared'
  | 'check_reversed'
  | 'invoice_payment'
  | 'invoice_reversal'
  | 'manual_set'
  | 'manual_adjust'
  | 'bank_account_create'
  | 'bank_account_update'
  | 'bank_account_delete';

export interface BalanceLogEntry {
  id: number;
  userId: number;
  source: BalanceLogSource;
  delta: number;
  previousBalance: number;
  newBalance: number;
  bankAccountId: number | null;
  bankAccountName: string;
  referenceType: 'order' | 'check' | 'invoice' | 'account' | 'manual' | null;
  referenceId: number | null;
  projectId: number | null;
  projectName: string;
  partyName: string;
  actorName: string;
  description: string;
  dateJalali: string;
  createdAt?: string;
}

export type DecisionTargetType = 'portfolio' | 'project' | 'property_asset';

export interface AdviserStrategySettings {
  id: number;
  builderId: number;
  currency: ProjectCurrency;
  planningHorizonMonths: number;
  cashSafetyBufferAmount: number;
  maxIdleCashAmount: number;
  annualInflationAssumptionPercent: number;
  hedgingNotes: string;
  updatedBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SeasonalSalesAdapterResult {
  status: 'not_connected' | 'connected';
  seasonalSummary: string | null;
  note: string;
}

export interface AlternativeOpportunityInput {
  title: string;
  capitalRequired: number | null;
  expectedAnnualReturnPercent: number | null;
  liquidityMonths: number | null;
  notes: string;
}

export interface PropertyDecisionProfile {
  id: number;
  builderId: number;
  targetType: DecisionTargetType;
  targetId: number;
  currency: ProjectCurrency;
  ownershipSharePercent: number | null;
  monthlyRentIncome: number | null;
  monthlyHoldingCost: number | null;
  remainingConstructionCost: number | null;
  committedCashAmount: number | null;
  annualDiscountRatePercent: number | null;
  sellingCostPercent: number | null;
  holdingHorizonMonths: number | null;
  expectedAnnualAppreciationPercent: number | null;
  currentEstimatedValue: number | null;
  alternativeOpportunity: AlternativeOpportunityInput | null;
  notes: string;
  updatedBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export type MarketEvidenceKind =
  | 'asking_listing'
  | 'actual_transaction'
  | 'formal_offer';

export type MarketEvidenceConfidence = 'high' | 'medium' | 'low';

export interface MarketEvidencePaymentStep {
  title: string;
  amount: number;
  dueDateJalali: string;
  confirmed: boolean;
}

export interface PropertyMarketEvidence {
  id: number;
  builderId: number;
  targetType: DecisionTargetType;
  targetId: number;
  kind: MarketEvidenceKind;
  title: string;
  priceTotal: number | null;
  pricePerSqm: number | null;
  areaSqm: number | null;
  floorNumber: number | null;
  locationText: string;
  currency: ProjectCurrency;
  evidenceDateJalali: string;
  paymentTerms: string;
  paymentSteps: MarketEvidencePaymentStep[];
  sourceName: string;
  confidence: MarketEvidenceConfidence;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DecisionChatPendingUpdate {
  id: string;
  status: 'pending' | 'confirmed' | 'rejected';
  summary: string;
  proposedChanges: Record<
    string,
    string | number | null | AlternativeOpportunityInput
  >;
  appliedAt?: string | null;
}

export interface DecisionChatToolCitation {
  toolName: string;
  label: string;
  sourceType: 'recorded_fact' | 'user_input' | 'calculation';
  asOfDateJalali: string;
}

export interface DecisionChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  citations?: DecisionChatToolCitation[];
  pendingUpdate?: DecisionChatPendingUpdate | null;
}

export interface DecisionChatThread {
  id: number;
  builderId: number;
  actorId: number;
  targetType: DecisionTargetType;
  targetId: number;
  targetTitle: string;
  title: string;
  messages: DecisionChatMessage[];
  createdAt: string;
  updatedAt: string;
}



