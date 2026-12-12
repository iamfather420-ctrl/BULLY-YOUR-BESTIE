import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Compass,
  DoorOpen,
  Footprints,
  LocateFixed,
  Map as MapIcon,
  Navigation,
  RefreshCw,
  Route,
  Search,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../api';
import { playUiTone, triggerCelebrationBurst } from '../interactionFx';
import type { CampusMapData, CampusMapEdge, CampusMapNode, CampusRouteResult } from '../../shared/types';

function formatWalkTime(seconds: number): string {
  if (seconds <= 0) return '0s';
  if (seconds < 60) return `${seconds} sec`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem >= 10 ? `${mins}m ${rem}s` : `${mins} min`;
}

export const InteractiveCampusMap: React.FC<{
  activePeriodId?: string | null;
  refreshKey?: number;
  onSelectPeriod?: (periodId: string) => void;
  onStepInsideRoom?: (periodId: string) => void;
  onCheckInPeriod?: (periodId: string) => Promise<void>;
  onAskMira?: (prompt: string, subject: string) => void;
  onEditAgenda?: () => void;
}> = ({
  activePeriodId,
  refreshKey = 0,
  onSelectPeriod,
  onStepInsideRoom,
  onCheckInPeriod,
  onAskMira,
  onEditAgenda,
}) => {
  const [mapData, setMapData] = useState<CampusMapData | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [routeFromId, setRouteFromId] = useState<string>('');
  const [routeToId, setRouteToId] = useState<string>('');
  const [customBlockedEdges, setCustomBlockedEdges] = useState<string[]>([]);
  const [accessibleOnly, setAccessibleOnly] = useState<boolean>(false);
  const [activeRoute, setActiveRoute] = useState<CampusRouteResult | null>(null);
  const [routingBusy, setRoutingBusy] = useState(false);

  const [filter, setFilter] = useState<'all' | 'classes' | 'checked_in' | 'alerts'>('all');
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<CampusMapEdge | null>(null);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const loadMap = async (blockedEdgesOverride?: string[]) => {
    try {
      const blocked = blockedEdgesOverride ?? customBlockedEdges;
      const params = new URLSearchParams();
      if (blocked.length > 0) params.set('blockedEdges', blocked.join(','));
      if (accessibleOnly) params.set('accessibleOnly', 'true');
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiFetch<CampusMapData>(`/api/academy/map${qs}`);
      setMapData(data);
      setActiveRoute(data.activeRoute ?? null);

      const agendaNodes = data.nodes.filter((n) => n.kind === 'agenda_room');
      const defaultFrom = activePeriodId || data.currentPeriodId || agendaNodes[0]?.id || 'zone-quad';
      const fromIdx = agendaNodes.findIndex((n) => n.id === defaultFrom);
      const nextAgendaAfterFrom =
        fromIdx >= 0 && agendaNodes.length > 1 ? agendaNodes[(fromIdx + 1) % agendaNodes.length]?.id : null;
      const defaultTo =
        (data.nextPeriodId && data.nextPeriodId !== defaultFrom ? data.nextPeriodId : null) ||
        nextAgendaAfterFrom ||
        agendaNodes.find((n) => n.id !== defaultFrom)?.id ||
        'zone-library';

      setRouteFromId((prev) => (prev && data.nodes.some((n) => n.id === prev) ? prev : defaultFrom));
      setRouteToId((prev) => (prev && prev !== defaultFrom && data.nodes.some((n) => n.id === prev) ? prev : defaultTo));
      setSelectedId((prev) => (prev && data.nodes.some((n) => n.id === prev) ? prev : defaultFrom));
    } catch {
      // handled cleanly
    }
  };

  useEffect(() => {
    loadMap();
  }, [refreshKey]);

  useEffect(() => {
    if (activePeriodId) {
      setSelectedId(activePeriodId);
    }
  }, [activePeriodId]);

  // Fetch recalculated graph route whenever origin, destination, blocked walkways, or accessibility mode change
  useEffect(() => {
    if (!mapData || !routeFromId || !routeToId) return;
    let cancelled = false;
    setRoutingBusy(true);
    const params = new URLSearchParams({
      from: routeFromId,
      to: routeToId,
    });
    if (customBlockedEdges.length > 0) {
      params.set('blockedEdges', customBlockedEdges.join(','));
    }
    if (accessibleOnly) {
      params.set('accessibleOnly', 'true');
    }
    apiFetch<{ route: CampusRouteResult; blockedEdgeIds: string[]; blockedNodeIds: string[] }>(
      `/api/academy/route?${params.toString()}`
    )
      .then((res) => {
        if (cancelled) return;
        setActiveRoute(res.route);
        setMapData((prev) =>
          prev
            ? {
                ...prev,
                blockedEdgeIds: res.blockedEdgeIds,
                blockedNodeIds: res.blockedNodeIds,
                edges: prev.edges.map((e) => ({
                  ...e,
                  blocked: res.blockedEdgeIds.includes(e.id),
                })),
              }
            : prev
        );
      })
      .catch(() => {
        // preserve previous route cleanly
      })
      .finally(() => {
        if (!cancelled) setRoutingBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [routeFromId, routeToId, customBlockedEdges.join(','), accessibleOnly]);

  const navigableNodes = useMemo(() => {
    if (!mapData) return [];
    return mapData.nodes.filter((n) => n.kind !== 'walkway_junction');
  }, [mapData]);

  const nodeById = useMemo(() => {
    const m = new Map<string, CampusMapNode>();
    for (const n of mapData?.nodes ?? []) m.set(n.id, n);
    return m;
  }, [mapData]);

  const filteredNodes = useMemo(() => {
    if (!mapData) return [];
    const q = query.trim().toLowerCase();
    return navigableNodes.filter((n) => {
      if (filter === 'classes' && n.kind !== 'agenda_room') return false;
      if (filter === 'checked_in' && !n.checkedInToday) return false;
      if (filter === 'alerts' && !n.hasException && !n.isBlocked) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.locationName.toLowerCase().includes(q) ||
        (n.teacherName || '').toLowerCase().includes(q)
      );
    });
  }, [mapData, navigableNodes, filter, query]);

  const selectedNode: CampusMapNode | null = useMemo(() => {
    if (!mapData) return null;
    return (
      navigableNodes.find((n) => n.id === selectedId) ||
      filteredNodes[0] ||
      navigableNodes[0] ||
      null
    );
  }, [mapData, navigableNodes, selectedId, filteredNodes]);

  const currentNode = useMemo(() => {
    if (!mapData) return null;
    return mapData.nodes.find((n) => n.id === mapData.currentPeriodId) || null;
  }, [mapData]);

  const nextNode = useMemo(() => {
    if (!mapData) return null;
    return mapData.nodes.find((n) => n.id === mapData.nextPeriodId) || null;
  }, [mapData]);

  const activeEdgeSet = useMemo(() => {
    return new Set(activeRoute?.reachable ? activeRoute.pathEdgeIds : []);
  }, [activeRoute]);

  const activeNodeSet = useMemo(() => {
    return new Set(activeRoute?.reachable ? activeRoute.pathNodeIds : []);
  }, [activeRoute]);

  const focusNode = (node: CampusMapNode) => {
    playUiTone('tap');
    setSelectedId(node.id);
    if (node.kind === 'agenda_room') {
      onSelectPeriod?.(node.id);
    }
    const targetPanX = (400 - node.x) * 0.45;
    const targetPanY = (260 - node.y) * 0.45;
    setPan({ x: targetPanX, y: targetPanY });
  };

  const resetNextClassRoute = () => {
    if (!mapData) return;
    playUiTone('tap');
    if (mapData.currentPeriodId) setRouteFromId(mapData.currentPeriodId);
    if (mapData.nextPeriodId) setRouteToId(mapData.nextPeriodId);
    setFeedback('Route reset to your next scheduled class transition.');
    setTimeout(() => setFeedback(null), 3000);
  };

  const toggleWalkwayBlocked = (edge: CampusMapEdge) => {
    playUiTone('tap');
    setCustomBlockedEdges((prev) => {
      const exists = prev.includes(edge.id);
      const next = exists ? prev.filter((id) => id !== edge.id) : [...prev, edge.id];
      setFeedback(
        exists
          ? `Reopened walkway: ${edge.walkwayName}. Recalculating shortest route.`
          : `Closed walkway: ${edge.walkwayName}. Rerouting around obstacle.`
      );
      setTimeout(() => setFeedback(null), 3500);
      return next;
    });
  };

  const handleCheckIn = async (node: CampusMapNode, ev?: React.MouseEvent<HTMLButtonElement>) => {
    if (!onCheckInPeriod || node.kind !== 'agenda_room') return;
    const anchor = ev?.currentTarget ?? null;
    setCheckingInId(node.id);
    setFeedback(null);
    try {
      await onCheckInPeriod(node.id);
      playUiTone('success');
      triggerCelebrationBurst(anchor, 'emerald');
      setFeedback(`Checked in for ${node.title}! +15 XP added.`);
      await loadMap();
    } catch {
      setFeedback('Could not check in right now. Please try again.');
    } finally {
      setCheckingInId(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = (e.clientX - dragRef.current.startX) / zoom;
    const dy = (e.clientY - dragRef.current.startY) / zoom;
    setPan({
      x: Math.max(-220, Math.min(220, dragRef.current.origX + dx)),
      y: Math.max(-160, Math.min(160, dragRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  if (!mapData) {
    return (
      <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-sm text-slate-500">
        Loading your interactive campus walkway graph and schedule route...
      </div>
    );
  }

  const routePolylinePoints =
    activeRoute?.reachable && activeRoute.waypoints.length >= 2
      ? activeRoute.waypoints.map((wp) => `${wp.x},${wp.y}`).join(' ')
      : '';

  return (
    <div className="space-y-4">
      {/* Top Map Toolbar + Graph Routing Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MapIcon className="w-4 h-4 text-[#1D4ED8]" />
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {mapData.schoolName} — Interactive Campus Map &amp; Walkway Pathfinding
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Virtual campus routing only (zero real-world GPS tracking). Routes follow real connected walkways and automatically detour around blocked corridors or cancelled rooms.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
              {mapData.checkedInCountToday} Checked In Today
            </span>
            {mapData.exceptionsCount > 0 && (
              <span className="px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs font-medium">
                {mapData.exceptionsCount} Schedule Alert{mapData.exceptionsCount > 1 ? 's' : ''}
              </span>
            )}
            {customBlockedEdges.length > 0 && (
              <button
                type="button"
                onClick={() => setCustomBlockedEdges([])}
                className="px-2.5 py-1 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-medium hover:bg-rose-100 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Reopen {customBlockedEdges.length} Closed Path{customBlockedEdges.length > 1 ? 's' : ''}
              </button>
            )}
            {onEditAgenda && (
              <button
                type="button"
                onClick={onEditAgenda}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Edit Class Schedule
              </button>
            )}
          </div>
        </div>

        {/* Origin / Destination Graph Pathfinding Selector */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-4">
            <label htmlFor="campus-route-from" className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">
              Starting Building / Location
            </label>
            <select
              id="campus-route-from"
              value={routeFromId}
              onChange={(e) => setRouteFromId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
            >
              {navigableNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.kind === 'agenda_room' ? `P${n.periodNum}: ${n.title}` : n.title}
                  {n.isCurrentPeriod ? ' (Now)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label htmlFor="campus-route-to" className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">
              Destination Building / Location
            </label>
            <select
              id="campus-route-to"
              value={routeToId}
              onChange={(e) => setRouteToId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
            >
              {navigableNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.kind === 'agenda_room' ? `P${n.periodNum}: ${n.title}` : n.title}
                  {n.isNextPeriod ? ' (Next Class)' : ''}
                  {n.isBlocked ? ' [Closed]' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resetNextClassRoute}
              className="px-3 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5"
            >
              <Navigation className="w-3.5 h-3.5" /> Next Class Route
            </button>
            <button
              type="button"
              aria-pressed={accessibleOnly}
              onClick={() => setAccessibleOnly((v) => !v)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold border transition inline-flex items-center gap-1.5 ${
                accessibleOnly
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Footprints className="w-3.5 h-3.5" /> {accessibleOnly ? 'Step-Free Route: ON' : 'Step-Free Route'}
            </button>
            <span className="text-[11px] text-slate-500">
              Tip: Click any walkway on the map to toggle a closure and test live detouring.
            </span>
          </div>
        </div>

        {/* Search + Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search classroom, teacher, or campus zone..."
              aria-label="Search campus rooms"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                ['all', 'All Spaces'],
                ['classes', 'My Classes'],
                ['checked_in', 'Checked In'],
                ['alerts', 'Alerts'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                  filter === key
                    ? 'bg-[#1D4ED8] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split: Interactive SVG Campus Graph + Inspector & Turn-by-Turn Route */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-gradient-to-b from-sky-50 to-emerald-50/60 dark:from-slate-900 dark:to-slate-950 overflow-hidden relative">
          {/* Zoom & Recenter Floating Controls */}
          <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 rounded-xl p-1 shadow-sm">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.2).toFixed(2))))}
              aria-label="Zoom in map"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.2).toFixed(2))))}
              aria-label="Zoom out map"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              aria-label="Reset map view"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <LocateFixed className="w-4 h-4" />
            </button>
          </div>

          {/* Route Legend Banner */}
          {activeRoute && (
            <div className="absolute top-3 left-3 z-10 max-w-[72%] px-3 py-1.5 rounded-xl bg-slate-900/90 text-white text-xs flex items-center gap-2 shadow">
              {activeRoute.reachable ? (
                <>
                  <Navigation className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    Route: <strong>{activeRoute.fromTitle}</strong> → <strong>{activeRoute.toTitle}</strong>{' '}
                    ({activeRoute.totalDistanceMeters}m · ~{formatWalkTime(activeRoute.estimatedWalkSeconds)})
                    {activeRoute.detourActive ? ' · Detour Active' : ''}
                  </span>
                </>
              ) : (
                <>
                  <Ban className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="truncate">
                    Unreachable: <strong>{activeRoute.toTitle}</strong> (blocked walkways or closed room)
                  </span>
                </>
              )}
            </div>
          )}

          <svg
            viewBox="0 0 800 520"
            className="w-full h-[460px] select-none cursor-grab active:cursor-grabbing"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            role="img"
            aria-label={`${mapData.schoolName} interactive campus walkway map`}
          >
            <defs>
              <pattern id="campus-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
              </pattern>
              <marker id="route-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#10B981" />
              </marker>
            </defs>

            <rect width="800" height="520" fill="url(#campus-grid)" />

            <g transform={`translate(${400 + pan.x}, ${260 + pan.y}) scale(${zoom}) translate(-400, -260)`}>
              {/* Campus Grounds Lawn & Central Compass Quad */}
              <ellipse cx="400" cy="270" rx="345" ry="225" fill="rgba(134,239,172,0.16)" stroke="rgba(22,163,74,0.22)" strokeWidth="2" />
              <circle cx="400" cy="270" r="98" fill="rgba(254,243,199,0.28)" stroke="rgba(217,119,6,0.2)" strokeWidth="1.5" />
              <circle cx="400" cy="270" r="46" fill="rgba(254,243,199,0.65)" stroke="#CBD5E1" strokeWidth="2" />

              {/* Real Campus Walkway Graph Edges (clickable to test maintenance detours) */}
              {mapData.edges.map((edge) => {
                const a = nodeById.get(edge.from);
                const b = nodeById.get(edge.to);
                if (!a || !b) return null;
                const isOnRoute = activeEdgeSet.has(edge.id);
                const isHoveredEdge = hoveredEdge?.id === edge.id;
                const midX = (a.x + b.x) / 2;
                const midY = (a.y + b.y) / 2;

                return (
                  <g
                    key={edge.id}
                    onMouseEnter={() => setHoveredEdge(edge)}
                    onMouseLeave={() => setHoveredEdge((curr) => (curr?.id === edge.id ? null : curr))}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleWalkwayBlocked(edge);
                    }}
                    className="cursor-pointer"
                  >
                    <title>
                      {edge.walkwayName} ({edge.distanceMeters}m) —{' '}
                      {edge.blocked
                        ? `CLOSED: ${edge.blockReason || 'Maintenance'}. Click to reopen.`
                        : !edge.accessible
                        ? `${edge.accessibilityNote || 'Stepped outdoor walkway'}. Click to close and test rerouting.`
                        : 'Open step-free walkway. Click to close and test rerouting.'}
                    </title>
                    {/* Wide invisible hit target for easy clicking */}
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth="14" />
                    {/* Visible walkway path */}
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={
                        edge.blocked
                          ? '#EF4444'
                          : isHoveredEdge
                          ? '#0EA5E9'
                          : isOnRoute
                          ? '#10B981'
                          : !edge.accessible && accessibleOnly
                          ? '#F59E0B'
                          : edge.walkwayType === 'colonnade'
                          ? '#94A3B8'
                          : '#CBD5E1'
                      }
                      strokeWidth={
                        isHoveredEdge
                          ? 6.5
                          : edge.blocked
                          ? 3.5
                          : isOnRoute
                          ? 6
                          : edge.walkwayType === 'courtyard_ring'
                          ? 4
                          : 3
                      }
                      strokeDasharray={edge.blocked ? '5 4' : !edge.accessible && accessibleOnly ? '3 5' : undefined}
                      strokeLinecap="round"
                      opacity={edge.blocked ? 0.9 : isHoveredEdge || isOnRoute ? 0.98 : !edge.accessible && accessibleOnly ? 0.5 : 0.72}
                    />
                    {/* Blocked walkway barrier icon */}
                    {edge.blocked && (
                      <g transform={`translate(${midX}, ${midY})`}>
                        <circle r="8" fill="#FEE2E2" stroke="#DC2626" strokeWidth="1.5" />
                        <line x1="-4" y1="-4" x2="4" y2="4" stroke="#DC2626" strokeWidth="2" />
                        <line x1="4" y1="-4" x2="-4" y2="4" stroke="#DC2626" strokeWidth="2" />
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Highlighted Shortest-Path Polyline along Connected Walkways with live directional flow */}
              {routePolylinePoints && (
                <g>
                  <polyline
                    points={routePolylinePoints}
                    fill="none"
                    stroke="#34D399"
                    strokeWidth="7.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.24"
                  />
                  <polyline
                    points={routePolylinePoints}
                    fill="none"
                    stroke="#059669"
                    strokeWidth="4.5"
                    strokeDasharray="10 6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd="url(#route-arrow)"
                    className="byb-route-flow"
                  />
                </g>
              )}

              {/* Subtle Walkway Junction Nodes */}
              {mapData.nodes
                .filter((n) => n.kind === 'walkway_junction')
                .map((j) => {
                  const onRoute = activeNodeSet.has(j.id);
                  return (
                    <g key={j.id} transform={`translate(${j.x}, ${j.y})`}>
                      <title>{j.title}</title>
                      <circle
                        r={onRoute ? 7 : 5}
                        fill={onRoute ? '#10B981' : '#E2E8F0'}
                        stroke={onRoute ? '#065F46' : '#64748B'}
                        strokeWidth={onRoute ? 2 : 1.2}
                      />
                    </g>
                  );
                })}

              {/* Campus Buildings & Landmarks */}
              {navigableNodes.map((node) => {
                const isVisible = filteredNodes.some((f) => f.id === node.id);
                const isSelected = selectedNode?.id === node.id;
                const isHovered = hoveredNodeId === node.id;
                const isStart = routeFromId === node.id;
                const isDest = routeToId === node.id;
                const isClass = node.kind === 'agenda_room';
                const radius = isClass ? 26 : 21;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId((curr) => (curr === node.id ? null : curr))}
                    onClick={(e) => {
                      e.stopPropagation();
                      focusNode(node);
                    }}
                    className="cursor-pointer transition-opacity"
                    opacity={isVisible ? 1 : 0.28}
                  >
                    {(isSelected || isStart || isDest || isHovered) && (
                      <circle
                        r={radius + (isHovered && !isSelected ? 9 : 7)}
                        fill="none"
                        stroke={
                          node.isBlocked
                            ? '#EF4444'
                            : isDest
                            ? '#10B981'
                            : isStart
                            ? '#1D4ED8'
                            : isHovered
                            ? '#0EA5E9'
                            : '#6366F1'
                        }
                        strokeWidth={isHovered ? '2.5' : '3'}
                        strokeDasharray={isDest ? '5 3' : undefined}
                        opacity={isHovered && !isSelected && !isStart && !isDest ? 0.85 : 1}
                      />
                    )}

                    {/* Building Footprints */}
                    {isClass ? (
                      <rect
                        x={-26}
                        y={-22}
                        width={52}
                        height={44}
                        rx={11}
                        fill={node.isBlocked ? '#991B1B' : node.accentColor}
                        stroke="#FFFFFF"
                        strokeWidth={isSelected ? 3.5 : 2.2}
                      />
                    ) : (
                      <circle
                        r={radius}
                        fill={node.isBlocked ? '#991B1B' : node.accentColor}
                        stroke="#FFFFFF"
                        strokeWidth={isSelected ? 3.5 : 2}
                      />
                    )}

                    {/* Center Label */}
                    <text
                      y={isClass ? -2 : 4}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize={isClass ? '12' : '10'}
                      fontWeight="700"
                    >
                      {isClass ? `P${node.periodNum}` : node.id === 'zone-quad' ? 'QUAD' : 'ZONE'}
                    </text>
                    {isClass && (
                      <text y={12} textAnchor="middle" fill="rgba(255,255,255,0.9)" fontSize="8.5" fontWeight="600">
                        {node.isBlocked ? 'CLOSED' : node.startTime}
                      </text>
                    )}

                    {/* Checked-In Checkmark Badge */}
                    {node.checkedInToday && !node.isBlocked && (
                      <g transform="translate(20, -18)">
                        <circle r="8" fill="#10B981" stroke="#FFFFFF" strokeWidth="2" />
                        <path d="M-3 0 L-1 2.5 L3.5 -2.5" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
                      </g>
                    )}

                    {/* Blocked / Schedule Exception Badge */}
                    {(node.isBlocked || node.hasException) && (
                      <g transform="translate(-20, -18)">
                        <circle r="8" fill={node.isBlocked ? '#DC2626' : '#F59E0B'} stroke="#FFFFFF" strokeWidth="2" />
                        <text y="3" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="800">!</text>
                      </g>
                    )}

                    {/* Readable Building Name Plaque */}
                    <g transform={`translate(0, ${isClass ? 34 : 30})`}>
                      <rect
                        x={-64}
                        y={-10}
                        width={128}
                        height={20}
                        rx={6}
                        fill={isSelected ? '#0F172A' : 'rgba(255,255,255,0.94)'}
                        stroke={isSelected ? '#1D4ED8' : '#CBD5E1'}
                        strokeWidth="1"
                      />
                      <text
                        y={3}
                        textAnchor="middle"
                        fill={isSelected ? '#FFFFFF' : '#0F172A'}
                        fontSize="9.5"
                        fontWeight="600"
                      >
                        {node.title.length > 20 ? `${node.title.slice(0, 19)}…` : node.title}
                      </text>
                    </g>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Live Walkway Hover Readout */}
          {hoveredEdge && (
            <div className="absolute bottom-12 left-3 z-10 px-3 py-1.5 rounded-xl bg-slate-900/92 text-white text-xs flex items-center gap-2 shadow-lg pointer-events-none">
              <span
                className="w-2 h-2 rounded-sm shrink-0"
                style={{ backgroundColor: hoveredEdge.blocked ? '#EF4444' : '#38BDF8' }}
              />
              <span>
                <strong>{hoveredEdge.walkwayName}</strong> · {hoveredEdge.distanceMeters}m ·{' '}
                {hoveredEdge.blocked ? 'Closed (click to reopen)' : 'Open (click to test detour)'}
              </span>
            </div>
          )}

          {/* Bottom Map Legend */}
          <div className="px-4 py-2.5 bg-white/90 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1D4ED8]" /> Start / Now
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Shortest Walkway Route
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Blocked Walkway / Closed Room
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Schedule Alert
              </span>
            </div>
            <span className="font-mono text-slate-400">
              {mapData.edges.filter((e) => !e.blocked).length}/{mapData.edges.length} walkways open · Zoom {Math.round(zoom * 100)}%
            </span>
          </div>
        </div>

        {/* Right Column: Turn-by-Turn Pathfinding Directions + Selected Building Details */}
        <div className="lg:col-span-4 flex flex-col gap-3">
          {/* Active Graph Pathfinding Card */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5 text-emerald-600" /> Turn-by-Turn Directions
              </h4>
              {routingBusy && <span className="text-[11px] text-slate-400">Calculating…</span>}
            </div>

            {activeRoute ? (
              activeRoute.reachable ? (
                <div className="space-y-2.5">
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-semibold text-emerald-900 dark:text-emerald-200 inline-flex items-center gap-1.5">
                        <Footprints className="w-3.5 h-3.5" /> {activeRoute.totalDistanceMeters}m · ~{formatWalkTime(activeRoute.estimatedWalkSeconds)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {activeRoute.accessibleOnly && (
                          <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-semibold text-[11px]">
                            Step-Free Route
                          </span>
                        )}
                        {activeRoute.detourActive && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-semibold text-[11px]">
                            Detour Active
                          </span>
                        )}
                      </div>
                    </div>
                    {activeRoute.accessibilitySummary && (
                      <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                        {activeRoute.accessibilitySummary}
                      </p>
                    )}
                  </div>
                  <ol className="space-y-1.5 max-h-48 overflow-auto pr-1">
                    {activeRoute.steps.map((step) => (
                      <li
                        key={`${step.stepNumber}-${step.edgeId}`}
                        className="text-xs text-slate-700 dark:text-slate-200 flex items-start gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800"
                      >
                        <span className="w-5 h-5 rounded-full bg-[#1D4ED8] text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                          {step.stepNumber}
                        </span>
                        <span>{step.instruction}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200 space-y-2">
                  <div className="font-semibold flex items-center gap-1.5">
                    <Ban className="w-4 h-4 shrink-0" /> Destination Currently Unreachable
                  </div>
                  <p>{activeRoute.unreachableReason}</p>
                  {customBlockedEdges.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomBlockedEdges([])}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-700 text-white font-semibold hover:bg-rose-800"
                    >
                      Clear Blocked Walkways
                    </button>
                  )}
                </div>
              )
            ) : (
              <p className="text-xs text-slate-500">Select a start and destination above to compute a walkway route.</p>
            )}
          </div>

          {/* Selected Building Inspector */}
          {selectedNode && (
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold text-white mb-1.5"
                    style={{ backgroundColor: selectedNode.isBlocked ? '#DC2626' : selectedNode.accentColor }}
                  >
                    {selectedNode.kind === 'agenda_room'
                      ? `Period ${selectedNode.periodNum} · ${selectedNode.startTime}–${selectedNode.endTime}`
                      : selectedNode.category || 'Campus Zone'}
                  </span>
                  <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {selectedNode.title}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">{selectedNode.locationName}</p>
                  {selectedNode.teacherName && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      Teacher: <strong>{selectedNode.teacherName}</strong>
                    </p>
                  )}
                </div>
                {selectedNode.checkedInToday && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Checked In
                  </span>
                )}
              </div>

              {(selectedNode.hasException || selectedNode.isBlocked) && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{selectedNode.blockReason || selectedNode.exceptionNote}</span>
                </div>
              )}

              {feedback && (
                <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-300 text-xs font-medium">
                  {feedback}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRouteToId(selectedNode.id)}
                  className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center justify-center gap-1.5"
                >
                  <Navigation className="w-3.5 h-3.5" /> Route Here
                </button>
                <button
                  type="button"
                  onClick={() => setRouteFromId(selectedNode.id)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Start Here
                </button>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                {selectedNode.kind === 'agenda_room' && onStepInsideRoom && !selectedNode.isBlocked && (
                  <button
                    type="button"
                    onClick={() => onStepInsideRoom(selectedNode.id)}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-blue-700 flex items-center justify-center gap-1.5"
                  >
                    <DoorOpen className="w-4 h-4" /> Step Inside 3D Classroom
                  </button>
                )}

                {selectedNode.kind === 'agenda_room' && !selectedNode.checkedInToday && !selectedNode.isBlocked && (
                  onCheckInPeriod ? (
                    <button
                      type="button"
                      disabled={checkingInId === selectedNode.id}
                      onClick={(e) => handleCheckIn(selectedNode, e)}
                      className="byb-tactile-btn w-full px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {checkingInId === selectedNode.id ? 'Checking In...' : 'Check In Now (+15 XP)'}
                    </button>
                  ) : (
                    <div className="w-full px-3.5 py-2 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-300 dark:border-violet-700 text-violet-900 dark:text-violet-200 text-xs font-semibold text-center">
                      Auto-Attendance via Teacher Proximity Device
                    </div>
                  )
                )}

                {onAskMira && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskMira(
                        `Help me get ready for ${selectedNode.title} in ${selectedNode.locationName}. What should I bring and focus on?`,
                        selectedNode.title
                      )
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#1D4ED8]" /> Prep with Mira Reflecta
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Quick Jump Schedule Directory */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex-1 space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[#1D4ED8]" /> Today’s Route Directory ({filteredNodes.length})
            </h4>
            <div className="space-y-1.5 max-h-[210px] overflow-auto pr-1">
              {filteredNodes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => focusNode(n)}
                  className={`w-full text-left px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 transition ${
                    selectedNode?.id === n.id
                      ? 'border-[#1D4ED8] bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                      {n.kind === 'agenda_room' ? `P${n.periodNum}: ` : ''}
                      {n.title}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{n.locationName}</div>
                  </div>
                  <div className="shrink-0 flex items-center gap-1">
                    {n.isBlocked && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">CLOSED</span>
                    )}
                    {n.isCurrentPeriod && !n.isBlocked && (
                      <span className="px-1.5 py-0.5 rounded bg-[#1D4ED8] text-white text-[10px] font-bold">NOW</span>
                    )}
                    {n.isNextPeriod && !n.isBlocked && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">NEXT</span>
                    )}
                    {n.checkedInToday && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                  </div>
                </button>
              ))}
            </div>
            {currentNode && nextNode && (
              <p className="text-[11px] text-slate-500 pt-1">
                Scheduled transition: <strong>{currentNode.title}</strong> → <strong>{nextNode.title}</strong>.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
