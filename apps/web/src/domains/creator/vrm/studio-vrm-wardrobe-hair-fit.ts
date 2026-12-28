import { MathUtils, Matrix4, SkinnedMesh, Vector3, type BufferGeometry } from "three";

import { isStudioVrmCustomPart, STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY } from "./studio-vrm-authored-attachment";
import { rememberStudioVrmAuthoringPositions, studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { classifyMeshName } from "./studio-vrm-costume";
import type { StudioVrmGarmentSlotFit } from "./studio-vrm-garment-fit";
import { buildGarmentParts, type WardrobeMetrics } from "./studio-vrm-wardrobe";

import type { VRM } from "@pixiv/three-vrm";

const { lerp, smoothstep } = MathUtils;
const unchanged = () => {};
const active = new WeakMap<VRM, () => void>();

function originalHair(mesh: SkinnedMesh) {
  if (isStudioVrmCustomPart(mesh) || mesh.userData.toonstudioComponent === "hair") return false;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const hair = classifyMeshName(mesh.name).protected === "hair";
  return materials.length > 0 && materials.every(material => {
    if (material.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] || material.userData.toonstudioComponent === "hair") return false;
    const role = classifyMeshName(material.name);
    return role.protected === "hair" || (hair && !role.slot && !role.protected);
  });
}

type FittedLayers = Partial<Record<"top" | "outer", Pick<StudioVrmGarmentSlotFit, "itemId" | "effectiveFit">>>;

/** 겉옷보다 안쪽 셔츠가 넓을 수도 있어 두 벌의 실제 재단선을 모두 읽는다. */
function garmentSurface(metrics: WardrobeMetrics, slots: FittedLayers) {
  const shells: { y: number; x: number; z: number; width: number; depth: number }[][] = [];
  for (const slot of [slots.top, slots.outer]) {
    if (!slot) continue;
    const part = buildGarmentParts(slot.itemId, metrics, slot.effectiveFit, slot === slots.top ? slots.outer : undefined).find(p =>
      p.bone === "spine" && p.skinMode !== "shoulder-yoke" && p.shape.kind === "lathe" && (!p.shape.detail || p.shape.detail === "tank-body"));
    if (part?.shape.kind !== "lathe" || part.shape.profile.length < 2) continue;
    const offset = new Vector3(...part.offset).dot(new Vector3(...metrics.up));
    shells.push(part.shape.profile.map(ring => ({
      y: offset + ring.y, x: ring.centerX ?? 0, z: ring.centerZ ?? 0,
      width: ring.radius, depth: ring.radius * (ring.depth ?? 1),
    })));
  }
  if (!shells.length) return null;
  const gap = Math.min(0.008, metrics.shoulderW * 0.03);
  const hooded = slots.outer?.itemId === "robe" || slots.outer?.itemId === "hoodie";
  return (x: number, y: number, side: number) => {
    let depth = 0;
    for (const shell of shells) {
      for (let i = 1; i < shell.length; i++) {
        const a = shell[i - 1], b = shell[i];
        if (!a || !b || y < a.y || y > b.y || b.y <= a.y) continue;
        const t = (y - a.y) / (b.y - a.y);
        const lateral = (x - lerp(a.x, b.x, t)) / lerp(a.width, b.width, t);
        // 팔 앞을 타고 내려온 가닥은 몸판 타원의 옆 끝에서도 소매 안으로 꺾지 않는다.
        const arc = Math.sqrt(Math.max(0.49, 1 - lateral * lateral));
        // 접어 내린 후드는 뒷목에서 어깨뼈까지 한 겹 더 솟는다.
        let fold = 0;
        if (hooded && side < 0) {
          const rise = MathUtils.clamp((y / metrics.spineToNeck - 0.408) / 0.66, 0, 1);
          fold = metrics.shoulderW * 0.31 * Math.sin(Math.PI * rise);
        }
        depth = Math.max(depth, side * lerp(a.z, b.z, t) + (lerp(a.depth, b.depth, t) + fold) * arc + gap);
        break;
      }
    }
    return depth;
  };
}

/** 높이별로 안쪽 가닥이 필요한 여유를 재고, 같은 단면을 함께 옮겨 모발 두께를 보존한다. */
function drape(
  geometry: BufferGeometry, frame: Matrix4, metrics: WardrobeMetrics,
  surface: NonNullable<ReturnType<typeof garmentSurface>>,
) {
  const position = geometry.getAttribute("position");
  const width = metrics.shoulderW, height = metrics.spineToNeck;
  // 척추에서 목까지 16구간, 위아래로 각 세 구간을 덧대어 변형을 서서히 끝낸다.
  const intervals = 16, margin = 3, step = height / intervals;
  const front = new Float32Array(intervals + 2 * margin + 1), back = new Float32Array(front.length);
  const point = new Vector3();
  let contact = false, long = false;
  for (let i = 0; i < position.count; i++) {
    const { x, y, z } = point.fromBufferAttribute(position, i).applyMatrix4(frame);
    if (!Number.isFinite(x + y + z)) return;
    if (y < height * 0.8) long = true;
    if (y < -step * margin || y > height || Math.abs(x) > width * 0.74 || Math.abs(z) < width * 0.04) continue;
    const delta = surface(x, y, Math.sign(z)) - Math.abs(z);
    if (!(delta > 0)) continue;
    const band = Math.floor(y / step) + margin;
    const curve = z > 0 ? front : back;
    const shift = Math.min(delta, width * (z > 0 ? 0.36 : 0.33));
    curve[band] = Math.max(curve[band] ?? 0, shift);
    curve[band + 1] = Math.max(curve[band + 1] ?? 0, shift);
    contact = true;
  }
  if (!contact || !long) return;
  // 옷깃의 급격한 단차를 양쪽으로 풀어 한두 줄의 정점만 튀어나오지 않게 한다.
  for (const curve of [front, back]) {
    const fall = step * 0.5;
    for (let i = 1; i < curve.length; i++) curve[i] = Math.max(curve[i] ?? 0, (curve[i - 1] ?? 0) - fall);
    for (let i = curve.length - 2; i >= 0; i--) curve[i] = Math.max(curve[i] ?? 0, (curve[i + 1] ?? 0) - fall);
  }
  const result = geometry.clone();
  const fitted = result.getAttribute("position");
  const targets = [fitted];
  // 앞머리 보정 전 위치도 이어받아 펜선은 원본을 식별하고, 실제 획은 옷에 맞춘 정점을 따라가게 한다.
  const previous = studioVrmAuthoringPositionRows(geometry);
  const rows: number[] = [];
  let row = 0;
  // 상대 모프는 기준점과 함께 움직인다. 절대 모프는 같은 이동량을 직접 더해야 한다.
  if (!result.morphTargetsRelative) targets.push(...(result.morphAttributes.position ?? []));
  const axis = new Vector3().setFromMatrixColumn(frame.clone().invert(), 2);
  for (let i = 0; i < position.count; i++) {
    const preserved = previous?.[row] === i;
    if (previous && preserved) {
      rows.push(i, previous[row + 1]!, previous[row + 2]!, previous[row + 3]!);
      row += 4;
    }
    const { x, y, z } = point.fromBufferAttribute(position, i).applyMatrix4(frame);
    const h = y / height;
    if (h <= -0.18 || h >= 1.16) continue;
    const weight = smoothstep(h, -0.18, 0.04) * (1 - smoothstep(h, 0.91, 1.16))
      * (1 - smoothstep(Math.abs(x) / width, 0.7, 0.93)) * smoothstep(Math.abs(z) / width, 0, 0.04)
      * (1 - smoothstep(Math.abs(z) / width, 0.65, 1.2));
    if (!weight) continue;
    const curve = z > 0 ? front : back;
    const level = y / step + margin;
    const index = Math.floor(level);
    const shift = Math.sign(z) * weight * lerp(curve[index] ?? 0, curve[index + 1] ?? 0, level - index);
    if (!shift) continue;
    if (!preserved) rows.push(i, position.getX(i), position.getY(i), position.getZ(i));
    for (const target of targets) {
      target.setXYZ(i, target.getX(i) + shift * axis.x, target.getY(i) + shift * axis.y, target.getZ(i) + shift * axis.z);
    }
  }
  rememberStudioVrmAuthoringPositions(fitted, new Float32Array(rows));
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

/** 착장 변경 때만 원본 장발을 바인드 공간에서 재단선 밖으로 빼고, 해제 때 원본 참조를 돌려놓는다. */
export function fitStudioVrmWardrobeHair(vrm: VRM, metrics: WardrobeMetrics, wardrobe: FittedLayers): () => void {
  active.get(vrm)?.();
  if ((!wardrobe.top && !wardrobe.outer) || !metrics.torso || !metrics.torsoForward) return unchanged;
  const spine = vrm.humanoid.getRawBoneNode("spine");
  if (!spine || ![metrics.shoulderW, metrics.spineToNeck].every(value => Number.isFinite(value) && value > 0)) return unchanged;
  const up = new Vector3(...metrics.up).normalize();
  const left = up.clone().cross(new Vector3(...metrics.torsoForward)).normalize();
  const basis = new Matrix4().makeBasis(left, up, left.clone().cross(up)).transpose();
  const surface = garmentSurface(metrics, wardrobe);
  if (!surface) return unchanged;
  const releases: (() => void)[] = [];
  // 사용자 VRM의 큰 모프 묶음까지 복제하는 경우에도 착장 한 번의 순회량과 사본 크기를 제한한다.
  let remaining = 96_000, bytes = 16 * 1024 * 1024;
  vrm.scene.traverse(mesh => {
    if (!(mesh instanceof SkinnedMesh) || !mesh.skeleton || !originalHair(mesh)) return;
    const source: BufferGeometry = mesh.geometry;
    const position = source.getAttribute("position");
    if (!position || position.itemSize !== 3 || !(position.array instanceof Float32Array) || position.count > remaining) return;
    if (source.morphAttributes.position?.some(a => a.count !== position.count || a.itemSize !== 3
      || !source.morphTargetsRelative && !(a.array instanceof Float32Array))) return;
    const size = [...Object.values(source.attributes), ...Object.values(source.morphAttributes).flat(), source.index]
      .reduce((total, a) => total + (a?.array.byteLength ?? 0), 0);
    // 정점당 최대 한 행의 펜선 기준 좌표까지 사본 예산 안에 둔다.
    if (size + position.count * 4 * Float32Array.BYTES_PER_ELEMENT > bytes) return;
    const index = mesh.skeleton.bones.findIndex(bone => bone === spine);
    const inverse = mesh.skeleton.boneInverses[index];
    if (!inverse) return;
    // 현재 포즈의 월드 행렬을 읽으면 고개를 돌린 채 옷을 바꿀 때 변형이 그 자세로 굳는다.
    const frame = basis.clone().multiply(inverse).multiply(mesh.bindMatrix);
    if (!frame.elements.every(Number.isFinite) || Math.abs(frame.determinant()) < 1e-10) return;
    remaining -= position.count;
    const fitted = drape(source, frame, metrics, surface);
    if (!fitted) return;
    bytes -= size + (studioVrmAuthoringPositionRows(fitted)?.byteLength ?? 0);
    const { boundingBox, boundingSphere } = mesh;
    mesh.geometry = fitted;
    // 이미 만들어진 경계만 현재 자세로 갱신한다. 원본의 경계 객체는 해제할 때 그대로 돌려준다.
    if (boundingBox) {
      mesh.boundingBox = boundingBox.clone();
      mesh.computeBoundingBox();
    }
    if (boundingSphere) {
      mesh.boundingSphere = boundingSphere.clone();
      mesh.computeBoundingSphere();
    }
    releases.push(() => {
      if (mesh.geometry === fitted) {
        mesh.geometry = source;
        mesh.boundingBox = boundingBox;
        mesh.boundingSphere = boundingSphere;
      }
      fitted.dispose();
    });
  });
  if (!releases.length) return unchanged;
  const restore = () => {
    if (active.get(vrm) !== restore) return;
    active.delete(vrm);
    for (const release of releases) release();
  };
  active.set(vrm, restore);
  return restore;
}
