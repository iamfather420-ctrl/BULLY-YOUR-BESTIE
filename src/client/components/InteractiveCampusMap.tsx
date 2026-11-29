import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  DoorOpen,
  LocateFixed,
  Map as MapIcon,
  Navigation,
  Search,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../api';
import type { CampusMapData, CampusMapNode } from '../../shared/types';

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
  const [filter, setFilter] = useState<'all' | 'classes' | 'checked_in' | 'alerts'>('all');
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const loadMap = async () => {
    try {
      const data = await apiFetch<CampusMapData>('/api/academy/map');
      setMapData(data);
      if (!selectedId) {
        setSelectedId(activePeriodId || data.currentPeriodId || data.nodes[0]?.id || null);
      }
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

  const filteredNodes = useMemo(() => {
    if (!mapData) return [];
    const q = query.trim().toLowerCase();
    return mapData.nodes.filter((n) => {
      if (filter === 'classes' && n.kind !== 'agenda_room') return false;
      if (filter === 'checked_in' && !n.checkedInToday) return false;
      if (filter === 'alerts' && !n.hasException) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.locationName.toLowerCase().includes(q) ||
        (n.teacherName || '').toLowerCase().includes(q)
      );
    });
  }, [mapData, filter, query]);

  const selectedNode: CampusMapNode | null = useMemo(() => {
    if (!mapData) return null;
    return (
      mapData.nodes.find((n) => n.id === selectedId) ||
      filteredNodes[0] ||
      mapData.nodes[0] ||
      null
    );
  }, [mapData, selectedId, filteredNodes]);

  const currentNode = useMemo(() => {
    if (!mapData) return null;
    const targetId = activePeriodId || mapData.currentPeriodId;
    return mapData.nodes.find((n) => n.id === targetId) || null;
  }, [mapData, activePeriodId]);

  const nextNode = useMemo(() => {
    if (!mapData || !mapData.nextPeriodId) return null;
    return mapData.nodes.find((n) => n.id === mapData.nextPeriodId) || null;
  }, [mapData]);

  const quadNode = useMemo(
    () => mapData?.nodes.find((n) => n.id === 'zone-quad') || { x: 400, y: 270 },
    [mapData]
  );

  const handleCheckIn = async (node: CampusMapNode) => {
    if (!onCheckInPeriod) return;
    setCheckingInId(node.id);
    setFeedback(null);
    try {
      await onCheckInPeriod(node.id);
      setFeedback(`Checked in to Period ${node.periodNum}: ${node.title}! (+10 XP)`);
      await loadMap();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Already checked in or unable to check in.');
    } finally {
      setCheckingInId(null);
    }
  };

  if (!mapData) {
    return (
      <div className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-8 text-sm text-slate-500 dark:text-blue-200">
        Loading interactive campus map...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar: Search, Filter Chips & Zoom Controls */}
      <div className="bg-white dark:bg-[#0B1E47] rounded-2xl border border-slate-200 dark:border-sky-400/25 p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search classroom, room #, teacher..."
              aria-label="Search campus map rooms"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-sky-400/30 bg-slate-50 dark:bg-[#081738] text-xs min-h-[38px]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All Nodes'],
                ['classes', "Today's Classes"],
                ['checked_in', `Checked In (${mapData.checkedInCountToday})`],
                ['alerts', `Schedule Alerts (${mapData.exceptionsCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[36px] ${
                  filter === key
                    ? 'byb-glossy-btn text-white'
                    : 'bg-slate-100 dark:bg-[#081738] text-slate-700 dark:text-blue-100 hover:bg-slate-200 dark:hover:bg-[#122C63]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out campus map"
            className="p-2 rounded-lg border border-slate-200 dark:border-sky-400/30 hover:bg-slate-50 dark:hover:bg-[#122C63] min-h-[36px] min-w-[36px] flex items-center justify-center"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="font-mono text-xs px-2 text-slate-600 dark:text-sky-200 tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.85, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in campus map"
            className="p-2 rounded-lg border border-slate-200 dark:border-sky-400/30 hover:bg-slate-50 dark:hover:bg-[#122C63] min-h-[36px] min-w-[36px] flex items-center justify-center"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-sky-400/30 text-xs font-medium inline-flex items-center gap-1 min-h-[36px]"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Main Interactive Map Canvas + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-8 relative rounded-3xl overflow-hidden border border-slate-200 dark:border-sky-400/30 bg-gradient-to-br from-[#07183B] via-[#0B2354] to-[#081A40] h-[460px] select-none shadow-xl">
          {/* HUD Top Pill */}
          <div className="absolute top-3 left-3 z-10 pointer-events-none flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-xl bg-[#061128]/80 backdrop-blur-sm border border-sky-400/30 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5">
              <MapIcon className="w-3.5 h-3.5 text-sky-300" />
              {mapData.schoolName} · Interactive Agenda Map (Internal School Coordinates · Zero GPS)
            </span>
          </div>

          <svg
            viewBox="0 0 800 520"
            className="w-full h-full cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('[data-map-node="true"]')) return;
              dragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origX: pan.x,
                origY: pan.y,
              };
            }}
            onPointerMove={(e) => {
              if (!dragRef.current.active) return;
              const dx = e.clientX - dragRef.current.startX;
              const dy = e.clientY - dragRef.current.startY;
              setPan({
                x: Math.max(-240, Math.min(240, dragRef.current.origX + dx)),
                y: Math.max(-180, Math.min(180, dragRef.current.origY + dy)),
              });
            }}
            onPointerUp={() => {
              dragRef.current.active = false;
            }}
            onPointerLeave={() => {
              dragRef.current.active = false;
            }}
          >
            <defs>
              <pattern id="campus-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(125,211,252,0.08)" strokeWidth="1" />
              </pattern>
              <radialGradient id="quad-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="rgba(56,189,248,0.32)" />
                <stop offset="100%" stopColor="rgba(56,189,248,0)" />
              </radialGradient>
            </defs>

            <rect width="800" height="520" fill="url(#campus-grid)" />

            <g
              transform={`translate(${400 + pan.x}, ${260 + pan.y}) scale(${zoom}) translate(-400, -260)`}
            >
              {/* Soft Campus Lawn Ring */}
              <ellipse cx="400" cy="270" rx="305" ry="205" fill="rgba(16,185,129,0.06)" stroke="rgba(56,189,248,0.18)" strokeDasharray="6 6" />
              <circle cx={quadNode.x} cy={quadNode.y} r="95" fill="url(#quad-glow)" />

              {/* Radial Walkways from Main Quad to Each Agenda Room */}
              {mapData.nodes
                .filter((n) => n.id !== 'zone-quad')
                .map((n) => (
                  <line
                    key={`walk-${n.id}`}
                    x1={quadNode.x}
                    y1={quadNode.y}
                    x2={n.x}
                    y2={n.y}
                    stroke={n.kind === 'agenda_room' ? 'rgba(148,163,184,0.28)' : 'rgba(56,189,248,0.16)'}
                    strokeWidth={n.kind === 'agenda_room' ? 3 : 1.5}
                    strokeLinecap="round"
                  />
                ))}

              {/* Animated Route Line: Current Period -> Next Period */}
              {currentNode && nextNode && currentNode.id !== nextNode.id && (
                <g>
                  <line
                    x1={currentNode.x}
                    y1={currentNode.y}
                    x2={nextNode.x}
                    y2={nextNode.y}
                    stroke="#34D399"
                    strokeWidth="4"
                    strokeDasharray="8 6"
                    strokeLinecap="round"
                  />
                  <circle
                    cx={(currentNode.x + nextNode.x) / 2}
                    cy={(currentNode.y + nextNode.y) / 2}
                    r="11"
                    fill="#065F46"
                    stroke="#34D399"
                    strokeWidth="2"
                  />
                  <text
                    x={(currentNode.x + nextNode.x) / 2}
                    y={(currentNode.y + nextNode.y) / 2 + 3.5}
                    textAnchor="middle"
                    fill="#ECFDF5"
                    fontSize="9"
                    fontWeight="bold"
                  >
                    →
                  </text>
                </g>
              )}

              {/* Campus Nodes */}
              {filteredNodes.map((n) => {
                const isSelected = selectedNode?.id === n.id;
                const isCurrent = (activePeriodId || mapData.currentPeriodId) === n.id;
                const isNext = mapData.nextPeriodId === n.id;
                const radius = n.kind === 'agenda_room' ? 28 : 22;

                return (
                  <g
                    key={n.id}
                    data-map-node="true"
                    transform={`translate(${n.x}, ${n.y})`}
                    className="cursor-pointer"
                    onClick={() => {
                      setSelectedId(n.id);
                      if (n.kind === 'agenda_room' && onSelectPeriod) {
                        onSelectPeriod(n.id);
                      }
                    }}
                  >
                    {/* Pulse / Highlight Halo */}
                    {(isSelected || isCurrent) && (
                      <circle
                        r={radius + 9}
                        fill="none"
                        stroke={isCurrent ? '#38BDF8' : '#FBBF24'}
                        strokeWidth="2.5"
                        strokeOpacity="0.85"
                      />
                    )}

                    {/* Node Disc */}
                    <circle
                      r={radius}
                      fill={n.kind === 'agenda_room' ? '#0F2A61' : '#081C44'}
                      stroke={isCurrent ? '#38BDF8' : isNext ? '#34D399' : n.accentColor}
                      strokeWidth={isSelected ? 3.5 : 2.5}
                    />

                    {/* Period or Icon Badge */}
                    <text
                      y={n.kind === 'agenda_room' ? -2 : 4}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize={n.kind === 'agenda_room' ? '12' : '10'}
                      fontWeight="bold"
                      fontFamily="monospace"
                    >
                      {n.kind === 'agenda_room' ? `P${n.periodNum}` : 'ZONE'}
                    </text>

                    {n.kind === 'agenda_room' && (
                      <text y="12" textAnchor="middle" fill="#BAE6FD" fontSize="8">
                        {n.startTime}
                      </text>
                    )}

                    {/* Checked-In Green Dot */}
                    {n.checkedInToday && (
                      <g transform={`translate(${radius - 4}, ${-radius + 4})`}>
                        <circle r="8" fill="#10B981" stroke="#064E3B" strokeWidth="1.5" />
                        <text y="3" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="bold">
                          ✓
                        </text>
                      </g>
                    )}

                    {/* Exception Alert Triangle */}
                    {n.hasException && (
                      <g transform={`translate(${-radius + 4}, ${-radius + 4})`}>
                        <circle r="8" fill="#F59E0B" stroke="#78350F" strokeWidth="1.5" />
                        <text y="3" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="bold">
                          !
                        </text>
                      </g>
                    )}

                    {/* Label Tag below node */}
                    <rect
                      x="-64"
                      y={radius + 6}
                      width="128"
                      height="24"
                      rx="6"
                      fill={isSelected ? '#1D4ED8' : 'rgba(6, 17, 40, 0.88)'}
                      stroke={isSelected ? '#7DD3FC' : 'rgba(56, 189, 248, 0.25)'}
                    />
                    <text
                      y={radius + 21}
                      textAnchor="middle"
                      fill="#F8FAFC"
                      fontSize="9.5"
                      fontWeight="600"
                    >
                      {n.title.length > 18 ? `${n.title.slice(0, 17)}…` : n.title}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Bottom Legend */}
          <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
            <div className="flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-xl bg-[#061128]/85 border border-sky-400/25 text-[11px] text-sky-100">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" /> Current Period
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" /> Checked In / Next Stop
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" /> Schedule Note
              </span>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#061128]/85 text-[11px] text-sky-200/80 border border-sky-400/20">
              Drag background to pan · Click any room pin
            </span>
          </div>
        </div>

        {/* Selected Node Details & Actions Panel */}
        <div className="lg:col-span-4 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 flex flex-col justify-between gap-4">
          {selectedNode ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-mono font-bold text-[#1D4ED8] dark:text-sky-300 uppercase">
                    {selectedNode.kind === 'agenda_room'
                      ? `Period ${selectedNode.periodNum} · ${selectedNode.startTime}–${selectedNode.endTime}`
                      : selectedNode.category || 'Campus Landmark'}
                  </span>
                  <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    {selectedNode.title}
                  </h3>
                  <div className="text-xs text-slate-600 dark:text-blue-200 mt-1 flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{selectedNode.locationName}</span>
                  </div>
                  {selectedNode.teacherName && (
                    <div className="text-xs text-slate-500 dark:text-blue-200/80 mt-0.5">
                      Teacher: {selectedNode.teacherName}
                    </div>
                  )}
                </div>

                {selectedNode.checkedInToday && (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Checked In
                  </span>
                )}
              </div>

              {selectedNode.hasException && selectedNode.exceptionNote && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{selectedNode.exceptionNote}</span>
                </div>
              )}

              {feedback && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                  {feedback}
                </div>
              )}

              <div className="space-y-2.5 pt-2">
                {selectedNode.kind === 'agenda_room' && onCheckInPeriod && (
                  <button
                    type="button"
                    disabled={selectedNode.checkedInToday || checkingInId === selectedNode.id}
                    onClick={() => handleCheckIn(selectedNode)}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 min-h-[42px] ${
                      selectedNode.checkedInToday
                        ? 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 cursor-default'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {selectedNode.checkedInToday
                      ? 'Already Checked In Today'
                      : checkingInId === selectedNode.id
                      ? 'Checking In...'
                      : 'Check In Here (+10 XP)'}
                  </button>
                )}

                {selectedNode.kind === 'agenda_room' && onStepInsideRoom && (
                  <button
                    type="button"
                    onClick={() => onStepInsideRoom(selectedNode.id)}
                    className="w-full py-2.5 px-4 rounded-xl byb-glossy-btn text-white text-xs font-bold inline-flex items-center justify-center gap-2 min-h-[42px]"
                  >
                    <DoorOpen className="w-4 h-4" />
                    Step Inside 3D Classroom
                  </button>
                )}

                {onAskMira && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskMira(
                        `I am at ${selectedNode.locationName} for ${selectedNode.title}. Help me prepare focus steps and avoid distraction loops.`,
                        selectedNode.title
                      )
                    }
                    className="w-full py-2.5 px-4 rounded-xl border border-sky-400/50 text-[#1D4ED8] dark:text-sky-200 hover:bg-blue-50 dark:hover:bg-[#122C63] text-xs font-semibold inline-flex items-center justify-center gap-2 min-h-[42px]"
                  >
                    <Sparkles className="w-4 h-4" />
                    Prep With Mira Reflecta
                  </button>
                )}

                {onEditAgenda && (
                  <button
                    type="button"
                    onClick={onEditAgenda}
                    className="w-full py-2 px-4 rounded-xl border border-slate-200 dark:border-sky-400/25 text-xs font-medium text-slate-700 dark:text-blue-200 hover:bg-slate-50 dark:hover:bg-[#122C63] inline-flex items-center justify-center gap-2 min-h-[38px]"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    Edit Real Agenda Route
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500">Click any room node on the campus map to inspect it.</div>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-blue-900/60 text-[11px] text-slate-500 dark:text-blue-200/75">
            Safety Guarantee: This map uses internal school campus coordinates built strictly from your entered agenda—zero real-world GPS or child location tracking.
          </div>
        </div>
      </div>
    </div>
  );
};
