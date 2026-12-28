/** 편집기의 배역과 포즈 순서를 그대로 쓰는 투명한 전신 미리보기 촬영 도구. */
import * as THREE from "three";

import { findStageWebtoonSkin } from "../../src/domains/creator/bg3d/studio-stage-seat-support";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "../../src/domains/creator/bg3d/studio-stage-webtoon-scenes";
import { WORKSHOP_CAST } from "../../src/domains/creator/bg3d/studio-stage-workshop";
import { STAGE_POSE_TILES } from "../../src/domains/creator/bg3d/useStageActingPoses";

export const POSE_TILE_WIDTH = 120, POSE_TILE_HEIGHT = 162;
export const POSE_SHEET_BYTES = 56 * 1024;
const padding = 7;
type Pose = typeof STAGE_POSE_TILES[number][0];
// 걷기는 양손이 몸통에 가려지지 않고 앞발과 뒷발이 벌어지는 쪽에서 촬영한다.
const yaw: Record<Pose, number> = {
  "relaxed-stand": 9, "dialogue-explain": -15, "confident-crossed": -11, "contrapposto-idle": 22,
  "chair-seated": -49, "walk-forward": -70, "surprised-step-back": 12, "dramatic-point": -64,
};

/** 표정 보정값과 전신 리그를 모두 제공하는 배역이다. */
export function selectIllustratedCast(id: string, profile: "desktop" | "mobile" = "desktop") {
  return WEBTOON_STAGE_CAST.filter(model => id === "all" || id === model)
    .map(model => ({ model, entry: webtoonStageModel(model, profile) }));
}

export function selectStudioPoseGallery(id: string, profile: "desktop" | "mobile" = "desktop") {
  const actors = [
    ...selectIllustratedCast(id, profile),
    ...WORKSHOP_CAST.filter(entry => id === "all" || id === "workshop" || entry.id === id)
      .map(entry => ({ model: entry.id, entry })),
  ];
  const poses = STAGE_POSE_TILES.map(([poseId]) => ({ poseId, rotationYRadians: THREE.MathUtils.degToRad(yaw[poseId]) }));
  if (!actors.length || actors.some(({ entry }) => entry.kind !== "rigged-character")
    || poses.length !== 8 || new Set(poses.map(item => item.poseId)).size !== poses.length) {
    throw new Error("촬영할 웹툰 배역 ID와 연기 포즈 8개를 확인하세요.");
  }
  return { id, labelKo: "배역별 연기 포즈", actors, poses };
}

// 원본 메시의 경계 상자는 양팔을 벌린 기준 자세다. 바뀐 관절과 스킨을 적용한 정점을
// 카메라 좌표로 옮겨 두 팔을 비스듬히 내민 경우에도 7px 여백에 맞춘다.
function poseCamera(mesh: THREE.SkinnedMesh) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.02, 20);
  camera.position.set(0, 1.35, 6);
  camera.lookAt(0, 0.85, 0);
  camera.updateMatrixWorld(true);
  const toView = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
  const bounds = new THREE.Box3();
  const point = new THREE.Vector3();
  const count = mesh.geometry.getAttribute("position").count;
  for (let i = 0; i < count; i++) bounds.expandByPoint(mesh.getVertexPosition(i, point).applyMatrix4(toView));
  const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
  const scale = Math.min((POSE_TILE_WIDTH - 2 * padding) / size.x, (POSE_TILE_HEIGHT - 2 * padding) / size.y);
  if (!(Number.isFinite(scale) && scale > 0 && bounds.max.z < -camera.near && bounds.min.z > -camera.far)) {
    throw new Error("전신 정점의 위치와 카메라 거리를 확인하세요.");
  }
  camera.left = center.x - POSE_TILE_WIDTH / (2 * scale);
  camera.right = center.x + POSE_TILE_WIDTH / (2 * scale);
  camera.top = center.y + POSE_TILE_HEIGHT / (2 * scale);
  camera.bottom = center.y - POSE_TILE_HEIGHT / (2 * scale);
  camera.updateProjectionMatrix();
  return camera;
}

type Point = { x: number; y: number };
// 공방 인물은 손끝 보조 본이 없다. 마지막 마디의 가중치를 가진 실제 표면에서
// 손가락 방향으로 가장 먼 정점을 찾아, 편 손과 굽힌 손의 여백을 따로 확인한다.
function workshopTips(mesh: THREE.SkinnedMesh) {
  const weights = mesh.geometry.getAttribute("skinWeight");
  const joints = mesh.geometry.getAttribute("skinIndex");
  const digits = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
  const tips = new Map<number, { name: string; axis: THREE.Vector3; reach: number; point: THREE.Vector3 }>();
  mesh.skeleton.bones.forEach((bone, index) => {
    const digit = /^HandLoRA_Bip01_([LR])_Finger([0-4])2$/u.exec(bone.name);
    if (!digit || !bone.parent) return;
    const name = (digit[1] === "L" ? "Left" : "Right") + "Hand" + digits[Number(digit[2])] + "4";
    const axis = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld)
      .sub(new THREE.Vector3().setFromMatrixPosition(bone.parent.matrixWorld)).normalize();
    tips.set(index, { name, axis, reach: -Infinity, point: new THREE.Vector3() });
  });
  const vertex = new THREE.Vector3();
  for (let i = 0; i < joints.count; i++) {
    for (let slot = 0; slot < joints.itemSize; slot++) {
      const tip = tips.get(joints.getComponent(i, slot));
      if (!tip || weights.getComponent(i, slot) < 0.45) continue;
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
      const reach = vertex.dot(tip.axis);
      if (reach > tip.reach) {
        tip.point.copy(vertex);
        tip.reach = reach;
      }
    }
  }
  const points = new Map<string, THREE.Vector3>();
  for (const { name, point, reach } of tips.values()) if (Number.isFinite(reach)) points.set(name, point);
  if (points.size !== 10) throw new Error("공방 배역의 손끝 열 곳을 확인할 수 없습니다.");
  return points;
}

function workshopBody(group: THREE.Group) {
  const meshes: THREE.SkinnedMesh[] = [];
  group.traverseVisible(node => { if (node instanceof THREE.SkinnedMesh) meshes.push(node); });
  if (meshes.length !== 1 || meshes[0].skeleton.bones.length !== 53) return null;
  return meshes[0];
}

function poseAnchors(mesh: THREE.SkinnedMesh, camera: THREE.OrthographicCamera, workshop: boolean) {
  const bones = new Map(mesh.skeleton.bones.map(bone => [bone.name.replace(/^mixamorig:?/u, ""), bone]));
  function world(name: string) {
    const bone = bones.get(name);
    if (!bone) throw new Error("전신 촬영에 필요한 관절을 확인하세요. " + name);
    return new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
  }
  function pixel(point: THREE.Vector3): Point {
    point.project(camera);
    return { x: (point.x + 1) * POSE_TILE_WIDTH / 2, y: (1 - point.y) * POSE_TILE_HEIGHT / 2 };
  }
  const tips = workshop ? workshopTips(mesh) : null;
  const crown = workshop ? world("Head").lerp(world("Neck"), -1)
    : world(bones.has("TS_HeadCrown") ? "TS_HeadCrown" : "TS_PortraitCrown");
  const anchors: Record<string, Point> = { face: pixel(world("Head").lerp(crown, 0.42)) };
  for (const side of ["Left", "Right"]) {
    for (const name of ["Foot", "ToeBase", "Hand", "HandThumb4", "HandIndex4", "HandMiddle4", "HandRing4", "HandPinky4"]) {
      anchors[side + name] = pixel(tips?.get(side + name) ?? world(side + name));
    }
  }
  return anchors;
}

/** 옅은 접지 그림자만 신발 아래에 남긴다. 들린 발은 바닥에서 멀어질수록 흐려진다. */
function contactShadow(ctx: CanvasRenderingContext2D, foot: Point, toe: Point) {
  const x = (foot.x + toe.x) / 2;
  const floor = POSE_TILE_HEIGHT - padding;
  const distance = Math.max(0, floor - Math.max(foot.y, toe.y) - 5);
  const spread = Math.min(9 + Math.abs(foot.x - toe.x) * 0.6, x - 3, POSE_TILE_WIDTH - x - 3);
  if (distance > 13 || spread < 1) return;
  ctx.save();
  ctx.translate(x, floor - 1);
  ctx.scale(spread, 3);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  gradient.addColorStop(0, "rgba(28, 18, 39, 0.23)");
  gradient.addColorStop(1, "rgba(28, 18, 39, 0)");
  ctx.globalAlpha = 1 - distance / 14;
  ctx.fillStyle = gradient;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

export function drawStudioPoseTile(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, group: THREE.Group, target: CanvasRenderingContext2D,
  slot: number, poseId: Pose, entry: typeof WORKSHOP_CAST[number],
) {
  const workshop = WORKSHOP_CAST.includes(entry);
  group.updateMatrixWorld(true);
  const body = workshop ? workshopBody(group) : findStageWebtoonSkin(group)?.body;
  if (!body) throw new Error("촬영할 배역의 스킨과 발 관절을 확인하세요.");
  const camera = poseCamera(body);
  const anchors = poseAnchors(body, camera, workshop);
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR || !renderer.info.render.triangles) {
    throw new Error("전신 포즈 렌더링에 실패했어요. " + poseId);
  }
  target.save();
  target.translate(slot * POSE_TILE_WIDTH, 0);
  contactShadow(target, anchors.LeftFoot, anchors.LeftToeBase);
  contactShadow(target, anchors.RightFoot, anchors.RightToeBase);
  target.drawImage(renderer.domElement, 0, 0, POSE_TILE_WIDTH, POSE_TILE_HEIGHT);
  target.restore();
  return { poseId, anchors };
}

/** 인코딩까지 마친 실제 WebP에서 빈 칸·셀 간 번짐·얼굴과 손발 잘림을 검사한다. */
export async function inspectStudioPoseSheet(
  model: string, webp: string, target: CanvasRenderingContext2D, shots: ReturnType<typeof drawStudioPoseTile>[],
) {
  const image = new Image();
  image.src = webp;
  await image.decode();
  if (shots.length !== 8 || image.naturalWidth !== POSE_TILE_WIDTH * shots.length || image.naturalHeight !== POSE_TILE_HEIGHT) {
    throw new Error("배역별 포즈 그림은 가로 960px, 세로 162px가 필요합니다. " + model);
  }
  target.clearRect(0, 0, image.naturalWidth, image.naturalHeight);
  target.drawImage(image, 0, 0);
  const w = POSE_TILE_WIDTH, h = POSE_TILE_HEIGHT;
  return shots.map((shot, slot) => inspectStudioPoseTile(model, shot, target.getImageData(slot * w, 0, w, h).data));
}

export function inspectStudioPoseTile(
  model: string, { poseId, anchors }: ReturnType<typeof drawStudioPoseTile>, data: Uint8ClampedArray,
) {
  const w = POSE_TILE_WIDTH, h = POSE_TILE_HEIGHT;
  if (data.length !== w * h * 4) throw new Error("포즈 한 칸의 화소 수가 맞지 않습니다. " + model);
  const alpha = (x: number, y: number) => data[(y * w + x) * 4 + 3];
  const name = model + " / " + poseId;
  let pixels = 0, margin = h, top = h, bottom = -1, left = w, right = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = alpha(x, y);
    if (a) margin = Math.min(margin, x, w - x - 1, y, h - y - 1);
    if (a < 128) continue;
    pixels++;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    left = Math.min(left, x);
    right = Math.max(right, x);
  }
  if (pixels < 1800 || pixels > 11000 || margin < 2 || bottom - top < 135 || right - left < 25) {
    throw new Error(`포즈의 전신 크기와 투명 여백을 확인하세요. ${name} (${pixels}px, 여백 ${margin}px)`);
  }
  let inset = h;
  for (const [key, { x, y }] of Object.entries(anchors)) {
    inset = Math.min(inset, x, w - x, y, h - y);
    let visible = false;
    for (let j = -4; j <= 4 && !visible; j++) for (let i = -4; i <= 4; i++) {
      if (alpha(Math.floor(x) + i, Math.floor(y) + j) > 64) visible = true;
    }
    if (!(inset >= 5) || !visible) throw new Error(`얼굴·손발 위치를 확인하세요. ${name} (${key})`);
  }
  const reach = anchors.RightHandMiddle4.x - anchors.RightHandIndex4.x;
  if (poseId === "dramatic-point" && (reach < 6 || Math.abs(anchors.RightHandIndex4.x - left) > 3)) {
    throw new Error("지목한 검지가 다른 손가락 밖으로 보이지 않아요. " + name);
  }
  return { model, poseId, pixels, margin, anchorInset: Math.floor(inset), ...(poseId === "dramatic-point" && { indexReach: reach }) };
}
