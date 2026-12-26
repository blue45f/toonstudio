/**
 * pnpm exec tsx scripts/verify-studio-cast-framing.mts [--json]
 * 공개 GLB만 읽는다. 가로로 분리된 실루엣과 프레임 여백을 검사하며 배경의 깊이 가림은 다루지 않는다.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { LoadingManager, Matrix4, MeshStandardMaterial, PerspectiveCamera, Vector3 } from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import { createStudioBg3dThreePoseController } from "../apps/web/src/domains/creator/bg3d/studio-background-3d-rig";
import { disposeObject3DResources } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-geometry-manifold-utils";
import { placeStudioBg3dImportedModel } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-import-placement";
import { measureStudioBg3dPlacementAsset } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-model-metric-placement";
import { fitStudioStageInitialCamera } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-stage-import";
import { readStageArmContact } from "../apps/web/src/domains/creator/bg3d/studio-stage-arm-contact";
import { prepareStageFaceOffsets } from "../apps/web/src/domains/creator/bg3d/studio-stage-face-offsets";
import { prepareStageHandSurface } from "../apps/web/src/domains/creator/bg3d/studio-stage-hand-surface";
import { WEBTOON_STAGE_FOLDER } from "../apps/web/src/domains/creator/bg3d/studio-stage-illustrated-models";
import { findStageWebtoonSkin } from "../apps/web/src/domains/creator/bg3d/studio-stage-seat-support";
import {
  inWebtoonScreenOrder, WEBTOON_STAGE_CAST, WEBTOON_STAGE_SCENES, webtoonStageModel,
  type StudioWebtoonScene, type WebtoonStageActor,
} from "../apps/web/src/domains/creator/bg3d/studio-stage-webtoon-scenes";

// tsx가 앱 TS를 CommonJS로 불러오므로 같은 Three 인스턴스를 쓰는 로더로 뼈대와 메시를 구성한다.
const { GLTFLoader } = createRequire(import.meta.url)("three-stdlib") as typeof import("three-stdlib");
const publicRoot = join(dirname(fileURLToPath(import.meta.url)), "../apps/web/public");
const profiles = ["desktop", "mobile"] as const;
const cardAspect = 960 / 612;
const ratios = {
  "960×612": cardAspect, "9:16": 9 / 16, "4:5": 4 / 5, "1:1": 1,
  "375×812": 375 / 812, "948×720": 948 / 720, "340×256": 340 / 256,
};
const edges = ["왼쪽", "오른쪽", "위", "아래"];
type Profile = typeof profiles[number];
type Model = { vertices: (poseId: string) => Shape; dispose: () => void };
type Shape = { points: Float64Array; floor: number; placement: Matrix4 };
type Frame = { scene: string; ratio: string; profile: Profile };
type Box = { actor: string; seat: number; margins: number[] };
type Extent = Frame & { value: number; label: string };
const percent = (n: number) => (100 * n).toFixed(4) + "%";

async function openActor(actor: WebtoonStageActor, profile: Profile): Promise<Model> {
  const entry = webtoonStageModel(actor, profile);
  const { assetUrl, defaultHeightMeters } = entry;
  if (assetUrl !== `${WEBTOON_STAGE_FOLDER}/${actor}-${profile}.glb` || !defaultHeightMeters) {
    throw new Error("공개 배역의 원본 경로와 키를 확인하세요.");
  }
  const bytes = await readFile(join(publicRoot, assetUrl));
  if (bytes.length !== entry.byteLength || createHash("sha256").update(bytes).digest("hex") !== entry.sha256) {
    throw new Error("GLB와 카탈로그의 크기 또는 SHA-256이 다릅니다.");
  }
  // 텍스처와 외부 참조를 읽지 않고 원본의 메시·스킨·바인드 행렬만 디코딩한다.
  const manager = new LoadingManager().setURLModifier(() => { throw new Error("원격 리소스는 허용하지 않습니다."); });
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: "geometry-only", loadMaterial: () => Promise.resolve(new MeshStandardMaterial()) }));
  const { scene: root } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  // 편집기의 허리 접촉 위치와 옷에 따른 팔 각도는 검증된 원본에만 등록된다.
  const contentHash = "sha256:" + entry.sha256;
  prepareStageHandSurface(root, contentHash);
  prepareStageFaceOffsets(root, contentHash);
  const skin = findStageWebtoonSkin(root);
  if (!skin) throw new Error("웹툰 인물의 스킨이나 발 관절이 없습니다.");
  if (!readStageArmContact(skin.body.geometry)) throw new Error("배역의 팔과 몸 사이 간격을 읽지 못했습니다.");
  const rig = createStudioBg3dThreePoseController(root);
  const bounds = measureStudioBg3dPlacementAsset(root);
  const mesh = skin.body, point = new Vector3();
  const cache = new Map<string, Shape>();
  return {
    vertices(poseId) {
      const cached = cache.get(poseId);
      if (cached) return cached;
      rig.restoreRestPose();
      const placed = placeStudioBg3dImportedModel(
        { id: actor, modelId: entry.id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        { root, normalizationScale: 1, joints: rig.joints }, undefined,
        { classification: "character", poseId, heightMeters: defaultHeightMeters }, bounds,
      );
      if (!placed.pose?.joints.length) throw new Error(`${poseId} 포즈를 적용하지 못했습니다.`);
      rig.applyFromRestPose(placed.pose);
      root.updateMatrixWorld(true);
      const points = new Float64Array(3 * mesh.geometry.getAttribute("position").count);
      let floor = Infinity;
      for (let i = 0; i < points.length; i += 3) {
        mesh.getVertexPosition(i / 3, point).applyMatrix4(mesh.matrixWorld).toArray(points, i);
        floor = Math.min(floor, point.y);
      }
      const placement = new Matrix4().makeScale(...placed.scale).setPosition(...placed.position);
      const shape = { points, floor, placement };
      cache.set(poseId, shape);
      return shape;
    },
    dispose() { mesh.skeleton.dispose(); disposeObject3DResources(root); },
  };
}

function prepare(scene: StudioWebtoonScene) {
  const members = inWebtoonScreenOrder(scene, scene.members.filter(m => m.poseId));
  if (!members.length || members.length > 2) throw new Error(`${scene.id} 배역 자리는 한두 개여야 합니다.`);
  const views = Object.entries(ratios).map(([ratio, aspect]) => {
    const view = fitStudioStageInitialCamera(scene.withCast, aspect);
    if (!view) throw new Error(`${scene.id} ${ratio} 카메라를 맞출 수 없습니다.`);
    const camera = new PerspectiveCamera(view.fovDegrees, aspect, view.nearClip);
    camera.position.fromArray(view.position);
    camera.lookAt(...view.target);
    camera.zoom = view.zoom ?? 1;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return { ratio, projection: camera.projectionMatrix.multiply(camera.matrixWorldInverse), boxes: [] as Box[] };
  });
  const { position, target, fovDegrees } = scene.withCast;
  const camera = new PerspectiveCamera();
  camera.position.fromArray(position);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  const guide = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  // 앱의 5.5% 기준선을 양쪽에 둔 실제 프러스텀. 화면 안쪽에 들어왔는지는 아래에서 별도로 검증한다.
  return { scene, members, views, guide, worldToCamera: camera.matrixWorldInverse, v: Math.tan(fovDegrees * Math.PI / 360) * 0.89 };
}

type Plan = ReturnType<typeof prepare>;
function measure(plan: Plan, actor: WebtoonStageActor, model: Model) {
  const { guide: g, worldToCamera, v } = plan;
  const h = v * cardAspect, p = new Vector3();
  for (const [seat, member] of plan.members.entries()) {
    const { points, floor, placement } = model.vertices(member.poseId!);
    const anchor = new Matrix4().makeRotationY(member.rotationYRadians).setPosition(...member.positionOffset);
    // 카드의 바닥 원점과 실제 편집기의 중심 보정 배치가 모두 안전하도록 두 경계를 합친다.
    for (const offset of [new Matrix4().makeTranslation(0, -floor, 0), placement]) {
      const matrix = worldToCamera.clone().multiply(anchor).multiply(offset);
      for (let i = 0; i < points.length; i += 3) {
        const { x, y, z } = p.fromArray(points, i).applyMatrix4(matrix);
        g[0] = Math.min(g[0], x);
        g[1] = Math.max(g[1], x);
        g[2] = Math.min(g[2], x - h * z);
        g[3] = Math.max(g[3], x + h * z);
        g[4] = Math.min(g[4], y - v * z);
        g[5] = Math.max(g[5], y + v * z);
      }
    }
    const world = anchor.multiply(placement);
    for (const { projection, boxes } of plan.views) {
      const clip = projection.clone().multiply(world);
      let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity;
      for (let i = 0; i < points.length; i += 3) {
        const { x, y, z } = p.fromArray(points, i).applyMatrix4(clip);
        if (!(z >= -1 && z <= 1)) throw new Error("정점이 카메라의 앞뒤 촬영 범위를 벗어났습니다.");
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.max(top, y);
        bottom = Math.min(bottom, y);
      }
      const margins = [1 + left, 1 - right, 1 - top, 1 + bottom].map(n => n / 2);
      if (!margins.every(Number.isFinite)) throw new Error("투영 위치를 계산하지 못했습니다.");
      boxes.push({ actor, seat, margins });
    }
  }
}

function describe(item: Extent) {
  return `${item.scene} · ${item.profile} · ${item.ratio} · ${item.label} ${percent(item.value)}`;
}

export async function verifyStudioCastFraming(
  scenes: readonly StudioWebtoonScene[] = WEBTOON_STAGE_SCENES,
  cast: readonly WebtoonStageActor[] = WEBTOON_STAGE_CAST,
  load = openActor,
) {
  if (!scenes.length || !cast.length || new Set(cast).size !== cast.length || new Set(scenes.map(s => s.id)).size !== scenes.length) {
    throw new Error("배역과 장면 목록에 누락이나 중복이 있습니다.");
  }
  const plans = scenes.map(prepare), issues: string[] = [];
  let views = 0, pairs = 0, belowMargin = 0, overlaps = 0;
  let minimumMargin: Extent | undefined, minimumGap: Extent | undefined;
  for (const profile of profiles) {
    for (const actor of cast) {
      let current = "GLB", model: Model | undefined;
      try {
        model = await load(actor, profile);
        for (const plan of plans) {
          current = plan.scene.id;
          measure(plan, actor, model);
        }
      } catch (error) {
        throw new Error(`${current} · ${profile} · ${actor} 측정 실패. ${error instanceof Error ? error.message : "모델을 확인하세요."}`, { cause: error });
      } finally {
        model?.dispose();
      }
    }
    for (const plan of plans) for (const { ratio, boxes } of plan.views) {
      const frame = { scene: plan.scene.id, profile, ratio };
      let worstMargin: Extent | undefined, worstGap: Extent | undefined;
      for (const { actor, seat, margins } of boxes) {
        views++;
        const value = Math.min(...margins);
        if (value < 0.05) belowMargin++;
        if (!worstMargin || value < worstMargin.value) {
          const label = `${seat + 1}번 ${actor} · ${edges[margins.indexOf(value)]} 여백`;
          worstMargin = { ...frame, value, label };
        }
        if (seat !== 0) continue;
        for (const other of boxes) {
          if (other.seat !== 1 || actor === other.actor) continue;
          pairs++;
          // 경계 상자가 분리되면 두 배우의 실루엣도 겹치지 않는다.
          const gap = margins[1] + other.margins[0] - 1;
          if (gap <= 0) overlaps++;
          if (!worstGap || gap < worstGap.value) worstGap = { ...frame, value: gap, label: `${actor}·${other.actor} 가로 간격` };
        }
      }
      if (worstMargin && worstMargin.value < 0.05) issues.push(`${describe(worstMargin)}. 여백을 5% 이상 확보하세요.`);
      if (worstGap && worstGap.value <= 0) issues.push(`${describe(worstGap)}. 배역 자리를 벌려 주세요.`);
      if (worstMargin && (!minimumMargin || worstMargin.value < minimumMargin.value)) minimumMargin = worstMargin;
      if (worstGap && (!minimumGap || worstGap.value < minimumGap.value)) minimumGap = worstGap;
      boxes.length = 0;
    }
  }
  for (const { scene, guide } of plans) {
    const measured = guide.map((v, i) => (i % 2 ? Math.ceil(v * 10000) : Math.floor(v * 10000)) / 10000);
    if (!measured.every((value, i) => value === scene.withCast.castGuide?.[i])) {
      issues.push(`${scene.id} · castGuide 불일치. 장면과 포즈를 확인하세요. 실측값 [${measured.join(", ")}]`);
    }
  }
  return {
    scenes: plans.length, seats: plans.reduce((n, p) => n + p.members.length, 0),
    actors: cast.length, profiles: profiles.length, ratios: Object.keys(ratios).length,
    guideValues: plans.length * 6, views, pairs, belowMargin, overlaps, minimumMargin, minimumGap, issues,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = "pnpm exec tsx scripts/verify-studio-cast-framing.mts";
  try {
    const args = process.argv.slice(2);
    if (args.some(arg => arg !== "--json")) throw new Error(`사용법 · ${command} [--json]`);
    const stats = await verifyStudioCastFraming();
    if (args.includes("--json")) console.log(JSON.stringify(stats));
    else {
      console.log(`${stats.scenes}장면 · ${stats.seats}자리 · ${stats.actors}명 · 구도 ${stats.views}건 · 조합 ${stats.pairs}건`);
      if (stats.minimumMargin) console.log("최소 여백", describe(stats.minimumMargin));
      if (stats.minimumGap) console.log("최소 간격", describe(stats.minimumGap));
      for (const issue of stats.issues) console.error(issue);
    }
    if (stats.issues.length) throw new Error(`구도 오류 ${stats.issues.length}개 항목을 확인하세요.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "배역 구도를 확인할 수 없습니다.");
    console.error(`장면 정의와 원본 GLB를 확인한 뒤 ${command} 명령을 다시 실행하세요.`);
    process.exitCode = 1;
  }
}
