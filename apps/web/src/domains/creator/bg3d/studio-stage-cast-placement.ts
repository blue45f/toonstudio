import { PerspectiveCamera, Vector3 } from "three";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dViewToThreeCamera, readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { BUNDLE_CAST_CLEARANCE, isStageSetLocation } from "./studio-stage-bundle-layout";
import { stageScreenRight, stageTowardCamera } from "./studio-stage-floor-axis";
import { stagePackFile } from "./studio-stage-mcp-asset-packs";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { getStageLocationMarks, type StageActorMarks } from "./studio-stage-actor-marks";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { planStageSoloActing } from "./studio-stage-solo-acting";
import { stageBackdropBounds, stageBackdropForHash } from "./studio-stage-backdrop-placement";
import { captureStageImportLayout, type StageImportLayout, type StageImportMark } from "./studio-stage-scene-offset";
import { stageTabletop } from "./studio-stage-tabletop";
import { isStageSupportModel, stageFloorAt, stageLocationRooms, type LocationRoom } from "./studio-stage-support-surface";
import type { StageDialogueSpacing } from "./studio-stage-dialogue-layout";

type Point = readonly [number, number, number];
type View = NonNullable<StageDialogueSpacing["view"]>;

export interface StageCastFrameHint {
  readonly actorId: string;
  readonly roomId: string;
}

interface Placement {
  readonly revealRoomId?: string;
  readonly position: Point;
  readonly rotationYRadians: number;
  readonly poseId?: "contrapposto-idle";
}

export function readStageCastFrame(host: StudioStageSpawnerHostLike) {
  const api = host.viewportApiRef?.current;
  const live = api?.readFramingState?.();
  const document = host.physicsRuntimeSourceRef?.current?.document;
  const view = live?.view ?? api?.readView?.() ?? document?.camera;
  return {
    view: view && view.position.every(Number.isFinite) && view.target.every(Number.isFinite) ? view : undefined,
    viewportAspect: live?.viewportAspect ?? 960 / 612,
    measured: Boolean(live && Number.isFinite(live.viewportAspect) && live.viewportAspect > 0),
    wide: (live?.viewportAspect ?? 0) >= 1 && (document?.output?.exportAspectRatio ?? 1) >= 1,
  };
}

/** 직접 가져온 인물의 폭을 나중에 잴 때도 첫 발점을 정한 촬영축과 같은 배경 경계를 쓴다. */
export function captureStageCastLayout(
  host: StudioStageSpawnerHostLike, view: View, mark: StageImportMark,
  classify: Parameters<typeof captureStageImportLayout>[3],
) {
  const right = stageScreenRight(view);
  if (!right || Math.abs(right.x * right.z) < 1e-7) return captureStageImportLayout(host, "character", view, classify, mark);
  const toward = stageTowardCamera(right);
  const [x, , z] = mark.position;
  const resolve = createStageModelResolver(host);
  const walls: StageImportLayout["obstacles"][number][] = [];
  const layout = captureStageImportLayout(host, "character", view, model => {
    const kind = classify(model);
    if (kind !== "prop" || !model.modelId || !stageBackdropForHash(resolve(model).contentHash)) return kind;
    const bounds = stageBackdropBounds(host.primitiveObjectsRef?.current.get(model.id), right);
    if (!bounds) return kind;
    const { min, max } = bounds;
    if (max[1] > 0.01) walls.push({
      cast: false, bottom: min[1],
      x: (min[0] + max[0]) / 2 - x * right.x - z * right.z,
      z: (min[2] + max[2]) / 2 - x * toward.x - z * toward.z,
      halfWidth: (max[0] - min[0]) / 2, halfDepth: (max[2] - min[2]) / 2,
    });
    return null;
  }, mark);
  if (!layout || !walls.length) return layout;
  const visible = walls.filter(wall => wall.z - wall.halfDepth < (layout.nearPlane ?? Infinity));
  return { ...layout, obstacles: [...layout.obstacles, ...visible] };
}

function inScene(room: LocationRoom, point: Point) {
  return new Vector3(...point).applyMatrix4(room.sourceToWorld);
}

function chooseLocation(host: StudioStageSpawnerHostLike, rooms: LocationRoom[], view?: View) {
  const selected = host.selectedIdsRef?.current ?? host.selectedIds;
  const chosen = rooms.find(room => selected?.has(room.id));
  if (chosen || !view || rooms.length < 2) return chosen ?? rooms[0];
  // 여러 장소를 함께 놓은 원고에서는 보고 있는 구도의 중심에 가장 가까운 장소를 쓴다.
  const target = new Vector3(...view.target);
  const distance = (room: LocationRoom) => inScene(room, room.asset.camera.target).distanceToSquared(target);
  return rooms.reduce((nearest, room) => distance(room) < distance(nearest) ? room : nearest);
}

function viewDistance(room: LocationRoom, view: View, preset: View) {
  return inScene(room, preset.position).distanceTo(new Vector3(...view.position))
    + inScene(room, preset.target).distanceTo(new Vector3(...view.target));
}

function facing(from: Point, towards: Point) {
  return Math.atan2(towards[0] - from[0], towards[2] - from[2]);
}

const MIN_CAST_DISTANCE = 0.58;
const MARK_STEP = 0.34;
// 보통 간격으로 두 번째 인물이 화면을 벗어날 때만 최소 간격의 자리도 살핀다.
const floorOffsets = [
  0, ...Array.from({ length: 8 }, (_, i) => (i + 1) * MARK_STEP).flatMap(offset => [offset, -offset]),
  MIN_CAST_DISTANCE, -MIN_CAST_DISTANCE,
];

function enoughSpace(a: Point, b: Point) {
  return Math.abs(a[1] - b[1]) > 2.1 || Math.hypot(a[0] - b[0], a[2] - b[2]) >= MIN_CAST_DISTANCE;
}

function facingPair(left: Point, right: Point): Placement[] {
  return [
    { position: left, rotationYRadians: facing(left, right) },
    { position: right, rotationYRadians: facing(right, left) },
  ];
}

/** 지정석이 없는 장르 공간은 카메라 쪽에서 배우를 받는다. 책상·계단 위를 바닥으로 간주하지 않는다. */
export function placeBundleCast(
  host: StudioStageSpawnerHostLike, occupied: readonly Point[], heights: readonly number[],
  arrival?: StudioStageActorCatalogEntry,
): Placement[] | undefined {
  const live = host.physicsRuntimeSourceRef?.current;
  const models = host.getCustomModels?.() ?? live?.customModels ?? host.customModels ?? [];
  if (!models.length || (!host.attachmentByStorageModelIdRef && !host.modelLibrary?.length)) return;
  const resolve = createStageModelResolver(host);
  const rooms = new Set<string>();
  const tables = new Set<string>();
  const backdrops = new Set<string>();
  const local = new Set<string>();
  let clearSet = !live?.primitives?.length;
  const props = models.filter(model => {
    if (model.visible === false || host.effectivelyVisibleLayerIds?.has(model.id) === false) {
      clearSet = false;
      return false;
    }
    const { kind, contentHash, registeredProp } = resolve(model);
    const entry = contentHash && stagePackFile(contentHash.slice("sha256:".length));
    if (!entry || kind === "character" || model.handGrip || model.linkedSourceId || model.parentId
      || host.readyCloneIds?.has(model.id) === false || host.failedCloneIds?.has(model.id)) clearSet = false;
    if (entry && isStageSetLocation(entry)) rooms.add(model.id);
    if (kind === "character") return false;
    // 분류가 비어 있는 내장 책상도 원본을 확인한 독립 소품이면 한 사람의 기준점으로 쓴다.
    if (heights.length === 1 && contentHash && stageTabletop(contentHash)) {
      if (kind === "prop" && !model.handGrip && !model.parentId && !model.linkedSourceId) tables.add(model.id);
      return true;
    }
    // 다시 연 배경은 분류가 준비되기 전에도 첨부 검증값으로 식별한다. 같은 이름의 개인 파일에는 적용하지 않는다.
    if (!entry && model.modelId && !model.handGrip && !model.parentId && !isStageSupportModel(host, model)) {
      if (stageBackdropForHash(contentHash)) {
        if (kind === "prop" && !model.linkedSourceId) backdrops.add(model.id);
      } else if (!registeredProp && contentHash !== null && host.genericModelClassifications?.get(model.modelId) === "prop") {
        local.add(model.id);
      }
    }
    return true;
  });
  const anchors = rooms.size ? rooms : tables.size ? tables : backdrops.size ? backdrops : local;
  if (!anchors.size) return;

  const { view, viewportAspect, measured } = readStageCastFrame(host);
  const right = (view && stageScreenRight(view)) ?? { x: 1, z: 0 };
  const toward = stageTowardCamera(right);
  const eye = view ? view.position[0] * toward.x + view.position[2] * toward.z : Infinity;
  const selected = host.selectedIdsRef?.current ?? host.selectedIds;
  const { radius, toe } = BUNDLE_CAST_CLEARANCE;
  let deskAtOrigin = false;
  const objects = [];
  for (const { id } of [...props, ...(live?.primitives ?? [])]) {
    if (host.effectivelyVisibleLayerIds?.has(id) === false) continue;
    const root = host.primitiveObjectsRef?.current.get(id);
    // 불러오지 못한 책상이나 배경의 임시 메시 또는 원점에 배우를 보내지 않는다.
    if (anchors.has(id) && (tables.has(id) || backdrops.has(id))
      && (host.failedCloneIds?.has(id) || host.readyCloneIds?.has(id) === false)) return [];
    if (host.failedCloneIds?.has(id)) continue;
    const screen = backdrops.has(id) ? stageBackdropBounds(root, right) : undefined;
    const bounds = screen ?? readStudioBg3dObjectWorldBounds(root, { visibleOnly: true });
    if (!bounds) {
      clearSet = false;
      if (anchors.has(id)) return [];
      continue;
    }
    const { min, max } = bounds;
    const u = (max[0] + min[0]) / 2, v = (max[2] + min[2]) / 2;
    const w = (max[0] - min[0]) / 2, d = (max[2] - min[2]) / 2;
    const x = screen ? u * right.x + v * toward.x : u;
    const z = screen ? u * right.z + v * toward.z : v;
    const across = screen ? u : x * right.x + z * right.z;
    const center = screen ? v : x * toward.x + z * toward.z;
    const depth = screen ? d : Math.abs(toward.x) * w + Math.abs(toward.z) * d;
    // 카메라 뒤, 바닥 아래, 인물보다 높은 천장 장식은 동선을 막지 않는다.
    if (max[1] <= 0 || min[1] > Math.max(...heights)) continue;
    if (center - depth >= eye) {
      if (tables.has(id) && Math.abs(x) < w + radius && Math.abs(z) < d + radius) deskAtOrigin = true;
      continue;
    }
    const front = center + depth;
    const half = screen ? w : Math.abs(right.x) * w + Math.abs(right.z) * d;
    const distance = selected?.has(id) ? -1 : Math.hypot(x - (view?.target[0] ?? 0), z - (view?.target[2] ?? 0));
    objects.push({ id, across, center, back: center - depth, front, half, distance, x, y: (min[1] + max[1]) / 2, z });
  }
  const room = objects.filter(item => anchors.has(item.id)).sort((a, b) => a.distance - b.distance)[0];
  if (!room) {
    if (rooms.size) return [];
    if (!deskAtOrigin || !view) return;
    // 화면 뒤의 책상을 따라가지 않는다. 원점이 막혔으면 현재 시선 앞의 빈 바닥에 선다.
    const [x, , z] = view.target;
    const across = x * right.x + z * right.z;
    const depth = x * toward.x + z * toward.z;
    const position: Point = [x, 0, z];
    if (depth >= eye - radius || occupied.some(other => !enoughSpace(position, other))
      || objects.some(item => Math.abs(across - item.across) < item.half + radius
        && depth > item.back - radius && depth < item.front + radius)) return [];
    return [{ position, rotationYRadians: facing(position, view.position) }];
  }
  const frame = resolveStudioBg3dCaptureFrame({
    viewportWidth: 1000 * viewportAspect, viewportHeight: 1000, aspectRatio: live?.document?.output?.exportAspectRatio,
  });
  const camera = new PerspectiveCamera(50, viewportAspect);
  const canProject = view && applyStudioBg3dViewToThreeCamera(camera, null, view);
  const corner = new Vector3();
  // 탁자 위의 작은 소품이 인물 뒤로 가려지지 않게 화면에 보이는 너비를 한 번만 계산한다.
  const propsInFrame: { left: number; right: number }[] = [];
  if (measured && canProject && frame && heights.length === 1) {
    for (const item of objects) {
      if (rooms.has(item.id) || item.half > 0.55 || item.half < 0.01 || item.y >= heights[0]) continue;
      const { x, y, z, half } = item;
      corner.set(x, y, z).project(camera);
      if (Math.abs(corner.z) >= 1 || Math.abs(corner.y) * frame.scaleY > 1 || Math.abs(corner.x) * frame.scaleX > 1) continue;
      const left = corner.set(x - right.x * half, y, z - right.z * half).project(camera).x;
      const end = corner.set(x + right.x * half, y, z + right.z * half).project(camera).x;
      if (end > left) propsInFrame.push({ left, right: end });
    }
  }
  const obscured = ([x, , z]: Point) => {
    if (!propsInFrame.length) return 0;
    const y = heights[0] * 0.5;
    const left = corner.set(x - right.x * radius, y, z - right.z * radius).project(camera).x;
    const end = corner.set(x + right.x * radius, y, z + right.z * radius).project(camera).x;
    let overlap = 0;
    for (const item of propsInFrame) {
      const cover = Math.max(0, Math.min(end, item.right) - Math.max(left, item.left));
      overlap += cover / (item.right - item.left);
    }
    return Math.min(1.15, overlap);
  };
  const extent = ([x, , z]: Point, height: number) => {
    if (!canProject || !frame) return 0;
    // 중심만 확인하면 신발이나 관자놀이가 잘린다. 화면을 따라 좌우·앞뒤 끝을 한 번씩 투영한다.
    const reach = height === 0 ? toe : 0.22;
    let edge = 0;
    for (const side of [-0.24, 0.24]) for (const depth of [-reach, reach]) {
      corner.set(x + right.x * side + toward.x * depth, height, z + right.z * side + toward.z * depth).project(camera);
      edge = Math.max(edge, Math.abs(corner.x) * frame.scaleX, Math.abs(corner.y) * frame.scaleY);
    }
    return edge;
  };
  let best: { score: number; points: Point[]; cropped: boolean } | undefined;
  // 낮은 책상을 가까이 찍은 컷에서는 정면에 서면 신발이 잘릴 수 있어 책상 양옆도 본다.
  const span = room.half + radius;
  const table = tables.has(room.id);
  const preferSide = table || (local.has(room.id) && room.half < 0.65);
  // 좁은 세로 구도에서도 두 사람을 담을 수 있도록 화면 중앙과 짧은 대화 거리도 확인한다.
  const slots = heights.length === 2 ? [[-0.56, 0.56], [-0.88, 0.88], [-1.22, 1.22], [-0.39, 0.39]] : [[0]];
  const center = view ? view.target[0] * right.x + view.target[2] * right.z - room.across : 0;
  const offsets = heights.length === 2 && Math.abs(center) < MARK_STEP && Math.abs(center) > 0.001
    ? [...floorOffsets, center] : floorOffsets;
  for (const pair of slots) for (const offset of offsets) {
    const columns = pair.map(slot => room.across + offset + slot);
    const beside = columns.every(x => Math.abs(x - room.across) >= span - 1e-6);
    // 독립 책상 옆에서는 상판 위 물건을 가리지 않게 책상 중심과 같은 깊이에 선다.
    let front = table && beside ? room.center - radius : room.front - (beside ? 0.5 : 0);
    const overlaps = (item: typeof room) => columns.some(x => Math.abs(x - item.across) < item.half + radius - 1e-6);
    for (const item of objects) if (overlaps(item)) front = Math.max(front, item.front);
    const depths = [front + radius];
    if (table && !beside && canProject && frame) {
      // 좁은 구도에서 앞·옆 자리가 잘리면 다른 물건이 없는 책상 뒤도 살핀다.
      const back = room.back - radius;
      if (!objects.some(item => item.front > back - radius && item.back < room.back && overlaps(item))) depths.push(back);
    }
    for (const depth of depths) {
      if (depth >= eye - radius) continue;
      const points = columns.map((x): Point => [x * right.x + depth * toward.x, 0, x * right.z + depth * toward.z]);
      if (!points.every(p => occupied.every(other => enoughSpace(p, other)))) continue;
      const crop = Math.max(0, ...points.flatMap((p, j) => [extent(p, 0) - 0.96, extent(p, heights[j]) - 0.92]));
      // 화면에서 머리·발이 잘리는 후보를 뒤로 미룬 뒤 정면에 가깝고 대화 거리가 짧은 자리부터 고른다.
      const lateral = Math.abs(offset) === MIN_CAST_DISTANCE ? MARK_STEP * 2 : Math.abs(offset);
      const distanceCost = pair[0] === -0.39 ? 0.85 : Math.abs(pair[0]) * 0.65;
      // 책상 앞뒤의 기본 점수는 같게 두고 잘림과 가림이 줄어들 때만 뒷자리를 고른다.
      const score = front + radius + lateral + 24 * crop + (beside === preferSide ? 0 : 0.8) + distanceCost + obscured(points[0]);
      const cropped = crop > 0;
      if (!best || (best.cropped && !cropped) || (best.cropped === cropped && score < best.score)) {
        best = { score, points, cropped };
      }
    }
  }
  if (!best) return [];
  const [left, rightPoint] = best.points;
  if (rightPoint) return facingPair(left, rightPoint);
  if (arrival && !occupied.length && clearSet && rooms.size === 1 && !best.cropped && measured && canProject && frame) {
    const acting = planStageSoloActing({ entry: arrival, position: left, right, toward, camera, frame, objects, propsInFrame });
    if (acting) return [acting];
  }
  return [{ position: left, rotationYRadians: view ? facing(left, view.position) : 0 }];
}

function reservePositions(marks: StageActorMarks, wide: boolean) {
  return [...(marks.extra ?? []), ...(wide ? marks.wideOnly ?? [] : [])];
}

/** 실제 장소가 있으면 저장된 구도나 카메라는 건드리지 않고 배우의 발 위치·방향만 정한다. */
export function placeStageCast(
  host: StudioStageSpawnerHostLike,
  occupied: readonly Point[],
  duo: boolean,
): Placement[] | undefined {
  const rooms = stageLocationRooms(host);
  if (!rooms.length) return;
  const { view, wide } = readStageCastFrame(host);
  const room = chooseLocation(host, rooms, view);
  const marks = getStageLocationMarks(room.asset.fileName);
  if (!marks) return;
  const { camera, detailCamera } = room.asset;
  const broadDistance = view ? viewDistance(room, view, camera) : 0;
  const nearDistance = view && detailCamera ? viewDistance(room, view, detailCamera) : Infinity;
  const close = nearDistance < broadDistance;
  const detail = close && (!duo || marks.detail?.duo) ? marks.detail : undefined;
  const shot = detail ?? marks.wide;
  // 일부 세부 컷은 사물·풍경만 담는다. 넓은 컷의 자리로 옮긴 경우에만 구도를 다시 안내한다.
  const suggestWide = !detail && (close || broadDistance > 1.5);
  const eye = view && !suggestWide ? view.position : inScene(room, camera.position).toArray();
  const ready = (placements: Placement[]) => suggestWide
    ? placements.map(mark => ({ ...mark, revealRoomId: room.id })) : placements;
  const free = (point: Point) => occupied.every(other => enoughSpace(point, other));
  const settle = (point: Point): Point | undefined => {
    if (!free(point) || !point.every(value => Number.isFinite(value) && Math.abs(value) < 10_000)) return;
    const y = stageFloorAt(room, point[0], point[2]);
    if (y === null || Math.abs(y - point[1]) > 0.12) return;
    return [point[0], y, point[2]];
  };
  const source = (point: Point) => inScene(room, point).toArray();
  const positions = duo
    ? [...(shot.duo ?? []), ...reservePositions(shot, wide), shot.solo]
    : [shot.solo, ...reservePositions(shot, wide), ...(shot.duo ?? [])];
  const available: Point[] = [];
  const consider = (point: Point) => {
    const settled = settle(point);
    if (!settled) return;
    if (!duo) return [{ position: settled, rotationYRadians: facing(settled, eye) }];
    const other = available.find(p => enoughSpace(p, settled)
      && Math.hypot(p[0] - settled[0], p[2] - settled[2]) < 2.2);
    if (other) return facingPair(other, settled);
    available.push(settled);
  };
  for (const mark of positions) {
    const result = consider(source(mark));
    if (result) return ready(result);
  }
  // 좁은 장소의 지정석이 찼을 때도 원점으로 보내지 않는다. 같은 발판의 좌우만 제한적으로 검사한다.
  const center = source(shot.solo);
  const yaw = facing(center, eye);
  for (const offset of [0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
    const result = consider([center[0] + Math.cos(yaw) * offset, center[1], center[2] - Math.sin(yaw) * offset]);
    if (result) return ready(result);
  }
  return [];
}
