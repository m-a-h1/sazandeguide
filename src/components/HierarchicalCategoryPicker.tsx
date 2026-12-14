'use client';

import React, { useMemo, useState } from 'react';
import { ChevronLeft, FolderTree, Plus } from 'lucide-react';
import type { CategoryItem, CategoryNode } from '../types/app';
import { formatNumberFa } from '../utils/pricing';
import {
  cleanCategorySegment,
  formatCategoryPathDisplay,
  normalizeCategoryNodes,
  normalizeCategoryPath,
} from '../utils/categoryTree';

interface HierarchicalCategoryPickerProps {
  categories: CategoryItem[];
  value: string[];
  onChange: (nextPath: string[]) => void;
  idPrefix?: string;
  allowCustomLevel?: boolean;
}

function getLevelLabel(depth: number): string {
  if (depth === 0) return 'دسته اصلی';
  return `زیردسته سطح ${formatNumberFa(depth)}`;
}

export function HierarchicalCategoryPicker({
  categories,
  value,
  onChange,
  idPrefix = 'cat-picker',
  allowCustomLevel = true,
}: HierarchicalCategoryPickerProps) {
  const [addingCustomAtDepth, setAddingCustomAtDepth] = useState<number | null>(
    null
  );
  const [customInput, setCustomInput] = useState('');

  const cleanedPath = useMemo(() => normalizeCategoryPath(value), [value]);
  const rootName = cleanedPath[0] ?? categories[0]?.name ?? '';

  const levels = useMemo(() => {
    const sortedRoots = [...categories].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.id - b.id
    );
    const selectedRoot = sortedRoots.find((c) => c.name === rootName) ?? null;

    const result: Array<{
      depth: number;
      selectedValue: string;
      options: string[];
      canAddCustomHere: boolean;
    }> = [
      {
        depth: 0,
        selectedValue: rootName,
        options: Array.from(
          new Set([
            ...sortedRoots.map((c) => c.name),
            ...(rootName && !sortedRoots.some((c) => c.name === rootName)
              ? [rootName]
              : []),
          ])
        ),
        canAddCustomHere: false,
      },
    ];

    let currentNodes: CategoryNode[] = selectedRoot
      ? normalizeCategoryNodes(
          selectedRoot.children,
          selectedRoot.subcategories,
          `c${selectedRoot.id}`
        )
      : [];

    // Walk along selected segments as long as there are configured children OR existing deeper path segments
    let depth = 1;
    while (true) {
      const selectedSeg = cleanedPath[depth] ?? '';
      const optionNames = currentNodes.map((n) => n.name);
      if (selectedSeg && !optionNames.includes(selectedSeg)) {
        optionNames.push(selectedSeg);
      }

      if (optionNames.length === 0 && !selectedSeg) {
        break;
      }

      result.push({
        depth,
        selectedValue: selectedSeg,
        options: optionNames,
        canAddCustomHere: allowCustomLevel,
      });

      if (!selectedSeg) {
        break;
      }

      const matchedNode = currentNodes.find((n) => n.name === selectedSeg);
      currentNodes = matchedNode ? matchedNode.children : [];
      depth += 1;

      if (depth > 20) break;
    }

    // If the currently chosen deepest node is a leaf (0 configured children), still allow adding a custom child below it
    const lastSeg = cleanedPath[cleanedPath.length - 1];
    if (
      allowCustomLevel &&
      rootName &&
      lastSeg &&
      result.length === cleanedPath.length &&
      currentNodes.length === 0
    ) {
      result.push({
        depth,
        selectedValue: '',
        options: [],
        canAddCustomHere: true,
      });
    }

    return result;
  }, [categories, cleanedPath, rootName, allowCustomLevel]);

  const handleSelectAtDepth = (depth: number, nextVal: string) => {
    setAddingCustomAtDepth(null);
    setCustomInput('');
    if (depth === 0) {
      onChange(nextVal ? [nextVal] : []);
      return;
    }
    const prefix = cleanedPath.slice(0, depth);
    if (!nextVal) {
      onChange(prefix.length > 0 ? prefix : rootName ? [rootName] : []);
      return;
    }
    onChange([...prefix, nextVal]);
  };

  const handleConfirmCustomAtDepth = (depth: number) => {
    const seg = cleanCategorySegment(customInput);
    if (!seg) return;
    const prefix =
      depth === 0
        ? []
        : cleanedPath.slice(0, depth).length > 0
          ? cleanedPath.slice(0, depth)
          : rootName
            ? [rootName]
            : [];
    onChange([...prefix, seg]);
    setAddingCustomAtDepth(null);
    setCustomInput('');
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <FolderTree className="h-3.5 w-3.5 text-sky-800" />
          انتخاب دسته‌بندی و زیرمجموعه
        </span>
        {cleanedPath.length > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-900">
            {cleanedPath.map((seg, i) => (
              <React.Fragment key={`${seg}-${i}`}>
                {i > 0 && (
                  <ChevronLeft className="h-3 w-3 text-slate-400 shrink-0" />
                )}
                <span>{seg}</span>
              </React.Fragment>
            ))}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {levels.map((lvl) => {
          const isRoot = lvl.depth === 0;
          const hasOptions = lvl.options.length > 0;
          const isAddingHere = addingCustomAtDepth === lvl.depth;

          if (!isRoot && !hasOptions && !lvl.canAddCustomHere) {
            return null;
          }

          return (
            <div key={lvl.depth} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`${idPrefix}-level-${lvl.depth}`}
                  className="block text-xs font-medium text-slate-700"
                >
                  {getLevelLabel(lvl.depth)}{' '}
                  {isRoot ? (
                    <span className="text-red-600">*</span>
                  ) : (
                    <span className="text-[11px] text-slate-400">(اختیاری)</span>
                  )}
                </label>

                {!isRoot && lvl.canAddCustomHere && !isAddingHere && (
                  <button
                    type="button"
                    onClick={() => {
                      setAddingCustomAtDepth(lvl.depth);
                      setCustomInput('');
                    }}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-sky-800 hover:underline"
                  >
                    <Plus className="h-3 w-3" />
                    زیردستهٔ جدید
                  </button>
                )}
              </div>

              {isAddingHere ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleConfirmCustomAtDepth(lvl.depth);
                      }
                    }}
                    placeholder="نام زیردسته جدید..."
                    className="flex-1 rounded-lg border border-sky-700 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleConfirmCustomAtDepth(lvl.depth)}
                    className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 shrink-0"
                  >
                    تأیید
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingCustomAtDepth(null);
                      setCustomInput('');
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-600 shrink-0"
                  >
                    لغو
                  </button>
                </div>
              ) : hasOptions || isRoot ? (
                <select
                  id={`${idPrefix}-level-${lvl.depth}`}
                  value={lvl.selectedValue}
                  onChange={(e) =>
                    handleSelectAtDepth(lvl.depth, e.target.value)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                >
                  {!isRoot && (
                    <option value="">ثبت در همین سطح (بدون زیردسته بیشتر)</option>
                  )}
                  {lvl.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 bg-white/70 px-3 py-2 text-[11px] text-slate-500">
                  این سطح زیرمجموعه ندارد؛ هزینه روی «
                  {formatCategoryPathDisplay(cleanedPath)}» ثبت می‌شود.
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
