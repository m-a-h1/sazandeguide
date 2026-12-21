'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Database,
  Maximize2,
  Network,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildCurvedEdgePath,
  getNodeConnections,
  MIND_MAP_CANVAS,
  MIND_MAP_DOMAINS,
  MIND_MAP_EDGE_STYLES,
  MIND_MAP_EDGES,
  MIND_MAP_NODES,
  nudgeLabelOutOfNodes,
  type MindMapAccessLevel,
  type MindMapDomainId,
  type MindMapEdgeKind,
  type MindMapNode,
} from '../utils/appMindMap';
import { toPersianDigits } from '../utils/jalali';

const ACCESS_LABEL: Record<MindMapAccessLevel, { label: string; cls: string }> = {
  member: {
    label: 'قابل تخصیص به تیم',
    cls: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  admin: {
    label: 'مخصوص ادمین',
    cls: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  superadmin: {
    label: 'مخصوص مدیر کل',
    cls: 'border-violet-200 bg-violet-50 text-violet-800',
  },
  system: {
    label: 'سرویس سیستمی',
    cls: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
};

const DOMAIN_ZONES: Array<{
  domain: MindMapDomainId;
  x: number;
  y: number;
  w: number;
  h: number;
  labelX: number;
  labelY: number;
}> = [
  {
    domain: 'finance',
    x: 105,
    y: 115,
    w: 650,
    h: 390,
    labelX: 135,
    labelY: 145,
  },
  {
    domain: 'process',
    x: 1060,
    y: 58,
    w: 625,
    h: 500,
    labelX: 1090,
    labelY: 88,
  },
  {
    domain: 'treasury',
    x: 115,
    y: 660,
    w: 615,
    h: 380,
    labelX: 145,
    labelY: 690,
  },
  {
    domain: 'assets',
    x: 1050,
    y: 665,
    w: 500,
    h: 325,
    labelX: 1080,
    labelY: 695,
  },
];

export function AppMindMapView() {
  const [selectedId, setSelectedId] = useState<string | null>('projects');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [edgeFilter, setEdgeFilter] = useState<'all' | MindMapEdgeKind>('all');
  const [domainFilter, setDomainFilter] = useState<'all' | MindMapDomainId>('all');
  const [search, setSearch] = useState('');

  const [zoom, setZoom] = useState(0.68);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  const nodeMap = useMemo(
    () => new Map(MIND_MAP_NODES.map((n) => [n.id, n])),
    []
  );

  const fitView = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const scaleX = (rect.width - 32) / MIND_MAP_CANVAS.width;
    const scaleY = (rect.height - 32) / MIND_MAP_CANVAS.height;
    const nextZoom = Number(
      Math.max(0.35, Math.min(1.1, Math.min(scaleX, scaleY))).toFixed(2)
    );
    setZoom(nextZoom);
    setPan({
      x: Math.round((rect.width - MIND_MAP_CANVAS.width * nextZoom) / 2),
      y: Math.round((rect.height - MIND_MAP_CANVAS.height * nextZoom) / 2),
    });
  }, []);

  useEffect(() => {
    fitView();
    const onResize = () => fitView();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [fitView]);

  // Smooth non-passive wheel zoom on the mind map viewport
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.06 : -0.06;
      setZoom((z) => Number(Math.min(1.6, Math.max(0.32, z + delta)).toFixed(2)));
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, []);

  const visibleEdges = useMemo(() => {
    if (edgeFilter === 'all') return MIND_MAP_EDGES;
    return MIND_MAP_EDGES.filter((e) => e.kind === edgeFilter);
  }, [edgeFilter]);

  const activeFocusId = hoveredId ?? selectedId;

  const focusConnections = useMemo(() => {
    if (!activeFocusId) return null;
    return getNodeConnections(activeFocusId, visibleEdges);
  }, [activeFocusId, visibleEdges]);

  const selectedNode = selectedId ? nodeMap.get(selectedId) ?? null : null;
  const selectedConnections = useMemo(() => {
    if (!selectedId) return null;
    return getNodeConnections(selectedId, MIND_MAP_EDGES);
  }, [selectedId]);

  const matchedSearchIds = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      MIND_MAP_NODES.filter(
        (n) =>
          n.label.toLowerCase().includes(q) ||
          n.shortLabel.toLowerCase().includes(q) ||
          n.description.toLowerCase().includes(q) ||
          n.models.some((m) => m.toLowerCase().includes(q))
      ).map((n) => n.id)
    );
  }, [search]);

  const handleSelectNode = useCallback((id: string) => {
    setSelectedId(id);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.setTimeout(() => {
        inspectorRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
    }
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        'button, a, input, select, [data-map-node="true"], [data-no-pan="true"]'
      )
    ) {
      return;
    }
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    setPan({
      x: dragRef.current.originX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.originY + (e.clientY - dragRef.current.startY),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
    setIsPanning(false);
  };

  const focusAndCenterNode = useCallback(
    (nodeId: string) => {
      const node = nodeMap.get(nodeId);
      setSelectedId(nodeId);
      if (!node || !viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      setPan({
        x: Math.round(rect.width / 2 - node.x * zoom),
        y: Math.round(rect.height / 2 - node.y * zoom),
      });
    },
    [nodeMap, zoom]
  );

  // Precompute deterministic curved edge paths (alternating curve sign per index)
  const renderedEdges = useMemo(() => {
    return visibleEdges.map((edge, idx) => {
      const fromNode = nodeMap.get(edge.from);
      const toNode = nodeMap.get(edge.to);
      if (!fromNode || !toNode) return null;
      const curveSign = idx % 2 === 0 ? 1 : -1;
      const path = buildCurvedEdgePath(fromNode, toNode, curveSign);
      return { edge, fromNode, toNode, path };
    });
  }, [visibleEdges, nodeMap]);

  return (
    <div dir="rtl" className="space-y-4">
      {/* Header & Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Network className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                نقشه ذهنی ارتباط بخش‌های سامانه
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                نمای شعاعی (Mind Map) همه ماژول‌ها، جریان داده‌ها، همگام‌سازی‌های زنده، اعلان‌ها و مدل‌های دیتابیس. روی هر بخش کلیک کنید تا ورودی‌ها و خروجی‌های آن روشن شود.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-bold text-slate-800">
              {toPersianDigits(MIND_MAP_NODES.length)} بخش
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-bold text-slate-800">
              {toPersianDigits(MIND_MAP_EDGES.length)} ارتباط
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-bold text-slate-800">
              {toPersianDigits(Object.keys(MIND_MAP_DOMAINS).length - 1)} حوزه اصلی
            </div>
          </div>
        </div>

        {/* Search + Connection Type Filters + Domain Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEdgeFilter('all')}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                edgeFilter === 'all'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              همه ارتباطات
            </button>
            {(Object.keys(MIND_MAP_EDGE_STYLES) as MindMapEdgeKind[]).map(
              (kind) => {
                const st = MIND_MAP_EDGE_STYLES[kind];
                const active = edgeFilter === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setEdgeFilter(kind)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: active ? '#fff' : st.color }}
                    />
                    {st.label}
                  </button>
                );
              }
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={domainFilter}
              onChange={(e) =>
                setDomainFilter(e.target.value as 'all' | MindMapDomainId)
              }
              aria-label="فیلتر حوزه سامانه"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="all">همه حوزه‌ها</option>
              {(Object.keys(MIND_MAP_DOMAINS) as MindMapDomainId[]).map((d) => (
                <option key={d} value={d}>
                  {MIND_MAP_DOMAINS[d].label}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجوی بخش یا مدل..."
                className="w-44 rounded-lg border border-slate-300 bg-slate-50 py-1.5 pr-8 pl-2.5 text-xs text-slate-900 focus:border-sky-700 focus:bg-white focus:outline-none"
              />
            </div>

            {selectedId && (
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" />
                نمایش آزاد
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Split: Mind Map Canvas + Connection Inspector */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Interactive Canvas */}
        <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {/* Canvas Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <div className="flex items-center gap-2 text-slate-600">
              <Sparkles className="h-3.5 w-3.5 text-slate-500" />
              <span className="font-bold text-slate-800">بوم نقشه ذهنی</span>
              <span className="hidden sm:inline text-[11px] text-slate-500">
                بکشید تا جابه‌جا شود؛ با اسکرول یا نوار بزرگ‌نمایی زوم کنید
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Number(Math.max(0.32, z - 0.1).toFixed(2)))
                }
                aria-label="کوچک‌نمایی"
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <input
                type="range"
                min={0.32}
                max={1.6}
                step={0.02}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                aria-label="مقدار بزرگ‌نمایی نقشه ذهنی"
                className="h-1.5 w-24 cursor-pointer accent-slate-900"
              />
              <span className="min-w-10 text-center text-[11px] font-bold text-slate-700 tabular-nums">
                {toPersianDigits(Math.round(zoom * 100))}٪
              </span>
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Number(Math.min(1.6, z + 0.1).toFixed(2)))
                }
                aria-label="بزرگ‌نمایی"
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={fitView}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                نمای کامل
              </button>
            </div>
          </div>

          {/* Viewport */}
          <div
            ref={viewportRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            dir="ltr"
            className={`relative h-[620px] w-full overflow-hidden bg-slate-50/70 select-none ${
              isPanning ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            style={{
              backgroundImage:
                'radial-gradient(#cbd5e1 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          >
            <div
              className="absolute top-0 left-0 origin-top-left will-change-transform"
              style={{
                width: MIND_MAP_CANVAS.width,
                height: MIND_MAP_CANVAS.height,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              {/* SVG Layer: Domain Halos + Curved Mind Map Connections */}
              <svg
                width={MIND_MAP_CANVAS.width}
                height={MIND_MAP_CANVAS.height}
                className="pointer-events-none absolute inset-0"
              >
                <defs>
                  {(Object.keys(MIND_MAP_EDGE_STYLES) as MindMapEdgeKind[]).map(
                    (kind) => (
                      <marker
                        key={kind}
                        id={`mm-arrow-${kind}`}
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path
                          d="M 0 1.5 L 8.5 5 L 0 8.5 z"
                          fill={MIND_MAP_EDGE_STYLES[kind].color}
                        />
                      </marker>
                    )
                  )}
                </defs>

                {/* Soft radial domain zones */}
                {DOMAIN_ZONES.map((z) => {
                  const dom = MIND_MAP_DOMAINS[z.domain];
                  const dimmed =
                    domainFilter !== 'all' && domainFilter !== z.domain;
                  return (
                    <g key={z.domain} opacity={dimmed ? 0.2 : 1}>
                      <rect
                        x={z.x}
                        y={z.y}
                        width={z.w}
                        height={z.h}
                        rx={36}
                        fill={dom.softBg}
                        stroke={dom.border}
                        strokeWidth={1.5}
                        strokeDasharray="6 6"
                        fillOpacity={0.62}
                      />
                      <text
                        x={z.labelX}
                        y={z.labelY}
                        fill={dom.text}
                        fontSize={13}
                        fontWeight={800}
                        direction="rtl"
                      >
                        {dom.label}
                      </text>
                    </g>
                  );
                })}

                {/* Curved Edges */}
                {renderedEdges.map((item) => {
                  if (!item) return null;
                  const { edge, path, fromNode, toNode } = item;
                  const st = MIND_MAP_EDGE_STYLES[edge.kind];

                  const isConnectedToFocus =
                    !activeFocusId ||
                    edge.from === activeFocusId ||
                    edge.to === activeFocusId;
                  const isDomainMatch =
                    domainFilter === 'all' ||
                    fromNode.domain === domainFilter ||
                    toNode.domain === domainFilter;
                  const isSearchMatch =
                    !matchedSearchIds ||
                    matchedSearchIds.has(edge.from) ||
                    matchedSearchIds.has(edge.to);
                  const isHighlighted =
                    hoveredEdgeId === edge.id ||
                    (Boolean(activeFocusId) && isConnectedToFocus);

                  const opacity = !isDomainMatch || !isSearchMatch
                    ? 0.08
                    : activeFocusId
                      ? isConnectedToFocus
                        ? 0.95
                        : 0.12
                      : edge.kind === 'rbac' && edgeFilter === 'all'
                        ? 0.34
                        : 0.65;

                  return (
                    <g key={edge.id}>
                      <path
                        d={path.d}
                        fill="none"
                        stroke={st.color}
                        strokeWidth={isHighlighted ? 2.8 : 1.7}
                        strokeDasharray={st.dashed ? '7 5' : undefined}
                        opacity={opacity}
                        markerEnd={`url(#mm-arrow-${edge.kind})`}
                        markerStart={
                          edge.bidirectional
                            ? `url(#mm-arrow-${edge.kind})`
                            : undefined
                        }
                      />
                    </g>
                  );
                })}
              </svg>

              {/* HTML Node Cards */}
              {MIND_MAP_NODES.map((node: MindMapNode) => {
                const dom = MIND_MAP_DOMAINS[node.domain];
                const isSelected = selectedId === node.id;
                const isHovered = hoveredId === node.id;
                const isNeighbor = focusConnections?.connectedNodeIds.has(node.id) ?? true;
                const isDomainMatch =
                  domainFilter === 'all' || node.domain === domainFilter;
                const isSearchMatch =
                  !matchedSearchIds || matchedSearchIds.has(node.id);

                const dimmed =
                  (Boolean(activeFocusId) && !isNeighbor) ||
                  !isDomainMatch ||
                  !isSearchMatch;

                const countInOut = MIND_MAP_EDGES.filter(
                  (e) => e.from === node.id || e.to === node.id
                ).length;

                return (
                  <button
                    key={node.id}
                    type="button"
                    data-map-node="true"
                    dir="rtl"
                    onClick={() => handleSelectNode(node.id)}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 text-right transition-all duration-150 focus:outline-none ${
                      isSelected || isHovered ? 'z-20' : 'z-10'
                    } ${
                      node.isHub
                        ? 'w-[228px] rounded-2xl border-2 bg-slate-900 px-4 py-3.5 text-white shadow-lg'
                        : 'w-[186px] rounded-2xl border-2 bg-white px-3.5 py-2.5 text-slate-900 shadow-xs hover:shadow-md'
                    } ${dimmed ? 'opacity-25' : 'opacity-100'} ${
                      isSelected
                        ? node.isHub
                          ? 'ring-4 ring-sky-400/50 scale-[1.04]'
                          : 'ring-4 ring-slate-900/15 scale-[1.04]'
                        : isHovered
                          ? 'scale-[1.02]'
                          : ''
                    }`}
                    style={{
                      left: node.x,
                      top: node.y,
                      borderColor: node.isHub
                        ? '#0f172a'
                        : isSelected || isHovered
                          ? dom.color
                          : dom.border,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: node.isHub ? '#38bdf8' : dom.color,
                        }}
                      />
                      <span
                        className={`text-[10px] font-bold tabular-nums ${
                          node.isHub ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {toPersianDigits(countInOut)} پیوند
                      </span>
                    </div>
                    <div
                      className={`mt-1 text-xs font-extrabold leading-5 ${
                        node.isHub ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {node.shortLabel}
                    </div>
                    <div
                      className={`mt-0.5 truncate text-[10px] ${
                        node.isHub ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {node.isHub ? 'کانون اصلی همه ماژول‌ها' : ACCESS_LABEL[node.access].label}
                    </div>
                  </button>
                );
              })}

              {/* Top Overlay Layer (z-30): Edge Labels ALWAYS above all cards */}
              <div className="pointer-events-none absolute inset-0 z-30">
                {(() => {
                  const placedLabels: Array<{ x: number; y: number; halfW: number; halfH: number }> = [];
                  return renderedEdges.map((item) => {
                    if (!item) return null;
                    const { edge, path, fromNode, toNode } = item;
                    const isConnectedToFocus =
                      !activeFocusId ||
                      edge.from === activeFocusId ||
                      edge.to === activeFocusId;
                    const isDomainMatch =
                      domainFilter === 'all' ||
                      fromNode.domain === domainFilter ||
                      toNode.domain === domainFilter;
                    const isSearchMatch =
                      !matchedSearchIds ||
                      matchedSearchIds.has(edge.from) ||
                      matchedSearchIds.has(edge.to);
                    const shouldShowLabel =
                      hoveredEdgeId === edge.id ||
                      (Boolean(activeFocusId) && isConnectedToFocus);
                    if (!shouldShowLabel || !isDomainMatch || !isSearchMatch) {
                      return null;
                    }

                    const st = MIND_MAP_EDGE_STYLES[edge.kind];
                    const halfW = Math.max(48, Math.round(edge.label.length * 3.6 + 14));
                    const halfH = 13;
                    let pos = nudgeLabelOutOfNodes(
                      path.midX,
                      path.midY,
                      MIND_MAP_NODES,
                      halfW,
                      halfH
                    );
                    // Also separate labels from each other vertically if two collide
                    for (let attempt = 0; attempt < 5; attempt++) {
                      const collides = placedLabels.some(
                        (p) =>
                          Math.abs(pos.x - p.x) < halfW + p.halfW + 4 &&
                          Math.abs(pos.y - p.y) < halfH + p.halfH + 4
                      );
                      if (!collides) break;
                      pos = {
                        x: pos.x,
                        y: Math.min(
                          MIND_MAP_CANVAS.height - 20,
                          pos.y + (attempt % 2 === 0 ? 28 : -52)
                        ),
                      };
                    }
                    placedLabels.push({ x: pos.x, y: pos.y, halfW, halfH });

                    return (
                      <div
                        key={`lbl-${edge.id}`}
                        dir="rtl"
                        className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-md border bg-white/95 px-2.5 py-0.5 text-[10.5px] font-bold text-slate-900 shadow-sm"
                        style={{
                          left: pos.x,
                          top: pos.y,
                          borderColor: st.color,
                        }}
                      >
                        {edge.label}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          </div>

          {/* Bottom Legend Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-3">
              {(Object.keys(MIND_MAP_EDGE_STYLES) as MindMapEdgeKind[]).map(
                (kind) => {
                  const st = MIND_MAP_EDGE_STYLES[kind];
                  return (
                    <span key={kind} className="inline-flex items-center gap-1.5">
                      <svg width="24" height="8" aria-hidden="true">
                        <line
                          x1="0"
                          y1="4"
                          x2="24"
                          y2="4"
                          stroke={st.color}
                          strokeWidth="2"
                          strokeDasharray={st.dashed ? '4 3' : undefined}
                        />
                      </svg>
                      <span>{st.label}</span>
                    </span>
                  );
                }
              )}
            </div>
            <span className="text-[10px] text-slate-400">
              مبتنی بر مدل‌ها و مسیرهای واقعی سامانه
            </span>
          </div>
        </div>

        {/* Right Side Inspector Panel */}
        <aside
          ref={inspectorRef}
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-4 lg:max-h-[735px] lg:overflow-y-auto"
        >
          {!selectedNode ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center text-xs text-slate-500">
              <Network className="mb-2 h-8 w-8 text-slate-300" />
              <p className="font-bold text-slate-700">یک بخش را از نقشه انتخاب کنید</p>
              <p className="mt-1 max-w-[240px] leading-5">
                با کلیک روی هر بخش، تمام ارتباطات ورودی و خروجی آن همراه با مدل‌های دیتابیس اینجا نمایش داده می‌شود.
              </p>
            </div>
          ) : (
            <>
              <div className="border-b border-slate-100 pb-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: MIND_MAP_DOMAINS[selectedNode.domain].softBg,
                      borderColor: MIND_MAP_DOMAINS[selectedNode.domain].border,
                      color: MIND_MAP_DOMAINS[selectedNode.domain].text,
                    }}
                  >
                    {MIND_MAP_DOMAINS[selectedNode.domain].label}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${ACCESS_LABEL[selectedNode.access].cls}`}
                  >
                    {ACCESS_LABEL[selectedNode.access].label}
                  </span>
                </div>
                <h3 className="mt-2 text-sm font-extrabold text-slate-900">
                  {selectedNode.label}
                </h3>
                <p className="mt-1 text-xs leading-6 text-slate-600">
                  {selectedNode.description}
                </p>
              </div>

              {/* Models */}
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800">
                  <Database className="h-3.5 w-3.5 text-slate-500" />
                  مدل‌های دیتابیس مرتبط
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5" dir="ltr">
                  {selectedNode.models.map((m) => (
                    <span
                      key={m}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              </div>

              {/* Incoming connections */}
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-900">
                  <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
                  ورودی‌ها — از چه بخش‌هایی داده می‌گیرد (
                  {toPersianDigits(selectedConnections?.incoming.length ?? 0)})
                </div>
                {selectedConnections && selectedConnections.incoming.length > 0 ? (
                  <div className="space-y-1.5">
                    {selectedConnections.incoming.map((edge) => {
                      const otherId =
                        edge.to === selectedNode.id ? edge.from : edge.to;
                      const other = nodeMap.get(otherId);
                      const st = MIND_MAP_EDGE_STYLES[edge.kind];
                      if (!other) return null;
                      return (
                        <button
                          key={`in-${edge.id}`}
                          type="button"
                          onMouseEnter={() => setHoveredEdgeId(edge.id)}
                          onMouseLeave={() => setHoveredEdgeId(null)}
                          onClick={() => focusAndCenterNode(other.id)}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-right transition-colors hover:border-slate-300 hover:bg-slate-100"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              {other.shortLabel}
                            </span>
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: st.color }}
                              title={st.label}
                            />
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-600">
                            {edge.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    ورودی مستقیمی ثبت نشده است.
                  </p>
                )}
              </div>

              {/* Outgoing connections */}
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-sky-900">
                  <ArrowUpRight className="h-3.5 w-3.5 text-sky-600" />
                  خروجی‌ها — روی چه بخش‌هایی اثر می‌گذارد (
                  {toPersianDigits(selectedConnections?.outgoing.length ?? 0)})
                </div>
                {selectedConnections && selectedConnections.outgoing.length > 0 ? (
                  <div className="space-y-1.5">
                    {selectedConnections.outgoing.map((edge) => {
                      const otherId =
                        edge.from === selectedNode.id ? edge.to : edge.from;
                      const other = nodeMap.get(otherId);
                      const st = MIND_MAP_EDGE_STYLES[edge.kind];
                      if (!other) return null;
                      return (
                        <button
                          key={`out-${edge.id}`}
                          type="button"
                          onMouseEnter={() => setHoveredEdgeId(edge.id)}
                          onMouseLeave={() => setHoveredEdgeId(null)}
                          onClick={() => focusAndCenterNode(other.id)}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-right transition-colors hover:border-slate-300 hover:bg-slate-100"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              {other.shortLabel}
                            </span>
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: st.color }}
                              title={st.label}
                            />
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-600">
                            {edge.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    خروجی مستقیمی ثبت نشده است.
                  </p>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
