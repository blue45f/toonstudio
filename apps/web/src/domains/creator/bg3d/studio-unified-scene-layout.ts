import { Box3, Vector3 } from "three";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import type { StudioBg3dSharedCharacterGroundingReceipt } from "./studio-bg3d-shared-character-grounding";
import { readStageVerticalExtent } from "./studio-stage-model-contact";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
import { stageDialogueSeating } from "./studio-stage-dialogue-seating";
import { stageSupportRooms, stageSupportYAt, type SupportRoom } from "./studio-stage-support-surface";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import type { UnifiedSceneGraphNode, UnifiedSceneGraphTree, Vec3 } from "./studio-unified-scene-graph-controller";

type Action = "ground-floor" | "side-by-side" | "face-each-other";
type Node = UnifiedSceneGraphNode;
type View = { readonly position?: Vec3; readonly target?: Vec3 };
type Placement = { readonly pos: Vec3; readonly yaw: number };

export interface SceneArrangementOptions {
  readonly spacingMeters?: number;
  readonly dialogueDistanceMeters?: number;
  readonly view?: View;
  readonly heightAt?: (node: Node, x: number, z: number, yaw: number) => number | null;
  readonly seating?: ReturnType<typeof stageDialogueSeating>;
  readonly rooms?: () => readonly SupportRoom[];
}

interface Foot {
  readonly point: Vec3;
  readonly receipt?: StudioBg3dSharedCharacterGroundingReceipt;
}

function readFoot(host: StudioUnifiedStageHostLike, node: Node): Foot | null {
  if (node.sourceType === "sharedCharacter") {
    const source = host.sharedCharacters?.find(actor => actor.elementId === node.id);
    if (!source) return null;
    const result = host.sharedCharacterGroundings?.[source.runtimeKey];
    if (!result?.ok) return null;
    const { identity, currentPlacementY, selectedAnchor, soleClearanceMeters } = result.receipt;
    if (identity.elementId !== node.id || identity.modelRuntimeKey !== source.modelRuntimeKey
      || identity.placementHash !== source.placementHash || currentPlacementY !== node.position[1]) return null;
    const [x, y, z] = selectedAnchor.point;
    return { point: [x, y - soleClearanceMeters, z], receipt: result.receipt };
  }
  const group = host.primitiveObjectsRef?.current.get(node.id);
  if (!group) return null;
  const extent = readStageVerticalExtent(group);
  if (extent) return { point: extent.base.toArray() };
  group.updateWorldMatrix(true, true);
  const determinant = group.matrixWorld.determinant();
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) return null;
  // 기울어진 모델은 등록된 발 위치를 재사용할 수 없다. 자식 소품과 선택 테두리를 빼고 다시 잰다.
  const body = group.children.filter(child => child.visible && !child.userData.studioBg3dEntityId && !child.userData.studioBg3dRendererOverlay);
  const bounds = body.length === group.children.length ? measureStudioBg3dModelBounds(group)
    : body.reduce((box, child) => box.union(measureStudioBg3dModelBounds(child)), new Box3());
  return bounds.isEmpty() ? null : { point: bounds.getCenter(new Vector3()).setY(bounds.min.y).toArray() };
}

/** 방의 메시 목록은 한 번만 읽는다. 이동 전 바닥에 닿아 있던 발만 새 지형 높이를 따른다. */
export function sceneArrangementOptions(
  host: StudioUnifiedStageHostLike, tree: UnifiedSceneGraphTree, action: Action,
  customModels: NonNullable<StudioUnifiedStageHostLike["customModels"]>,
): SceneArrangementOptions {
  const ground = action === "ground-floor";
  const visible = host.effectivelyVisibleLayerIds instanceof Set ? host.effectivelyVisibleLayerIds : undefined;
  let surfaces: readonly SupportRoom[] | undefined;
  const rooms = () => surfaces ??= stageSupportRooms({
    customModels, primitiveObjectsRef: host.primitiveObjectsRef,
    attachmentByStorageModelIdRef: host.attachmentByStorageModelIdRef,
    effectivelyVisibleLayerIds: visible,
  }, new Set([...tree.characterIds, ...tree.propIds]));
  let seating: SceneArrangementOptions["seating"];
  if (!ground && tree.characterIds.length) {
    const cast = resolveStageCast(host, undefined, customModels);
    const movable = new Set(tree.characterIds.filter(id => !tree.nodes[id]?.locked && tree.nodes[id]?.visible !== false));
    const pair = cast.actors.filter(actor => movable.has(actor.model?.id ?? actor.linked?.elementId ?? ""));
    seating = stageDialogueSeating(host, { ...cast, pair }, customModels);
  }
  return {
    seating, rooms,
    view: ground ? undefined : host.viewportApiRef?.current?.readFramingState?.()?.view ?? host.sceneBaseDocument?.camera,
    heightAt(node, x, z, yaw) {
      const [px, py, pz] = node.position;
      if (!ground && x === px && z === pz && yaw === node.rotationY) return py;
      const supportRooms = rooms();
      if (!ground && !supportRooms.length) return py;
      const contact = readFoot(host, node);
      if (!contact?.point.every(Number.isFinite)) return ground ? null : py;
      const { point: foot, receipt } = contact;
      const support = stageSupportYAt(supportRooms, foot);
      const from = support ?? 0;
      if (ground) {
        // 연결 원고의 밑창 간격과 접촉 허용 오차는 개별 접지 명령과 일치시킨다.
        const surface = receipt?.surface;
        if (receipt && surface && Math.abs(from - surface.point[1]) < 1e-6) return receipt.placementY;
        // 도형 발판은 방 모델 목록에 없다. 인물이나 소품을 밟은 기록은 쓰지 않는다.
        const id = surface?.targetEntityId;
        if (receipt && surface && support === null && id && tree.nodes[`prim:${id}`]?.sourceType === "primitive"
          && visible?.has(id) !== false && surface.normal[1] >= 0.85 && surface.point[1] <= foot[1] + 0.5) return receipt.placementY;
        return py + (from - foot[1]);
      }
      if (Math.abs(from - foot[1]) > 0.005) return py;
      // 발과 피벗이 어긋난 모델은 회전한 뒤의 발 위치에서 검사한다.
      const angle = yaw - node.rotationY;
      const dx = foot[0] - px, dz = foot[2] - pz;
      const to = stageSupportYAt(supportRooms, [
        x + dx * Math.cos(angle) + dz * Math.sin(angle), foot[1],
        z + dz * Math.cos(angle) - dx * Math.sin(angle),
      ]);
      return to === null ? py : py + (to - from);
    },
  };
}

function screenRight(view?: View) {
  const x = view?.position && view.target ? view.position[2] - view.target[2] : 1;
  const z = view?.position && view.target ? view.target[0] - view.position[0] : 0;
  const length = Math.hypot(x, z);
  return Number.isFinite(length) && length > 1e-6 ? { x: x / length, z: z / length } : { x: 1, z: 0 };
}

/** 정밀 편집에서도 좌판을 중심으로 정렬하고, 몸의 원점으로 환산한 뒤 손에 든 소품을 맞춘다. */
export function arrangeSceneNodes(actors: readonly Node[], props: readonly Node[], action: Action, options: SceneArrangementOptions) {
  const { seating } = options;
  if (seating && !seating.ready) return null;
  if (!seating?.seated) return arrangeRows(actors, props, action, options);
  const anchors = new Map(seating.cast.pair.filter(seating.anchored).map(actor =>
    [actor.model?.id ?? actor.linked?.elementId, actor]));
  const individuals = actors.map(node => {
    const anchor = anchors.get(node.id);
    return anchor ? { ...node, position: anchor.position, rotationY: anchor.yaw } : node;
  });
  // 일반 소품 줄에 좌판과 찻상을 다시 세우지 않는다.
  const furniture = action === "side-by-side" ? seating.fixtures() : [];
  if (!furniture) return null;
  const placed = arrangeRows(individuals, props.filter(node => !furniture.some(item => item.id === node.id)), action, {
    ...options,
    heightAt: (node, x, z, yaw) => anchors.has(node.id) || !options.heightAt ? node.position[1] : options.heightAt(node, x, z, yaw),
  });
  if (!placed) return null;
  const seated = actors.flatMap(node => {
    const next = placed.get(node.id);
    if (!next || !anchors.has(node.id)) return [];
    const sourceType = node.sourceType === "sharedCharacter" ? "sharedCharacter" as const : "customModel" as const;
    return [{ nodeId: node.id, sourceType, position: next.pos, rotationY: next.yaw }];
  });
  const patches = seating.place(seated, options.rooms?.() ?? []);
  if (!patches) return null;
  for (const { nodeId, position, rotationY } of patches) {
    const node = props.find(prop => prop.id === nodeId);
    if (rotationY === undefined && !node) return null;
    placed.set(nodeId, { pos: position, yaw: rotationY ?? node?.rotationY ?? 0 });
  }
  return placed;
}

/** 화면의 기존 좌우 순서를 따른다. 이미 떨어져 있는 배우는 대화 방향만 바꾼다. */
function arrangeRows(actors: readonly Node[], props: readonly Node[], action: Action, options: SceneArrangementOptions) {
  const placements = new Map<string, Placement>();
  const ground = action === "ground-floor";
  const dialogue = action === "face-each-other";
  const center = actors.length ? actors : props;
  const cx = center.reduce((sum, node) => sum + node.position[0], 0) / center.length;
  const cz = center.reduce((sum, node) => sum + node.position[2], 0) / center.length;
  const right = screenRight(options.view);
  const lateral = ({ position: [x, , z] }: Node) => x * right.x + z * right.z;
  const crowded = dialogue && actors.some((a, i) => actors.some((b, j) => i < j
    && Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]) < a.halfExtents[0] + b.halfExtents[0] + 0.08));
  const spacing = dialogue ? Math.max(0.7, Math.min(3.6, options.dialogueDistanceMeters ?? 1.3))
    : Math.max(0.55, options.spacingMeters ?? 0.95);
  function row(nodes: readonly Node[], spacing: number, depth: number) {
    const sorted = ground ? nodes : [...nodes].sort((a, b) => lateral(a) - lateral(b));
    const width = nodes.reduce((max, node) => Math.max(max, 2 * node.halfExtents[0] + 0.08), spacing);
    const mid = (nodes.length - 1) / 2;
    // 세 명 이상이 겹쳤을 때는 가운데 배우를 앞쪽에 두되 대화 중심은 옮기지 않는다.
    const curve = crowded && mid >= 1 ? width * 0.5 : 0;
    const bow = (index: number) => curve ? curve * (1 - Math.abs(index - mid) / mid) : 0;
    const meanBow = curve ? sorted.reduce((sum, _, i) => sum + bow(i), 0) / nodes.length : 0;
    for (const [index, node] of sorted.entries()) {
      let [x, , z] = node.position;
      let yaw = node.rotationY;
      if (!ground && (!dialogue || crowded) && (nodes.length > 1 || depth !== 0)) {
        const offset = (index - mid) * width;
        const forward = depth + bow(index) - meanBow;
        x = Number((cx + right.x * offset - right.z * forward).toFixed(9));
        z = Number((cz + right.z * offset + right.x * forward).toFixed(9));
        yaw = Math.atan2(-right.z, right.x) || 0;
      }
      if (dialogue) {
        const partner = sorted[index === 0 ? sorted.length - 1 : 0];
        const atCenter = Math.hypot(cx - x, cz - z) < 1e-6;
        yaw = atCenter
          ? Math.atan2(partner.position[0] - x, partner.position[2] - z)
          : Math.atan2(cx - x, cz - z);
      }
      // 같은 명령을 반복했을 때 부동소수점 오차만으로 실행 취소 단계가 늘어나지 않게 한다.
      if (Math.abs(yaw - node.rotationY) < 1e-9) yaw = node.rotationY;
      const y = options.heightAt ? options.heightAt(node, x, z, yaw) : ground ? 0 : node.position[1];
      if (y === null || ![x, y, z, yaw].every(Number.isFinite)) return false;
      if (ground && Math.abs(y - node.position[1]) <= 1e-6) continue;
      placements.set(node.id, { pos: [x, y, z], yaw });
    }
    return true;
  }
  if (!row(actors, spacing, 0) || (!dialogue && !row(props, 0.8, actors.length ? -0.85 : 0))) return null;
  return placements;
}
