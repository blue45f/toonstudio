/** 승인한 캐릭터 하나에 작업실과 같은 헤어를 입히고 세 방향의 예시를 한 번에 촬영한다. */
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { createRoot, extend, flushSync, type ReconcilerRoot } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { CHARACTER_HAIR_SHEETS } from "../../src/domains/creator/character-platform/sculpt-workspace/character-hair-sheets";
import { listCharacterSlotEntries } from "../../src/domains/creator/character-platform/sculpt-workspace/character-sculpt-catalog";
import { resolveHairCommitPatch, sampleOriginalVrmHairColors } from "../../src/domains/creator/character-platform/sculpt-workspace/character-sculpt-custom-quality";
import { NATURAL_IDLE_POSES } from "../../src/domains/creator/studio-pose-presets";
import {
  createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState,
} from "../../src/domains/creator/vrm/studio-vrm-avatar-forge";
import { createStudioVrmAvatarForgeFaceController } from "../../src/domains/creator/vrm/studio-vrm-avatar-forge-face-controller";
import { prepareStudioVrmExpressionContours } from "../../src/domains/creator/vrm/studio-vrm-expression-contours";
import { mergeAvatarForgeHair } from "../../src/domains/creator/vrm/studio-vrm-hair-sections";
import { buildStudioVrmHairGeometryIdentity } from "../../src/domains/creator/vrm/studio-vrm-hair-transition";
import { measureStudioVrmHeadFit } from "../../src/domains/creator/vrm/studio-vrm-head-measure";
import { prepareStudioVrmPortraitSurface } from "../../src/domains/creator/vrm/studio-vrm-portrait-surface";
import { applyPoseToVrm } from "../../src/domains/creator/vrm/studio-vrm-poser-utils";
import { countDetectedVrmHairMeshes, StudioVrmAvatarForge } from "../../src/domains/creator/vrm/StudioVrmAvatarForge";

import { prepareStudioVrmHarnessPreset } from "./studio-vrm-harness-preset";

import type { CharacterSlotEntry } from "../../src/domains/creator/character-platform/sculpt-workspace/character-sculpt-contract";
import type { StudioVrmAvatarForgeProps } from "../../src/domains/creator/vrm/StudioVrmAvatarForge";

const WIDTH = 160;
const HEIGHT = 200;
const SCALE = 3;
const ANGLES = [
  ["hair-front", 0],
  ["hair-profile", 82],
  ["hair-back", 180],
] as const;
type Kind = keyof typeof CHARACTER_HAIR_SHEETS;
interface Cell {
  id: string;
  margins: ReturnType<typeof readMargins>;
  missing: string[];
}

function context(width: number, height: number, read = false) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: read });
  if (!ctx) throw new Error("헤어 카드를 그릴 수 없어요.");
  return ctx;
}

type SourceColors = ReturnType<typeof sampleOriginalVrmHairColors>;

function recipes(colors: SourceColors) {
  const entries = listCharacterSlotEntries("hair");
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const order = CHARACTER_HAIR_SHEETS["hair-front"].ids;
  for (const [kind] of ANGLES) {
    const { columns, rows, ids } = CHARACTER_HAIR_SHEETS[kind];
    if (columns * rows !== entries.length || ids.length !== entries.length || new Set<string>(ids).size !== entries.length
      || ids.some((id, index) => id !== order[index])) throw new Error("헤어 목록과 방향별 카드 순서를 확인해 주세요.");
  }
  return order.map(id => {
    const entry = byId.get(id);
    if (!entry) throw new Error("카탈로그에 없는 헤어예요. " + id);
    return { id, state: hairState(entry, colors) };
  });
}

function hairState({ apply, id }: CharacterSlotEntry, colors: SourceColors): AvatarForgeState {
  const base = createAvatarForgeState();
  if (apply.kind === "hair-original") return base;
  if (apply.kind !== "forge-hair") throw new Error("헤어 조형을 적용할 수 없어요. " + id);
  return sanitizeAvatarForgeState({
    ...base,
    hair: mergeAvatarForgeHair(base.hair, resolveHairCommitPatch(
      { ...apply.hair, style: apply.hair.style ?? "none", replaceOriginal: true }, base.hair, colors,
    )),
  });
}

function Fitting({ committed, ...props }: StudioVrmAvatarForgeProps & { committed: () => void }) {
  // 자식의 메시·재질·가시성 변경을 반영한 뒤 현재 요청에만 완료를 알린다.
  useLayoutEffect(() => { committed(); }, [committed]);
  return <StudioVrmAvatarForge {...props} />;
}

function fitter(root: ReconcilerRoot<HTMLCanvasElement>, vrm: VRM, head: THREE.Object3D) {
  const faceController = createStudioVrmAvatarForgeFaceController();
  const projectionCheckRef = { current: null as (() => boolean) | null };
  const original: THREE.Mesh[] = [];
  vrm.scene.traverseVisible(object => { if (object instanceof THREE.Mesh) original.push(object); });
  const count = countDetectedVrmHairMeshes(vrm);
  if (!count) throw new Error("이 모델의 원본 헤어를 분리할 수 없어요.");

  return async (state: AvatarForgeState) => {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("헤어 조형 대기 시간을 초과했어요.")), 30_000);
      root.render(<Fitting vrm={vrm} rigRevision={0} state={state} faceController={faceController}
        projectionCheckRef={projectionCheckRef} committed={() => { window.clearTimeout(timeout); resolve(); }} />);
    });
    vrm.humanoid.update();
    vrm.scene.updateMatrixWorld(true);
    const forge = head.children.find(object => object.name === "ToonStudioAvatarForge");
    const hidden = original.filter(mesh => !mesh.visible);
    // ‘원본 유지’와 ‘헤어 없음’은 같은 기하 키를 쓰므로 원본 메시가 실제로 숨겨졌는지도 검사한다.
    if (!forge || forge.userData.toonSpectrumAvatarForgeHairIdentity !== buildStudioVrmHairGeometryIdentity(state.hair)
      || hidden.length !== (state.hair.replaceOriginal ? count : 0) || !projectionCheckRef.current?.()) {
      throw new Error("촬영할 헤어의 형태와 원본 표시 상태가 일치하지 않아요. " + state.hair.style);
    }
    return { forge, hidden };
  };
}

function pose(vrm: VRM) {
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  prepareStudioVrmExpressionContours(vrm);
  vrm.update(0);
  const idle = NATURAL_IDLE_POSES[0];
  const prepared = idle ? prepareStudioVrmHarnessPreset(vrm, idle) : null;
  if (!prepared || !applyPoseToVrm(vrm, prepared.bones, prepared.yOffset)) {
    throw new Error("촬영할 캐릭터의 기본 자세를 잡지 못했어요.");
  }
  vrm.springBoneManager?.reset();
  vrm.scene.updateMatrixWorld(true);
  const head = vrm.humanoid.getNormalizedBoneNode("head");
  if (!head) throw new Error("머리 관절을 찾을 수 없어요.");
  const { fit } = measureStudioVrmHeadFit(vrm, head);
  const center = head.localToWorld(new THREE.Vector3(...fit.center));
  const forward = new THREE.Vector3(0, 0, fit.frontSign).transformDirection(head.matrixWorld);
  const scale = head.getWorldScale(new THREE.Vector3());
  const radius = Math.max(Math.abs(scale.x) * fit.radiusX, Math.abs(scale.y) * fit.radiusY, Math.abs(scale.z) * fit.radiusZ);
  if (!(radius > 0 && radius < 5)) throw new Error("머리 크기를 측정하지 못했어요.");
  return { head, center, radius, front: Math.atan2(forward.x, forward.z) };
}

function direction(kind: Kind, degrees: number, actor: ReturnType<typeof pose>) {
  const { center, front, radius } = actor;
  const angle = front + THREE.MathUtils.degToRad(degrees);
  const normal = new THREE.Vector3(Math.sin(angle), 0.05, Math.cos(angle)).normalize();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 60 * radius);
  camera.position.copy(center).addScaledVector(normal, 30 * radius);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  const { columns, rows } = CHARACTER_HAIR_SHEETS[kind];
  const sheet = context(columns * WIDTH, rows * HEIGHT);
  const cells: Cell[] = [];
  return { kind, camera, columns, rows, sheet, cells };
}

/** 스킨 변형 이후의 실제 모발과 장식을 투영한다. 어깨나 소매 폭이 머리 크기를 결정하지 않도록 구분한다. */
function projectedBounds(meshes: readonly THREE.Mesh[], camera: THREE.Camera) {
  const bounds = new THREE.Box3();
  const matrix = new THREE.Matrix4();
  const point = new THREE.Vector3();
  for (const mesh of meshes) {
    if (!mesh.visible) continue;
    if (mesh instanceof THREE.SkinnedMesh) mesh.skeleton.update();
    matrix.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    // 원본 머리와 옷이 같은 정점 버퍼를 쓸 수 있다. 이 메시에서 실제로 그리는 정점만 한 번씩 잰다.
    const { index, drawRange } = mesh.geometry;
    const count = mesh.geometry.getAttribute("position").count;
    const seen = index ? new Uint8Array(count) : null;
    const end = Math.min(index?.count ?? count, drawRange.start + drawRange.count);
    for (let i = drawRange.start; i < end; i++) {
      const vertex = index?.getX(i) ?? i;
      if (seen?.[vertex]) continue;
      if (seen) seen[vertex] = 1;
      bounds.expandByPoint(mesh.getVertexPosition(vertex, point).applyMatrix4(matrix));
    }
  }
  if (!meshes.length) return bounds;
  if (bounds.isEmpty() || !Number.isFinite(bounds.getSize(point).length())) throw new Error("모발 범위를 측정하지 못했어요.");
  return bounds;
}

type View = ReturnType<typeof direction>;
function frame(views: readonly View[], hair: readonly THREE.Mesh[], radius: number, crown: number) {
  // 세 방향의 배율과 정수리 높이는 동일하게 유지한다. 긴 뒷머리와 올림머리가 있으면 그만큼 물러난다.
  const boxes = views.map(({ camera }) => projectedBounds(hair, camera)
    .expandByPoint(new THREE.Vector3(-radius, -2.35 * radius, 0))
    .expandByPoint(new THREE.Vector3(radius, crown, 0)));
  const top = Math.max(...boxes.map(box => box.max.y));
  const height = top - Math.min(...boxes.map(box => box.min.y));
  const width = Math.max(...boxes.map(box => box.max.x - box.min.x));
  const span = Math.max(4.15 * radius, height / 0.9, width * HEIGHT / WIDTH / 0.88);
  const half = span * WIDTH / HEIGHT / 2;
  views.forEach(({ camera }, index) => {
    const box = boxes[index];
    // 옆모습에서만 길게 뻗어 보이는 묶음은 얼굴 중심을 필요한 만큼만 이동해 담는다.
    const cx = THREE.MathUtils.clamp(0, box.max.x - half * 0.9, box.min.x + half * 0.9);
    camera.top = top + 0.05 * span;
    camera.bottom = camera.top - span;
    camera.left = cx - half;
    camera.right = cx + half;
    camera.updateProjectionMatrix();
  });
}

function readMargins(card: CanvasRenderingContext2D) {
  const { data } = card.getImageData(0, 0, WIDTH, HEIGHT);
  let left = WIDTH, right = 0, top = HEIGHT, bottom = 0, pixels = 0;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      if (data[(y * WIDTH + x) * 4 + 3] < 16) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      pixels++;
    }
  }
  if (pixels < WIDTH * HEIGHT * 0.05 || top < 4) throw new Error("머리 위 여백 또는 인물 크기를 확인해 주세요.");
  return { left, top, right: WIDTH - 1 - right, bottom: HEIGHT - 1 - bottom };
}

function captureCard(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, card: CanvasRenderingContext2D, view: View, id: string,
) {
  const { camera, sheet, cells, columns } = view;
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR || !renderer.info.render.triangles) {
    throw new Error("헤어를 그릴 수 없어요. " + id);
  }
  card.clearRect(0, 0, WIDTH, HEIGHT);
  card.imageSmoothingQuality = "high";
  card.drawImage(renderer.domElement, 0, 0, WIDTH, HEIGHT);
  const margins = readMargins(card);
  card.save();
  card.globalCompositeOperation = "destination-over";
  card.save();
  card.shadowColor = "rgba(35,30,60,0.45)";
  card.shadowBlur = 2;
  card.drawImage(card.canvas, 0, 0);
  card.restore();
  const backdrop = card.createRadialGradient(58, 44, 0, 84, 72, 156);
  backdrop.addColorStop(0, "#e5e4ed");
  backdrop.addColorStop(0.65, "#bbc3d6");
  backdrop.addColorStop(1, "#91a0bc");
  card.fillStyle = backdrop;
  card.fillRect(0, 0, WIDTH, HEIGHT);
  card.restore();
  sheet.drawImage(card.canvas, cells.length % columns * WIDTH, Math.floor(cells.length / columns) * HEIGHT);
  cells.push({ id, margins, missing: [] });
}

function encode({ sheet, columns, rows, cells, kind }: View) {
  if (cells.length !== columns * rows) throw new Error("헤어 카드 촬영이 끝나지 않았어요.");
  const webp = sheet.canvas.toDataURL("image/webp", 0.945);
  if (!webp.startsWith("data:image/webp;base64,")) throw new Error("브라우저에서 WebP를 만들 수 없어요.");
  return { kind, webp, cells, columns, rows, width: sheet.canvas.width, height: sheet.canvas.height };
}

export async function renderCharacterHairGallery(url: string) {
  if (!/^\/vrm\/[\w/-]+\.vrm$/u.test(url)) throw new Error("승인한 번들 VRM의 로컬 경로만 사용할 수 있어요.");
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  extend({ Group: THREE.Group });
  const root = createRoot(renderer.domElement);
  try {
    await root.configure({
      scene, gl: renderer, frameloop: "never", dpr: 1,
      size: { left: 0, top: 0, width: WIDTH * SCALE, height: HEIGHT * SCALE },
    });
    scene.add(new THREE.AmbientLight(0xfffaf5, 0.67));
    for (const [color, power, x, y, z] of [
      [0xfff8ed, 1.38, -2.4, 4, 3.6],
      [0xe5efff, 0.48, 3.2, 2.3, 2.1],
      [0xffeddc, 0.8, 1.7, 3.4, -3.2],
    ] as const) {
      const light = new THREE.DirectionalLight(color, power);
      light.position.set(x, y, z);
      scene.add(light);
    }
    const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url);
    scene.add(gltf.scene);
    const vrm: VRM | undefined = gltf.userData.vrm;
    if (!vrm) throw new Error("VRM 캐릭터를 읽지 못했어요.");
    VRMUtils.combineSkeletons(gltf.scene);
    prepareStudioVrmPortraitSurface(vrm.scene, { bundledUrl: url });
    // 첫 스타일을 적용할 때와 똑같이 아직 교체하지 않은 원본 모발에서만 색을 읽는다.
    const colors = sampleOriginalVrmHairColors(vrm);
    const styles = recipes(colors);
    const bare = styles.find(item => item.id === "hair:none");
    if (!bare) throw new Error("원본 머리카락의 범위를 확인할 수 없어요.");
    const actor = pose(vrm);
    const fit = fitter(root, vrm, actor.head);
    const views = ANGLES.map(([kind, degrees]) => direction(kind, degrees, actor));
    const card = context(WIDTH, HEIGHT, true);

    // 첫 촬영 전에 원본 머리카락만 한 번 분리해 둔다. 남은 몸에는 머리띠·왕관·모자 같은 장식도 들어 있다.
    const { hidden: native } = await fit(bare.state);
    const body: THREE.Mesh[] = [];
    vrm.scene.traverseVisible(mesh => { if (mesh instanceof THREE.Mesh) body.push(mesh); });
    for (const { id, state } of styles) {
      const { forge } = await fit(state);
      const hair = state.hair.replaceOriginal ? [] : [...native];
      forge.traverseVisible(mesh => { if (mesh instanceof THREE.Mesh) hair.push(mesh); });
      // 장식은 고른 머리 위로 옮겨 앉으므로, 그 높이까지 화면에 들도록 머리 모양마다 다시 잰다.
      const crown = Math.max(actor.radius, ...views.map(({ camera }) => projectedBounds(body, camera).max.y));
      frame(views, hair, actor.radius, crown);
      for (const view of views) captureCard(renderer, scene, card, view, id);
    }
    return views.map(view => ({ ...encode(view), originalHairColors: colors }));
  } finally {
    flushSync(() => root.unmount());
    VRMUtils.deepDispose(scene);
    renderer.dispose();
  }
}
