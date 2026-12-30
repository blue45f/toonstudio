import { createSha256Portable } from "../studio-sha256";
import { rememberStudioVrmAuthoringPositions, studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { studioVrmHeroFile, studioVrmPortraitFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";
import { prepareStudioVrmWristSurface } from "./studio-vrm-wrist-surface";
import { prepareStudioVrmFringe } from "./studio-vrm-fringe-contact";
import { prepareStudioVrmInnerLids } from "./studio-vrm-inner-lids";
import { prepareStudioVrmLipContour } from "./studio-vrm-lip-contour";
import { prepareStudioVrmTiara } from "./studio-vrm-tiara-contact";
import { repairStudioVrmBlazerSurface } from "./studio-vrm-blazer-surface";
import { prepareStudioVrmShoulderSurface } from "./studio-vrm-shoulder-surface";
import { prepareStudioVrmCoatHem } from "./studio-vrm-coat-hem";
import { prepareStudioVrmDressTrim } from "./studio-vrm-dress-trim";
import { prepareStudioVrmPleatedWaist } from "./studio-vrm-pleated-waist";
import { prepareStudioVrmUnderSkirt } from "./studio-vrm-under-skirt";
import { prepareStudioVrmGarmentSides } from "./studio-vrm-garment-sides";
import { prepareStudioVrmBootContact } from "./studio-vrm-boot-contact";
import { prepareStudioVrmSneakerContact } from "./studio-vrm-sneaker-contact";
import { prepareStudioVrmHandContour } from "./studio-vrm-hand-contour";

import type { BufferAttribute, Mesh, Object3D, SkinnedMesh } from "three";

// 배포본의 위치·법선·삼각형 바이트를 순서대로 확인한다. 부위 이름과 정점 수만 믿지 않는다.
const HEAD_DIGEST = "fbfa4e46ed5e6c525be8040d26a161a03144d5181d8e8e1a920cd7cf3200cd5d";
const TRIM_DIGEST = "55a1a0080468db92cdeca85edd2f7a7093bd4ae36f9a8ad2ac9bb4ea104d76eb";
const COAT_SHELL_DIGEST = "262ea74d7cc519ab73d3264517fb9a5b737bae689c627b5c1bbafff5e3795040";
const COAT_TRIM_DIGEST = "ce512613e478d192b101d2aaa6a9072bee0e592c6dd933132ae5a363a26b3fc7";

function skinned(value: Object3D | undefined): value is SkinnedMesh {
  return !!value && "isSkinnedMesh" in value && value.isSkinnedMesh === true;
}

function isMesh(value: Object3D): value is Mesh {
  return "isMesh" in value && value.isMesh === true;
}

function part(root: Object3D, name: string, count: number, digest?: string) {
  const mesh = root.getObjectByName(name);
  if (!skinned(mesh)) return null;
  const { attributes: { position, normal, tangent }, index } = mesh.geometry;
  if (!position || !normal || !index || tangent
    || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
    || position.itemSize !== 3 || normal.itemSize !== 3 || position.count !== count || normal.count !== count
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
    || !(index.array instanceof Uint16Array) || studioVrmAuthoringPositionRows(mesh.geometry)) return null;
  if (digest) {
    const hash = createSha256Portable();
    for (const values of [position.array, normal.array, index.array]) {
      hash.update(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
    }
    if (hash.finalizeHex() !== digest) return null;
  }
  return { mesh, position };
}

function smoothstep(value: number, start: number, end: number) {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

type Adjust = (x: number, y: number, z: number, vertex: number) => readonly [number, number, number] | undefined;

// 아직 공유·업로드되지 않은 전용 정점 버퍼만 수정한다. 모프·스키닝·UV·법선과 삼각형 순서는 그대로 둔다.
function adjust(position: BufferAttribute, start: number, end: number, move: Adjust) {
  const rows: number[] = [];
  for (let i = start; i < end; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const result = move(x, y, z, i);
    if (!result) continue;
    rows.push(i, x, y, z);
    position.setXYZ(i, ...result);
  }
  if (!rows.length) return;
  position.needsUpdate = true;
  rememberStudioVrmAuthoringPositions(position, new Float32Array(rows));
}

// 눈 중심 높이 1.4345m에서 코 쪽 피부가 양쪽 홍채를 수직으로 자른다. 안구·속눈썹 대신
// 안와의 안쪽 벽만 코 쪽으로 옮기고 위아래 눈꺼풀 끝에서는 이동량을 0으로 줄인다.
const openInnerLid: Adjust = (x, y, z) => {
  const u = Math.abs(x), v = Math.abs(y - 1.435);
  if (z < 0.04 || u <= 0.011 || u >= 0.045 || v >= 0.0135) return;
  const horizontal = smoothstep(u, 0.011, 0.031) * (1 - smoothstep(u, 0.032, 0.045));
  const inward = 0.00725 * horizontal * (1 - smoothstep(v, 0.0008, 0.0135));
  return [x - Math.sign(x) * inward, y, z];
};

// 어깨 안감의 윗단이 겉감보다 2~5mm 높아 뒷면 외곽선이 앞으로 튀어나온다.
// 겉감은 유지하고 좌우 안감과 같은 위치의 봉제선 정점만 옷 안쪽으로 넣는다.
const tuckLining: Adjust = (x, y, z) => {
  if (y <= 1.2855 || Math.abs(x) <= 0.04) return;
  const amount = smoothstep(Math.abs(x), 0.04, 0.064);
  const depth = z + 0.009;
  return [x, y + (1.28 - y) * amount,
    z - 0.0065 * amount * smoothstep(Math.abs(depth), 0, 0.013) * Math.sign(depth)];
};

// 도윤의 트렌치코트는 몸판과 소매 사이를 얇은 견장이 가로지른다. 자연 서기에서
// 두 조각의 높이 차이가 커지므로 윗선을 내리지 않고 아랫단만 옷감 안쪽까지 잇는다.
function fitCoatEpaulettes(root: Object3D) {
  const trim = part(root, "TS_HeroGar_trench-coat_trim", 1316, COAT_TRIM_DIGEST);
  if (!trim || trim.mesh.geometry.morphAttributes.position?.length) return;
  const shell = part(root, "TS_HeroGar_trench-coat_main", 4228, COAT_SHELL_DIGEST);
  if (!shell || shell.mesh.geometry.morphAttributes.position?.length) return;

  const corrected = trim.mesh.geometry.clone();
  const position = corrected.attributes.position;
  if (!position || "isInterleavedBufferAttribute" in position) return;
  // 양쪽 각 46개 중 윗면 24개와 깃 아래 고정점 4개는 유지한다. 나머지 네 단면은
  // 소매 쪽으로 갈수록 넓어지는 앞뒤 원단 안에 봉제선의 중복 정점을 함께 넣는다.
  adjust(position, 680, 772, (x, _y, z, vertex) => {
    const distance = Math.abs(x);
    if ((vertex - 680) % 46 < 24 || distance < 0.09) return;
    if (distance < 0.115) return [x, 1.51, z > 0 ? 0.045 : -0.055];
    if (distance < 0.144) return [x, 1.48, z > 0 ? 0.055 : -0.07];
    if (distance < 0.172) return [x, 1.475, z > 0 ? 0.057 : -0.082];
    return [x, 1.46, z > 0 ? 0.05 : -0.082];
  });
  trim.mesh.geometry = corrected;
}

/** VRM 작업실과 검증된 일반 GLB 장면이 복제·리소스 수집 전에 같은 원본을 한 번만 보정한다. */
export function prepareStudioVrmPortraitSurface(
  root: Object3D,
  source: StudioVrmPortraitSource,
): void {
  if (!studioVrmPortraitFile(source)) return;
  prepareStudioVrmWristSurface(root, source);
  prepareStudioVrmCoatHem(root, source);
  prepareStudioVrmDressTrim(root, source);
  prepareStudioVrmPleatedWaist(root, source);
  prepareStudioVrmUnderSkirt(root, source);
  prepareStudioVrmGarmentSides(root, source);
  prepareStudioVrmBootContact(root, source);
  prepareStudioVrmSneakerContact(root, source);
  prepareStudioVrmHandContour(root, source);
  prepareStudioVrmFringe(root, source);
  prepareStudioVrmInnerLids(root, source);
  prepareStudioVrmLipContour(root, source);
  prepareStudioVrmTiara(root, source);
  if (studioVrmHeroFile(source) === "romance-male.vrm") fitCoatEpaulettes(root);
  // 몸판 지문과 배포 경로 또는 파일 해시는 여기서 검사한다. 다른 교복은 기존 방향 보정만 적용한다.
  const blazer = repairStudioVrmBlazerSurface(root, source);
  prepareStudioVrmShoulderSurface(root, source, blazer);
  if (!blazer) return;
  const jacket = part(root, "TS_HeroGar_school-blazer_main", 3805);
  if (!jacket) return;
  const head = part(root, "TS_Head", 6806, HEAD_DIGEST);
  const trim = part(root, "TS_HeroGar_school-blazer_trim", 2253, TRIM_DIGEST);
  if (!head || !trim) return;
  let shared = false;
  root.traverse(object => {
    if (object === head.mesh || object === trim.mesh || !isMesh(object)) return;
    const other = object.geometry.attributes.position;
    if (other && (other.array === head.position.array || other.array === trim.position.array)) shared = true;
  });
  if (shared) return;
  adjust(head.position, 0, head.position.count, openInnerLid);
  adjust(jacket.position, 685, 1520, tuckLining);
  // 깃 안쪽 장식의 양 끝이 작은 흰 점으로 비친다. 라펠의 긴 테두리와 소맷단은 별도 성분이다.
  adjust(trim.position, 1827, 2129, (x, y, z) => z > 0 ? [x, y, z - 0.008 * smoothstep(z, 0, 0.035)] : undefined);
}
