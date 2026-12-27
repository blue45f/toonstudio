/**
 * 다중 캐릭터 3D 스테이지 합성기 및 3D AABB 충돌 분리 솔버.
 *
 * 최대 4인 캐릭터, 5종 2인 상호작용 프리셋, 4종 3D 소품 스냅 슬롯,
 * 비관통 AABB 충돌 해소, 스프링 물리 및 3점 조명 스냅샷 내보내기를 제공한다.
 */

import { getCachedExtendedSuiteRuntimeSlot } from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";
import {
  MAX_HEAD_COUNT,
  MAX_STAGE_ACTORS,
  MIN_HEAD_COUNT,
  MIN_STAGE_ACTORS,
  STAGE_PROP_CATALOG,
  STANDARD_DESK_HEIGHT_M,
  clampNumber,
  degToRad,
  deriveHeightCm,
  round3,
  type ActorPostureTag,
  type ActorProportionSpec,
  type CollisionOverlapPair,
  type CutLightingSyncResult,
  type InteractionPresetId,
  type MultiActorStageState,
  type PropSnapSlot,
  type SpringSimulationResult,
  type StageAabb3D,
  type StageActor,
  type StageCollisionResult,
  type StageExportSnapshot,
  type StageProp,
  type StagePropCatalogItem,
  type TorsoCapsule3D,
  type Vec3,
} from "./multi-actor-stage-types";

export {
  CROQUIS_TIMER_PRESETS, DEFAULT_SPRING_PARAMS, INTERACTION_PRESETS, LIGHTING_MOOD_SPECS, MAX_HEAD_COUNT,
  MAX_STAGE_ACTORS, MIN_HEAD_COUNT, MIN_STAGE_ACTORS, STAGE_PROP_CATALOG, STANDARD_DESK_HEIGHT_M,
  clampNumber, degToRad, deriveHeightCm, round3,
} from "./multi-actor-stage-types";
export type {
  ActorAnatomyGuide, ActorLightingSyncEntry, ActorPostureTag, ActorProportionSpec, CollisionOverlapPair,
  CroquisTimerPreset, CutLightingSyncResult, GltfVrmSpringBoneGroup, InteractionPresetDefinition,
  InteractionPresetId, LightingMoodId, MultiActorStageState, PropSnapSlot, SimulatedSpringChain,
  SpringChainKind, SpringNode3D, SpringPhysicsParams, SpringSimulationResult, StageAabb3D, StageActor,
  StageCollisionResult, StageExportSnapshot, StageLightingAtmosphere, StageProp, StagePropCatalogItem,
  ThreePointLightChannel, TorsoCapsule3D, Vec3,
} from "./multi-actor-stage-types";
export { buildActorAnatomyGuide, buildCutLightingSync, kelvinToHex, projectPointOutsideCapsule, simulateSpringClothHair } from "./multi-actor-spring-lighting";

const EPS = 1e-6;
const COLLISION_PADDING_M = 0.04;

const FALLBACK_PROP_ITEM: StagePropCatalogItem = {
  catalogId: "studio-stool",
  labelKo: "원목 스툴",
  labelEn: "Wood Stool",
  defaultSlot: "floorSnap",
  halfExtents: [0.22, 0.24, 0.22],
};

function computeActorMetrics(
  position: Vec3,
  proportion: ActorProportionSpec,
  posture: ActorPostureTag,
): { readonly halfExtents: Vec3; readonly torsoCapsule: TorsoCapsule3D } {
  const heightM = proportion.heightCm / 100;
  const effectiveHeight = posture === "seated" ? heightM * 0.78 : heightM;
  const halfWidth = clampNumber(0.19 * proportion.shoulderRatio + (posture === "combat" ? 0.06 : 0), 0.14, 0.36);
  const halfDepth = clampNumber(0.14 + (posture === "reaching" ? 0.08 : 0), 0.12, 0.28);
  const halfExtents: Vec3 = [round3(halfWidth), round3(effectiveHeight * 0.5), round3(halfDepth)];
  const torsoCapsule: TorsoCapsule3D = {
    centerBottom: [round3(position[0]), round3(effectiveHeight * 0.46), round3(position[2])],
    centerTop: [round3(position[0]), round3(effectiveHeight * 0.82), round3(position[2])],
    radiusM: round3(clampNumber(0.115 * proportion.shoulderRatio, 0.09, 0.18)),
  };
  return { halfExtents, torsoCapsule };
}

function buildActor(spec: {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly position: Vec3;
  readonly yawDeg: number;
  readonly posture: ActorPostureTag;
  readonly headCount?: number;
  readonly shoulderRatio?: number;
  readonly limbRatio?: number;
}): StageActor {
  const headCount = round3(clampNumber(spec.headCount ?? 7.0, MIN_HEAD_COUNT, MAX_HEAD_COUNT));
  const shoulderRatio = round3(clampNumber(spec.shoulderRatio ?? 1.0, 0.75, 1.35));
  const limbRatio = round3(clampNumber(spec.limbRatio ?? 1.0, 0.8, 1.25));
  const proportion: ActorProportionSpec = {
    headCount,
    shoulderRatio,
    limbRatio,
    heightCm: deriveHeightCm(headCount, limbRatio),
  };
  const groundedPos: Vec3 = [round3(spec.position[0]), 0, round3(spec.position[2])];
  const { halfExtents, torsoCapsule } = computeActorMetrics(groundedPos, proportion, spec.posture);
  return {
    id: spec.id,
    labelKo: spec.labelKo,
    labelEn: spec.labelEn,
    position: groundedPos,
    yawDeg: spec.yawDeg,
    posture: spec.posture,
    proportion,
    halfExtents,
    torsoCapsule,
  };
}

export function getActorAabb(actor: StageActor): StageAabb3D {
  const [px, py, pz] = actor.position;
  const [hx, hy, hz] = actor.halfExtents;
  return { minX: px - hx, maxX: px + hx, minY: py, maxY: py + hy * 2, minZ: pz - hz, maxZ: pz + hz };
}

export function getPropAabb(prop: StageProp): StageAabb3D {
  const [px, py, pz] = prop.position;
  const [hx, hy, hz] = prop.halfExtents;
  return { minX: px - hx, maxX: px + hx, minY: py, maxY: py + hy * 2, minZ: pz - hz, maxZ: pz + hz };
}

export function computeAabbOverlap(
  a: StageAabb3D,
  b: StageAabb3D,
): { readonly x: number; readonly y: number; readonly z: number } | null {
  const x = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const y = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const z = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return x > EPS && y > EPS && z > EPS ? { x, y, z } : null;
}

function computeHandWorldPosition(actor: StageActor, slot: "leftHand" | "rightHand"): Vec3 {
  const heightM = actor.halfExtents[1] * 2;
  const sideSign = slot === "rightHand" ? 1 : -1;
  const reachForward = actor.posture === "reaching" || actor.posture === "combat" ? 0.34 : 0.16;
  const lateral = actor.halfExtents[0] + 0.11;
  const rad = degToRad(actor.yawDeg);
  const handY = actor.posture === "reaching" ? heightM * 0.72 : heightM * 0.56;
  return [
    round3(actor.position[0] + Math.sin(rad) * reachForward + Math.cos(rad) * lateral * sideSign),
    round3(handY),
    round3(actor.position[2] + Math.cos(rad) * reachForward - Math.sin(rad) * lateral * sideSign),
  ];
}

function rebindDependentProps(
  actors: readonly StageActor[],
  props: readonly StageProp[],
  tableDeltas?: ReadonlyMap<string, readonly [number, number]>,
): readonly StageProp[] {
  const actorMap = new Map(actors.map((actor) => [actor.id, actor]));
  const floorProps = props.filter((prop) => prop.snapSlot === "floorSnap");
  const propMap = new Map(floorProps.map((prop) => [prop.id, prop]));

  return props.map((prop) => {
    if (prop.snapSlot === "floorSnap") {
      return { ...prop, position: [round3(prop.position[0]), 0, round3(prop.position[2])] };
    }
    if (prop.snapSlot === "deskSurface") {
      const support =
        (prop.supportPropId ? propMap.get(prop.supportPropId) : undefined) ??
        floorProps.find((item) => item.catalogId === "cafe-round-table") ??
        floorProps[0];
      const surfaceY = support ? support.position[1] + support.halfExtents[1] * 2 : STANDARD_DESK_HEIGHT_M;
      const alreadyBound = support !== undefined && prop.supportPropId === support.id;
      const delta = support && tableDeltas ? tableDeltas.get(support.id) : undefined;
      const baseX = alreadyBound
        ? prop.position[0] + (delta ? delta[0] : 0)
        : support
          ? support.position[0] + Math.min(0.1, support.halfExtents[0] * 0.28)
          : prop.position[0];
      const baseZ = alreadyBound
        ? prop.position[2] + (delta ? delta[1] : 0)
        : support
          ? support.position[2]
          : prop.position[2];
      return { ...prop, supportPropId: support?.id ?? null, position: [round3(baseX), round3(surfaceY), round3(baseZ)] };
    }
    const owner = (prop.attachedActorId ? actorMap.get(prop.attachedActorId) : undefined) ?? actors[0];
    if (!owner) return prop;
    return {
      ...prop,
      attachedActorId: owner.id,
      position: computeHandWorldPosition(owner, prop.snapSlot),
      yawDeg: owner.yawDeg,
    };
  });
}

export function detectStageAabbOverlaps(
  actors: readonly StageActor[],
  props: readonly StageProp[],
): readonly CollisionOverlapPair[] {
  const overlaps: CollisionOverlapPair[] = [];
  const pushHit = (idA: string, idB: string, hit: { readonly x: number; readonly y: number; readonly z: number }) => {
    overlaps.push({
      idA,
      idB,
      overlapX: round3(hit.x),
      overlapY: round3(hit.y),
      overlapZ: round3(hit.z),
      pushDistanceM: round3(Math.min(hit.x, hit.z)),
    });
  };

  for (let i = 0; i < actors.length; i += 1) {
    const a = actors[i];
    if (!a) continue;
    const boxA = getActorAabb(a);
    for (let j = i + 1; j < actors.length; j += 1) {
      const b = actors[j];
      if (!b) continue;
      const hit = computeAabbOverlap(boxA, getActorAabb(b));
      if (hit) pushHit(a.id, b.id, hit);
    }
    for (const prop of props) {
      if (prop.attachedActorId === a.id) continue;
      const hit = computeAabbOverlap(boxA, getPropAabb(prop));
      if (hit) pushHit(a.id, prop.id, hit);
    }
  }

  for (let i = 0; i < props.length; i += 1) {
    const pA = props[i];
    if (!pA) continue;
    for (let j = i + 1; j < props.length; j += 1) {
      const pB = props[j];
      if (!pB || pA.supportPropId === pB.id || pB.supportPropId === pA.id) continue;
      const hit = computeAabbOverlap(getPropAabb(pA), getPropAabb(pB));
      if (hit) pushHit(pA.id, pB.id, hit);
    }
  }
  return overlaps;
}

export function resolveStageCollisions(stage: MultiActorStageState): StageCollisionResult {
  let actors = stage.actors.map((actor) => ({ ...actor }));
  let props = [...rebindDependentProps(actors, stage.props)];
  const resolvedPairs: CollisionOverlapPair[] = [];
  let iterations = 0;

  // Rust WASM64 가속기가 예열돼 있으면 초기 다중 캐릭터 AABB 분리 루프를 선형 메모리 커널로 선행 처리한다.
  const wasmRuntime = getCachedExtendedSuiteRuntimeSlot();
  if (wasmRuntime?.virtualSpaceSim?.solveMultiActorStageAabb3d && actors.length >= 2) {
    try {
      const count = actors.length;
      const actorsSoa = new Float32Array(count * 8);
      for (let i = 0; i < count; i += 1) {
        const actor = actors[i]!;
        const box = getActorAabb(actor);
        const halfH = round3((box.maxY - box.minY) * 0.5);
        const b = i * 8;
        actorsSoa[b] = actor.position[0];
        actorsSoa[b + 1] = halfH;
        actorsSoa[b + 2] = actor.position[2];
        actorsSoa[b + 3] = actor.halfExtents[0];
        actorsSoa[b + 4] = halfH;
        actorsSoa[b + 5] = actor.halfExtents[2];
        actorsSoa[b + 6] = 0;
        actorsSoa[b + 7] = 0;
      }
      const solved = wasmRuntime.virtualSpaceSim.solveMultiActorStageAabb3d({
        actorsSoa,
        actorCount: count,
        propsSoa: new Float32Array(0),
        propCount: 0,
        snapGround: true,
        maxIterations: 16,
      });
      if (solved.resolvedPairs > 0) {
        actors = actors.map((actor, index) => ({
          ...actor,
          position: [
            round3(solved.actorsSoa[index * 8] ?? actor.position[0]),
            0,
            round3(solved.actorsSoa[index * 8 + 2] ?? actor.position[2]),
          ],
        }));
      }
    } catch {
      // WASM linear memory boundary or teardown fallback to pure JS solver below.
    }
  }

  for (let iter = 0; iter < 24; iter += 1) {
    let movedAny = false;
    iterations = iter + 1;

    for (let i = 0; i < actors.length; i += 1) {
      for (let j = i + 1; j < actors.length; j += 1) {
        const a = actors[i];
        const b = actors[j];
        if (!a || !b) continue;
        const hit = computeAabbOverlap(getActorAabb(a), getActorAabb(b));
        if (!hit) continue;
        movedAny = true;
        const sepX = hit.x <= hit.z;
        const axis = sepX ? 0 : 2;
        const dir = b.position[axis] >= a.position[axis] ? 1 : -1;
        const shift = ((sepX ? hit.x : hit.z) + COLLISION_PADDING_M) * 0.5;
        a.position = sepX
          ? [round3(a.position[0] - dir * shift), 0, a.position[2]]
          : [a.position[0], 0, round3(a.position[2] - dir * shift)];
        b.position = sepX
          ? [round3(b.position[0] + dir * shift), 0, b.position[2]]
          : [b.position[0], 0, round3(b.position[2] + dir * shift)];
        resolvedPairs.push({ idA: a.id, idB: b.id, overlapX: round3(hit.x), overlapY: round3(hit.y), overlapZ: round3(hit.z), pushDistanceM: round3(shift * 2) });
      }
    }

    for (const actor of actors) {
      for (const prop of props) {
        if (prop.attachedActorId === actor.id) continue;
        const hit = computeAabbOverlap(getActorAabb(actor), getPropAabb(prop));
        if (!hit) continue;
        movedAny = true;
        const sepX = hit.x <= hit.z;
        const axis = sepX ? 0 : 2;
        const dir = actor.position[axis] >= prop.position[axis] ? 1 : -1;
        const push = (sepX ? hit.x : hit.z) + COLLISION_PADDING_M;
        actor.position = sepX
          ? [round3(actor.position[0] + dir * push), 0, actor.position[2]]
          : [actor.position[0], 0, round3(actor.position[2] + dir * push)];
        resolvedPairs.push({ idA: actor.id, idB: prop.id, overlapX: round3(hit.x), overlapY: round3(hit.y), overlapZ: round3(hit.z), pushDistanceM: round3(push) });
      }
    }

    const tableDeltas = new Map<string, readonly [number, number]>();
    for (let i = 0; i < props.length; i += 1) {
      const pA = props[i];
      if (!pA) continue;
      for (let j = i + 1; j < props.length; j += 1) {
        const pB = props[j];
        if (!pB || pA.supportPropId === pB.id || pB.supportPropId === pA.id) continue;
        const hit = computeAabbOverlap(getPropAabb(pA), getPropAabb(pB));
        if (!hit) continue;
        movedAny = true;
        const push = Math.min(hit.x, hit.z) + COLLISION_PADDING_M;
        const dir = pB.position[0] >= pA.position[0] ? 1 : -1;
        const dx = round3(dir * push);
        props[j] = { ...pB, position: [round3(pB.position[0] + dx), pB.position[1], pB.position[2]] };
        if (pB.snapSlot === "floorSnap") {
          const prev = tableDeltas.get(pB.id);
          tableDeltas.set(pB.id, [round3((prev?.[0] ?? 0) + dx), prev?.[1] ?? 0]);
        }
        resolvedPairs.push({ idA: pA.id, idB: pB.id, overlapX: round3(hit.x), overlapY: round3(hit.y), overlapZ: round3(hit.z), pushDistanceM: round3(push) });
      }
    }

    actors = actors.map((actor) => {
      const metrics = computeActorMetrics(actor.position, actor.proportion, actor.posture);
      return { ...actor, halfExtents: metrics.halfExtents, torsoCapsule: metrics.torsoCapsule };
    });
    props = [...rebindDependentProps(actors, props, tableDeltas)];
    if (!movedAny) break;
  }

  const remaining = detectStageAabbOverlaps(actors, props);
  return {
    stage: { ...stage, actors, props, lastResolvedCollisions: resolvedPairs.length },
    iterations,
    resolvedCount: resolvedPairs.length,
    remainingCollisions: remaining.length,
    resolvedPairs,
  };
}

function createPropFromCatalog(
  catalogId: string,
  propId: string,
  slotOverride?: PropSnapSlot,
  attachedActorId?: string | null,
  positionOverride?: Vec3,
): StageProp {
  const item = STAGE_PROP_CATALOG.find((entry) => entry.catalogId === catalogId) ?? STAGE_PROP_CATALOG[0] ?? FALLBACK_PROP_ITEM;
  const snapSlot = slotOverride ?? item.defaultSlot;
  return {
    id: propId,
    catalogId: item.catalogId,
    labelKo: item.labelKo,
    labelEn: item.labelEn,
    snapSlot,
    attachedActorId: snapSlot === "leftHand" || snapSlot === "rightHand" ? attachedActorId ?? "actor-1" : null,
    supportPropId: null,
    position: positionOverride ?? [0, 0, 0],
    halfExtents: item.halfExtents,
    yawDeg: 0,
  };
}

export function applyInteractionPreset(
  stage: MultiActorStageState,
  presetId: InteractionPresetId,
): StageCollisionResult {
  const existing = [...stage.actors];
  const baseA =
    existing[0] ??
    buildActor({ id: "actor-1", labelKo: "주연 A", labelEn: "Lead A", position: [-0.55, 0, 0], yawDeg: 90, posture: "dialogue" });
  const baseB =
    existing[1] ??
    buildActor({ id: "actor-2", labelKo: "상대역 B", labelEn: "Partner B", position: [0.55, 0, 0], yawDeg: -90, posture: "dialogue", headCount: 6.8, shoulderRatio: 0.96 });
  const extras = existing.slice(2);

  const presets: Record<InteractionPresetId, { readonly a: Partial<StageActor>; readonly b: Partial<StageActor>; readonly props: StageProp[] }> = {
    "face-to-face": {
      a: { position: [-0.56, 0, 0], yawDeg: 90, posture: "dialogue" },
      b: { position: [0.56, 0, 0], yawDeg: -90, posture: "dialogue" },
      props: [createPropFromCatalog("sketch-tablet", "prop-dialogue-pad", "leftHand", baseB.id)],
    },
    "back-to-back": {
      a: { position: [-0.26, 0, 0.02], yawDeg: -90, posture: "guarded" },
      b: { position: [0.26, 0, -0.02], yawDeg: 90, posture: "guarded" },
      props: [],
    },
    "cafe-table": {
      a: { position: [-0.74, 0, 0], yawDeg: 90, posture: "seated" },
      b: { position: [0.74, 0, 0], yawDeg: -90, posture: "seated" },
      props: [
        createPropFromCatalog("cafe-round-table", "prop-cafe-table", "floorSnap", null, [0, 0, 0]),
        createPropFromCatalog("ceramic-mug", "prop-cafe-mug", "deskSurface", null, [0.1, STANDARD_DESK_HEIGHT_M, 0]),
      ],
    },
    "combat-standoff": {
      a: { position: [-0.95, 0, 0.14], yawDeg: 82, posture: "combat" },
      b: { position: [0.95, 0, -0.14], yawDeg: -98, posture: "combat" },
      props: [createPropFromCatalog("practice-blade", "prop-combat-blade", "rightHand", baseA.id)],
    },
    "reach-out": {
      a: { position: [-0.52, 0, 0.22], yawDeg: 68, posture: "reaching" },
      b: { position: [0.48, 0, -0.18], yawDeg: -112, posture: "receiving" },
      props: [],
    },
  };

  const layout = presets[presetId];
  const updatedA = buildActor({ ...baseA, ...baseA.proportion, ...layout.a });
  const updatedB = buildActor({ ...baseB, ...baseB.proportion, ...layout.b });

  return resolveStageCollisions({
    ...stage,
    presetId,
    actors: [updatedA, updatedB, ...extras],
    props: layout.props,
    selectedActorId: stage.selectedActorId || updatedA.id,
  });
}

export function createMultiActorStage(options?: {
  readonly presetId?: InteractionPresetId;
  readonly actorCount?: number;
}): MultiActorStageState {
  const desiredCount = Math.round(clampNumber(options?.actorCount ?? 2, MIN_STAGE_ACTORS, MAX_STAGE_ACTORS));
  const actor1 = buildActor({
    id: "actor-1",
    labelKo: "주연 A",
    labelEn: "Lead A",
    position: [-0.56, 0, 0],
    yawDeg: 90,
    posture: "dialogue",
    headCount: 7.2,
    shoulderRatio: 1.04,
    limbRatio: 1.02,
  });
  if (desiredCount === 1) {
    return {
      presetId: options?.presetId ?? "face-to-face",
      actors: [buildActor({ ...actor1, ...actor1.proportion, position: [0, 0, 0], yawDeg: 0 })],
      props: [],
      selectedActorId: actor1.id,
      lastResolvedCollisions: 0,
    };
  }
  const seed: MultiActorStageState = {
    presetId: options?.presetId ?? "face-to-face",
    actors: [actor1],
    props: [],
    selectedActorId: actor1.id,
    lastResolvedCollisions: 0,
  };
  let solved = applyInteractionPreset(seed, options?.presetId ?? "face-to-face").stage;
  while (solved.actors.length < desiredCount) {
    solved = addActorToStage(solved).stage;
  }
  return solved;
}

export function addActorToStage(stage: MultiActorStageState): StageCollisionResult {
  if (stage.actors.length >= MAX_STAGE_ACTORS) return resolveStageCollisions(stage);
  const existingIds = new Set(stage.actors.map((actor) => actor.id));
  let index = 1;
  while (existingIds.has(`actor-${index}`)) {
    index += 1;
  }
  const labelsKo = ["주연 A", "상대역 B", "조연 C", "배경 인물 D"] as const;
  const labelsEn = ["Lead A", "Partner B", "Support C", "Extra D"] as const;
  const slots: readonly Vec3[] = [[-0.56, 0, 0], [0.56, 0, 0], [-0.95, 0, -0.78], [0.95, 0, -0.78]];
  const nextActor = buildActor({
    id: `actor-${index}`,
    labelKo: labelsKo[index - 1] ?? `인물 ${index}`,
    labelEn: labelsEn[index - 1] ?? `Actor ${index}`,
    position: slots[index - 1] ?? [index * 0.45, 0, -0.6],
    yawDeg: index % 2 === 0 ? -155 : 25,
    posture: "neutral",
    headCount: index === 3 ? 6.4 : 7.0,
  });
  return resolveStageCollisions({ ...stage, actors: [...stage.actors, nextActor], selectedActorId: nextActor.id });
}

export function removeActorFromStage(stage: MultiActorStageState, actorId: string): StageCollisionResult {
  if (stage.actors.length <= MIN_STAGE_ACTORS) return resolveStageCollisions(stage);
  const nextActors = stage.actors.filter((actor) => actor.id !== actorId);
  const nextProps = stage.props.filter((prop) => prop.attachedActorId !== actorId);
  const nextSelected = nextActors.some((actor) => actor.id === stage.selectedActorId)
    ? stage.selectedActorId
    : (nextActors[0]?.id ?? "actor-1");
  return resolveStageCollisions({ ...stage, actors: nextActors, props: nextProps, selectedActorId: nextSelected });
}

export function updateActorProportion(
  stage: MultiActorStageState,
  actorId: string,
  patch: Partial<Pick<ActorProportionSpec, "headCount" | "shoulderRatio" | "limbRatio">>,
): StageCollisionResult {
  const nextActors = stage.actors.map((actor) =>
    actor.id !== actorId
      ? actor
      : buildActor({
          id: actor.id,
          labelKo: actor.labelKo,
          labelEn: actor.labelEn,
          position: actor.position,
          yawDeg: actor.yawDeg,
          posture: actor.posture,
          headCount: patch.headCount ?? actor.proportion.headCount,
          shoulderRatio: patch.shoulderRatio ?? actor.proportion.shoulderRatio,
          limbRatio: patch.limbRatio ?? actor.proportion.limbRatio,
        }),
  );
  return resolveStageCollisions({ ...stage, actors: nextActors });
}

export function attachPropToStage(
  stage: MultiActorStageState,
  options: {
    readonly catalogId: string;
    readonly snapSlot?: PropSnapSlot;
    readonly actorId?: string;
    readonly position?: Vec3;
    readonly id?: string;
  },
): StageCollisionResult {
  const propId = options.id ?? `prop-${options.catalogId}-${stage.props.length + 1}`;
  const nextProp = createPropFromCatalog(options.catalogId, propId, options.snapSlot, options.actorId ?? stage.selectedActorId, options.position);
  const isHandSlot = nextProp.snapSlot === "leftHand" || nextProp.snapSlot === "rightHand";
  const filteredProps = isHandSlot
    ? stage.props.filter((p) => !(p.snapSlot === nextProp.snapSlot && p.attachedActorId === nextProp.attachedActorId))
    : stage.props;
  return resolveStageCollisions({ ...stage, props: [...filteredProps, nextProp] });
}

export function removePropFromStage(stage: MultiActorStageState, propId: string): StageCollisionResult {
  return resolveStageCollisions({ ...stage, props: stage.props.filter((prop) => prop.id !== propId) });
}

export function buildStageExportSnapshot(args: {
  readonly stage: MultiActorStageState;
  readonly springPhysics: SpringSimulationResult;
  readonly lighting: CutLightingSyncResult;
  readonly anatomyGuideEnabled: boolean;
}): StageExportSnapshot {
  return {
    schema: "toonstudio.multi-actor-physics-stage/1.0",
    presetId: args.stage.presetId,
    actorCount: args.stage.actors.length,
    propCount: args.stage.props.length,
    remainingCollisions: detectStageAabbOverlaps(args.stage.actors, args.stage.props).length,
    anatomyGuideEnabled: args.anatomyGuideEnabled,
    actors: args.stage.actors,
    props: args.stage.props,
    springPhysics: args.springPhysics,
    lighting: args.lighting,
  };
}
