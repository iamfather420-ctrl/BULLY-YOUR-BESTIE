import type {
  CampusMapEdge,
  CampusMapNode,
  CampusRouteResult,
  CampusRouteStep,
} from './types';

// Scale factor converting 800x520 SVG campus canvas units into realistic campus walking meters
const METERS_PER_SVG_UNIT = 0.45;
// Comfortable student walking speed (~1.25 m/s)
const WALK_SPEED_MPS = 1.25;

export function makeEdgeId(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function euclideanMeters(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.max(8, Math.round(Math.hypot(dx, dy) * METERS_PER_SVG_UNIT));
}

export interface CampusGraphInput {
  roomNodes: CampusMapNode[];
  landmarkNodes: CampusMapNode[];
  blockedEdgeIds?: string[];
  blockedNodeIds?: string[];
  blockReasonsByEdge?: Record<string, string>;
  blockReasonsByNode?: Record<string, string>;
}

export interface CampusGraph {
  nodes: CampusMapNode[];
  edges: CampusMapEdge[];
  blockedEdgeIds: string[];
  blockedNodeIds: string[];
}

/**
 * Builds the connected campus walkway graph combining:
 * - Student agenda classrooms (semicircular academic colonnade)
 * - 4 courtyard walkway junctions forming a covered inner ring around Main Compass Quad
 * - 4 outer campus zone landmarks (Main Quad, Botanical Gardens, Library, Sports Pavilion)
 * Respects any blocked nodes (e.g., cancelled/closed rooms) and blocked walkways (closures/maintenance).
 */
export function buildCampusGraph(input: CampusGraphInput): CampusGraph {
  const blockedNodeSet = new Set(input.blockedNodeIds ?? []);
  const blockedEdgeSet = new Set(input.blockedEdgeIds ?? []);
  const edgeReasons = input.blockReasonsByEdge ?? {};
  const nodeReasons = input.blockReasonsByNode ?? {};

  const junctions: CampusMapNode[] = [
    {
      id: 'walk-west',
      kind: 'walkway_junction',
      title: 'West Arcade Walk',
      locationName: 'Covered West Walkway',
      x: 275,
      y: 270,
      accentColor: '#64748B',
      isCurrentPeriod: false,
      isNextPeriod: false,
      checkedInToday: false,
      hasException: false,
      category: 'Walkway',
    },
    {
      id: 'walk-north',
      kind: 'walkway_junction',
      title: 'North Academic Promenade',
      locationName: 'Covered North Walkway',
      x: 400,
      y: 175,
      accentColor: '#64748B',
      isCurrentPeriod: false,
      isNextPeriod: false,
      checkedInToday: false,
      hasException: false,
      category: 'Walkway',
    },
    {
      id: 'walk-east',
      kind: 'walkway_junction',
      title: 'East Courtyard Breezeway',
      locationName: 'Covered East Walkway',
      x: 525,
      y: 270,
      accentColor: '#64748B',
      isCurrentPeriod: false,
      isNextPeriod: false,
      checkedInToday: false,
      hasException: false,
      category: 'Walkway',
    },
    {
      id: 'walk-south',
      kind: 'walkway_junction',
      title: 'South Commons Terrace',
      locationName: 'Covered South Walkway',
      x: 400,
      y: 365,
      accentColor: '#64748B',
      isCurrentPeriod: false,
      isNextPeriod: false,
      checkedInToday: false,
      hasException: false,
      category: 'Walkway',
    },
  ];

  const allNodes: CampusMapNode[] = [
    ...input.roomNodes,
    ...input.landmarkNodes,
    ...junctions,
  ].map((node) => {
    const isBlocked = Boolean(node.isBlocked) || blockedNodeSet.has(node.id);
    if (isBlocked) blockedNodeSet.add(node.id);
    return {
      ...node,
      isBlocked,
      blockReason: isBlocked
        ? node.blockReason || nodeReasons[node.id] || 'Area temporarily closed'
        : null,
    };
  });

  const nodeById = new Map<string, CampusMapNode>();
  for (const n of allNodes) nodeById.set(n.id, n);

  const edgeMap = new Map<string, CampusMapEdge>();
  const addEdge = (
    fromId: string,
    toId: string,
    walkwayName: string,
    walkwayType: CampusMapEdge['walkwayType'],
    accessibilityOpts?: { accessible?: boolean; accessibilityNote?: string | null }
  ) => {
    if (fromId === toId) return;
    const a = nodeById.get(fromId);
    const b = nodeById.get(toId);
    if (!a || !b) return;
    const id = makeEdgeId(fromId, toId);
    if (edgeMap.has(id)) return;
    const endpointBlocked = blockedNodeSet.has(fromId) || blockedNodeSet.has(toId);
    const explicitlyBlocked = blockedEdgeSet.has(id);
    const blocked = explicitlyBlocked || endpointBlocked;
    const blockReason = explicitlyBlocked
      ? edgeReasons[id] || 'Walkway temporarily closed for maintenance'
      : endpointBlocked
      ? nodeReasons[fromId] || nodeReasons[toId] || a.blockReason || b.blockReason || 'Connected area is closed'
      : null;

    edgeMap.set(id, {
      id,
      from: fromId,
      to: toId,
      walkwayName,
      walkwayType,
      distanceMeters: euclideanMeters(a, b),
      accessible: accessibilityOpts?.accessible ?? true,
      accessibilityNote: accessibilityOpts?.accessibilityNote ?? null,
      blocked,
      blockReason,
    });
  };

  // 1. Main Compass Quad radial walkways to the 4 inner courtyard junctions
  addEdge('zone-quad', 'walk-west', 'Quad West Spokes', 'quad_path');
  addEdge('zone-quad', 'walk-north', 'Quad North Spokes', 'quad_path');
  addEdge('zone-quad', 'walk-east', 'Quad East Spokes', 'quad_path');
  addEdge('zone-quad', 'walk-south', 'Quad South Spokes', 'quad_path');

  // 2. Covered Inner Courtyard Ring connecting the 4 junctions
  addEdge('walk-west', 'walk-north', 'Northwest Courtyard Path', 'courtyard_ring');
  addEdge('walk-north', 'walk-east', 'Northeast Courtyard Path', 'courtyard_ring');
  addEdge('walk-east', 'walk-south', 'Southeast Courtyard Path', 'courtyard_ring');
  addEdge('walk-south', 'walk-west', 'Southwest Courtyard Path', 'courtyard_ring');

  // 3. Outer campus landmark walkways (outdoor terrace/perimeter stone steps marked accessible: false)
  addEdge('zone-gardens', 'walk-west', 'West Garden Walkway', 'wing_access');
  addEdge('zone-gardens', 'walk-south', 'Botanical Terrace Path', 'wing_access', {
    accessible: false,
    accessibilityNote: 'Outdoor stone steps — switch to Step-Free Route to use covered ramps',
  });
  addEdge('zone-library', 'walk-east', 'East Library Promenade', 'wing_access');
  addEdge('zone-library', 'walk-south', 'Reading Courtyard Path', 'wing_access');
  addEdge('zone-pavilion', 'walk-south', 'Pavilion Central Walk', 'wing_access');
  addEdge('zone-gardens', 'zone-pavilion', 'South Garden Perimeter Path', 'wing_access', {
    accessible: false,
    accessibilityNote: 'Stepped garden trail — switch to Step-Free Route to use covered courtyard walkways',
  });
  addEdge('zone-library', 'zone-pavilion', 'South Library Perimeter Path', 'wing_access');

  // 4. Agenda classroom connections:
  //    a) Adjacent classrooms along the covered Academic Colonnade
  //    b) Each classroom connects to its nearest courtyard junction (and second-nearest if very close)
  const rooms = input.roomNodes;
  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i];
    if (i > 0) {
      addEdge(
        rooms[i - 1].id,
        room.id,
        `Academic Colonnade (P${rooms[i - 1].periodNum ?? i}–P${room.periodNum ?? i + 1})`,
        'colonnade'
      );
    }

    const sortedJunctions = [...junctions].sort(
      (j1, j2) => euclideanMeters(room, j1) - euclideanMeters(room, j2)
    );
    const nearest = sortedJunctions[0];
    if (nearest) {
      addEdge(room.id, nearest.id, `${nearest.title} Connector`, 'wing_access');
    }
  }

  // Connect westernmost room to Botanical Gardens and easternmost room to Library for outer-ring continuity
  if (rooms.length > 0) {
    addEdge(rooms[0].id, 'zone-gardens', 'West Wing Garden Path', 'wing_access');
    addEdge(rooms[rooms.length - 1].id, 'zone-library', 'East Wing Library Path', 'wing_access');
  }

  const edges = Array.from(edgeMap.values());
  const effectiveBlockedEdges = edges.filter((e) => e.blocked).map((e) => e.id);

  return {
    nodes: allNodes,
    edges,
    blockedEdgeIds: effectiveBlockedEdges,
    blockedNodeIds: Array.from(blockedNodeSet),
  };
}

/**
 * Computes the shortest route between two campus nodes using A* search
 * (with admissible Euclidean distance heuristic over real walkway graph edges).
 * Respects blocked walkways, closed nodes, and optional step-free accessibleOnly routing.
 * Returns reachable: false honestly when no valid path exists.
 */
export function findCampusRoute(
  graph: CampusGraph,
  fromNodeId: string,
  toNodeId: string,
  options?: {
    extraBlockedEdgeIds?: string[];
    extraBlockedNodeIds?: string[];
    accessibleOnly?: boolean;
  }
): CampusRouteResult {
  const accessibleOnly = Boolean(options?.accessibleOnly);
  const nodeById = new Map<string, CampusMapNode>();
  for (const n of graph.nodes) nodeById.set(n.id, n);

  const startNode = nodeById.get(fromNodeId);
  const goalNode = nodeById.get(toNodeId);

  if (!startNode || !goalNode) {
    return {
      fromNodeId,
      toNodeId,
      fromTitle: startNode?.title ?? fromNodeId,
      toTitle: goalNode?.title ?? toNodeId,
      reachable: false,
      pathNodeIds: [],
      pathEdgeIds: [],
      waypoints: [],
      steps: [],
      totalDistanceMeters: 0,
      estimatedWalkSeconds: 0,
      detourActive: false,
      accessibleOnly,
      unreachableReason: !startNode
        ? 'Starting campus location was not found on today’s map.'
        : 'Destination campus location was not found on today’s map.',
    };
  }

  const blockedNodes = new Set<string>([
    ...graph.blockedNodeIds,
    ...(options?.extraBlockedNodeIds ?? []),
  ]);
  const blockedEdges = new Set<string>([
    ...graph.blockedEdgeIds,
    ...(options?.extraBlockedEdgeIds ?? []),
  ]);

  if (blockedNodes.has(toNodeId)) {
    return {
      fromNodeId,
      toNodeId,
      fromTitle: startNode.title,
      toTitle: goalNode.title,
      reachable: false,
      pathNodeIds: [],
      pathEdgeIds: [],
      waypoints: [],
      steps: [],
      totalDistanceMeters: 0,
      estimatedWalkSeconds: 0,
      detourActive: false,
      accessibleOnly,
      unreachableReason:
        goalNode.blockReason || `${goalNode.title} is currently closed or cancelled on today’s schedule.`,
    };
  }

  if (fromNodeId === toNodeId) {
    return {
      fromNodeId,
      toNodeId,
      fromTitle: startNode.title,
      toTitle: goalNode.title,
      reachable: true,
      pathNodeIds: [startNode.id],
      pathEdgeIds: [],
      waypoints: [{ id: startNode.id, title: startNode.title, x: startNode.x, y: startNode.y }],
      steps: [
        {
          stepNumber: 1,
          fromNodeId: startNode.id,
          toNodeId: startNode.id,
          edgeId: '',
          walkwayName: startNode.locationName,
          instruction: `You are already at ${startNode.title} (${startNode.locationName}).`,
          distanceMeters: 0,
        },
      ],
      totalDistanceMeters: 0,
      estimatedWalkSeconds: 0,
      detourActive: false,
      accessibleOnly,
      accessibilitySummary: accessibleOnly ? 'Step-free route verified (already at destination).' : undefined,
      unreachableReason: null,
    };
  }

  const runAStar = (
    ignoreBlocked: boolean,
    enforceAccessible: boolean
  ): { pathNodeIds: string[]; pathEdgeIds: string[]; totalDistanceMeters: number } | null => {
    const adjacency = new Map<string, Array<{ neighborId: string; edge: CampusMapEdge }>>();
    for (const edge of graph.edges) {
      if (enforceAccessible && !edge.accessible) continue;
      const isBlocked =
        !ignoreBlocked &&
        (edge.blocked || blockedEdges.has(edge.id) || blockedNodes.has(edge.from) || blockedNodes.has(edge.to));
      if (isBlocked) continue;
      if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
      if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
      adjacency.get(edge.from)!.push({ neighborId: edge.to, edge });
      adjacency.get(edge.to)!.push({ neighborId: edge.from, edge });
    }

    const openSet = new Set<string>([fromNodeId]);
    const cameFrom = new Map<string, { prevId: string; edge: CampusMapEdge }>();
    const gScore = new Map<string, number>([[fromNodeId, 0]]);
    const fScore = new Map<string, number>([[fromNodeId, euclideanMeters(startNode, goalNode)]]);

    while (openSet.size > 0) {
      let currentId: string | null = null;
      let bestF = Infinity;
      for (const candidate of openSet) {
        const f = fScore.get(candidate) ?? Infinity;
        if (f < bestF || (f === bestF && currentId !== null && candidate < currentId)) {
          bestF = f;
          currentId = candidate;
        }
      }
      if (!currentId) break;
      if (currentId === toNodeId) {
        const pathNodeIds: string[] = [currentId];
        const pathEdgeIds: string[] = [];
        let cursor = currentId;
        while (cameFrom.has(cursor)) {
          const prev = cameFrom.get(cursor)!;
          pathEdgeIds.unshift(prev.edge.id);
          pathNodeIds.unshift(prev.prevId);
          cursor = prev.prevId;
        }
        return {
          pathNodeIds,
          pathEdgeIds,
          totalDistanceMeters: gScore.get(toNodeId) ?? 0,
        };
      }

      openSet.delete(currentId);
      const neighbors = adjacency.get(currentId) ?? [];
      for (const { neighborId, edge } of neighbors) {
        if (!ignoreBlocked && neighborId !== fromNodeId && blockedNodes.has(neighborId)) continue;
        const tentativeG = (gScore.get(currentId) ?? Infinity) + edge.distanceMeters;
        if (tentativeG < (gScore.get(neighborId) ?? Infinity)) {
          cameFrom.set(neighborId, { prevId: currentId, edge });
          gScore.set(neighborId, tentativeG);
          const neighborNode = nodeById.get(neighborId)!;
          fScore.set(neighborId, tentativeG + euclideanMeters(neighborNode, goalNode));
          openSet.add(neighborId);
        }
      }
    }

    return null;
  };

  const found = runAStar(false, accessibleOnly);
  if (!found) {
    return {
      fromNodeId,
      toNodeId,
      fromTitle: startNode.title,
      toTitle: goalNode.title,
      reachable: false,
      pathNodeIds: [],
      pathEdgeIds: [],
      waypoints: [],
      steps: [],
      totalDistanceMeters: 0,
      estimatedWalkSeconds: 0,
      detourActive: false,
      accessibleOnly,
      unreachableReason: accessibleOnly
        ? `No open step-free accessible walkway currently connects ${startNode.title} to ${goalNode.title}.`
        : `No open campus walkway connects ${startNode.title} to ${goalNode.title} because connecting paths are currently blocked.`,
    };
  }

  // Check if active closures or step-free filtering forced a detour compared to the unblocked baseline
  const baseline = blockedEdges.size > 0 || blockedNodes.size > 0 || accessibleOnly ? runAStar(true, false) : null;
  const detourActive = Boolean(
    baseline &&
      (found.totalDistanceMeters > baseline.totalDistanceMeters ||
        found.pathNodeIds.join('>') !== baseline.pathNodeIds.join('>'))
  );

  const edgeById = new Map<string, CampusMapEdge>();
  for (const e of graph.edges) edgeById.set(e.id, e);

  const waypoints = found.pathNodeIds.map((id) => {
    const n = nodeById.get(id)!;
    return { id: n.id, title: n.title, x: n.x, y: n.y };
  });

  const steps: CampusRouteStep[] = found.pathEdgeIds.map((edgeId, idx) => {
    const fromId = found.pathNodeIds[idx];
    const toId = found.pathNodeIds[idx + 1];
    const fromN = nodeById.get(fromId)!;
    const toN = nodeById.get(toId)!;
    const edge = edgeById.get(edgeId)!;
    const isFinal = idx === found.pathEdgeIds.length - 1;
    const instruction = isFinal
      ? `Follow ${edge.walkwayName} (${edge.distanceMeters}m) and arrive at ${toN.title} (${toN.locationName}).`
      : `Take ${edge.walkwayName} (${edge.distanceMeters}m) from ${fromN.title} to ${toN.title}.`;
    return {
      stepNumber: idx + 1,
      fromNodeId: fromId,
      toNodeId: toId,
      edgeId,
      walkwayName: edge.walkwayName,
      instruction,
      distanceMeters: edge.distanceMeters,
    };
  });

  const usesSteppedTrail = found.pathEdgeIds.some((id) => edgeById.get(id)?.accessible === false);
  const accessibilitySummary = accessibleOnly
    ? 'Step-free accessible route active — avoids all outdoor stone steps.'
    : usesSteppedTrail
    ? 'Includes an outdoor stepped trail. Toggle Step-Free Route for covered ramps.'
    : 'All walkways on this route are step-free.';

  return {
    fromNodeId,
    toNodeId,
    fromTitle: startNode.title,
    toTitle: goalNode.title,
    reachable: true,
    pathNodeIds: found.pathNodeIds,
    pathEdgeIds: found.pathEdgeIds,
    waypoints,
    steps,
    totalDistanceMeters: found.totalDistanceMeters,
    estimatedWalkSeconds: Math.max(15, Math.round(found.totalDistanceMeters / WALK_SPEED_MPS)),
    detourActive,
    accessibleOnly,
    accessibilitySummary,
    unreachableReason: null,
  };
}
