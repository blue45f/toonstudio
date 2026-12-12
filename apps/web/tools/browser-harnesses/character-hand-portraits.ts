import { DoubleSide, MeshDepthMaterial, OrthographicCamera, Vector3, type Object3D, type Scene, type SkinnedMesh, type WebGLRenderer } from "three";

import { createStudioVrmHandPose, type StudioVrmHandPoseType, type StudioVrmHandSide } from "../../src/domains/creator/vrm/studio-vrm-hand-poses";
import { fitStudioVrmHandPresetContact } from "../../src/domains/creator/vrm/studio-vrm-hand-preset-contact";
import { applyFingerRotations, applyPoseToVrm } from "../../src/domains/creator/vrm/studio-vrm-poser-utils";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

// 제스처를 읽는 단서가 되는 부분을 보인다. 엄지와 검지가 닿는 모양은 손바닥을 비스듬히 본다.
// 첫 값은 엄지 쪽 회전 각도, 두 번째는 손끝 쪽 기울기다.
const ANGLES: Readonly<Record<StudioVrmHandPoseType, readonly [number, number]>> = {
  relaxed: [-26, 0.11], open: [-5, 0.05], fist: [-32, 0.22], point: [-20, 0.11],
  peace: [-12, 0.04], thumbsUp: [-17, 0.16], holding: [58, 0.06], phoneGrip: [28, 0.08],
  penGrip: [48, 0.15], fingerHeart: [-46, -0.39], cupGrip: [70, 0.14], rockRoll: [-13, 0.02],
  okSign: [50, 0.01], claw: [-21, 0.31], callMe: [-10, 0.1], pinch: [63, 0.07],
};

// 손마다 한 번만 스키닝 가중치를 읽는다. 넓은 소매와 팔찌의 끝을 손가락 끝으로 오인하지 않는다.
export function collectFingerSurface(vrm: VRM, side: StudioVrmHandSide) {
  const fingers = new Set<Object3D>();
  for (const name of ["Thumb", "Index", "Middle", "Ring", "Little"] as const) {
    const base = name === "Thumb" ? vrm.humanoid.getRawBoneNode(`${side}ThumbMetacarpal`)
      : vrm.humanoid.getRawBoneNode(`${side}${name}Proximal`);
    base?.traverse(node => fingers.add(node));
  }
  const targets: { mesh: SkinnedMesh; indices: number[] }[] = [];
  vrm.scene.traverseVisible(object => {
    const mesh = object as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const isFinger = mesh.skeleton.bones.map(bone => fingers.has(bone));
    if (!isFinger.includes(true)) return;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const indices: number[] = [];
    for (let i = 0; i < skinIndex.count; i++) {
      for (let j = 0; j < skinIndex.itemSize; j++) {
        if (isFinger[skinIndex.getComponent(i, j)] && skinWeight.getComponent(i, j) > 0) {
          indices.push(i);
          break;
        }
      }
    }
    if (indices.length) targets.push({ mesh, indices });
  });
  if (!targets.length) throw new Error("손가락 관절을 따라 움직이는 표면을 찾지 못했어요.");
  return targets;
}

/** 손목과 각 마디에 연결된 실제 표면을 기준으로 손끝까지 담는다. */
export function frameCharacterHand(
  vrm: VRM,
  side: StudioVrmHandSide,
  pose: StudioVrmHandPoseType,
  aspect: number,
  surface: ReturnType<typeof collectFingerSurface>,
) {
  // 사용자 원고와 분리된 촬영용 모델에 작업실과 같은 손가락·접촉 보정을 적용한다.
  applyPoseToVrm(vrm, {}, 0, undefined, { skipPalmCorrect: true });
  const fingers = createStudioVrmHandPose(side, pose);
  applyFingerRotations(vrm, fingers);
  fitStudioVrmHandPresetContact(vrm, side, pose, fingers);
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);

  const joint = (name: VRMHumanBoneName) => {
    const node = vrm.humanoid.getRawBoneNode(name);
    if (!node) throw new Error(`손 관절을 찾을 수 없어요 (${name}).`);
    return node.getWorldPosition(new Vector3());
  };
  const wrist = joint(`${side}Hand`);
  const forward = joint(`${side}MiddleProximal`).sub(wrist);
  const length = forward.length();
  forward.normalize();
  const across = joint(`${side}IndexProximal`).sub(joint(`${side}LittleProximal`)).projectOnPlane(forward).normalize();
  const palm = across.clone().cross(forward).multiplyScalar(side === "left" ? -1 : 1);
  if (!(length > 0.001 && palm.length() > 0.99)) throw new Error("손바닥 방향을 구할 수 없어요.");
  const [angle, tilt] = ANGLES[pose];
  const radians = angle * Math.PI / 180;
  const view = palm.multiplyScalar(Math.cos(radians)).addScaledVector(across, Math.sin(radians))
    .addScaledVector(forward, tilt).normalize();
  const vertical = pose === "thumbsUp" ? across.addScaledVector(forward, 0.06)
    : pose === "fingerHeart" ? forward.addScaledVector(across, 1.16) : forward;
  const up = vertical.clone().projectOnPlane(view).normalize();
  const right = up.clone().cross(view);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const local = new Vector3();
  const point = new Vector3();
  const extend = (p: Vector3) => {
    local.set(right.dot(p), up.dot(p), view.dot(p));
    min.min(local);
    max.max(local);
  };
  extend(wrist);
  for (const { mesh, indices } of surface) {
    for (const i of indices) extend(mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld));
  }
  const size = max.clone().sub(min);
  const mid = max.add(min).multiplyScalar(0.5);
  // 손톱과 외곽선까지 넉넉히 두고 손가락이 뷰포트의 어느 변에도 닿지 않게 한다.
  const height = Math.max(size.x / (0.82 * aspect), size.y / 0.84, 1.6 * length);
  if (!Number.isFinite(height) || height <= 0) throw new Error("손의 촬영 범위를 확인할 수 없어요.");
  const center = right.multiplyScalar(mid.x).addScaledVector(up, mid.y).addScaledVector(view, mid.z);
  const distance = 4 * length;
  const half = height / 2;
  // 좁은 깊이 범위로 반대편 팔·몸통이 배경에 나타나지 않게 한다.
  const reach = size.z / 2 + 0.76 * length;
  const camera = new OrthographicCamera(-half * aspect, half * aspect, half, -half, distance - reach, distance + reach);
  camera.up.copy(up);
  camera.position.copy(center).addScaledVector(view, distance);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  return camera;
}

/** 피부가 한 색으로 칠해져도 실제 깊이가 끊기는 손가락 사이에만 가는 선과 접촉 음영을 더한다. */
export function inkCharacterHand(
  renderer: WebGLRenderer, scene: Scene, camera: OrthographicCamera, image: CanvasRenderingContext2D,
) {
  const { width, height } = image.canvas;
  const color = image.getImageData(0, 0, width, height);
  const prior = scene.overrideMaterial;
  const depth = new MeshDepthMaterial({ side: DoubleSide });
  try {
    scene.overrideMaterial = depth;
    renderer.render(scene, camera);
    const gl = renderer.getContext();
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error("손가락 깊이 정보를 읽지 못했어요.");
    image.clearRect(0, 0, width, height);
    image.drawImage(renderer.domElement, 0, 0);
    const samples = image.getImageData(0, 0, width, height).data;
    const pixels = color.data;
    // 직교 투영 깊이를 화면 픽셀 단위로 환산한다. 같은 손가락에서도 곡면은 부드럽게 이어진다.
    const scale = height * camera.zoom * (camera.far - camera.near) / (255 * (camera.top - camera.bottom));
    const directions = [-width, -width + 1, 1, width + 1, width, width - 1, -1, -width - 1];
    for (let y = 2; y < height - 2; y++) {
      for (let x = 2; x < width - 2; x++) {
        const i = (y * width + x) * 4;
        if (pixels[i + 3] < 64 || samples[i + 3] < 245) continue;
        const z = samples[i];
        let edge = 0, contact = 0;
        for (const d of directions) {
          const close = i + d * 8, far = i + d * 40;
          if (samples[close + 3] > 245) {
            const step = (samples[close] - z) * scale;
            edge = Math.max(edge, Math.min(1, (Math.abs(step) - 5) / 16) * (step > 0 ? 1 : 0.65));
          }
          if (x >= 10 && x < width - 10 && y >= 10 && y < height - 10 && samples[far + 3] > 245) {
            const step = (samples[far] - z) * scale;
            contact += Math.max(0, Math.min(1, (step - 3) / 18));
          }
        }
        const shade = Math.min(0.68, edge * 0.43 + contact * 0.043);
        pixels[i] += (46 - pixels[i]) * shade;
        pixels[i + 1] += (24 - pixels[i + 1]) * shade;
        pixels[i + 2] += (41 - pixels[i + 2]) * shade;
      }
    }
    image.putImageData(color, 0, 0);
  } finally {
    scene.overrideMaterial = prior;
    depth.dispose();
  }
}
