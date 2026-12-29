import { Box3, Ray, Triangle, Vector3, type Object3D } from "three";

import { studioScenePropInitialYaw } from "../contracts/studio-floor-prop";
import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { STAGE_VISIBILITY_TRIANGLE_BUDGET, stageVisibilityObstacles } from "./studio-bg3d-dialogue-visibility";
import { STUDIO_STAGE_QUICK_PROP_CATALOG, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { placeStageCast, readStageCastFrame } from "./studio-stage-cast-placement";
import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";
import { findStageCompanion } from "./studio-stage-character-props";
import { hasStagePlacement, resolveStageCameraSubjects, type StudioStageModel } from "./studio-stage-dialogue-pair";
import { stageScreenRight, stageTowardCamera } from "./studio-stage-floor-axis";
import { readStudioStageFramingBatchBounds } from "./studio-stage-instanced-framing";
import { stageActorTransformCurrent, stageBodySeat, stageFootHeight, stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { stageFloorPropBodyBounds } from "./studio-stage-floor-prop-clearance";
import { readStageFloorSurface, readStageSoleOffsets, stageSurfaceRise } from "./studio-stage-floor-surface";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { isStageSupportModel, stageSupportRooms, stageSupportYAt } from "./studio-stage-support-surface";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

type Host = StudioStageSpawnerHostLike & Pick<StudioUnifiedStageHostLike,
  "primitives" | "sharedCharacterGroundings" | "captureInFlightRef">;
type Point = readonly [number, number, number];

// 등받이 의자는 앉은 인물의 접점에 맞춘 단일 배치만 전체 높이를 보정한다.
function isFittedChair(item: StageSpawnSpec, originalHeight: number | undefined) {
  const { entry, positionOffset, rotationYRadians, surfaceHeightMeters } = item;
  return (entry.id === "original-3d-chair" || entry.id === "refined-v8-chair") && entry.mount === "floor"
    && item.additionalPlacements === undefined && item.initialCamera === undefined && item.footprintMeters === undefined
    && item.mutualGaze === undefined && item.poseId === undefined
    && Array.isArray(positionOffset) && positionOffset.length === 3 && [...positionOffset, rotationYRadians].every(Number.isFinite)
    && originalHeight !== undefined && surfaceHeightMeters !== undefined
    && surfaceHeightMeters >= originalHeight * 0.83 && surfaceHeightMeters <= originalHeight * 1.17;
}

/** 직접 배치할 때도 파일과 실측치는 원본 카탈로그와 일치해야 한다. */
function floorProfile(item: StageSpawnSpec, checkSeat?: () => boolean) {
  const { entry, gripTarget, surfaceHeightMeters } = item;
  const pet = findStageCompanion(entry.id);
  const asset: StudioStageActorCatalogEntry | undefined = pet
    ?? STUDIO_STAGE_QUICK_PROP_CATALOG.find(prop => prop.id === entry.id && prop.besideCast)
    ?? STAGE_SEARCH_PROPS.find(prop => prop.id === entry.id);
  if (!asset) {
    // 등록 ID와 치수를 지운 채 같은 파일에 임의의 높이를 지정할 수 없다.
    if (entry.besideCast || (surfaceHeightMeters !== undefined && STAGE_SEARCH_PROPS.some(prop => prop.sha256 === entry.sha256))) return null;
    return undefined;
  }
  if (gripTarget || asset.kind !== entry.kind || asset.mount !== entry.mount
    || asset.assetUrl !== entry.assetUrl || asset.sha256 !== entry.sha256 || asset.byteLength !== entry.byteLength
    || asset.rightsLicenseTier !== entry.rightsLicenseTier || asset.defaultHeightMeters !== entry.defaultHeightMeters
    || asset.furnitureHeightMeters !== entry.furnitureHeightMeters
    || asset.besideCast?.radiusMeters !== entry.besideCast?.radiusMeters
    || asset.besideCast?.heightMeters !== entry.besideCast?.heightMeters
    || asset.besideCast?.liftMeters !== entry.besideCast?.liftMeters) return null;
  if (surfaceHeightMeters !== undefined && (!isFittedChair(item, asset.besideCast?.heightMeters) || !checkSeat?.())) return null;
  return pet ? { radiusMeters: pet.radiusMeters, heightMeters: pet.furnitureHeightMeters } : asset.besideCast;
}

// 파일을 읽는 동안 선택을 취소하거나 모델을 다시 불러오면 같은 ID의 새 인물에게 넘기지 않는다.
function readScene(h: Host) {
  if (h.open === false || h.frozenCut || h.sceneRecoveryError || h.physicsInteractionLocked || h.isTransforming
    || h.immersiveSceneActive || h.placementActive || h.isCapturing || h.captureInFlightRef?.current
    || h.isRestoringScene || h.isBatchRenderingShots || h.sharedStageUpdateBlockedReason) return null;
  const live = h.physicsRuntimeSourceRef?.current;
  const models = h.getCustomModels?.() ?? live?.customModels ?? h.customModels ?? [];
  const primitives = live?.primitives ?? h.primitives ?? [];
  const selected = h.selectedIdsRef?.current ?? h.selectedIds;
  const nodes: readonly StudioStageModel[] = [...models, ...primitives];
  const ids = new Set(nodes.map(m => m.id));
  if (ids.size !== nodes.length || h.sharedCharacters?.some(actor => !hasStagePlacement(actor))
    || (selected && [...selected].some(id => !ids.has(id) || h.selectedIds?.has(id) === false))
    || (h.selectedIds && selected?.size !== h.selectedIds.size)
    || (h.selectedCustomModel && (!ids.has(h.selectedCustomModel.id) || selected?.has(h.selectedCustomModel.id) === false))) return null;
  const subjects = resolveStageCameraSubjects(selected === h.selectedIds ? h : { ...h, selectedIds: selected }, undefined, undefined, models);
  const cast = subjects.actors.filter(actor => !actor.layerHidden);
  const lead = cast.find(actor => actor.id === subjects.slots[0]?.id) ?? cast[0];
  const actors = cast.map(actor => {
    const body = stageSubjectObject(h, actor);
    const soles = body ? readStageSoleOffsets(body, actor.position) : [];
    return { actor, body, soles };
  });
  if (actors.some(({ actor, body }) => actor.status !== "ready" || actor.model?.parentId || !Number.isFinite(actor.yaw)
    || !stageActorTransformCurrent(actor, body, h))) return null;
  const people = new Set(cast.map(actor => actor.model?.id));
  const scenery = new Map<string, Object3D>();
  const props: Object3D[] = [];
  const batchedProps: Box3[] = [];
  const key: unknown[] = [h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey,
    h.placementTokenSequenceRef?.current, h.placementSessionRef?.current?.phase,
    [...(selected ?? [])].sort(), h.selectedCustomModel?.id, h.effectiveSelectedSharedCharacterElementId, h.effectiveSelectedSharedCharacter?.elementId,
    lead?.key, actors.map(({ actor, body, soles }) => [actor.key, actor.position, actor.yaw, actor.locked, body?.uuid,
      actor.linked?.runtimeKey, actor.linked?.sourceHash, actor.linked?.placementHash, soles])];
  const identify = createStageModelResolver(h);
  for (const model of nodes) {
    if (model.visible === false || h.effectivelyVisibleLayerIds?.has(model.id) === false) continue;
    if (!model.id.trim() || model.position?.some(value => !Number.isFinite(value))) return null;
    const root = h.primitiveObjectsRef?.current.get(model.id);
    if (model.modelId && (h.failedCloneIds?.has(model.id) || h.readyCloneIds?.has(model.id) === false)) return null;
    if (!root && !people.has(model.id)) {
      // 반복된 일반 소품은 개별 복제본 없이도 실제 화면의 검증된 인스턴스 경계를 쓸 수 있다.
      // 방·바닥은 충돌 삼각형과 지지면이 필요하므로 경계 상자만으로 대신하지 않는다.
      if (!model.modelId || isStageSupportModel(h, model) || identify(model).kind === "environment") return null;
      const bounds = readStudioStageFramingBatchBounds(h.primitiveObjectsRef, model);
      if (!bounds || ![...bounds.min, ...bounds.max].every(Number.isFinite)) return null;
      const occupied = new Box3(new Vector3(...bounds.min), new Vector3(...bounds.max));
      if (occupied.isEmpty()) return null;
      batchedProps.push(occupied);
      key.push([model.id, model.modelId, model.parentId, model.locked, model.position, model.rotation, model.scale, "batch", bounds]);
      continue;
    }
    if (root && (!root.visible || (model.modelId && !model.parentId
      && !stageModelTransformCurrent(model, root)))) return null;
    root?.updateWorldMatrix(true, false);
    key.push([model.id, model.modelId, model.parentId, model.locked, model.position, model.rotation,
      model.scale, root?.uuid, root?.matrixWorld.elements]);
    if (!root || people.has(model.id)) continue;
    if (isStageSupportModel(h, model) || identify(model).kind === "environment") scenery.set(model.id, root);
    else props.push(root);
  }
  const stamp = JSON.stringify(key);
  const isCurrent = (): boolean => h.physicsRuntimeSourceRef?.current === live && readScene(h)?.key === stamp;
  return { key: stamp, isCurrent, actors, lead, scenery, props, batchedProps };
}

type Site = { point: Vector3; box: Box3; ray: Ray; distance: number; blocked: boolean };

// 통합 GLB의 월드 경계는 실내 전체다. 모든 후보 위치와 그 사이 벽을 삼각형 한 순회로 검사한다.
function clearSites(scenery: Map<string, Object3D>, sites: Site[]) {
  if (!sites.length || !scenery.size) return;
  const obstacles = stageVisibilityObstacles({ primitiveObjectsRef: { current: scenery } }, [], []);
  if (!obstacles) return null;
  const bounds = new Box3(), range = new Box3(), hit = new Vector3();
  for (const site of sites) range.union(site.box).expandByPoint(site.ray.origin);
  const triangle = new Triangle(), { a, b, c } = triangle;
  let budget = STAGE_VISIBILITY_TRIANGLE_BUDGET;
  for (const { mesh, ranges, box, weight } of obstacles) {
    if (box && !range.intersectsBox(box)) continue;
    const index = mesh.geometry.index;
    const read = (i: number, point: Vector3) => mesh.getVertexPosition(index ? index.getX(i) : i, point).applyMatrix4(mesh.matrixWorld);
    for (const { start, end } of ranges) {
      for (let i = start; i + 2 < end; i += 3) {
        budget -= weight;
        if (budget < 0) return null;
        read(i, a);
        read(i + 1, b);
        read(i + 2, c);
        bounds.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
        if (!range.intersectsBox(bounds)) continue;
        for (const site of sites) {
          if (site.blocked) continue;
          if ((site.box.intersectsBox(bounds) && site.box.intersectsTriangle(triangle))
            || (site.distance > 0 && site.ray.intersectTriangle(a, b, c, false, hit)
              && hit.distanceToSquared(site.ray.origin) < site.distance)) site.blocked = true;
        }
      }
    }
  }
}

/** 묶음 구도와 직접 지정한 좌표를 유지하고, 단독으로 고른 소품만 인물 옆에 놓는다. */
export function captureStageFloorPropImport(h: Host, items: readonly StageSpawnSpec[], automatic: boolean, placementIsCurrent?: () => boolean) {
  const checkSeat = automatic && items.length === 1 ? placementIsCurrent : undefined;
  const profiles = items.map(item => floorProfile(item, checkSeat));
  if (profiles.includes(null)) return null;
  const [profile] = profiles, [first] = items;
  if (!automatic || !profile || items.length !== 1 || first.positionOffset || first.additionalPlacements
    || first.rotationYRadians !== undefined) return undefined;
  const scene = readScene(h);
  if (!scene) return null;
  const lift = first.entry.besideCast?.liftMeters ?? 0;
  const placement = findFloorPlacement(h, scene, profile.radiusMeters, profile.heightMeters, !!first.entry.besideCast, lift);
  if (placement === null) return null;
  // 빈 무대에서도 다운로드 중 인물이 들어오면 기본 위치에 겹쳐 놓지 않는다.
  return {
    positionOffset: placement?.positionOffset ?? (lift ? [0, lift, 0] as const : undefined),
    rotationYRadians: studioScenePropInitialYaw(first.entry.assetUrl, placement?.rotationYRadians),
    isCurrent: placement?.isCurrent ?? scene.isCurrent,
  };
}

export function captureStageCompanionPlacement(h: Host, radiusMeters: number, heightMeters: number) {
  const scene = readScene(h);
  return scene && findFloorPlacement(h, scene, radiusMeters, heightMeters);
}

/** 빈 장면만 기본 가져오기에 맡긴다. 안전한 자리가 없는 장면에서는 임의의 원점에 겹쳐 놓지 않는다. */
function findFloorPlacement(
  h: Host, scene: NonNullable<ReturnType<typeof readScene>>, radiusMeters: number, heightMeters: number, furniture = false, lift = 0,
) {
  if (![radiusMeters, heightMeters].every(value => Number.isFinite(value) && value > 0)) return null;
  const { actors, lead, props, scenery, batchedProps } = scene;
  if (!lead && !props.length && !batchedProps.length && !scenery.size) return undefined;
  const occupied = [...props.map(root => new Box3().setFromObject(root)), ...batchedProps];
  if (occupied.some(box => box.isEmpty())) return null;
  const bodyBounds = (body?: Object3D) => furniture && body ? stageFloorPropBodyBounds(body) : [];
  let leadBounds: Box3[] = [];
  const reserve = (x: number, y: number, z: number, r: number) =>
    occupied.push(new Box3(new Vector3(x - r, y, z - r), new Vector3(x + r, y + 1, z + r)));
  let origin: Point = !lead && scenery.size ? placeStageCast(h, [], false)?.[0]?.position ?? [0, 0, 0] : [0, 0, 0];
  for (const { actor, body, soles } of actors) {
    const [x, , z] = actor.position;
    const seat = body && stageBodySeat(body);
    const y = seat?.floorY ?? stageFootHeight(h, actor, actor.model ? body : undefined);
    if (y == null || !Number.isFinite(y)) return null;
    const feet = new Vector3(x, y, z);
    for (const sole of soles) {
      reserve(x + sole.x, y, z + sole.z, 0.12);
      feet.x += sole.x / soles.length;
      feet.z += sole.z / soles.length;
    }
    reserve(feet.x, y, feet.z, 0.22);
    if (seat) reserve(seat.center[0], y, seat.center[2], 0.3);
    const reach = bodyBounds(body);
    occupied.push(...reach);
    if (actor === lead) {
      origin = feet.toArray();
      leadBounds = reach;
    }
  }
  const [x, y, z] = origin;
  let surface = readStageFloorSurface(h, origin);
  if (!surface && scenery.size) {
    const level = stageSupportYAt(stageSupportRooms(h), origin);
    if (level !== null && Math.abs(level - y) <= 0.08) surface = readStageFloorSurface(h, [x, level, z]);
  }
  if (!surface && (Math.abs(y) > 0.08 || stageSupportRooms(h).length)) return null;
  const view = readStageCastFrame(h).view;
  const yaw = lead?.yaw ?? 0;
  const right = (view && stageScreenRight(view)) || { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const front = stageTowardCamera(right);
  const ring = Array.from({ length: 8 }, (_, i) => ({
    x: radiusMeters * Math.cos(i * Math.PI / 4), z: radiusMeters * Math.sin(i * Math.PI / 4),
  }));
  const sites: Site[] = [];
  const r = radiusMeters + 0.03;
  // 사선 구도에서 긴 가구의 경계 상자 모서리가 인물과 겹쳐도 실측 반경 밖이면 놓을 수 있다.
  const overlaps = (area: Box3, box: Box3, px: number, pz: number) => area.intersectsBox(box) && (!furniture ||
    Math.hypot(Math.max(area.min.x - px, 0, px - area.max.x), Math.max(area.min.z - pz, 0, pz - area.max.z)) <= r);
  const offer = (across: number, ahead: number) => {
    const px = x + right.x * across + front.x * ahead, pz = z + right.z * across + front.z * ahead;
    const rise = surface ? stageSurfaceRise(surface, px, pz, ring) : 0;
    if (rise === null || Math.abs(rise) > 0.035) return;
    const py = (surface?.level ?? 0) + rise + lift;
    const box = new Box3(new Vector3(px - r, py + 0.04, pz - r), new Vector3(px + r, py + heightMeters + 0.025, pz + r));
    if (occupied.some(area => overlaps(area, box, px, pz))) return;
    const ray = new Ray(new Vector3(x, py + heightMeters * 0.5, z), new Vector3(px - x, 0, pz - z).normalize());
    sites.push({ point: new Vector3(px, py, pz), box, ray, distance: lead ? across ** 2 + ahead ** 2 : 0, blocked: false });
  };
  if (!lead) offer(0, 0);
  const step = radiusMeters + 0.35;
  for (const span of [step, step + 0.32]) {
    offer(span, 0.1);
    offer(-span, 0.1);
    // 팔다리를 뻗으면 정면을 가리기 전에 화면 수평축으로 손발을 지난 자리를 살핀다.
    if (span === step && leadBounds.length) {
      for (const sign of [1, -1]) {
        const dx = sign * right.x, dz = sign * right.z;
        let reach = 0;
        for (const { min, max } of leadBounds) {
          if (min.y > y + lift + heightMeters + 0.025 || max.y < y + lift + 0.04) continue;
          reach = Math.max(reach, dx * ((dx > 0 ? max : min).x - x) + dz * ((dz > 0 ? max : min).z - z));
        }
        const wider = reach + r + 0.01;
        if (wider > step && wider < 2 * step) offer(sign * wider, 0.1);
      }
    }
    offer(0, span);
    offer(span, step);
    offer(-span, step);
    offer(span, -step);
    offer(-span, -step);
    offer(0, -span);
  }
  if (clearSites(scenery, sites) === null) return null;
  const free = sites.find(site => !site.blocked);
  if (!free) return null;
  return {
    positionOffset: free.point.toArray(),
    rotationYRadians: Math.atan2(front.x, front.z),
    // 다운로드 중 자세가 달라져도 이 자리가 여전히 비어 있으면 배치를 유지한다.
    isCurrent: () => scene.isCurrent() && !actors.some(({ body }) =>
      bodyBounds(body).some(area => overlaps(area, free.box, free.point.x, free.point.z))),
  };
}
