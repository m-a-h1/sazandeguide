'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  Edit3,
  FolderPlus,
  FolderTree,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { CategoryItem, CategoryNode, CategoryTreeSummaryNode } from '../types/app';
import {
  addChildNodeAtPath,
  buildCategoryRateKey,
  cleanCategorySegment,
  countCategoryTreeNodes,
  deleteNodeAtPath,
  deriveDirectSubcategories,
  moveChildNodeAtPath,
  normalizeCategoryNodes,
  remapCategoryRateKeysForRename,
  removeCategoryRateKeysUnderPath,
  renameNodeAtPath,
} from '../utils/categoryTree';
import { formatCurrencyValue, formatNumberFa, formatPercentFa } from '../utils/pricing';
import { ConfirmModal } from './ConfirmModal';

export function CategoriesView() {
  const {
    activeProject,
    projectCategories,
    projectExpenses,
    displayedValuation,
    createCategory,
    updateCategory,
    updateProject,
    reorderCategories,
    deleteCategory,
    resetCategoriesToDefault,
  } = useWorkspace();

  const [newCatName, setNewCatName] = useState('');
  const [newSubInput, setNewSubInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Expanded tree nodes keyed by buildCategoryRateKey(path)
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  // Inline root rename
  const [editingRootId, setEditingRootId] = useState<number | null>(null);
  const [editingRootName, setEditingRootName] = useState('');

  // Inline sub-node rename keyed by rateKey
  const [editingNodeKey, setEditingNodeKey] = useState<string | null>(null);
  const [editingNodeName, setEditingNodeName] = useState('');

  // Inline add child under any path (root or deep node)
  const [addingChildParentKey, setAddingChildParentKey] = useState<string | null>(
    null
  );
  const [addingChildName, setAddingChildName] = useState('');

  // Delete root category warning + transfer selection
  const [catToDelete, setCatToDelete] = useState<CategoryItem | null>(null);
  const [transferTargetId, setTransferTargetId] = useState<string>('');

  // Delete sub-node confirmation
  const [nodeToDelete, setNodeToDelete] = useState<{
    category: CategoryItem;
    relativePath: string[];
    label: string;
  } | null>(null);

  // Reset to 5-group default confirmation
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const summaryByRateKey = useMemo(() => {
    const map = new Map<string, CategoryTreeSummaryNode>();
    const walk = (nodes: CategoryTreeSummaryNode[]) => {
      for (const n of nodes) {
        map.set(n.rateKey, n);
        if (n.children.length > 0) walk(n.children);
      }
    };
    walk(displayedValuation.categoryTreeBreakdown ?? []);
    return map;
  }, [displayedValuation.categoryTreeBreakdown]);

  if (!activeProject) return null;

  const toggleExpandKey = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllForCategory = (cat: CategoryItem, open: boolean) => {
    const nodes = normalizeCategoryNodes(cat.children, cat.subcategories, `c${cat.id}`);
    const next: Record<string, boolean> = {};
    const collect = (list: CategoryNode[], prefix: string[]) => {
      for (const node of list) {
        const path = [...prefix, node.name];
        const key = buildCategoryRateKey(path);
        next[key] = open;
        if (node.children.length > 0) collect(node.children, path);
      }
    };
    collect(nodes, [cat.name]);
    setExpandedKeys((prev) => ({ ...prev, ...next }));
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = cleanCategorySegment(newCatName);
    if (!trimmed) {
      setFormError('نام دسته اصلی الزامی است.');
      return;
    }
    if (projectCategories.some((c) => c.name === trimmed)) {
      setFormError('دسته‌ای با این نام از قبل در این پروژه وجود دارد.');
      return;
    }
    const subs = newSubInput
      .split('،')
      .map((s) => cleanCategorySegment(s))
      .filter(Boolean);
    const ok = await createCategory(trimmed, subs);
    if (ok) {
      setNewCatName('');
      setNewSubInput('');
    }
  };

  const handleMoveRoot = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= projectCategories.length) return;
    const ids = projectCategories.map((c) => c.id);
    const temp = ids[index];
    ids[index] = ids[targetIdx];
    ids[targetIdx] = temp;
    await reorderCategories(ids);
  };

  const handleSaveRootRename = async (cat: CategoryItem) => {
    const nextName = cleanCategorySegment(editingRootName);
    setEditingRootId(null);
    if (!nextName || nextName === cat.name) return;
    if (projectCategories.some((c) => c.id !== cat.id && c.name === nextName)) {
      setFormError('دسته دیگری با این نام از قبل وجود دارد.');
      return;
    }
    await updateCategory(cat.id, { name: nextName });
  };

  const handleAddChildSubmit = async (
    cat: CategoryItem,
    parentRelativePath: string[]
  ) => {
    const name = cleanCategorySegment(addingChildName);
    if (!name) return;

    const currentNodes = normalizeCategoryNodes(
      cat.children,
      cat.subcategories,
      `c${cat.id}`
    );
    const nextNodes = addChildNodeAtPath(
      currentNodes,
      parentRelativePath,
      name,
      `c${cat.id}`
    );

    const parentKey = buildCategoryRateKey([cat.name, ...parentRelativePath]);
    setExpandedKeys((prev) => ({ ...prev, [parentKey]: true }));
    setAddingChildParentKey(null);
    setAddingChildName('');

    await updateCategory(cat.id, {
      children: nextNodes,
      subcategories: deriveDirectSubcategories(nextNodes),
    });
  };

  const handleSaveNodeRename = async (
    cat: CategoryItem,
    relativePath: string[]
  ) => {
    const nextName = cleanCategorySegment(editingNodeName);
    const oldName = relativePath[relativePath.length - 1];
    setEditingNodeKey(null);
    if (!nextName || nextName === oldName) return;

    const currentNodes = normalizeCategoryNodes(
      cat.children,
      cat.subcategories,
      `c${cat.id}`
    );
    const nextNodes = renameNodeAtPath(currentNodes, relativePath, nextName);
    await updateCategory(cat.id, {
      children: nextNodes,
      subcategories: deriveDirectSubcategories(nextNodes),
    });

    const oldFullPath = [cat.name, ...relativePath];
    const currentRates = activeProject.draftCategoryRates ?? {};
    const nextRates = remapCategoryRateKeysForRename(
      currentRates,
      oldFullPath,
      nextName
    );
    if (JSON.stringify(nextRates) !== JSON.stringify(currentRates)) {
      await updateProject(activeProject.id, { draftCategoryRates: nextRates });
    }
  };

  const handleMoveSubNode = async (
    cat: CategoryItem,
    relativePath: string[],
    direction: 'up' | 'down'
  ) => {
    const currentNodes = normalizeCategoryNodes(
      cat.children,
      cat.subcategories,
      `c${cat.id}`
    );
    const nextNodes = moveChildNodeAtPath(currentNodes, relativePath, direction);
    await updateCategory(cat.id, {
      children: nextNodes,
      subcategories: deriveDirectSubcategories(nextNodes),
    });
  };

  const handleConfirmDeleteNode = async () => {
    if (!nodeToDelete) return;
    const { category, relativePath } = nodeToDelete;
    const currentNodes = normalizeCategoryNodes(
      category.children,
      category.subcategories,
      `c${category.id}`
    );
    const nextNodes = deleteNodeAtPath(currentNodes, relativePath);
    await updateCategory(category.id, {
      children: nextNodes,
      subcategories: deriveDirectSubcategories(nextNodes),
    });

    const currentRates = activeProject.draftCategoryRates ?? {};
    const nextRates = removeCategoryRateKeysUnderPath(currentRates, [
      category.name,
      ...relativePath,
    ]);
    if (JSON.stringify(nextRates) !== JSON.stringify(currentRates)) {
      await updateProject(activeProject.id, { draftCategoryRates: nextRates });
    }
    setNodeToDelete(null);
  };

  const handlePrepareDeleteRoot = (cat: CategoryItem) => {
    setCatToDelete(cat);
    const firstOther = projectCategories.find((c) => c.id !== cat.id);
    setTransferTargetId(firstOther ? String(firstOther.id) : '');
  };

  const expensesInCatToDelete = catToDelete
    ? projectExpenses.filter(
        (e) =>
          e.categoryId === catToDelete.id || e.categoryName === catToDelete.name
      )
    : [];

  const renderTreeNodes = (
    cat: CategoryItem,
    nodes: CategoryNode[],
    parentRelativePath: string[],
    depth: number
  ) => {
    return (
      <div className="space-y-1.5">
        {nodes.map((node, idx) => {
          const relPath = [...parentRelativePath, node.name];
          const fullPath = [cat.name, ...relPath];
          const rateKey = buildCategoryRateKey(fullPath);
          const hasChildren = node.children.length > 0;
          const isExpanded = Boolean(expandedKeys[rateKey]);
          const isEditingThis = editingNodeKey === rateKey;
          const isAddingChildHere = addingChildParentKey === rateKey;
          const summary = summaryByRateKey.get(rateKey);
          const nodeBaseTotal = summary?.totalBaseAmount ?? 0;
          const parentSharePct = summary?.shareOfParentBasePercent ?? 0;

          return (
            <div
              key={node.id || rateKey}
              className="rounded-lg border border-slate-200/80 bg-slate-50/70"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleExpandKey(rateKey)}
                    aria-label={
                      hasChildren
                        ? `${isExpanded ? 'بستن' : 'باز کردن'} ${node.name}`
                        : node.name
                    }
                    className={`rounded p-0.5 text-slate-500 hover:bg-slate-200/60 ${
                      !hasChildren ? 'opacity-30' : ''
                    }`}
                  >
                    {hasChildren && isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronLeft className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {isEditingThis ? (
                    <div className="flex flex-1 items-center gap-1.5">
                      <input
                        type="text"
                        value={editingNodeName}
                        onChange={(e) => setEditingNodeName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveNodeRename(cat, relPath);
                          } else if (e.key === 'Escape') {
                            setEditingNodeKey(null);
                          }
                        }}
                        aria-label={`ویرایش نام ${node.name}`}
                        className="min-w-[140px] flex-1 rounded border border-sky-700 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveNodeRename(cat, relPath)}
                        aria-label="ذخیره نام زیردسته"
                        className="rounded bg-slate-900 p-1 text-white hover:bg-slate-800"
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingNodeKey(null)}
                        aria-label="لغو ویرایش نام زیردسته"
                        className="rounded border border-slate-300 bg-white p-1 text-slate-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-xs font-semibold text-slate-800">
                        {node.name}
                      </span>
                      {hasChildren && (
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          ({formatNumberFa(node.children.length)} زیرشاخه)
                        </span>
                      )}
                      {summary && summary.totalItemCount > 0 && (
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-900 tabular-nums">
                          سهم از والد: {formatPercentFa(parentSharePct)} ·{' '}
                          {formatCurrencyValue(
                            nodeBaseTotal,
                            activeProject.currency
                          )}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {!isEditingThis && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingChildParentKey(rateKey);
                        setAddingChildName('');
                        setExpandedKeys((prev) => ({ ...prev, [rateKey]: true }));
                      }}
                      title={`افزودن زیرشاخه به ${node.name}`}
                      aria-label={`افزودن زیرشاخه به ${node.name}`}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-50"
                    >
                      <Plus className="h-3 w-3" />
                      زیرشاخه
                    </button>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void handleMoveSubNode(cat, relPath, 'up')}
                      aria-label={`انتقال ${node.name} به بالا`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200/70 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === nodes.length - 1}
                      onClick={() =>
                        void handleMoveSubNode(cat, relPath, 'down')
                      }
                      aria-label={`انتقال ${node.name} به پایین`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200/70 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNodeKey(rateKey);
                        setEditingNodeName(node.name);
                      }}
                      aria-label={`ویرایش نام ${node.name}`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setNodeToDelete({
                          category: cat,
                          relativePath: relPath,
                          label: node.name,
                        })
                      }
                      aria-label={`حذف ${node.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>

              {(isAddingChildHere || (hasChildren && isExpanded)) && (
                <div className="border-t border-slate-200/70 bg-white/80 py-2 pr-5 pl-2.5 space-y-2">
                  {isAddingChildHere && (
                    <div className="flex flex-wrap items-center gap-2 rounded-md border border-sky-200 bg-sky-50/60 p-2">
                      <input
                        type="text"
                        value={addingChildName}
                        onChange={(e) => setAddingChildName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleAddChildSubmit(cat, relPath);
                          } else if (e.key === 'Escape') {
                            setAddingChildParentKey(null);
                          }
                        }}
                        placeholder={`نام زیرشاخه جدید در «${node.name}»...`}
                        className="min-w-[180px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAddChildSubmit(cat, relPath)}
                        className="rounded-md bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        افزودن
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingChildParentKey(null)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-600"
                      >
                        انصراف
                      </button>
                    </div>
                  )}

                  {hasChildren &&
                    isExpanded &&
                    renderTreeNodes(cat, node.children, relPath, depth + 1)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <FolderTree className="h-5 w-5 text-sky-800" />
              مدیریت درخت دسته‌ها و زیرمجموعه‌های هزینه
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              ساختار دسته‌بندی بدون محدودیت عمق است. در هر شاخه می‌توانید زیرشاخه جدید بسازید، نام‌ها را ویرایش کنید و سهم هر بخش از والد خود را ببینید.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setResetConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 text-sky-800" />
            اعمال ساختار پیش‌فرض ۵ گروهی
          </button>
        </div>

        {/* Add Category Form */}
        <form
          onSubmit={handleAddCategory}
          className="mt-5 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-12 items-end"
        >
          <div className="sm:col-span-4">
            <label
              htmlFor="new-cat-name"
              className="block text-xs font-semibold text-slate-700"
            >
              نام دسته اصلی جدید
            </label>
            <input
              id="new-cat-name"
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="مثال: محوطه‌سازی و نما"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            />
          </div>
          <div className="sm:col-span-5">
            <label
              htmlFor="new-cat-subs"
              className="block text-xs font-semibold text-slate-700"
            >
              زیردسته‌های اولیه (با «،» جدا کنید)
            </label>
            <input
              id="new-cat-subs"
              type="text"
              value={newSubInput}
              onChange={(e) => setNewSubInput(e.target.value)}
              placeholder="مثال: فضای سبز، سنگ‌فرش، نورپردازی"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <FolderPlus className="h-4 w-4" />
              افزودن دستهٔ جدید
            </button>
          </div>
          {formError && (
            <div className="sm:col-span-12 text-xs text-red-700">{formError}</div>
          )}
        </form>
      </div>

      {/* Categories Hierarchical Cards */}
      <div className="space-y-4">
        {projectCategories.map((cat, idx) => {
          const rootNodes = normalizeCategoryNodes(
            cat.children,
            cat.subcategories,
            `c${cat.id}`
          );
          const totalTreeNodes = countCategoryTreeNodes(rootNodes);
          const rootSummary = summaryByRateKey.get(buildCategoryRateKey([cat.name]));
          const catExpenses = projectExpenses.filter(
            (e) => e.categoryId === cat.id || e.categoryName === cat.name
          );
          const catTotal =
            rootSummary?.totalBaseAmount ??
            catExpenses.reduce((s, e) => s + e.baseAmount, 0);
          const rootShareOfProject = rootSummary?.shareOfProjectBasePercent ?? 0;
          const isAddingDirectChild =
            addingChildParentKey === buildCategoryRateKey([cat.name]);

          return (
            <div
              key={cat.id}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {editingRootId === cat.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editingRootName}
                        onChange={(e) => setEditingRootName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveRootRename(cat);
                          } else if (e.key === 'Escape') {
                            setEditingRootId(null);
                          }
                        }}
                        aria-label={`ویرایش نام دسته ${cat.name}`}
                        className="rounded-lg border border-sky-700 px-3 py-1.5 text-sm font-bold text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveRootRename(cat)}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        ذخیره
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRootId(null)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700"
                      >
                        انصراف
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base font-bold text-slate-900">
                        {cat.name}
                      </h2>
                      {displayedValuation.totalBaseAmount > 0 && (
                        <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-900 tabular-nums">
                          سهم از کل پروژه: {formatPercentFa(rootShareOfProject)}
                        </span>
                      )}
                    </div>
                  )}

                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {formatNumberFa(catExpenses.length)} هزینهٔ ثبت‌شده
                    <span className="mx-1.5">·</span>
                    {formatNumberFa(totalTreeNodes)} زیرمجموعه در درخت
                    <span className="mx-1.5">·</span>
                    جمع پایه:{' '}
                    <strong className="text-slate-800">
                      {formatCurrencyValue(catTotal, activeProject.currency)}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {totalTreeNodes > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setAllForCategory(cat, true)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        باز کردن همه
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllForCategory(cat, false)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        بستن همه
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAddingChildParentKey(buildCategoryRateKey([cat.name]));
                      setAddingChildName('');
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    افزودن زیردسته
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleMoveRoot(idx, -1)}
                    aria-label={`انتقال دسته ${cat.name} به بالا`}
                    className="rounded p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === projectCategories.length - 1}
                    onClick={() => void handleMoveRoot(idx, 1)}
                    aria-label={`انتقال دسته ${cat.name} به پایین`}
                    className="rounded p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRootId(cat.id);
                      setEditingRootName(cat.name);
                    }}
                    aria-label={`ویرایش نام دسته ${cat.name}`}
                    className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrepareDeleteRoot(cat)}
                    aria-label={`حذف دسته ${cat.name}`}
                    className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {isAddingDirectChild && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/70 p-3">
                  <input
                    type="text"
                    value={addingChildName}
                    onChange={(e) => setAddingChildName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddChildSubmit(cat, []);
                      } else if (e.key === 'Escape') {
                        setAddingChildParentKey(null);
                      }
                    }}
                    placeholder={`نام زیردسته جدید زیر «${cat.name}»...`}
                    className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddChildSubmit(cat, [])}
                    className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    ثبت زیردسته
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddingChildParentKey(null)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700"
                  >
                    انصراف
                  </button>
                </div>
              )}

              <div className="border-t border-slate-100 pt-3">
                {rootNodes.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    هنوز زیردسته‌ای برای این دسته ثبت نشده است.
                  </p>
                ) : (
                  renderTreeNodes(cat, rootNodes, [], 1)
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Delete Root Category Warning & Expense Transfer Modal */}
      <ConfirmModal
        open={Boolean(catToDelete)}
        title="هشدار حذف دسته‌بندی"
        description={
          catToDelete
            ? expensesInCatToDelete.length > 0
              ? `دستهٔ «${catToDelete.name}» دارای ${formatNumberFa(expensesInCatToDelete.length)} هزینهٔ ثبت‌شده است. پیش از حذف، مشخص کنید هزینه‌های آن به کدام دسته منتقل شوند یا بدون دسته‌بندی باقی بمانند.`
              : `آیا از حذف دستهٔ «${catToDelete.name}» مطمئن هستید؟`
            : ''
        }
        confirmLabel="تأیید و حذف دسته"
        onCancel={() => setCatToDelete(null)}
        onConfirm={async () => {
          if (!catToDelete) return;
          await deleteCategory(
            catToDelete.id,
            transferTargetId ? Number(transferTargetId) : null
          );
          setCatToDelete(null);
        }}
      >
        {catToDelete && expensesInCatToDelete.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <label
              htmlFor="transfer-cat-select"
              className="block text-xs font-semibold text-slate-800"
            >
              انتقال هزینه‌های این دسته به:
            </label>
            <select
              id="transfer-cat-select"
              value={transferTargetId}
              onChange={(e) => setTransferTargetId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              {projectCategories
                .filter((c) => c.id !== catToDelete.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    انتقال به دستهٔ «{c.name}»
                  </option>
                ))}
              <option value="">نگهداشتن هزینه‌ها بدون اتصال به دسته</option>
            </select>
          </div>
        )}
      </ConfirmModal>

      {/* Delete Sub-node Confirmation */}
      <ConfirmModal
        open={Boolean(nodeToDelete)}
        title="حذف زیرمجموعه"
        description={
          nodeToDelete
            ? `آیا از حذف شاخهٔ «${nodeToDelete.label}» و تمام زیرشاخه‌های آن از ساختار درختی مطمئن هستید؟ هزینه‌های ثبت‌شدهٔ قبلی حذف نخواهند شد.`
            : ''
        }
        confirmLabel="تأیید و حذف شاخه"
        onCancel={() => setNodeToDelete(null)}
        onConfirm={handleConfirmDeleteNode}
      />

      {/* Reset to 5-Group Default Tree Confirmation */}
      <ConfirmModal
        open={resetConfirmOpen}
        title="اعمال ساختار استاندارد ۵ گروهی دسته‌بندی‌ها"
        description="با تأیید این عملیات، دسته‌بندی‌های درختی این پروژه به ساختار استاندارد ۵ گروهی پیش‌فرض بازنشانی می‌شود. هزینه‌های ثبت‌شده حذف نمی‌شوند."
        confirmLabel={resetting ? 'در حال بازنشانی...' : 'تأیید و اعمال ساختار ۵ گروهی'}
        tone="warning"
        onCancel={() => {
          if (!resetting) setResetConfirmOpen(false);
        }}
        onConfirm={async () => {
          setResetting(true);
          await resetCategoriesToDefault();
          setResetting(false);
          setResetConfirmOpen(false);
        }}
      />
    </div>
  );
}
