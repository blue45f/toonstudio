/** 로컬 촬영 전용. 원고를 열지 않고 실제 편집기의 카메라·배치·관절·바닥을 재현한다. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { createStudioBg3dThreePoseController } from "../../src/domains/creator/bg3d/studio-background-3d-rig";
import { disposeObject3DResources } from "../../src/domains/creator/bg3d/studio-bg3d-geometry-manifold-utils";
import { placeStudioBg3dImportedModel } from "../../src/domains/creator/bg3d/studio-bg3d-import-placement";
import { loadStudioBg3dMeshoptDecoder } from "../../src/domains/creator/bg3d/studio-bg3d-meshopt";
import { applyStudioBg3dRuntimeAssetQuality } from "../../src/domains/creator/bg3d/studio-bg3d-runtime-asset-quality";
import { planStageBundleLayout } from "../../src/domains/creator/bg3d/studio-stage-bundle-layout";
import { attachStageCaseNote } from "../../src/domains/creator/bg3d/studio-stage-case-note";
import { attachStageConeStand, shouldShowStageConeStand } from "../../src/domains/creator/bg3d/studio-stage-cone-stand";
import { prepareStageFaceOffsets } from "../../src/domains/creator/bg3d/studio-stage-face-offsets";
import { prepareStageHandSurface } from "../../src/domains/creator/bg3d/studio-stage-hand-surface";
import { stageBundlePreview, stageLocationPreview, WEBTOON_STAGE_FOLDER } from "../../src/domains/creator/bg3d/studio-stage-illustrated-models";
import {
  resolveGenreStarterBundleSpawnPlan, selectableStageLocations, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
} from "../../src/domains/creator/bg3d/studio-stage-mcp-asset-packs";
import { createStudioStagePaving } from "../../src/domains/creator/bg3d/studio-stage-paving";
import { STAGE_SKY_BY_ID, studioStageBackdrop } from "../../src/domains/creator/bg3d/studio-stage-sky";
import { createStudioStageScenery } from "../../src/domains/creator/bg3d/studio-stage-surroundings";
import {
  chooseWebtoonStageActor, inWebtoonScreenOrder, planWebtoonStageScene,
  WEBTOON_STAGE_CAST, WEBTOON_STAGE_SCENES, webtoonStageIllustration,
  type StudioWebtoonScene, type WebtoonStageActor,
} from "../../src/domains/creator/bg3d/studio-stage-webtoon-scenes";

import {
  drawStudioPortraits, inspectStudioPortraits, PORTRAIT_EDGE, PORTRAIT_SHEET_BYTES, selectStudioPortraitGallery,
} from "./studio-portrait-illustrations";
import {
  drawStudioPoseTile, inspectStudioPoseSheet, POSE_SHEET_BYTES, POSE_TILE_HEIGHT, POSE_TILE_WIDTH, selectStudioPoseGallery,
} from "./studio-pose-illustrations";

import type { StageSpawnSpec } from "../../src/domains/creator/bg3d/studio-stage-actor-spawner";

const WIDTH = 960, HEIGHT = 612;
const MAX_THUMBNAIL = 48 * 1024, MAX_SHOT = 96 * 1024, MAX_COMPOSITE = 160 * 1024;
type Member = ReturnType<typeof planWebtoonStageScene>[number];

function light(scene: THREE.Scene, { atmosphere, scenery }: Pick<StudioWebtoonScene, "atmosphere" | "scenery">, depth?: number) {
  if (scenery === "plain") throw new Error("장면의 원경을 지정하세요.");
  const sky = STAGE_SKY_BY_ID[atmosphere];
  const fog = studioStageBackdrop(atmosphere, scenery, depth);
  scene.fog = new THREE.Fog(fog.fogColor, fog.fogNear, fog.fogFar);
  const [r, g, b] = sky.zenith;
  const gradient = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      lo: { value: new THREE.Color(sky.clearColor) },
      hi: { value: new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace) },
    },
    vertexShader: "varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `uniform vec3 lo, hi; varying vec3 v;
      void main() {
        vec3 dir = normalize(v);
        gl_FragColor = vec4(mix(lo,hi,smoothstep(-.055,.22,dir.y+.12*dir.x)),1.);
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(55, 36, 20), gradient));
  const geometry = new THREE.BufferGeometry();
  const { positions, colors, indices } = createStudioStageScenery(scenery, atmosphere);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
  studioLighting(scene, sky.floor, createStudioStagePaving(scenery));
}

function studioLighting(scene: THREE.Scene, color: string, map: THREE.Texture | null) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(66, 66),
    new THREE.MeshStandardMaterial({ color, roughness: 1, map }));
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.003;
  plane.receiveShadow = true;
  scene.add(plane);
  const key = characterLighting(scene);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow, { bias: -0.00015, normalBias: 0.007, radius: 3.3 });
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.2, far: 19 });
  key.shadow.camera.updateProjectionMatrix();
}

function characterLighting(scene: THREE.Scene) {
  const key = new THREE.DirectionalLight(0xffe5c6, 1.8);
  const fill = new THREE.DirectionalLight(0xd5e3ff, 0.93);
  key.position.set(-3.2, 5.8, 3.2);
  fill.position.set(2, 1.2, -2);
  scene.add(key, fill, new THREE.HemisphereLight(0xfffbfa, 0xffe8d7, 1.63));
  return key;
}

async function loadMember(scene: THREE.Scene, loader: GLTFLoader, { entry }: StageSpawnSpec, detail?: "pose" | "portrait") {
  // CLI가 기기별 GLB 검증을 통과한 사본만 한 번씩 제공한다.
  const response = await fetch(entry.assetUrl);
  if (!response.ok) throw new Error(`장면 모델을 읽지 못했어요 (${entry.id}).`);
  const { scene: root } = await loader.parseAsync(await response.arrayBuffer(), "");
  // 편집기 GLTF 로더와 같은 순서로 손 표면과 허리 접촉 거리를 준비한 뒤 관절을 읽는다.
  if (detail) prepareStageHandSurface(root, "sha256:" + entry.sha256);
  if (detail === "portrait") prepareStageFaceOffsets(root, "sha256:" + entry.sha256);
  applyStudioBg3dRuntimeAssetQuality(root, {
    castShadow: true, receiveShadow: true,
    verifiedModel: { id: entry.id, contentHash: "sha256:" + entry.sha256 },
  });
  const group = new THREE.Group().add(root);
  scene.add(group);
  const rig = createStudioBg3dThreePoseController(root);
  const casting = entry.kind === "rigged-character";
  let releaseStand: (() => void) | undefined;
  let releaseNote: (() => void) | undefined;
  return {
    group,
    place({ positionOffset, rotationYRadians, poseId }: StageSpawnSpec) {
      // 다른 자리에 같은 모델을 다시 놓을 때 이전 자세와 스케일을 측정에 섞지 않는다.
      releaseNote?.();
      releaseNote = undefined;
      releaseStand?.();
      releaseStand = undefined;
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      group.scale.setScalar(1);
      rig.restoreRestPose();
      group.updateMatrixWorld(true);
      const placed = placeStudioBg3dImportedModel(
        { id: entry.id, modelId: entry.id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        { root, normalizationScale: 1, joints: rig.joints }, undefined, {
          heightMeters: entry.defaultHeightMeters ?? entry.furnitureHeightMeters,
          classification: casting ? "character" : "prop", position: positionOffset, rotationYRadians,
          poseId: casting ? poseId : undefined, relaxedPose: casting,
        },
      );
      if (casting && !placed.pose?.joints.length) throw new Error(`배역의 포즈를 적용하지 못했어요 (${entry.id}).`);
      releaseNote = attachStageCaseNote(root, "sha256:" + entry.sha256) ?? undefined;
      if (shouldShowStageConeStand("sha256:" + entry.sha256, placed)) releaseStand = attachStageConeStand(root);
      rig.applyFromRestPose(placed.pose);
      group.position.fromArray(placed.position);
      group.rotation.set(...placed.rotation);
      group.scale.fromArray(placed.scale);
      group.visible = true;
    },
  };
}

function canvas(width: number, height: number, alpha = false) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  const ctx = element.getContext("2d", { alpha, colorSpace: "srgb", willReadFrequently: true });
  if (!ctx) throw new Error("장면 합성용 캔버스를 만들 수 없어요.");
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

async function encode(url: string, target: HTMLCanvasElement, limit: number, pixels?: number) {
  for (const quality of [0.94, 0.91, 0.88, 0.85, 0.82, 0.79, 0.76, 0.73]) {
    const blob = await new Promise<Blob | null>(done => target.toBlob(done, "image/webp", quality));
    if (!blob || blob.type !== "image/webp") throw new Error("브라우저의 WebP 지원을 확인하세요.");
    if (blob.size > limit) continue;
    const webp = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("WebP를 읽지 못했어요."));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
    return { url, webp, byteLength: blob.size, quality, pixels };
  }
  throw new Error(`장면의 WebP 용량이 ${limit}바이트를 초과했어요 (${url}).`);
}

type Mask = { actor: WebtoonStageActor; mask: Uint8Array };

/** 그림자와 반투명 가장자리도 배역에 속한다. 압축 전 무대와 달라진 픽셀만 불투명하게 남긴다. */
function isolate(frame: ImageData, empty: Uint32Array, actor: WebtoonStageActor) {
  const data = new Uint32Array(frame.data.buffer);
  const mask = new Uint8Array(data.length);
  let count = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] === empty[i]) data[i] = 0;
    else {
      mask[i] = 1;
      count++;
    }
  }
  if (count < 1500 || count > 120000) throw new Error(`배역 면적이 범위를 벗어났어요 (${actor}, ${count}px).`);
  return { mask, actor, count };
}

function overlap(left: Mask, right: Mask) {
  let xmin = WIDTH, ymin = HEIGHT, xmax = -1, ymax = -1, pixels = 0;
  for (let i = 0; i < left.mask.length; i++) {
    if (!left.mask[i] || !right.mask[i]) continue;
    const x = i % WIDTH, y = Math.floor(i / WIDTH);
    xmin = Math.min(xmin, x);
    ymin = Math.min(ymin, y);
    xmax = Math.max(xmax, x);
    ymax = Math.max(ymax, y);
    pixels++;
  }
  return { left: left.actor, right: right.actor, pixels, xmin, ymin, xmax, ymax };
}

function rendererForCards(width = WIDTH, height = HEIGHT, alpha = false) {
  const renderer = new THREE.WebGLRenderer({ alpha, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !alpha;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

function renderCard(renderer: THREE.WebGLRenderer, scene: THREE.Scene, view: StageSpawnSpec["initialCamera"]) {
  if (!view) throw new Error("장면 카메라가 없어요.");
  const camera = new THREE.PerspectiveCamera(view.fovDegrees, WIDTH / HEIGHT, 0.018, 80);
  camera.position.fromArray(view.position);
  camera.lookAt(...view.target);
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR || !renderer.info.render.triangles) {
    throw new Error("WebGL2 장면 렌더링에 실패했어요.");
  }
}

function releaseCard(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
  scene.traverse(node => {
    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
    if (node instanceof THREE.DirectionalLight) node.shadow.dispose();
  });
  disposeObject3DResources(scene);
  renderer?.dispose();
}

/** 모델은 한 번만 읽고 촬영이 끝난 배역부터 해제한다. 22명 모두 같은 WebGL 컨텍스트를 쓴다. */
async function renderPortraitGallery(id: string) {
  const preset = selectStudioPortraitGallery(id);
  const loader = new GLTFLoader().setMeshoptDecoder(await loadStudioBg3dMeshoptDecoder());
  const files: Awaited<ReturnType<typeof encode>>[] = [];
  const portraits: Awaited<ReturnType<typeof inspectStudioPortraits>> = [];
  const renderer = rendererForCards(PORTRAIT_EDGE * 3, PORTRAIT_EDGE * 3, true);
  try {
    for (const actor of preset.actors) {
      const scene = new THREE.Scene();
      try {
        characterLighting(scene);
        const member = await loadMember(scene, loader, actor, "portrait");
        member.place({ entry: actor.entry, poseId: "relaxed-stand", rotationYRadians: 0 });
        member.group.updateMatrixWorld(true);
        const sheet = canvas(PORTRAIT_EDGE * actor.expressions.length, PORTRAIT_EDGE);
        drawStudioPortraits(renderer, scene, member.group, sheet, actor);
        const file = await encode(`${WEBTOON_STAGE_FOLDER}/expressions/${actor.model}.webp`, sheet.canvas, PORTRAIT_SHEET_BYTES);
        portraits.push(...await inspectStudioPortraits(sheet, actor, file.webp));
        files.push(file);
      } finally {
        releaseCard(scene);
      }
    }
    return { preset, files, portraits, checkedPairs: 0, overlaps: [] };
  } finally {
    renderer.dispose();
  }
}

async function renderPoseGallery(id: string) {
  const preset = selectStudioPoseGallery(id);
  const loader = new GLTFLoader().setMeshoptDecoder(await loadStudioBg3dMeshoptDecoder());
  const files: Awaited<ReturnType<typeof encode>>[] = [];
  const tiles: Awaited<ReturnType<typeof inspectStudioPoseSheet>> = [];
  const sheet = canvas(POSE_TILE_WIDTH * preset.poses.length, POSE_TILE_HEIGHT, true);
  const renderer = rendererForCards(POSE_TILE_WIDTH * 4, POSE_TILE_HEIGHT * 4, true);
  try {
    for (const actor of preset.actors) {
      const scene = new THREE.Scene();
      try {
        characterLighting(scene);
        const member = await loadMember(scene, loader, actor, "pose");
        sheet.clearRect(0, 0, sheet.canvas.width, sheet.canvas.height);
        const shots = preset.poses.map((pose, slot) => {
          member.place({ entry: actor.entry, ...pose });
          return drawStudioPoseTile(renderer, scene, member.group, sheet, slot, pose.poseId);
        });
        const file = await encode(`${WEBTOON_STAGE_FOLDER}/poses/${actor.model}.webp`, sheet.canvas, POSE_SHEET_BYTES);
        const checks = await inspectStudioPoseSheet(actor.model, file.webp, sheet, shots);
        tiles.push(...checks);
        files.push({ ...file, pixels: checks.reduce((sum, tile) => sum + tile.pixels, 0) });
      } finally {
        releaseCard(scene);
      }
    }
    return { preset, files, tiles, checkedPairs: 0, overlaps: [] };
  } finally {
    renderer.dispose();
  }
}

/** 장소와 장르 카드는 원고에 처음 넣을 때의 실제 배치와 구도를 보여 준다. */
async function renderSet(id: string, kind: "location" | "bundle") {
  const preset = kind === "location" ? selectableStageLocations("desktop").find(item => item.id === id)
    : STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES.find(bundle => bundle.id === id);
  if (!preset) throw new Error("촬영할 장소나 묶음을 찾지 못했어요.");
  const items = "assetIds" in preset ? resolveGenreStarterBundleSpawnPlan(id, []) : [preset];
  const plan = planStageBundleLayout(items);
  if (plan.length !== ("assetIds" in preset ? preset.assetIds.length : 1)) throw new Error("장소 배치를 확인하세요.");
  const loader = new GLTFLoader().setMeshoptDecoder(await loadStudioBg3dMeshoptDecoder());
  const scene = new THREE.Scene();
  const renderer = rendererForCards();
  try {
    const camera = plan[0]?.initialCamera;
    if (!camera?.atmosphere || !camera.scenery) throw new Error("장소의 원경이 없어요. " + id);
    light(scene, { atmosphere: camera.atmosphere, scenery: camera.scenery }, camera.bundleFrame?.farDepth);
    for (const item of plan) (await loadMember(scene, loader, item)).place(item);
    renderCard(renderer, scene, camera);
    const small = canvas(WIDTH / 2, HEIGHT / 2);
    small.drawImage(renderer.domElement, 0, 0, small.canvas.width, small.canvas.height);
    const files = [
      await encode(`${WEBTOON_STAGE_FOLDER}/catalog/${id}.webp`, small.canvas, MAX_THUMBNAIL),
      await encode(kind === "location" ? stageLocationPreview(id) : stageBundlePreview(id), renderer.domElement, MAX_SHOT),
    ];
    return { preset, files, checkedPairs: 0, overlaps: [] };
  } finally {
    releaseCard(scene, renderer);
  }
}

export async function renderStudioSceneIllustrations(id: string, kind: "scene" | "bundle" | "location" | "poses" | "expressions") {
  if (kind === "expressions") return renderPortraitGallery(id);
  if (kind === "poses") return renderPoseGallery(id);
  if (kind !== "scene") return renderSet(id, kind);
  const preset = WEBTOON_STAGE_SCENES.find(scene => scene.id === id);
  if (!preset) throw new Error("촬영할 장면을 찾지 못했어요.");
  const plan = planWebtoonStageScene(preset, "desktop", true);
  const set = planWebtoonStageScene(preset, "desktop", false);
  const seats = (members: readonly Member[]) =>
    inWebtoonScreenOrder(preset, members.filter(({ entry }) => entry.kind === "rigged-character"));
  const defaults = seats(plan);
  const count = defaults.length;
  if (count !== 1 && count !== 2) throw new Error("장면마다 배역 자리가 한 개 또는 두 개 필요해요.");
  const loader = new GLTFLoader().setMeshoptDecoder(await loadStudioBg3dMeshoptDecoder());
  const full = canvas(WIDTH, HEIGHT);
  const small = canvas(WIDTH / 2, HEIGHT / 2);
  const cutout = canvas(WIDTH, HEIGHT, true);
  const scene = new THREE.Scene();
  const renderer = rendererForCards();
  try {
    light(scene, preset);
    const actors = new Map<string, Awaited<ReturnType<typeof loadMember>>>();
    for (const item of set) (await loadMember(scene, loader, item)).place(item);

    async function capture(view: Member["initialCamera"], cast: readonly Member[]) {
      if (!view) throw new Error("장면 카메라가 없어요.");
      for (const { group } of actors.values()) group.visible = false;
      for (const item of cast) {
        const model = actors.get(item.entry.id) ?? await loadMember(scene, loader, item);
        actors.set(item.entry.id, model);
        model.place(item);
      }
      renderCard(renderer, scene, view);
      full.drawImage(renderer.domElement, 0, 0);
    }

    const files: Awaited<ReturnType<typeof encode>>[] = [];
    for (const withCast of [false, true]) {
      const { thumbnail, fullSource } = webtoonStageIllustration(id, withCast, null, count);
      if (!fullSource) throw new Error("장면 확대본 경로를 확인하세요.");
      await capture((withCast ? plan : set)[0]?.initialCamera, withCast ? defaults : []);
      small.drawImage(full.canvas, 0, 0, WIDTH / 2, HEIGHT / 2);
      files.push(await encode(thumbnail, small.canvas, MAX_THUMBNAIL));
      files.push(await encode(fullSource, full.canvas, MAX_SHOT));
    }

    // 배경 전용 구도와 다른 배역용 카메라에서 무대를 다시 찍고 모든 교체 카드에 그대로 쓴다.
    const view = plan[0]?.initialCamera;
    await capture(view, []);
    const empty = new Uint32Array(full.getImageData(0, 0, WIDTH, HEIGHT).data.buffer);
    const base = webtoonStageIllustration(id, true, chooseWebtoonStageActor(null, 0, WEBTOON_STAGE_CAST[0]), count);
    const stage = await encode(base.thumbnail, full.canvas, MAX_SHOT);
    files.push(stage);
    const layerLimit = Math.floor((MAX_COMPOSITE - stage.byteLength) / count);
    const left: Mask[] = [];
    const overlaps: ReturnType<typeof overlap>[] = [];
    let checkedPairs = 0;
    for (const seat of [0, 1] as const) {
      if (seat >= count) break;
      for (const actor of WEBTOON_STAGE_CAST) {
        const cast = chooseWebtoonStageActor(null, seat, actor);
        const member = seats(planWebtoonStageScene(preset, "desktop", true, cast))[seat];
        const url = webtoonStageIllustration(id, true, cast, count).layers?.[seat];
        if (!url || !member) throw new Error("배역 자리와 파일 경로가 일치하지 않아요.");
        await capture(view, [member]);
        const frame = full.getImageData(0, 0, WIDTH, HEIGHT);
        const current = isolate(frame, empty, actor);
        if (seat === 0) left.push(current);
        else for (const other of left) {
          const area = overlap(other, current);
          checkedPairs++;
          if (area.pixels) overlaps.push(area);
        }
        cutout.putImageData(frame, 0, 0);
        files.push(await encode(url, cutout.canvas, layerLimit, current.count));
      }
    }
    return { preset, files, checkedPairs, overlaps };
  } finally {
    releaseCard(scene, renderer);
  }
}
