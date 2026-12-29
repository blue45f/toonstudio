import { studioScenePropInitialYaw } from "../contracts/studio-floor-prop";
import type { Studio3DObjectInstance, Studio3DPropCatalogEntry } from "./multi-object-layout";
import { studioRoomObjectSize } from "./studio-room-object-size";

type Placement = Pick<Studio3DObjectInstance, "modelUrl" | "position" | "rotation" | "scale">;
type Axis = { x: number; z: number };
type Edge = Axis & { distance: number };

const LIMIT = 10; // 배치 목록의 좌표 슬라이더 범위
const GAP = 0.06;
const EPSILON = 1e-8;

/** 모델마다 다른 정면을 기준으로 목록과 평면도에 표시할 각도를 구한다. */
export function studioRoomObjectHeading(item: Placement) {
  const yaw = item.rotation[1] - (studioScenePropInitialYaw(item.modelUrl, 0) ?? 0);
  return Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 180 / Math.PI;
}

/** 배치 간격과 미리보기에서 같은 실측 크기와 회전축을 쓴다. */
export function studioRoomObjectFootprint(item: Placement) {
  // 실측하지 않은 파일도 바닥 중심 주위에 작은 소품 한 자리만큼은 비워 둔다.
  const [w, h, d] = studioRoomObjectSize(item.modelUrl) ?? [0.24, 0.24, 0.24];
  const [x, y, z] = item.position;
  const [sx, sy, sz] = item.scale;
  const c = Math.cos(item.rotation[1]), s = Math.sin(item.rotation[1]);
  const width = w * Math.abs(sx), height = h * Math.abs(sy), depth = d * Math.abs(sz);
  if (![x, y, z, c, s, width, height, depth].every(Number.isFinite) || Math.min(width, height, depth) <= 0) return null;
  return {
    x, z, width, depth, bottom: y, top: y + height,
    axes: [{ x: c, z: -s }, { x: s, z: c }],
    radius(axis: Axis) {
      return (Math.abs(c * axis.x - s * axis.z) * width + Math.abs(s * axis.x + c * axis.z) * depth) / 2;
    },
  };
}

/** 기존 물체는 고정하고, 새 물체만 원래 높이와 방향으로 놓을 수 있는 가장 가까운 바닥 중심을 찾는다. */
export function findStudioRoomObjectPosition(
  item: Placement, objects: readonly Studio3DObjectInstance[], support?: Studio3DObjectInstance,
): Studio3DObjectInstance["position"] | null {
  const target = studioRoomObjectFootprint(item);
  if (!target) return null;
  const [x, y, z] = item.position;
  const edges: Edge[] = [
    { x: 1, z: 0, distance: LIMIT }, { x: 1, z: 0, distance: -LIMIT },
    { x: 0, z: 1, distance: LIMIT }, { x: 0, z: 1, distance: -LIMIT },
  ];
  const regions: (Axis & { min: number; max: number })[][] = [];
  for (const object of objects) {
    if (!object.visible || object === support) continue;
    const other = studioRoomObjectFootprint(object);
    if (!other) return null;
    // 둥근 상판의 가장자리와 중앙은 수 mm 다르므로 그릇과 받침의 접촉은 허용한다.
    const contact = Math.min(0.005, (target.top - target.bottom) / 2, (other.top - other.bottom) / 2);
    if (target.bottom >= other.top - contact || other.bottom >= target.top - contact) continue;
    // 두 직사각형의 네 축 중 하나라도 분리되면 비어 있는 자리다.
    const axes = object.rotation[1] === item.rotation[1] ? target.axes : [...target.axes, ...other.axes];
    regions.push(axes.map(axis => {
      const center = other.x * axis.x + other.z * axis.z;
      const reach = target.radius(axis) + other.radius(axis) + GAP;
      const min = center - reach, max = center + reach;
      edges.push({ ...axis, distance: max }, { ...axis, distance: min });
      return { ...axis, min, max };
    }));
  }

  let best: Studio3DObjectInstance["position"] | null = null;
  let distanceSquared = Infinity;
  function consider(px: number, pz: number) {
    if (Math.abs(px) > LIMIT + EPSILON || Math.abs(pz) > LIMIT + EPSILON) return;
    const squared = (px - x) ** 2 + (pz - z) ** 2;
    if (squared >= distanceSquared - EPSILON) return;
    if (regions.some(region => region.every(axis => {
      const projection = px * axis.x + pz * axis.z;
      return projection > axis.min + EPSILON && projection < axis.max - EPSILON;
    }))) return;
    best = [Math.max(-LIMIT, Math.min(LIMIT, px)), y, Math.max(-LIMIT, Math.min(LIMIT, pz))];
    distanceSquared = squared;
  }
  consider(x, z);
  // 받침을 지정했다면 검사한 자리만 쓴다. 빈자리를 찾느라 상판 밖으로 밀지 않는다.
  if (best || support) return best;

  // 가장 가까운 빈자리는 경계에 내린 수선의 발 또는 두 경계의 교점이다.
  // 임의의 격자에 맞추지 않아 회전한 가구 사이와 슬라이더 끝의 좁은 자리도 쓸 수 있다.
  for (const [i, a] of edges.entries()) {
    const shift = a.distance - x * a.x - z * a.z;
    if (shift ** 2 >= distanceSquared) continue;
    consider(x + shift * a.x, z + shift * a.z);
    for (let j = 0; j < i; j++) {
      const b = edges[j];
      const det = a.x * b.z - b.x * a.z;
      if (Math.abs(det) <= EPSILON) continue;
      consider((a.distance * b.z - b.distance * a.z) / det, (a.x * b.distance - b.x * a.distance) / det);
    }
  }
  return best;
}

/** 받침을 지울 때 다른 물체는 그대로 두고, 함께 내려올 소품 전부의 빈자리를 먼저 확보한다. */
export function planStudioRoomTableRemoval(
  objects: readonly Studio3DObjectInstance[], tableId: string, onTable: (item: Studio3DObjectInstance) => boolean,
) {
  const occupied: Studio3DObjectInstance[] = [];
  const dropped: Studio3DObjectInstance[] = [];
  for (const item of objects) {
    if (item.id === tableId) continue;
    if (onTable(item)) dropped.push(item);
    else occupied.push(item);
  }
  for (const [index, item] of dropped.entries()) {
    const [x, , z] = item.position;
    const position = findStudioRoomObjectPosition({ ...item, position: [x, 0, z] }, occupied);
    if (!position) return null;
    const grounded = { ...item, position };
    dropped[index] = grounded;
    occupied.push(grounded);
  }
  return dropped;
}

// 둥근 상판은 가장자리로 갈수록 낮아진다. 찻상 세트에서 확인한 접점과 중앙부터 살핀다.
const tableMarks = [
  [0.22, 0.7489, -0.115], [-0.22, 0.7489, -0.115], [0, 0.75125, 0],
  [0.22, 0.74767, 0.14], [-0.22, 0.74715, 0.14],
] as const;
const teaMarks = [[0.15, 0.75, 0.2], ...tableMarks] as const;
const coffeeMarks = [[0, 0.49101, 0], [0.1, 0.49101, 0.4], [-0.1, 0.49101, -0.4], ...tableMarks] as const;
const coffeeTable = "/assets/studio/cc0-20260906/assets/polyhaven-coffee-table-round-01/coffee_table_round_01.glb";
const surfaces = new Map<string, { outline: number | readonly [number, number]; top?: number; cableHole?: boolean }>([
  ["/assets/3d/round_table.glb", { outline: 0.49 }],
  [coffeeTable, { outline: 0.62, top: 0.49101 }],
  ["/assets/3d/school_desk.glb", { outline: [0.528, 0.303], top: 0.76 }],
  ["/assets/3d/refined-v8/desk.glb", { outline: [0.588, 0.288], top: 0.748916, cableHole: true }],
]);

/** 목록에서 함께 움직일 소품의 받침 기준 좌표다. 장면에 전달할 모델에는 넣지 않는다. */
export interface StudioRoomTabletopLink {
  readonly tableId: string;
  readonly offset: Placement["position"];
  readonly yaw: number;
}

export function studioRoomTabletopPose(table: Placement, link: StudioRoomTabletopLink) {
  const [x, y, z] = link.offset;
  const yaw = table.rotation[1], c = Math.cos(yaw), s = Math.sin(yaw);
  const position = [
    table.position[0] + x * c + z * s, table.position[1] + y, table.position[2] + z * c - x * s,
  ] as const;
  if (!position.every(value => Number.isFinite(value) && Math.abs(value) <= LIMIT)) return null;
  return { position, rotation: [0, (yaw + link.yaw) % (2 * Math.PI), 0] as const };
}

export function findStudioRoomTabletop(
  item: Placement, objects: readonly Studio3DObjectInstance[], tableId?: string,
) {
  const shape = studioRoomObjectFootprint(item);
  if (!shape || !studioRoomObjectSize(item.modelUrl)) return null;
  // 소품 방향도 받침을 따라가므로 테이블 좌표계에서 회전한 폭과 깊이를 먼저 잰다.
  const rx = shape.radius({ x: 1, z: 0 }), rz = shape.radius({ x: 0, z: 1 });
  for (let i = objects.length - 1; i >= 0; i--) {
    const table = objects[i];
    if (tableId !== undefined && table.id !== tableId) continue;
    const surface = surfaces.get(table.modelUrl);
    if (!surface || !table.visible || table.rotation[0] || table.rotation[2] || !table.scale.every(value => value > 0)) continue;
    const { outline, top, cableHole } = surface;
    const [sx, sy, sz] = table.scale;
    const marks = table.modelUrl === coffeeTable ? coffeeMarks
      : top === undefined && item.modelUrl === "/assets/3d/tea_set.glb" ? teaMarks : tableMarks;
    for (const [x, y, z] of marks) {
      const edgeX = Math.abs(x) + rx / sx, edgeZ = Math.abs(z) + rz / sz;
      if (typeof outline === "number" ? Math.hypot(edgeX, edgeZ) > outline
        : edgeX > outline[0] || edgeZ > outline[1]) continue;
      // 표준 책상의 가장 높은 곳은 전선 홀 테두리다. 물건은 이 부분을 피해 판면에 놓는다.
      if (cableHole && x + rx / sx > 0.4 && z - rz / sz < -0.17) continue;
      const link: StudioRoomTabletopLink = {
        tableId: table.id, offset: [x * sx, sy * (top ?? y), z * sz], yaw: item.rotation[1],
      };
      const pose = studioRoomTabletopPose(table, link);
      if (pose && pose.position[1] >= 0 && findStudioRoomObjectPosition({ ...item, ...pose }, objects, table)) {
        return { pose, link };
      }
    }
  }
  return null;
}

export function planStudioRoomCatalogProp(
  entry: Studio3DPropCatalogEntry, objects: readonly Studio3DObjectInstance[],
  onTabletop?: (link: StudioRoomTabletopLink) => void,
): Omit<Studio3DObjectInstance, "id"> | null {
  const [x, y, z] = entry.defaultPosition;
  const offset = ((objects.length % 5) - 2) * 0.25;
  const item = {
    modelUrl: entry.modelUrl, name: entry.name, rotation: entry.defaultRotation, scale: entry.defaultScale, visible: true,
  };
  const tabletop = entry.category === "food" || entry.id === "prop_bonsai_tree";
  if (tabletop) {
    const fit = findStudioRoomTabletop({ ...item, position: entry.defaultPosition }, objects);
    if (fit) {
      onTabletop?.(fit.link);
      return { ...item, ...fit.pose };
    }
  }
  const position = findStudioRoomObjectPosition({
    ...item, position: [Math.round((x + offset) * 100) / 100, tabletop ? 0 : y, z],
  }, objects);
  return position && { ...item, position };
}
