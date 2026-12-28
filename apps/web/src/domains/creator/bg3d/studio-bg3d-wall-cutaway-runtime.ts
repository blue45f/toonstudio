/**
 * BG3D 8노드 컷어웨이 계층(`BG_Wall_North/South/East/West/Ceiling`)을 Three.js 런타임에
 * 연결하는 실시간 Shadow-Preserving Wall Cutaway 엔진.
 *
 * 카메라 전방을 가리는 벽·천장을 화면에서만 숨기되(`colorWrite=false`, `depthWrite=false`
 * 또는 그림자 전용 레이어 분리), 외부 태양광·창살 그림자 캐스팅(`castShadow=true`)은
 * 유지해 실내 채광 분위기를 보존한다.
 *
 * 순수 구조 타입을 사용해 WebGL 컨텍스트 없는 Node/Vitest 환경에서도 결정적으로 검증한다.
 */

import {
  evaluateStudioBg3dRoomAutoCutaway,
  STUDIO_BG3D_ROOM_WALL_IDS,
} from "./studio-bg3d-room-builder";
import {
  computeShadowPreservingRoomCutawayPlan,
  type RoomWallId,
  type ShadowPreservingRoomCutawayPlan,
} from "./studio-bg3d-mesh-webtoon-staging-bridge";
import type { Object3D } from "three";

export type Bg3dVec3 = readonly [number, number, number];

export type Bg3dCutawayWallRole = RoomWallId;

export type Bg3dCutawayRenderMode = "shadow-preserving-material" | "shadow-only-layer" | "visibility-only";

export const BG3D_CUTAWAY_NODE_NAMES = Object.freeze({
  floor: "BG_Floor",
  north: "BG_Wall_North",
  south: "BG_Wall_South",
  west: "BG_Wall_West",
  east: "BG_Wall_East",
  ceiling: "BG_Ceiling",
  ceilingFixtures: "BG_Ceiling_Fixtures",
  furnitureHero: "BG_Furniture_Hero",
  propsClutter: "BG_Props_Clutter",
  mobileCutawayFront: "BG_Cutaway_Front",
} as const);

export const BG3D_CUTAWAY_CONTROLLABLE_ROLES: readonly Bg3dCutawayWallRole[] = Object.freeze([
  "north",
  "south",
  "west",
  "east",
  "ceiling",
]);

export const BG3D_CUTAWAY_ROLE_LABELS_KO: Readonly<Record<Bg3dCutawayWallRole, string>> = Object.freeze({
  north: "북벽",
  south: "남벽",
  west: "서벽",
  east: "동벽",
  ceiling: "천장",
  floor: "바닥",
});

/** Three.js Material의 최소 런타임 표면(실제 THREE.Material과 구조 호환). */
export interface Bg3dCutawayMaterialLike {
  colorWrite: boolean;
  depthWrite: boolean;
  needsUpdate?: boolean;
  clone?: () => Bg3dCutawayMaterialLike;
  dispose?: () => void;
}

/** Three.js Layers의 최소 런타임 표면(실제 THREE.Layers와 구조 호환). */
export interface Bg3dCutawayLayersLike {
  mask: number;
  set?: (channel: number) => void;
}

/** Three.js Object3D / Mesh의 최소 런타임 표면(실제 THREE.Object3D와 구조 호환). */
export interface Bg3dCutawayObjectLike {
  readonly name: string;
  visible: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  readonly isMesh?: boolean;
  raycast?: Object3D["raycast"];
  material?: Bg3dCutawayMaterialLike | Bg3dCutawayMaterialLike[] | null;
  readonly layers?: Bg3dCutawayLayersLike;
  readonly position?: { readonly x: number; readonly y: number; readonly z: number };
  readonly userData?: Record<string, unknown>;
  readonly children?: readonly Bg3dCutawayObjectLike[];
}

export interface Bg3dCutawayCameraInput {
  readonly position: Bg3dVec3;
  readonly target: Bg3dVec3;
}

export interface Bg3dCutawayRoomBounds {
  readonly center: Bg3dVec3;
  readonly size: Bg3dVec3;
}

export interface Bg3dWallCutawayConfig {
  /** 자동 컷어웨이 활성화 여부. 기본값 true. */
  readonly enabled: boolean;
  /** 가려진 벽을 카메라에서만 숨기고 외부 태양광 그림자 캐스터를 유지할지 여부. 기본값 true. */
  readonly preserveExteriorShadows: boolean;
  /** 부감 카메라에서 천장·천장등을 함께 숨길지 여부. 기본값 true. */
  readonly autoHideCeiling: boolean;
  /** 숨김 렌더링 구현 방식. 기본값 "shadow-preserving-material". */
  readonly renderMode?: Bg3dCutawayRenderMode;
  /** `shadow-only-layer` 모드에서 사용할 그림자 전용 Three.js 레이어 채널(1~31). 기본값 2. */
  readonly shadowOnlyLayer?: number;
  /** 카메라 전방을 가리는 이름 없는 외부 SKP/GLB 외벽·천장을 경계면 휴리스틱으로 자동 감지해 숨길지 여부. */
  readonly autoDetectUnlabeledWalls?: boolean;
  /** 사용자가 항상 보이도록 고정한 벽 목록. */
  readonly lockedVisibleWalls?: readonly Bg3dCutawayWallRole[];
  /** 사용자가 강제로 숨긴 벽 목록. */
  readonly forcedHiddenWalls?: readonly Bg3dCutawayWallRole[];
}

export const DEFAULT_BG3D_WALL_CUTAWAY_CONFIG: Bg3dWallCutawayConfig = Object.freeze({
  enabled: true,
  preserveExteriorShadows: true,
  autoHideCeiling: true,
  renderMode: "shadow-preserving-material",
  shadowOnlyLayer: 2,
  lockedVisibleWalls: Object.freeze([]),
  forcedHiddenWalls: Object.freeze([]),
});

export interface Bg3dWallCutawayEvaluation {
  readonly enabled: boolean;
  readonly hiddenWalls: readonly Bg3dCutawayWallRole[];
  readonly shadowPreservedWalls: readonly Bg3dCutawayWallRole[];
  readonly visibleWalls: readonly Bg3dCutawayWallRole[];
  readonly plan: ShadowPreservingRoomCutawayPlan;
  readonly summaryKo: string;
}

export interface Bg3dCutawayIndexedTarget {
  readonly role: Bg3dCutawayWallRole;
  readonly object: Bg3dCutawayObjectLike;
}

export interface Bg3dWallCutawayApplyResult {
  readonly evaluation: Bg3dWallCutawayEvaluation;
  readonly updatedMeshCount: number;
  readonly hiddenMeshCount: number;
  readonly shadowCasterPreservedMeshCount: number;
  readonly matchedRoles: readonly Bg3dCutawayWallRole[];
}

type CutawayMaterial = NonNullable<Bg3dCutawayObjectLike["material"]>;

interface ObjectOriginalState {
  readonly visible: boolean;
  readonly castShadow: boolean | undefined;
  readonly receiveShadow: boolean | undefined;
  readonly layersMask: number | undefined;
  readonly owners: Map<symbol, Bg3dWallCutawayConfig | null>;
  shadowLayerActive?: boolean;
  raycast?: { readonly original: Object3D["raycast"]; readonly own: boolean } | undefined;
  shadow?: { readonly source: CutawayMaterial; readonly hidden: CutawayMaterial } | undefined;
}

// 같은 벽을 미리보기와 출력이 함께 숨겨도 최초의 재질과 선택 동작을 한 번만 보관한다.
const wallStates = new WeakMap<Bg3dCutawayObjectLike, ObjectOriginalState>();
// 자식에 별도로 지정한 가구나 소품은 계속 검사하도록 false를 반환하지 않는다.
const ignoreHiddenWall = () => undefined;

const VALID_WALL_ROLES: ReadonlySet<string> = new Set<Bg3dCutawayWallRole>([
  "north",
  "south",
  "west",
  "east",
  "ceiling",
  "floor",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFinitePoint(value: unknown): value is Bg3dVec3 {
  return Array.isArray(value) && value.length === 3 &&
    Number.isFinite(value[0]) && Number.isFinite(value[1]) && Number.isFinite(value[2]);
}

interface CutawayBox {
  readonly min: Bg3dVec3;
  readonly max: Bg3dVec3;
}

function isCutawayBox(value: unknown): value is CutawayBox {
  return isRecord(value) && isFinitePoint(value.min) && isFinitePoint(value.max);
}

type CutawayTag = Bg3dCutawayWallRole | "none";
function readRoleFromUserData(userData: Record<string, unknown> | undefined): CutawayTag | null {
  if (!userData) return null;
  const direct = userData.toonstudio_wall_id ?? userData.wallId;
  if (typeof direct === "string" && direct.toLowerCase() === "none") return "none";
  if (typeof direct === "string" && VALID_WALL_ROLES.has(direct.toLowerCase())) {
    return direct.toLowerCase() as Bg3dCutawayWallRole;
  }
  const extras = isRecord(userData.extras) ? userData.extras : null;
  const extraWall = extras?.toonstudio_wall_id ?? extras?.wallId;
  if (typeof extraWall === "string" && extraWall.toLowerCase() === "none") return "none";
  if (typeof extraWall === "string" && VALID_WALL_ROLES.has(extraWall.toLowerCase())) {
    return extraWall.toLowerCase() as Bg3dCutawayWallRole;
  }
  return null;
}

/**
 * 노드 이름·메타데이터(`toonstudio_wall_id`)에서 컷어웨이 벽/천장 역할을 판별한다.
 * Canonical 8노드 계약(`BG_Wall_North/South/East/West`, `BG_Ceiling`, `BG_Floor`)과
 * 한국어 룸 빌더 명명(`앞벽`, `뒷벽`, `왼벽`, `오른벽`, `천장`)을 모두 인식한다.
 */
export function classifyBg3dCutawayWallRole(
  object: Pick<Bg3dCutawayObjectLike, "name" | "userData">,
): Bg3dCutawayWallRole | null {
  const tag = readCutawayTag(object);
  return tag === "none" ? null : tag;
}

function readCutawayTag(object: Pick<Bg3dCutawayObjectLike, "name" | "userData">): CutawayTag | null {
  const fromMeta = readRoleFromUserData(object.userData);
  if (fromMeta) return fromMeta;

  const rawName = (object.name ?? "").trim();
  if (!rawName) return null;
  const lower = rawName.toLowerCase();

  if (/^bg_wall_north(?:$|[_\-.])/u.test(lower) || lower.includes("wall_north") || rawName.startsWith("뒷벽")) {
    return "north";
  }
  if (
    /^bg_wall_south(?:$|[_\-.])/u.test(lower)
    || lower.includes("wall_south")
    || /^bg_cutaway_front(?:$|[_\-.])/u.test(lower)
    || rawName.startsWith("앞벽")
  ) {
    return "south";
  }
  if (/^bg_wall_west(?:$|[_\-.])/u.test(lower) || lower.includes("wall_west") || rawName.startsWith("왼벽")) {
    return "west";
  }
  if (/^bg_wall_east(?:$|[_\-.])/u.test(lower) || lower.includes("wall_east") || rawName.startsWith("오른벽")) {
    return "east";
  }
  if (
    /^bg_ceiling(?:$|[_\-.])/u.test(lower)
    || lower.includes("ceiling_fixture")
    || rawName.startsWith("천장")
  ) {
    return "ceiling";
  }
  if (/^bg_floor(?:$|[_\-.])/u.test(lower) || rawName.startsWith("바닥")) {
    return "floor";
  }
  return null;
}

/**
 * `BG_Wall_*` 명명이 없는 외부 SketchUp/GLB 메시도 방 경계(`room`)의 외벽·천장 판넬인지
 * 위치·박스 경계로 판별해 자동 컷어웨이 대상으로 편입한다(ABLER/Snaptoon 무태그 임포트 대응).
 */
export function inferUnlabeledCutawayWallRole(
  object: Pick<Bg3dCutawayObjectLike, "name" | "position" | "userData">,
  room: Bg3dCutawayRoomBounds,
  measured?: CutawayBox,
): Bg3dCutawayWallRole | null {
  if (readRoleFromUserData(object.userData) === "none") return null;
  const halfW = Math.max(0.1, room.size[0] / 2);
  const height = Math.max(0.1, room.size[1]);
  const halfD = Math.max(0.1, room.size[2] / 2);
  const rawBounds = measured ?? object.userData?.boundingBox;
  if (rawBounds !== undefined && !isCutawayBox(rawBounds)) return null;
  const cx = rawBounds ? (rawBounds.min[0] + rawBounds.max[0]) / 2 : object.position?.x;
  const cy = rawBounds ? (rawBounds.min[1] + rawBounds.max[1]) / 2 : object.position?.y;
  const cz = rawBounds ? (rawBounds.min[2] + rawBounds.max[2]) / 2 : object.position?.z;
  if (typeof cx !== "number" || typeof cy !== "number" || typeof cz !== "number") return null;

  const dx = cx - room.center[0];
  const dy = cy - (room.center[1] - height / 2);
  const dz = cz - room.center[2];
  if (rawBounds) {
    const spanX = rawBounds.max[0] - rawBounds.min[0];
    const spanY = rawBounds.max[1] - rawBounds.min[1];
    const spanZ = rawBounds.max[2] - rawBounds.min[2];
    if (Math.min(spanX, spanY, spanZ) < 0) return null;
    // 원점은 합쳐진 메시의 한쪽 끝에 있을 수 있다. 판넬 검사에서 탈락한 물체를 위치만으로 다시 숨기지 않는다.
    if (spanY <= height * 0.15 && Math.abs(dy - height) <= height * 0.15 &&
        Math.abs(dx) <= halfW && Math.abs(dz) <= halfD &&
        spanX >= halfW && spanZ >= halfD) return "ceiling";
    if (dy < height * 0.25 || dy > height * 0.75 || spanY < height * 0.55) return null;
    if (spanZ <= halfD * 0.15 && Math.abs(Math.abs(dz) - halfD) <= halfD * 0.22 &&
        Math.abs(dx) <= halfW && spanX >= halfW) return dz < 0 ? "north" : "south";
    if (spanX <= halfW * 0.15 && Math.abs(Math.abs(dx) - halfW) <= halfW * 0.22 &&
        Math.abs(dz) <= halfD && spanZ >= halfD) return dx < 0 ? "west" : "east";
    return null;
  }
  if (dy >= height * 0.88) return "ceiling";
  if (Math.abs(dz) >= halfD * 0.88 && Math.abs(dz) / halfD >= Math.abs(dx) / halfW) return dz < 0 ? "north" : "south";
  if (Math.abs(dx) >= halfW * 0.88) return dx < 0 ? "west" : "east";
  return null;
}

/**
 * 씬 트리를 순회해 컷어웨이 대상 노드와 하위 메시를 역할별로 색인한다.
 * 부모 벽(`BG_Wall_North`)에 붙은 창틀·몰딩·벽장식 자식 메시도 부모 벽 역할을 상속한다.
 */
export function indexBg3dCutawayTargets(
  root: Bg3dCutawayObjectLike,
  options?: {
    readonly room?: Bg3dCutawayRoomBounds;
    readonly includeUnlabeledWalls?: boolean;
    readonly resolveUnlabeledMesh?: (node: Bg3dCutawayObjectLike) => Bg3dCutawayWallRole | null;
  },
): readonly Bg3dCutawayIndexedTarget[] {
  const indexed: Bg3dCutawayIndexedTarget[] = [];

  const visit = (node: Bg3dCutawayObjectLike, inheritedRole: CutawayTag | null) => {
    // 가구와 바닥의 자식은 높이가 천장과 비슷해도 숨기지 않는다. 명시된 벽은 우선한다.
    const role = readCutawayTag(node) ?? inheritedRole ?? (
      !isMeshObject(node) ? null : options?.resolveUnlabeledMesh
        ? options.resolveUnlabeledMesh(node)
        : options?.includeUnlabeledWalls && options.room ? inferUnlabeledCutawayWallRole(node, options.room) : null
    );
    if (role !== null && role !== "floor" && role !== "none") {
      indexed.push({ role, object: node });
    }
    const children = node.children;
    if (children && children.length > 0) {
      for (const child of children) {
        visit(child, role);
      }
    }
  };

  visit(root, null);
  return indexed;
}

/**
 * 카메라 위치·시선·방 경계와 사용자 수동 오버라이드를 합쳐
 * 어떤 벽·천장을 숨기고 외부 태양 그림자 캐스터로 유지할지 계산한다.
 */
export function evaluateCameraWallCutaway(input: {
  readonly camera: Bg3dCutawayCameraInput;
  readonly room: Bg3dCutawayRoomBounds;
  readonly config?: Partial<Bg3dWallCutawayConfig>;
}): Bg3dWallCutawayEvaluation {
  const cfg: Bg3dWallCutawayConfig = {
    ...DEFAULT_BG3D_WALL_CUTAWAY_CONFIG,
    ...input.config,
  };
  const { center, size } = input.room;
  const plan = computeShadowPreservingRoomCutawayPlan({
    cameraPosition: input.camera.position,
    roomCenter: center,
    roomSize: size,
    autoHideCeilingAboveEyeY: center[1] + size[1] * 0.35,
    preserveExteriorShadows: cfg.preserveExteriorShadows,
  });

  const localCamera: Bg3dVec3 = [
    input.camera.position[0] - center[0],
    input.camera.position[1],
    input.camera.position[2] - center[2],
  ];
  const localFocus: Bg3dVec3 = [
    input.camera.target[0] - center[0],
    input.camera.target[1],
    input.camera.target[2] - center[2],
  ];

  // 시선 선분이 낮은 난간 위로 지나는지 확인해 옥상 난간 등을 과잉 숨김하지 않는다.
  const sightlineWalls = evaluateStudioBg3dRoomAutoCutaway({
    cameraPosition: localCamera,
    focusPoint: localFocus,
    roomWidth: size[0],
    roomDepth: size[2],
    wallHeight: size[1],
  });

  const lockedVisible = new Set<Bg3dCutawayWallRole>(cfg.lockedVisibleWalls ?? []);
  const forcedHidden = new Set<Bg3dCutawayWallRole>(cfg.forcedHiddenWalls ?? []);

  const hiddenSet = new Set<Bg3dCutawayWallRole>();
  if (cfg.enabled) {
    for (const wallId of STUDIO_BG3D_ROOM_WALL_IDS) {
      const inPlan = plan.hiddenFromCameraWalls.includes(wallId);
      const inSight = sightlineWalls.has(wallId);
      // 카메라가 방 바깥에 있으면 시선 높이 검사를 우선하고, 실내 가장자리에서는 계획 판정을 따른다.
      const cameraOutsideX = Math.abs(localCamera[0]) > size[0] / 2;
      const cameraOutsideZ = Math.abs(localCamera[2]) > size[2] / 2;
      const axisOutside = (wallId === "north" || wallId === "south") ? cameraOutsideZ : cameraOutsideX;
      const shouldHide = axisOutside ? inSight : inPlan;
      if (shouldHide) {
        hiddenSet.add(wallId);
      }
    }
    if (cfg.autoHideCeiling && plan.hiddenFromCameraWalls.includes("ceiling")) {
      hiddenSet.add("ceiling");
    }
  }

  for (const forced of forcedHidden) {
    if (forced !== "floor") hiddenSet.add(forced);
  }
  for (const locked of lockedVisible) {
    hiddenSet.delete(locked);
  }

  const hiddenWalls = BG3D_CUTAWAY_CONTROLLABLE_ROLES.filter((role) => hiddenSet.has(role));
  const visibleWalls = BG3D_CUTAWAY_CONTROLLABLE_ROLES.filter((role) => !hiddenSet.has(role));
  const shadowPreservedWalls = cfg.preserveExteriorShadows ? [...hiddenWalls] : [];

  const summaryKo = hiddenWalls.length === 0
    ? "모든 벽·천장 표시 중"
    : `${hiddenWalls.map((role) => BG3D_CUTAWAY_ROLE_LABELS_KO[role]).join("·")} 자동 숨김${
      cfg.preserveExteriorShadows ? " · 외부 채광 그림자 유지" : ""
    }`;

  return {
    enabled: cfg.enabled,
    hiddenWalls,
    shadowPreservedWalls,
    visibleWalls,
    plan,
    summaryKo,
  };
}

function isMeshObject(node: Bg3dCutawayObjectLike): boolean {
  return node.isMesh === true || node.material !== undefined;
}

function captureOriginalState(node: Bg3dCutawayObjectLike): ObjectOriginalState {
  return {
    visible: node.visible,
    castShadow: node.castShadow,
    receiveShadow: node.receiveShadow,
    layersMask: node.layers?.mask,
    owners: new Map(),
  };
}

function createShadowMaterial(material: Bg3dCutawayMaterialLike): Bg3dCutawayMaterialLike {
  const clone = material.clone?.();
  if (!clone || clone === material) return { colorWrite: false, depthWrite: false };
  clone.colorWrite = false;
  clone.depthWrite = false;
  return clone;
}

function restoreVisibleMaterial(node: Bg3dCutawayObjectLike, state: ObjectOriginalState): void {
  // 사용자가 숨김 중 새로 지정한 재질이라면 교체하지 않는다.
  const pair = state.shadow;
  if (pair && node.material === pair.hidden) node.material = pair.source;
}

function releaseShadowMaterial(state: ObjectOriginalState): void {
  const pair = state.shadow;
  if (!pair) return;
  if (Array.isArray(pair.hidden)) {
    for (const material of pair.hidden) material.dispose?.();
  } else {
    pair.hidden.dispose?.();
  }
  state.shadow = undefined;
}

/** 여러 벽과 바닥이 아틀라스를 공유한다. 숨길 메시만 바꿔 다른 면의 색과 깊이를 유지한다. */
function applyShadowMaterial(node: Bg3dCutawayObjectLike, state: ObjectOriginalState): void {
  const source = node.material;
  if (!source || source === state.shadow?.hidden) return;
  if (!state.shadow || source !== state.shadow.source) {
    releaseShadowMaterial(state);
    state.shadow = { source, hidden: Array.isArray(source) ? source.map(createShadowMaterial) : createShadowMaterial(source) };
  }
  node.material = state.shadow.hidden;
}

function restoreObjectState(node: Bg3dCutawayObjectLike, original: ObjectOriginalState): void {
  if (original.raycast && node.raycast === ignoreHiddenWall) {
    if (original.raycast.own) node.raycast = original.raycast.original;
    else delete node.raycast;
  }
  original.raycast = undefined;
  restoreVisibleMaterial(node, original);
  node.visible = original.visible;
  if (original.castShadow !== undefined) node.castShadow = original.castShadow;
  if (original.receiveShadow !== undefined) node.receiveShadow = original.receiveShadow;
  if (node.layers && original.layersMask !== undefined) node.layers.mask = original.layersMask;
  original.shadowLayerActive = false;
}

function hideObjectWithShadowPolicy(
  node: Bg3dCutawayObjectLike,
  original: ObjectOriginalState,
  config: Bg3dWallCutawayConfig,
): { readonly shadowPreserved: boolean } {
  const renderMode = config.renderMode ?? "shadow-preserving-material";
  const preserveShadow = config.preserveExteriorShadows && renderMode !== "visibility-only";

  // Three.js는 visible·colorWrite를 보지 않고 교차점을 수집한다. 숨김 중 바뀐 사용자 함수도 보존한다.
  if (typeof node.raycast === "function" && node.raycast !== ignoreHiddenWall) {
    original.raycast = { original: node.raycast, own: Object.hasOwn(node, "raycast") };
    node.raycast = ignoreHiddenWall;
  }
  if (original.shadowLayerActive && node.layers && original.layersMask !== undefined
    && (!preserveShadow || renderMode !== "shadow-only-layer")) {
    node.layers.mask = original.layersMask;
    original.shadowLayerActive = false;
  }

  if (!isMeshObject(node)) {
    // 그룹 노드는 그림자 캐스터 자식 메시를 유지해야 하므로 preserveShadow일 때 visible=true를 지킨다.
    node.visible = preserveShadow ? original.visible : false;
    return { shadowPreserved: false };
  }

  if (!preserveShadow || renderMode === "shadow-only-layer") restoreVisibleMaterial(node, original);
  if (!preserveShadow) {
    node.visible = false;
    node.castShadow = false;
    return { shadowPreserved: false };
  }

  if (renderMode === "shadow-only-layer" && node.layers) {
    const layer = Math.max(1, Math.min(31, Math.trunc(config.shadowOnlyLayer ?? 2)));
    original.shadowLayerActive = true;
    node.visible = original.visible;
    node.castShadow = true;
    node.receiveShadow = false;
    if (typeof node.layers.set === "function") {
      node.layers.set(layer);
    } else {
      node.layers.mask = 1 << layer;
    }
    return { shadowPreserved: true };
  }

  // 기본 전략: 카메라 컬러·깊이 버퍼에는 그리지 않되 Three.js 그림자 맵 패스에는 그대로 제출한다.
  node.visible = original.visible;
  node.castShadow = true;
  node.receiveShadow = false;
  applyShadowMaterial(node, original);
  return { shadowPreserved: true };
}

export interface Bg3dWallCutawayRuntimeController {
  readonly targets: readonly Bg3dCutawayIndexedTarget[];
  readonly update: (
    camera: Bg3dCutawayCameraInput,
    room: Bg3dCutawayRoomBounds,
    config?: Partial<Bg3dWallCutawayConfig>,
  ) => Bg3dWallCutawayApplyResult;
  readonly restoreAll: () => void;
  readonly getLastEvaluation: () => Bg3dWallCutawayEvaluation | null;
}

/**
 * Three.js 씬 루트에 바인딩되는 Shadow-Preserving Cutaway 런타임 컨트롤러를 생성한다.
 * 원본 메시·재질 상태를 스냅샷으로 보존하므로 `restoreAll()` 호출 시 100% 원복된다.
 */
export function createBg3dWallCutawayRuntime(
  root: Bg3dCutawayObjectLike,
  namedTargets?: readonly Bg3dCutawayIndexedTarget[],
): Bg3dWallCutawayRuntimeController {
  const owner = Symbol();
  const originals = new Map<Bg3dCutawayObjectLike, ObjectOriginalState>();
  let cachedTargets = namedTargets ?? indexBg3dCutawayTargets(root);
  let lastEvaluation: Bg3dWallCutawayEvaluation | null = null;

  const release = (node: Bg3dCutawayObjectLike, original: ObjectOriginalState, detach: boolean) => {
    const wasHidden = original.owners.get(owner);
    if (detach) {
      originals.delete(node);
      original.owners.delete(owner);
    } else if (wasHidden) original.owners.set(owner, null);
    if (wasHidden) {
      for (const config of original.owners.values()) {
        if (!config) continue;
        hideObjectWithShadowPolicy(node, original, config);
        return;
      }
      restoreObjectState(node, original);
    }
    if (!original.owners.size) {
      wallStates.delete(node);
      releaseShadowMaterial(original);
    }
  };

  const restoreAll = () => {
    for (const [node, original] of originals) release(node, original, true);
  };

  const update = (
    camera: Bg3dCutawayCameraInput,
    room: Bg3dCutawayRoomBounds,
    config?: Partial<Bg3dWallCutawayConfig>,
  ): Bg3dWallCutawayApplyResult => {
    const resolvedConfig: Bg3dWallCutawayConfig = {
      ...DEFAULT_BG3D_WALL_CUTAWAY_CONFIG,
      ...config,
    };
    // 편집기는 장면이 바뀔 때 만든 색인을 넘긴다. 단독 호출은 교체된 벽을 다시 찾는다.
    const indexed = namedTargets ?? indexBg3dCutawayTargets(root);
    const shouldAutoDetect = resolvedConfig.autoDetectUnlabeledWalls ?? indexed.length === 0;
    const activeTargets = shouldAutoDetect
      ? indexBg3dCutawayTargets(root, { room, includeUnlabeledWalls: true })
      : indexed;
    cachedTargets = activeTargets;
    const evaluation = evaluateCameraWallCutaway({ camera, room, config: resolvedConfig });
    const hiddenRoles = new Set<Bg3dCutawayWallRole>(evaluation.hiddenWalls);

    let updatedMeshCount = 0;
    let hiddenMeshCount = 0;
    let shadowCasterPreservedMeshCount = 0;
    const matchedRoleSet = new Set<Bg3dCutawayWallRole>();
    const visitedNodes = new Set<Bg3dCutawayObjectLike>();

    for (const target of activeTargets) {
      matchedRoleSet.add(target.role);
      if (visitedNodes.has(target.object)) continue;
      visitedNodes.add(target.object);

      const previous = originals.get(target.object);
      const meshFlag = isMeshObject(target.object);
      if (meshFlag) updatedMeshCount += 1;

      if (hiddenRoles.has(target.role)) {
        const original = previous ?? wallStates.get(target.object) ?? captureOriginalState(target.object);
        if (!previous) {
          originals.set(target.object, original);
          wallStates.set(target.object, original);
        }
        original.owners.set(owner, resolvedConfig);
        const result = hideObjectWithShadowPolicy(target.object, original, resolvedConfig);
        if (meshFlag) {
          hiddenMeshCount += 1;
          if (result.shadowPreserved) shadowCasterPreservedMeshCount += 1;
        }
      } else if (previous) release(target.object, previous, false);
    }
    for (const [node, original] of originals) {
      if (!visitedNodes.has(node)) release(node, original, true);
    }

    lastEvaluation = evaluation;
    return {
      evaluation,
      updatedMeshCount,
      hiddenMeshCount,
      shadowCasterPreservedMeshCount,
      matchedRoles: BG3D_CUTAWAY_CONTROLLABLE_ROLES.filter((role) => matchedRoleSet.has(role)),
    };
  };

  return {
    get targets() {
      return cachedTargets;
    },
    update,
    restoreAll,
    getLastEvaluation: () => lastEvaluation,
  };
}

const immediateCutaways = new WeakMap<Bg3dCutawayObjectLike, Bg3dWallCutawayRuntimeController>();

/** 단발성 적용을 반복해도 이전 숨김이 별도 소유자로 남지 않는다. */
export function applyShadowPreservingWallCutaway(
  root: Bg3dCutawayObjectLike,
  camera: Bg3dCutawayCameraInput,
  room: Bg3dCutawayRoomBounds,
  config?: Partial<Bg3dWallCutawayConfig>,
): Bg3dWallCutawayApplyResult {
  const runtime = immediateCutaways.get(root) ?? createBg3dWallCutawayRuntime(root);
  const result = runtime.update(camera, room, config);
  if (result.evaluation.hiddenWalls.length) immediateCutaways.set(root, runtime);
  else {
    immediateCutaways.delete(root);
    runtime.restoreAll();
  }
  return result;
}
