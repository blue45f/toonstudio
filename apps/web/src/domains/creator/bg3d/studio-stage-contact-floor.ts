import { BufferAttribute, BufferGeometry, InstancedMesh, Mesh, SkinnedMesh, type Matrix4, type Object3D } from "three";

import {
  STAGE_CONTACT_PLANE_Y, stageContactFootprint, stageModelSourceMatrix, type StageContactFloor,
} from "./studio-stage-model-contact";
import {
  isStageSupportModel, stageFloorBand, stageSupportRooms, stageSupportYAt, type SupportRoom,
} from "./studio-stage-support-surface";

type SupportHost = Parameters<typeof stageSupportRooms>[0];
type StageModel = NonNullable<SupportHost["customModels"]>[number];

export interface StageContactScene {
  readonly models: readonly StageModel[];
  readonly objects: NonNullable<SupportHost["primitiveObjectsRef"]>;
  readonly attachments?: SupportHost["attachmentByStorageModelIdRef"];
  readonly visibleIds?: ReadonlySet<string>;
  readonly stagePlane: boolean;
}

const stride = 3 * 12;

function candidateBlocks(geometry: BufferGeometry, toRoom: Matrix4, low: number, high: number) {
  const { index, drawRange } = geometry;
  const position = geometry.getAttribute("position");
  const count = index?.count ?? position.count;
  const e = toRoom.elements;
  const blocks: number[] = [];
  const end = Math.min(count, drawRange.start + drawRange.count);
  // 한 묶음 안에서 한 개라도 닿을 수 있으면 모두 남긴다. 실제 교차는 Three가 판정한다.
  for (let start = drawRange.start; start + 2 < end; start += stride) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const stop = Math.min(start + stride, end);
    for (let i = start; i < stop; i++) {
      const v = index ? index.getX(i) : i;
      const a = position.getX(v), b = position.getY(v), c = position.getZ(v);
      const x = e[0] * a + e[4] * b + e[8] * c + e[12];
      const y = e[1] * a + e[5] * b + e[9] * c + e[13];
      const z = e[2] * a + e[6] * b + e[10] * c + e[14];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    if (y1 < low || y0 > high) continue;
    blocks.push(x0 - 1e-6, x1 + 1e-6, z0 - 1e-6, z1 + 1e-6, start, stop);
  }
  return blocks;
}

/** 방 좌표의 삼각형 범위를 보관해 이동·회전 시 다시 만들지 않는다.
 * 실제 표면 높이·노멀·재질 판정은 일반 접지와 공유한다. */
function floorPart(mesh: Mesh, inverse: Matrix4, low: number, high: number, select: Probe[]) {
  const { index, boundingBox } = mesh.geometry;
  const position = mesh.geometry.getAttribute("position");
  const count = index?.count ?? position?.count ?? 0;
  if (!position || count < 300 || mesh instanceof InstancedMesh || mesh instanceof SkinnedMesh
    || Array.isArray(mesh.material) || mesh.geometry.morphAttributes.position?.length) return mesh;
  const toRoom = inverse.clone().multiply(mesh.matrixWorld);
  const bounds = boundingBox?.clone().applyMatrix4(toRoom);
  if (bounds && (bounds.max.y < low || bounds.min.y > high)) return null;
  const blocks = candidateBlocks(mesh.geometry, toRoom, low, high);
  if (!blocks.length) return null;
  // 조회용 인덱스만 갱신한다. 원본 메시의 렌더 범위·버퍼·재질은 건드리지 않는다.
  const geometry = new BufferGeometry().setAttribute("position", position);
  const indices = new Uint32Array(blocks.length / 6 * stride);
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.boundingSphere = mesh.geometry.boundingSphere;
  const part = new Mesh(geometry, mesh.material);
  part.matrixWorld = mesh.matrixWorld;
  select.push((u, v) => {
    let n = 0;
    for (let i = 0; i < blocks.length; i += 6) {
      if (u < blocks[i] || u > blocks[i + 1] || v < blocks[i + 2] || v > blocks[i + 3]) continue;
      for (let j = blocks[i + 4]; j < blocks[i + 5]; j++) indices[n++] = index ? index.getX(j) : j;
    }
    geometry.setDrawRange(0, n);
  });
  return part;
}

type Probe = (x: number, z: number) => void;

interface FloorIndex {
  readonly inverse: Matrix4;
  readonly original: Mesh[];
  readonly probes: Mesh[];
  readonly bottom: number;
  readonly top: number;
  readonly select: Probe[];
}

function indexFloor(room: SupportRoom, previous?: RoomEntry): FloorIndex | undefined {
  const e = room.sourceToWorld.elements;
  const band = stageFloorBand(room);
  if (!band || !(e[5] > 0) || e[1] || e[9] || e[4] || e[6]) return;
  const inverse = room.sourceToWorld.clone().invert();
  const bottom = (band.top - band.distance - e[13]) / e[5];
  const top = (band.top - e[13]) / e[5];
  const cached = previous?.grid;
  if (cached && cached.bottom <= bottom && top <= cached.top
    && cached.original.length === room.parts.length && cached.original.every((mesh, i) => mesh === room.parts[i])) {
    cached.inverse.copy(inverse);
    room.parts = cached.probes;
    return cached;
  }
  const original = room.parts;
  const select: Probe[] = [];
  const low = bottom - 0.01, high = top + 0.01;
  const probes = original.map(mesh => floorPart(mesh, inverse, low, high, select))
    .filter((part): part is Mesh => part !== null);
  room.parts = probes;
  return { inverse, original, probes, bottom: low, top: high, select };
}

interface RoomEntry {
  readonly revision: symbol;
  readonly footprint: ReturnType<typeof stageContactFootprint>;
  readonly grid: FloorIndex | undefined;
  readonly room: SupportRoom;
  readonly world: Matrix4;
  readonly modelId: string | undefined;
  readonly hash: string | undefined;
}

/** 같은 방과 같은 발 위치는 다시 검사하지 않는다. 배경의 드래그·교체는 렌더 직전의 실제 행렬로 판정한다. */
export function createStageContactFloor() {
  const cache = new WeakMap<Object3D, RoomEntry>();
  const rooms: SupportRoom[] = [];
  const grids: FloorIndex[] = [];
  const revisions: symbol[] = [];
  const samples: { x: number; y: number; z: number; height: number | null }[] = [];
  const point: [number, number, number] = [0, 0, 0];
  let cursor = 0;
  let pending: StageContactScene | undefined;
  let plane: number | null = null;

  function roomFor(model: StageModel, root: Object3D, scene: StageContactScene) {
    const footprint = stageContactFootprint(root);
    let attached = false;
    for (let node: Object3D | null = footprint?.root ?? root; node; node = node.parent) {
      if (!node.visible) return null;
      if (node === root) attached = true;
    }
    if (!attached) return null;
    const source = stageModelSourceMatrix(root);
    const entry = cache.get(root);
    const hash = model.modelId ? scene.attachments?.current.get(model.modelId)?.hash : undefined;
    const same = entry && entry.room.id === model.id && entry.modelId === model.modelId && entry.hash === hash
      && entry.room.sourceToWorld === source && entry.footprint === footprint;
    if (same && entry.world.equals(source)) return entry;
    const [room] = stageSupportRooms({
      customModels: [model], primitiveObjectsRef: scene.objects, attachmentByStorageModelIdRef: scene.attachments,
    });
    if (!room?.parts.length) return null;
    const grid = indexFloor(room, same ? entry : undefined);
    const result = { room, grid, revision: Symbol(), footprint, world: source.clone(), modelId: model.modelId, hash };
    cache.set(root, result);
    return result;
  }

  function begin(scene: StageContactScene) {
    cursor = 0;
    rooms.length = 0;
    grids.length = 0;
    plane = scene.stagePlane ? STAGE_CONTACT_PLANE_Y : null;
    pending = scene;
  }

  // 배경만 있는 장면은 첫 인물·소품이 실제로 닿을 때까지 메시를 읽지 않는다.
  function prepare(scene: StageContactScene) {
    pending = undefined;
    const host = { attachmentByStorageModelIdRef: scene.attachments };
    for (const model of scene.models) {
      if (model.visible === false || scene.visibleIds?.has(model.id) === false || !isStageSupportModel(host, model)) continue;
      const root = scene.objects.current.get(model.id);
      if (!root) continue;
      const entry = roomFor(model, root, scene);
      if (!entry) continue;
      const { room, grid, revision } = entry;
      if (grid) grids.push(grid);
      if (revisions[rooms.length] !== revision) samples.length = 0;
      revisions[rooms.length] = revision;
      rooms.push(room);
    }
    if (rooms.length !== revisions.length) samples.length = 0;
    revisions.length = rooms.length;
  }

  const read: StageContactFloor = (x, y, z) => {
    if (pending) prepare(pending);
    if (!rooms.length) return plane;
    const index = cursor++;
    const sample = samples[index];
    if (sample && sample.x === x && sample.y === y && sample.z === z) return sample.height ?? plane;
    point[0] = x;
    point[1] = y;
    point[2] = z;
    for (const grid of grids) {
      const e = grid.inverse.elements;
      const u = e[0] * x + e[8] * z + e[12];
      const v = e[2] * x + e[10] * z + e[14];
      for (const select of grid.select) select(u, v);
    }
    const height = stageSupportYAt(rooms, point);
    samples[index] = { x, y, z, height };
    return height ?? plane;
  };
  return { begin, read };
}
