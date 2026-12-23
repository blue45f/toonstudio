/**
 * 작업실 카드의 기준 포즈·표정·손 촬영. 로컬 생성 도구만 부르며 원고나 편집 중인 모델에는 접근하지 않는다.
 * 한 모델의 원본 MToon, 헤어, 의상과 하나의 렌더러를 촬영 내내 재사용한다.
 */
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { listCharacterSlotEntries } from "../../src/domains/creator/character-platform/sculpt-workspace/character-sculpt-catalog";
import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../../src/domains/creator/studio-pose-presets";
import { prepareStudioVrmExpressionContours } from "../../src/domains/creator/vrm/studio-vrm-expression-contours";
import { prepareStudioVrmPortraitSurface } from "../../src/domains/creator/vrm/studio-vrm-portrait-surface";
import { applyExpressionWeightsToVrm, applyPoseToVrm } from "../../src/domains/creator/vrm/studio-vrm-poser-utils";
import { resolveVrmForwardAxisFromVrm } from "../../src/domains/creator/vrm/vrm-forward-axis-normalizer";

import { createCoveredSkinProbe } from "./character-covered-skin";
import { collectFingerSurface, frameCharacterHand, inkCharacterHand } from "./character-hand-portraits";
import { prepareStudioVrmHarnessPreset } from "./studio-vrm-harness-preset";

const WIDTH = 160;
const HEIGHT = 200;
const SCALE = 3;
const GRID = {
  "hand-left": { columns: 4, rows: 4 },
  "hand-right": { columns: 4, rows: 4 },
  pose: { columns: 8, rows: 9 },
  expression: { columns: 7, rows: 4 },
} as const;
type Kind = keyof typeof GRID;

const POSES = new Map([...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS].map((pose) => [pose.id, pose]));
const UP = new THREE.Vector3(0, 1, 0);
/** 카드를 찍을 수 있는 방향. 좌우(rad)는 정면에 가까운 쪽을 먼저 보고 옆모습 가까이까지만 돈다. 위쪽은 앞으로 1만큼 갈 때 오르는 높이다. */
const NEAR_FRONT = [0.07, -0.13, 0.48, -0.48];
const FROM_SIDE = [0.65, 0.8, 0.95, 1.1, 1.2, 1.3].flatMap((yaw) => [yaw, -yaw]);
const FROM_ABOVE = [0.35, 0.6, 0.8];
type CoveredSkinProbe = ReturnType<typeof createCoveredSkinProbe>;

function poseModel(vrm: VRM, id: string) {
  const pose = POSES.get(id);
  const prepared = pose ? prepareStudioVrmHarnessPreset(vrm, pose) : null;
  if (!prepared || !applyPoseToVrm(vrm, prepared.bones, prepared.yOffset)) {
    throw new Error(`작업실 포즈를 적용할 수 없어요 (${id}).`);
  }
  vrm.springBoneManager?.reset();
  vrm.scene.updateMatrixWorld(true);
}

function bone(vrm: VRM, name: VRMHumanBoneName): THREE.Vector3 {
  const node = vrm.humanoid.getRawBoneNode(name);
  if (!node) throw new Error(`필수 관절을 찾을 수 없어요 (${name}).`);
  return node.getWorldPosition(new THREE.Vector3());
}

/**
 * 카드에 쓸 방향. 정면에 가깝게 두되 카메라를 향해 뻗은 손과 발이 한 점으로 뭉치면 사선에서 본다.
 *
 * 다리를 들거나 벌리면 앞에서 치마 속이 보이거나 허벅지가 치마를 뚫고 나오고, 깊이 앉으면 살갗이 바지를 뚫고 나온다. 그런 방향은 쓰지 않고
 * 살갗이 가려지는 옆이나 위쪽을 고른다. 쓸 방향이 없으면 null이다.
 */
function bodyDirection(vrm: VRM, front: THREE.Vector3, coveredSkin: CoveredSkinProbe): THREE.Vector3 | null {
  const limbs = ["left", "right"] as const;
  const segments = limbs.flatMap((side) => [
    bone(vrm, `${side}Hand`).sub(bone(vrm, `${side}LowerArm`)).normalize(),
    bone(vrm, `${side}LowerArm`).sub(bone(vrm, `${side}UpperArm`)).normalize(),
    bone(vrm, `${side}Foot`).sub(bone(vrm, `${side}LowerLeg`)).normalize(),
    bone(vrm, `${side}LowerLeg`).sub(bone(vrm, `${side}UpperLeg`)).normalize(),
  ]);
  const standing = Math.abs(bone(vrm, "head").sub(bone(vrm, "hips")).normalize().y);
  const pitch = standing < 0.55 ? 0.65 : 0.06;
  const from = (yaws: readonly number[], heights: readonly number[]) => yaws.flatMap((yaw) => heights.map((height) => {
    const view = front.clone().applyAxisAngle(UP, yaw).setY(height).normalize();
    const penalty = segments.reduce((sum, vector) =>
      sum + Math.max(0, Math.abs(vector.dot(view)) - 0.77), Math.abs(yaw) * 0.22 + Math.abs(Math.atan(height) - Math.atan(pitch)) * 0.45);
    return { view, yaw, penalty };
  })).sort((a, b) => a.penalty - b.penalty);
  return [...from(NEAR_FRONT, [pitch]), ...from([...NEAR_FRONT, ...FROM_SIDE], [pitch, ...FROM_ABOVE])]
    .find(({ view, yaw }) => coveredSkin.hides(view, NEAR_FRONT.includes(yaw)))?.view ?? null;
}

/** 실제 스키닝과 표정이 반영된 정점을 카메라 좌표에서 잰다. 손끝이 기본 자세 바깥으로 뻗어도 포함된다. */
function projectedBounds(vrm: VRM, camera: THREE.Camera): THREE.Box3 {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  const localToView = new THREE.Matrix4();
  vrm.scene.traverseVisible((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object instanceof THREE.SkinnedMesh) object.skeleton.update();
    localToView.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld);
    const count = object.geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++) {
      box.expandByPoint(object.getVertexPosition(i, point).applyMatrix4(localToView));
    }
  });
  if (box.isEmpty() || !Number.isFinite(box.getSize(point).length())) throw new Error("모델의 크기를 측정하지 못했어요.");
  return box;
}

function frontOf(vrm: VRM): THREE.Vector3 {
  const [x, , z] = resolveVrmForwardAxisFromVrm(vrm).worldForward;
  return new THREE.Vector3(x, 0, z).normalize();
}

function frameModel(vrm: VRM, kind: Kind, direction: THREE.Vector3): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera();
  camera.position.copy(direction);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const bounds = projectedBounds(vrm, camera);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  let span = Math.max(size.y, size.x * HEIGHT / WIDTH) / 0.9;
  if (kind === "expression") {
    const head = bone(vrm, "head").applyMatrix4(camera.matrixWorldInverse);
    const left = vrm.humanoid.getRawBoneNode("leftEye")?.getWorldPosition(new THREE.Vector3());
    const right = vrm.humanoid.getRawBoneNode("rightEye")?.getWorldPosition(new THREE.Vector3());
    const eyes = left && right
      ? left.lerp(right, 0.5).applyMatrix4(camera.matrixWorldInverse)
      : head.clone().setY(THREE.MathUtils.lerp(head.y, bounds.max.y, 0.42));
    const shoulders = bone(vrm, "leftUpperArm").distanceTo(bone(vrm, "rightUpperArm"));
    // 아래쪽 정사각형 띠에서도 앞머리가 보이도록 위 12%를 비운다.
    span = Math.max((bounds.max.y - eyes.y) / 0.37, shoulders * 0.98);
    center.set(eyes.x, bounds.max.y - span * 0.38, head.z);
  }
  if (!(span > 0 && span < 100)) throw new Error("카드에 맞는 촬영 범위를 구할 수 없어요.");
  center.applyMatrix4(camera.matrixWorld);
  const distance = Math.max(3, size.z * 3);
  camera.position.copy(center).addScaledVector(direction, distance);
  camera.top = span / 2;
  camera.bottom = -camera.top;
  camera.right = camera.top * WIDTH / HEIGHT;
  camera.left = -camera.right;
  camera.near = 0.001;
  camera.far = distance + size.z + 2;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

function context(width: number, height: number, read = false): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: read });
  if (!ctx) throw new Error("카드 합성용 캔버스를 만들 수 없어요.");
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

function inkBounds(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  let pixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 16) continue;
      pixels++;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (pixels < width * height * 0.012) throw new Error("카드에서 인물을 확인할 수 없어요.");
  return { left, top, right: width - right - 1, bottom: height - bottom - 1 };
}

// 배경·그림자와 합치기 전에 최종 카드 해상도에서 인물의 네 변을 다시 잰다.
function captureCard(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.OrthographicCamera,
  kind: Kind,
  source: CanvasRenderingContext2D,
  card: CanvasRenderingContext2D,
) {
  const { width, height } = source.canvas;
  for (let attempt = 0; attempt < 3; attempt++) {
    renderer.render(scene, camera);
    const gl = renderer.getContext();
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR || !renderer.info.render.triangles) {
      throw new Error("WebGL2 인물 촬영에 실패했어요.");
    }
    source.clearRect(0, 0, width, height);
    source.drawImage(renderer.domElement, 0, 0);
    card.clearRect(0, 0, WIDTH, HEIGHT);
    if (kind === "hand-left" || kind === "hand-right") {
      inkCharacterHand(renderer, scene, camera, source);
      card.drawImage(source.canvas, 0, 0, WIDTH, HEIGHT);
      const margins = inkBounds(card);
      // 네 변의 손가락 여백은 투영 전에 표면으로 확보했다. 아래나 옆 소매는 화면 밖으로 이어질 수 있다.
      if (margins.top >= 4) return margins;
      camera.zoom *= 0.86;
      camera.updateProjectionMatrix();
      continue;
    }
    if (kind === "expression") {
      // 표정 간 비교를 위해 카메라와 배율을 고정한다. 하단은 자연스럽게 가슴에서 자른다.
      card.drawImage(source.canvas, 0, 0, WIDTH, HEIGHT);
      const margins = inkBounds(card);
      if (margins.top < 4) throw new Error("표정 카드의 머리 위 여백이 부족해요.");
      return margins;
    }
    const ink = inkBounds(source);
    if (Math.min(ink.left, ink.right, ink.top, ink.bottom) < 2) {
      camera.zoom *= 0.8;
      camera.updateProjectionMatrix();
      continue;
    }
    const w = width - ink.left - ink.right;
    const h = height - ink.top - ink.bottom;
    const scale = Math.min((WIDTH - 20) / w, (HEIGHT - 24) / h);
    card.drawImage(
      source.canvas,
      (WIDTH - w * scale) / 2 - ink.left * scale,
      (HEIGHT - h * scale) / 2 - ink.top * scale,
      width * scale, height * scale,
    );
    const margins = inkBounds(card);
    if (Math.min(margins.left, margins.right, margins.top, margins.bottom) < 8) {
      throw new Error("손끝이나 발이 카드 가장자리에 너무 가까워요.");
    }
    return margins;
  }
  throw new Error("포즈 전체가 촬영 범위에 들어오지 않아요.");
}

function finishCard(card: CanvasRenderingContext2D, kind: Kind, bottom: number) {
  card.save();
  card.globalCompositeOperation = "destination-over";
  if (kind !== "expression") {
    card.save();
    // 작은 카드에서도 밝은 소매와 손가락이 배경에 묻히지 않게 실루엣 바깥에만 가는 음영을 둔다.
    card.shadowColor = "rgba(35, 30, 60, 0.85)";
    card.shadowBlur = 2.25;
    card.drawImage(card.canvas, 0, 0);
    card.restore();
  }
  if (kind === "pose") {
    card.save();
    card.translate(WIDTH / 2, HEIGHT - bottom);
    card.scale(1, 0.16);
    const shadow = card.createRadialGradient(0, 0, 0, 0, 0, 53);
    shadow.addColorStop(0, "rgba(69, 57, 78, 0.24)");
    shadow.addColorStop(1, "rgba(69, 57, 78, 0)");
    card.fillStyle = shadow;
    card.fillRect(-53, -53, 106, 106);
    card.restore();
  }
  const backdrop = card.createRadialGradient(58, 44, 0, 84, 72, 156);
  const colors = kind === "pose" ? ["#bcc1d3", "#a4aec7", "#8797b7"]
    : kind === "expression" ? ["#fff6ed", "#e6e1e5", "#c7cada"] : ["#ced1ec", "#a9b1d0", "#8595b6"];
  backdrop.addColorStop(0, colors[0]);
  backdrop.addColorStop(0.65, colors[1]);
  backdrop.addColorStop(1, colors[2]);
  card.fillStyle = backdrop;
  card.fillRect(0, 0, WIDTH, HEIGHT);
  card.restore();
}

function drawSheet(kind: Kind, vrm: VRM, renderer: THREE.WebGLRenderer, scene: THREE.Scene, coveredSkin: CoveredSkinProbe | null, standIn: HTMLImageElement | null) {
  const entries = listCharacterSlotEntries(kind === "hand-left" || kind === "hand-right" ? "hand-pose" : kind);
  const { columns, rows } = GRID[kind];
  if (entries.length !== columns * rows || new Set(entries.map((entry) => entry.id)).size !== entries.length) {
    throw new Error(`${kind} 목록이 달라졌어요. 작업실과 촬영 도구의 격자 규격을 함께 확인하세요.`);
  }
  const sheet = context(columns * WIDTH, rows * HEIGHT);
  const card = context(WIDTH, HEIGHT, true);
  const source = context(WIDTH * SCALE, HEIGHT * SCALE, true);
  if (kind === "expression") poseModel(vrm, "ni_calm_front");
  const portrait = kind === "expression" ? frameModel(vrm, kind, frontOf(vrm).applyAxisAngle(UP, 0.055).setY(0.018).normalize()) : null;
  const side = kind === "hand-left" ? "left" : kind === "hand-right" ? "right" : null;
  const fingers = side ? collectFingerSurface(vrm, side) : null;
  const cells = entries.map((entry, index) => {
    const missing: string[] = [];
    const x = (index % columns) * WIDTH;
    const y = Math.floor(index / columns) * HEIGHT;
    let camera = portrait;
    let direction: THREE.Vector3 | null = null;
    if (side && fingers && entry.apply.kind === "hand-pose") {
      camera = frameCharacterHand(vrm, side, entry.apply.poseType, WIDTH / HEIGHT, fingers);
    } else if (kind === "pose" && entry.apply.kind === "pose") {
      poseModel(vrm, entry.apply.presetId);
      direction = coveredSkin && bodyDirection(vrm, frontOf(vrm), coveredSkin);
      if (!direction) {
        if (!standIn) throw new Error(`어느 방향에서도 옷에 가려질 살갗이 드러나요 (${entry.id}).`);
        sheet.drawImage(standIn, x, y, WIDTH, HEIGHT, x, y, WIDTH, HEIGHT);
        return { id: entry.id, margins: null, missing };
      }
      camera = frameModel(vrm, kind, direction);
    } else if (kind === "expression" && entry.preview.kind === "expression") {
      const { weights } = entry.preview;
      const names = Object.keys(weights);
      for (const name of names) {
        if (!vrm.expressionManager?.getExpression(name)) missing.push(name);
      }
      if ((names.length && names.length === missing.length) || !applyExpressionWeightsToVrm(vrm, { ...weights })) {
        throw new Error(`모델이 이 표정을 지원하지 않아요 (${entry.id}).`);
      }
    } else {
      throw new Error(`카드와 실행 항목이 일치하지 않아요 (${entry.id}).`);
    }
    let margins: ReturnType<typeof inkBounds>;
    try {
      if (!camera) throw new Error("촬영할 방향이 정해지지 않았어요.");
      margins = captureCard(renderer, scene, camera, kind, source, card);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`카드를 촬영하지 못했어요 (${kind} · ${entry.id}). ${detail}`, { cause });
    }
    finishCard(card, kind, margins.bottom);
    sheet.drawImage(card.canvas, x, y);
    return { id: entry.id, margins, missing, direction: direction?.toArray().map((value) => Number(value.toFixed(4))) };
  });
  const webp = sheet.canvas.toDataURL("image/webp", 0.94);
  if (!webp.startsWith("data:image/webp;base64,")) throw new Error("브라우저에서 WebP를 만들 수 없어요.");
  return { kind, columns, rows, width: sheet.canvas.width, height: sheet.canvas.height, cells, webp };
}

/** `standInUrl`은 어느 방향에서도 옷에 가려질 살갗이 드러나는 자세에 대신 넣을 포즈 시트의 주소다. */
export async function renderCharacterPerformanceGallery(url: string, hands = false, standInUrl: string | null = null) {
  if (!/^\/vrm\/[\w/-]+\.vrm$/u.test(url)) throw new Error("승인한 번들 VRM의 로컬 경로만 사용할 수 있어요.");
  const standIn = standInUrl ? new Image() : null;
  if (standIn && standInUrl) {
    standIn.src = standInUrl;
    await standIn.decode();
    if (standIn.width !== GRID.pose.columns * WIDTH || standIn.height !== GRID.pose.rows * HEIGHT) {
      throw new Error("대신 넣을 포즈 시트의 크기가 달라요.");
    }
  }
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(WIDTH * SCALE, HEIGHT * SCALE, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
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
  try {
    const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url);
    const vrm: VRM | undefined = gltf.userData.vrm;
    if (!vrm) throw new Error("VRM 캐릭터를 읽지 못했어요.");
    VRMUtils.combineSkeletons(gltf.scene);
    prepareStudioVrmPortraitSurface(vrm.scene, { bundledUrl: url });
    prepareStudioVrmExpressionContours(vrm);
    if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse((object) => { object.frustumCulled = false; });
    scene.add(vrm.scene);
    const selected: readonly Kind[] = hands ? ["hand-left", "hand-right"] : ["pose", "expression"];
    const coveredSkin = hands ? null : createCoveredSkinProbe(vrm, renderer, scene);
    try {
      return selected.map(kind => drawSheet(kind, vrm, renderer, scene, coveredSkin, standIn));
    } finally {
      coveredSkin?.dispose();
    }
  } finally {
    VRMUtils.deepDispose(scene);
    renderer.dispose();
  }
}
