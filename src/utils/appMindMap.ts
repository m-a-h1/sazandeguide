export type MindMapDomainId =
  | 'core'
  | 'finance'
  | 'process'
  | 'treasury'
  | 'assets'
  | 'workspace';

export type MindMapEdgeKind =
  | 'data_flow'
  | 'live_sync'
  | 'ai_notify'
  | 'rbac';

export type MindMapAccessLevel =
  | 'member'
  | 'admin'
  | 'superadmin'
  | 'system';

export interface MindMapDomain {
  id: MindMapDomainId;
  label: string;
  color: string;
  softBg: string;
  border: string;
  text: string;
}

export interface MindMapNode {
  id: string;
  label: string;
  shortLabel: string;
  domain: MindMapDomainId;
  access: MindMapAccessLevel;
  description: string;
  models: string[];
  /** Relative canvas position on the 1800x1200 radial mind-map canvas */
  x: number;
  y: number;
  isHub?: boolean;
}

export interface MindMapEdge {
  id: string;
  from: string;
  to: string;
  kind: MindMapEdgeKind;
  label: string;
  bidirectional?: boolean;
}

export const MIND_MAP_CANVAS = {
  width: 1760,
  height: 1180,
  centerX: 880,
  centerY: 590,
};

export const MIND_MAP_DOMAINS: Record<MindMapDomainId, MindMapDomain> = {
  core: {
    id: 'core',
    label: 'هسته مرکزی',
    color: '#0f172a',
    softBg: '#f1f5f9',
    border: '#0f172a',
    text: '#0f172a',
  },
  finance: {
    id: 'finance',
    label: 'مالی، هزینه و قیمت‌گذاری',
    color: '#0284c7',
    softBg: '#f0f9ff',
    border: '#7dd3fc',
    text: '#0c4a6e',
  },
  process: {
    id: 'process',
    label: 'فرایند ساخت و گزارش‌دهی',
    color: '#059669',
    softBg: '#ecfdf5',
    border: '#6ee7b7',
    text: '#064e3b',
  },
  treasury: {
    id: 'treasury',
    label: 'خزانه‌داری، فروش و طرف‌حساب',
    color: '#d97706',
    softBg: '#fffbeb',
    border: '#fcd34d',
    text: '#78350f',
  },
  assets: {
    id: 'assets',
    label: 'املاک و تصمیم‌سازی',
    color: '#7c3aed',
    softBg: '#f5f3ff',
    border: '#c4b5fd',
    text: '#4c1d95',
  },
  workspace: {
    id: 'workspace',
    label: 'مستندات، تیم و زیرساخت',
    color: '#475569',
    softBg: '#f8fafc',
    border: '#cbd5e1',
    text: '#1e293b',
  },
};

export const MIND_MAP_EDGE_STYLES: Record<
  MindMapEdgeKind,
  { label: string; color: string; dashed: boolean }
> = {
  data_flow: {
    label: 'جریان داده',
    color: '#0284c7',
    dashed: false,
  },
  live_sync: {
    label: 'همگام‌سازی زنده',
    color: '#059669',
    dashed: true,
  },
  ai_notify: {
    label: 'هوش مصنوعی و اعلان',
    color: '#7c3aed',
    dashed: true,
  },
  rbac: {
    label: 'دسترسی و ساختار (RBAC)',
    color: '#64748b',
    dashed: false,
  },
};

export const MIND_MAP_NODES: MindMapNode[] = [
  // Center hub
  {
    id: 'projects',
    label: 'مدیریت پروژه‌ها (هسته سامانه)',
    shortLabel: 'پروژه‌ها',
    domain: 'core',
    access: 'member',
    description:
      'نقطه کانونی داده‌ها؛ هر هزینه، نسخه قیمت‌گذاری، نقشه فرایند ساخت، گزارش روزانه، فروش و پوشه مستندات به یک پروژه متصل می‌شود.',
    models: ['Project', 'Counter'],
    x: 880,
    y: 590,
    isHub: true,
  },

  // Top-Left cluster: Finance, Expenses & Pricing
  {
    id: 'categories',
    label: 'دسته‌بندی هزینه‌ها',
    shortLabel: 'دسته‌بندی‌ها',
    domain: 'finance',
    access: 'member',
    description: 'ساختار درختی دسته‌ها و زیردسته‌ها و برچسب‌های تجمیعی برای گروه‌بندی هزینه‌ها.',
    models: ['Category', 'ExpenseTag'],
    x: 240,
    y: 230,
  },
  {
    id: 'detailed',
    label: 'ثبت و گزارش جزئیات',
    shortLabel: 'هزینه‌های جزئی',
    domain: 'finance',
    access: 'member',
    description:
      'ثبت اقلام جزئی با متراژ، وزن، تعداد، تصویر فاکتور S3 و اتصال مستقیم هر هزینه به مرحله پیشرفت پروژه.',
    models: ['Expense'],
    x: 465,
    y: 265,
  },
  {
    id: 'expenses',
    label: 'هزینه‌ها و نرخ‌ها',
    shortLabel: 'دفتر کل و نرخ‌ها',
    domain: 'finance',
    access: 'member',
    description: 'دفتر کل هزینه‌های پروژه، ورود اکسل و اعمال ضرایب افزایش یا کاهش نرخ روی دسته‌ها.',
    models: ['Expense'],
    x: 340,
    y: 410,
  },
  {
    id: 'versions',
    label: 'نسخه‌های قیمت‌گذاری',
    shortLabel: 'نسخه‌های قیمت',
    domain: 'finance',
    access: 'member',
    description: 'ثبت اسنپ‌شات تاریخی از برآورد کل پروژه و مقایسه تغییرات قیمت در زمان‌های مختلف.',
    models: ['PricingVersion'],
    x: 615,
    y: 405,
  },
  {
    id: 'dashboard',
    label: 'داشبورد و گزارش‌ها',
    shortLabel: 'داشبورد',
    domain: 'finance',
    access: 'member',
    description: 'نمای کلی شاخص‌های مالی پروژه، سهم دسته‌ها، قیمت هر متر مربع و تحلیل هوشمند هزینه‌ها.',
    models: ['Project', 'Expense', 'PricingVersion'],
    x: 660,
    y: 195,
  },

  // Top-Right cluster: Build Process, Assistant & Reporting
  {
    id: 'build_process',
    label: 'نقشه فرایند ساخت (۰ تا ۱۰۰)',
    shortLabel: 'فرایند ساخت',
    domain: 'process',
    access: 'member',
    description:
      'نقشه درختی مراحل ساخت از زمین تا تحویل همراه با تب تحلیل زمان‌بندی و تب قیمت‌ها و هزینه‌های هر مرحله.',
    models: ['ProjectWorkflow', 'WorkflowTemplate'],
    x: 1185,
    y: 350,
  },
  {
    id: 'island_chat',
    label: 'دستیار جزیره‌ای (چت هوشمند)',
    shortLabel: 'دستیار جزیره‌ای',
    domain: 'process',
    access: 'member',
    description:
      'چت کاربرمحور متصل به نقشه پیشرفت؛ بررسی روزانه پروژه‌ها، دریافت پاسخ درباره گزارش‌های ناقص و همگام‌سازی یادآوری‌ها.',
    models: ['AssistantChatMessage', 'AssistantInboxMessage', 'UserPresence'],
    x: 1465,
    y: 295,
  },
  {
    id: 'reports',
    label: 'گزارش روزانه',
    shortLabel: 'گزارش روزانه',
    domain: 'process',
    access: 'member',
    description: 'ثبت گزارش متنی یا صوتی روزانه توسط اعضای تیم، پیاده‌سازی صدا، خلاصه‌سازی و به‌روزرسانی خودکار پیشرفت.',
    models: ['DailyReport', 'DailyReportAudio'],
    x: 1210,
    y: 165,
  },
  {
    id: 'admin_reports',
    label: 'گزارش‌های کاربران',
    shortLabel: 'بررسی گزارش‌ها',
    domain: 'process',
    access: 'admin',
    description: 'صندوق بررسی همه گزارش‌های روزانه اعضا برای مدیر مجموعه همراه با شمارنده خوانده‌نشده.',
    models: ['DailyReport'],
    x: 1465,
    y: 135,
  },
  {
    id: 'web_push',
    label: 'اعلان‌های Web Push کاربرمحور',
    shortLabel: 'Web Push',
    domain: 'process',
    access: 'system',
    description:
      'ارسال اعلان مرورگر فقط به کاربر هدف (گزارش جدید برای مدیر، یا پیام دستیار وقتی کاربر داخل چت نیست).',
    models: ['PushSubscription', 'UserPresence'],
    x: 1560,
    y: 475,
  },

  // Bottom-Left cluster: Treasury, Sales & Counterparties
  {
    id: 'counterparties',
    label: 'طرف‌حساب‌ها و همکاران',
    shortLabel: 'طرف‌حساب‌ها',
    domain: 'treasury',
    access: 'member',
    description: 'بانک اطلاعاتی پیمانکاران، تأمین‌کنندگان، خریداران و همکاران مشترک بین خزانه‌داری و فروش.',
    models: ['Counterparty', 'CounterpartyCategory'],
    x: 245,
    y: 785,
  },
  {
    id: 'treasury',
    label: 'خزانه‌داری و جریان نقد',
    shortLabel: 'خزانه‌داری',
    domain: 'treasury',
    access: 'member',
    description: 'مدیریت حساب‌های بانکی، چک‌های پرداختی/دریافتی، فاکتورها، تراکنش‌های نقدی و سررسیدها.',
    models: ['BankAccount', 'TreasuryCheck', 'TreasuryInvoice', 'TreasuryTransaction'],
    x: 470,
    y: 945,
  },
  {
    id: 'project_sales',
    label: 'فروش پروژه و سهام',
    shortLabel: 'فروش و سهام',
    domain: 'treasury',
    access: 'member',
    description: 'فروش واحدی و سهمی پروژه‌ها، قیمت‌گذاری طبقات، اقساط پرداخت، سهامداران و لیست انتظار.',
    models: ['ProjectSaleConfig', 'ProjectSaleUnit', 'ProjectShareOrder', 'ProjectBuyerAccount', 'ProjectWaitlistEntry'],
    x: 590,
    y: 750,
  },

  // Bottom-Right cluster: Properties & Decision Advisory
  {
    id: 'properties',
    label: 'املاک و دارایی‌ها',
    shortLabel: 'املاک و دارایی',
    domain: 'assets',
    access: 'admin',
    description: 'دفتر محرمانه ثبت زمین، ساختمان، واحد، ملک تجاری، طلا، دلار و گزارش ارزش کل سبد دارایی.',
    models: ['PropertyAsset', 'PropertyVaultConfig'],
    x: 1185,
    y: 760,
  },
  {
    id: 'decision_chat',
    label: 'مشاوره نقدینگی، زمان فروش و تورم',
    shortLabel: 'مشاوره نقدینگی و تورم',
    domain: 'assets',
    access: 'admin',
    description: 'تحلیل یکپارچه نیاز نقدی پروژه‌ها، سرعت واقعی فروش، کمبودهای انبارداری و تبدیل نقدینگی مازاد به دارایی واقعی ضدتورم.',
    models: ['AdviserStrategySettings', 'PropertyDecisionChat', 'WarehouseMaterial', 'ProjectMaterialRequirement'],
    x: 1410,
    y: 890,
  },

  // Outer Infrastructure / Workspace / Governance
  {
    id: 'media',
    label: 'فایل‌ها و رسانه (S3 / DB)',
    shortLabel: 'فایل‌ها و رسانه',
    domain: 'workspace',
    access: 'member',
    description: 'مدیریت پوشه‌ها، تصاویر، PDF، اکسل و فایل‌های پیوست‌شده به پروژه‌ها و هزینه‌های جزئی.',
    models: ['ProjectMedia', 'ProjectMediaBinary'],
    x: 880,
    y: 950,
  },
  {
    id: 'shared_folders',
    label: 'پوشه‌های اشتراکی (زنده)',
    shortLabel: 'پوشه اشتراکی',
    domain: 'workspace',
    access: 'member',
    description: 'اشتراک‌گذاری هم‌زمان پوشه‌های پروژه بین اعضای تیم با سطوح دسترسی مشاهده یا ویرایش.',
    models: ['SharedFolder'],
    x: 1095,
    y: 1020,
  },
  {
    id: 'team',
    label: 'کاربران و نقش‌ها (RBAC)',
    shortLabel: 'تیم و دسترسی‌ها',
    domain: 'workspace',
    access: 'admin',
    description: 'تعریف نقش‌های شغلی، تخصیص دقیق دسترسی به هر بخش و مدیریت حساب اعضای تیم.',
    models: ['TeamRole', 'TeamUser', 'Builder'],
    x: 880,
    y: 135,
  },
  {
    id: 'settings',
    label: 'تنظیمات و اعلان‌ها',
    shortLabel: 'تنظیمات',
    domain: 'workspace',
    access: 'member',
    description: 'تنظیمات ظاهری دستگاه و مدیریت اشتراک Web Push اختصاصی برای هر کاربر.',
    models: ['PushSubscription'],
    x: 1555,
    y: 685,
  },
  {
    id: 'ai_gateway',
    label: 'تنظیمات مرکزی هوش مصنوعی',
    shortLabel: 'موتور AI',
    domain: 'workspace',
    access: 'superadmin',
    description: 'پیکربندی کلید، مدل و وضعیت اتصال سرویس هوش مصنوعی که همه بخش‌های هوشمند سامانه از آن تغذیه می‌کنند.',
    models: ['AiConfig'],
    x: 940,
    y: 350,
  },
];

export const MIND_MAP_EDGES: MindMapEdge[] = [
  // Core hub links
  { id: 'e-proj-det', from: 'projects', to: 'detailed', kind: 'rbac', label: 'پروژه فعال' },
  { id: 'e-proj-exp', from: 'projects', to: 'expenses', kind: 'rbac', label: 'دفتر کل پروژه' },
  { id: 'e-proj-ver', from: 'projects', to: 'versions', kind: 'rbac', label: 'نسخه‌های پروژه' },
  { id: 'e-proj-bp', from: 'projects', to: 'build_process', kind: 'rbac', label: 'نقشه اختصاصی پروژه' },
  { id: 'e-proj-sales', from: 'projects', to: 'project_sales', kind: 'rbac', label: 'واحدها و سهام' },
  { id: 'e-proj-media', from: 'projects', to: 'media', kind: 'rbac', label: 'مستندات پروژه' },
  { id: 'e-proj-dash', from: 'projects', to: 'dashboard', kind: 'rbac', label: 'شاخص‌های پروژه' },

  // Finance flows
  { id: 'e-cat-det', from: 'categories', to: 'detailed', kind: 'data_flow', label: 'درخت دسته‌ها و برچسب' },
  { id: 'e-cat-exp', from: 'categories', to: 'expenses', kind: 'data_flow', label: 'ساختار نرخ‌گذاری' },
  { id: 'e-det-exp', from: 'detailed', to: 'expenses', kind: 'data_flow', label: 'تجمیع خودکار مبالغ' },
  { id: 'e-exp-ver', from: 'expenses', to: 'versions', kind: 'data_flow', label: 'اسنپ‌شات برآورد' },
  { id: 'e-det-dash', from: 'detailed', to: 'dashboard', kind: 'data_flow', label: 'ریز هزینه‌ها' },
  { id: 'e-exp-dash', from: 'expenses', to: 'dashboard', kind: 'data_flow', label: 'نرخ‌ها و جمع کل' },
  { id: 'e-ver-dash', from: 'versions', to: 'dashboard', kind: 'data_flow', label: 'مقایسه تاریخی' },

  // Detailed expense <-> Build Process (newly built link!)
  {
    id: 'e-det-bp',
    from: 'detailed',
    to: 'build_process',
    kind: 'live_sync',
    label: 'اتصال هزینه به مرحله و تب قیمت‌ها',
  },

  // Detailed expense -> Media (S3 invoice attachments)
  { id: 'e-det-media', from: 'detailed', to: 'media', kind: 'data_flow', label: 'پیوست فاکتورها' },

  // Build Process <-> Island Chat <-> Reports <-> Push
  {
    id: 'e-bp-chat',
    from: 'build_process',
    to: 'island_chat',
    kind: 'live_sync',
    label: 'همگام‌سازی زنده نقشه و چت',
    bidirectional: true,
  },
  {
    id: 'e-rep-bp',
    from: 'reports',
    to: 'build_process',
    kind: 'ai_notify',
    label: 'به‌روزرسانی پیشرفت از خلاصه گزارش',
  },
  {
    id: 'e-rep-chat',
    from: 'reports',
    to: 'island_chat',
    kind: 'ai_notify',
    label: 'سؤال درباره اطلاعات ناقص / تناقض',
  },
  {
    id: 'e-rep-admin',
    from: 'reports',
    to: 'admin_reports',
    kind: 'data_flow',
    label: 'ارسال به صندوق مدیر',
  },
  {
    id: 'e-chat-push',
    from: 'island_chat',
    to: 'web_push',
    kind: 'ai_notify',
    label: 'Push در صورت نبود کاربر در چت',
  },
  {
    id: 'e-adminrep-push',
    from: 'admin_reports',
    to: 'web_push',
    kind: 'ai_notify',
    label: 'اعلان گزارش جدید مدیر',
  },
  {
    id: 'e-settings-push',
    from: 'settings',
    to: 'web_push',
    kind: 'rbac',
    label: 'مدیریت اشتراک هر کاربر',
  },

  // Treasury, Sales & Counterparties
  {
    id: 'e-ver-sales',
    from: 'versions',
    to: 'project_sales',
    kind: 'data_flow',
    label: 'قیمت روز سهم و واحد',
  },
  {
    id: 'e-cp-treasury',
    from: 'counterparties',
    to: 'treasury',
    kind: 'data_flow',
    label: 'پیمانکاران و تأمین‌کنندگان',
  },
  {
    id: 'e-cp-sales',
    from: 'counterparties',
    to: 'project_sales',
    kind: 'data_flow',
    label: 'خریداران و سهامداران',
  },
  {
    id: 'e-sales-treasury',
    from: 'project_sales',
    to: 'treasury',
    kind: 'live_sync',
    label: 'ثبت خودکار واریزی و اقساط',
  },

  // Properties & Decision Chat
  {
    id: 'e-proj-decision',
    from: 'projects',
    to: 'decision_chat',
    kind: 'data_flow',
    label: 'داده مالی پروژه',
  },
  {
    id: 'e-prop-decision',
    from: 'properties',
    to: 'decision_chat',
    kind: 'data_flow',
    label: 'سبد دارایی و ارزش روز',
  },
  {
    id: 'e-ver-decision',
    from: 'versions',
    to: 'decision_chat',
    kind: 'data_flow',
    label: 'برآورد هزینه باقیمانده',
  },
  {
    id: 'e-treas-decision',
    from: 'treasury',
    to: 'decision_chat',
    kind: 'data_flow',
    label: 'نقدینگی، چک و فاکتور',
  },
  {
    id: 'e-sales-decision',
    from: 'project_sales',
    to: 'decision_chat',
    kind: 'data_flow',
    label: 'سرعت فروش و انتظار',
  },
  {
    id: 'e-bp-decision',
    from: 'build_process',
    to: 'decision_chat',
    kind: 'data_flow',
    label: 'وضعیت مراحل ساخت',
  },
  {
    id: 'e-rep-decision',
    from: 'reports',
    to: 'decision_chat',
    kind: 'data_flow',
    label: 'گزارش‌های اخیر کارگاه',
  },

  // Media & Shared Folders
  {
    id: 'e-media-shared',
    from: 'media',
    to: 'shared_folders',
    kind: 'live_sync',
    label: 'اشتراک‌گذاری هم‌زمان پوشه‌ها',
  },

  // RBAC Team permissions
  { id: 'e-team-proj', from: 'team', to: 'projects', kind: 'rbac', label: 'تعیین دسترسی به بخش‌ها' },
  { id: 'e-team-bp', from: 'team', to: 'build_process', kind: 'rbac', label: 'مجوز ویرایش نقشه' },
  { id: 'e-team-shared', from: 'team', to: 'shared_folders', kind: 'rbac', label: 'گیرندگان پوشه' },
  { id: 'e-team-rep', from: 'team', to: 'reports', kind: 'rbac', label: 'اعضای ارسال‌کننده گزارش' },

  // Central AI Gateway connections
  { id: 'e-ai-rep', from: 'ai_gateway', to: 'reports', kind: 'ai_notify', label: 'پیاده‌سازی صوت و خلاصه‌سازی' },
  { id: 'e-ai-bp', from: 'ai_gateway', to: 'build_process', kind: 'ai_notify', label: 'تحلیل پیشرفت و یادآوری' },
  { id: 'e-ai-chat', from: 'ai_gateway', to: 'island_chat', kind: 'ai_notify', label: 'پاسخ‌گویی هوشمند چت' },
  { id: 'e-ai-dash', from: 'ai_gateway', to: 'dashboard', kind: 'ai_notify', label: 'تحلیل هوشمند هزینه‌ها' },
  { id: 'e-ai-dec', from: 'ai_gateway', to: 'decision_chat', kind: 'ai_notify', label: 'مشاوره نقدینگی و تورم' },
];

export interface NodeConnectionsSummary {
  incoming: MindMapEdge[];
  outgoing: MindMapEdge[];
  connectedNodeIds: Set<string>;
}

export function getNodeConnections(
  nodeId: string,
  edges: MindMapEdge[] = MIND_MAP_EDGES
): NodeConnectionsSummary {
  const incoming: MindMapEdge[] = [];
  const outgoing: MindMapEdge[] = [];
  const connectedNodeIds = new Set<string>([nodeId]);

  for (const edge of edges) {
    if (edge.from === nodeId) {
      outgoing.push(edge);
      connectedNodeIds.add(edge.to);
      if (edge.bidirectional) incoming.push(edge);
    } else if (edge.to === nodeId) {
      incoming.push(edge);
      connectedNodeIds.add(edge.from);
      if (edge.bidirectional) outgoing.push(edge);
    }
  }

  return { incoming, outgoing, connectedNodeIds };
}

/**
 * Generates a gentle curved quadratic Bezier path between two mind-map nodes,
 * offsetting perpendicular to the chord so parallel/bidirectional branches stay clear.
 */
export function buildCurvedEdgePath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  curveSign = 1
): { d: string; midX: number; midY: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const midBaseX = (from.x + to.x) / 2;
  const midBaseY = (from.y + to.y) / 2;
  const offset = Math.min(72, Math.max(18, dist * 0.14)) * curveSign;
  const nx = (-dy / dist) * offset;
  const ny = (dx / dist) * offset;
  const cx = midBaseX + nx;
  const cy = midBaseY + ny;

  // Point on quadratic Bezier at t=0.5
  const labelX = 0.25 * from.x + 0.5 * cx + 0.25 * to.x;
  const labelY = 0.25 * from.y + 0.5 * cy + 0.25 * to.y;

  return {
    d: `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`,
    midX: labelX,
    midY: labelY,
  };
}

/**
 * Nudges an edge label slightly vertically if its bounding box overlaps any node card,
 * keeping labels clear of card text while staying near the curve midpoint.
 */
export function nudgeLabelOutOfNodes(
  x: number,
  y: number,
  nodes: MindMapNode[] = MIND_MAP_NODES,
  labelHalfW = 72,
  labelHalfH = 14
): { x: number; y: number } {
  let ny = y;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const node of nodes) {
      const nodeHalfW = node.isHub ? 120 : 98;
      const nodeHalfH = node.isHub ? 48 : 42;
      const overlapX = Math.abs(x - node.x) < nodeHalfW + labelHalfW;
      const overlapY = Math.abs(ny - node.y) < nodeHalfH + labelHalfH;
      if (overlapX && overlapY) {
        const pushUp = node.y - (nodeHalfH + labelHalfH + 6);
        const pushDown = node.y + (nodeHalfH + labelHalfH + 6);
        ny = Math.abs(ny - pushUp) <= Math.abs(ny - pushDown) ? pushUp : pushDown;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return {
    x,
    y: Math.max(24, Math.min(MIND_MAP_CANVAS.height - 24, ny)),
  };
}

