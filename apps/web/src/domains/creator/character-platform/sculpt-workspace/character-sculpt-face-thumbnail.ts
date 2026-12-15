/**
 * 얼굴 파츠 카드 실제 렌더 썸네일(G11) — 지금 모델의 격리된 머리 복제본에 그 카드를 적용해 카드 종류별 크롭으로 찍는다.
 *
 * 헤어 카드(A-07)와 같은 공유 오프스크린 컨텍스트 · 직렬 큐를 쓰고(`character-sculpt-offscreen-renderer.ts`), 얼굴
 * 카드는 유휴 시간에 한 장씩 그린다. 머리 복제본(`character-face-head-clone.ts`)은 모델(또는 체형 리그)이 바뀔 때만
 * 다시 만들고, 그때 이 모델의 캐시와 GPU 자원을 공유 컨텍스트째 놓는다. 셰이딩은 모델 재질 그대로(현재 아트 스타일의
 * 툰)이고 조명 · 톤 매핑은 뷰포트 기본(아침 조명, ACES)을 얼굴 기준 방향으로 옮겨 쓴다.
 *
 * 캐시 키 = 요청 키(모델 · 카드 · 적용 값 · 기준 얼굴) + 스타일 해시(라이브 재질). 라이브 재질이 바뀌면(아트 스타일 ·
 * 피부색) 2초 간격 점검이 스타일 개정을 올리고, 화면에 보이는 카드만 다시 요청한다.
 */
import * as THREE from "three";

import { applyCharacterFaceHeadScale, applyCharacterFaceHeadState, buildCharacterFaceHeadClone, type CharacterFaceHeadCloneBuild } from "./character-face-head-clone";
import { characterFaceHeadStyleSignature } from "./character-face-head-materials";
import {
  bumpCharacterFaceRenderStyleRevision,
  readCharacterFaceRenderSource,
  subscribeCharacterFaceRenderSource,
  type CharacterFaceRenderSource,
} from "./character-face-render-source";
import { CHARACTER_FACE_THUMBNAIL_SIZE, characterFaceCrop, type CharacterFaceCrop } from "./character-face-thumbnail-crop";
import {
  CHARACTER_SHAPER_OFFSCREEN_CANCELLED,
  CharacterShaperThumbnailCache,
  acquireCharacterShaperOffscreenRenderer,
  encodeCharacterShaperCanvas,
  enqueueCharacterShaperOffscreenJob,
  resetCharacterShaperOffscreenRenderer,
} from "./character-sculpt-offscreen-renderer";

import type { CharacterFaceRenderRequest } from "./character-face-render-plan";

type CharacterFaceThumbnailResult =
  | { readonly status: "rendered"; readonly url: string }
  | { readonly status: "unsupported"; readonly reason: string }
  | { readonly status: "failed" }
  | { readonly status: "cancelled" };

/** 한 모델의 얼굴 카드는 60장이다. 한 모델 전체와 스타일 한 번 바뀐 분량이 들어가게 잡는다. */
const CACHE_LIMIT = 96;
const STYLE_POLL_MS = 2_000;
const CLONE_FAILED = "이 모델의 머리를 카드용으로 복제하지 못해 얼굴 카드를 도해로 보여 줘요.";
const FOV_DEG = 18;
const PERFORMANCE_MARK = "character-face-thumbnail";

/** 뷰포트 기본(아침) 조명을 얼굴 기준 방향(오른쪽 · 위 · 앞)으로 옮긴 값. */
const LIGHTS = Object.freeze({
  ambient: { intensity: 0.68 * 0.9, color: "#ffffff" },
  hemisphere: { intensity: 0.16, sky: "#fff8ef", ground: "#566070" },
  directional: [
    { intensity: 1.32, color: "#ffffff", right: 2.8, up: 4.2, front: 3.6 },
    { intensity: 0.54 * 0.9, color: "#f7d8c4", right: -3.2, up: 2.6, front: 2.1 },
    { intensity: 0.42 * 0.8, color: "#cfdcff", right: -1.6, up: 3.4, front: -3.2 },
  ],
});

interface ActiveHead {
  readonly modelKey: string;
  readonly build: CharacterFaceHeadCloneBuild;
  readonly scene: THREE.Scene | null;
  /** 복제 재질을 만든 시점의 스타일 해시. */
  materialsSignature: string;
  /** 카드에 마지막으로 알린 스타일 해시. */
  publishedSignature: string;
}

const cache = new CharacterShaperThumbnailCache(CACHE_LIMIT);
let active: ActiveHead | null = null;
let stylePoll: ReturnType<typeof setInterval> | null = null;
let unsubscribe: (() => void) | null = null;

function mark(name: string, start: number): void {
  if (typeof performance === "undefined" || typeof performance.measure !== "function") return;
  try {
    performance.measure(`${PERFORMANCE_MARK}:${name}`, { start, end: performance.now() });
  } catch {
    // 측정 실패는 렌더와 무관하다.
  }
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function stopStylePoll(): void {
  if (stylePoll !== null) clearInterval(stylePoll);
  stylePoll = null;
}

function startStylePoll(): void {
  if (stylePoll !== null || typeof setInterval !== "function") return;
  stylePoll = setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    const head = active;
    if (!head || head.build.status !== "ready") return;
    const signature = characterFaceHeadStyleSignature(head.build.clone.meshPairs);
    if (signature === head.publishedSignature) return;
    head.publishedSignature = signature;
    bumpCharacterFaceRenderStyleRevision();
  }, STYLE_POLL_MS);
}

/** 그리는 도중이 아닐 때(큐 안에서) 지금 머리를 버린다. 모델 캐시 · 공유 컨텍스트의 이 모델 자원도 함께 놓는다. */
function dropActiveHead(): void {
  const head = active;
  if (!head) return;
  active = null;
  stopStylePoll();
  if (head.build.status === "ready") head.build.clone.dispose();
  cache.clear();
  resetCharacterShaperOffscreenRenderer();
}

function ensureSourceSubscription(): void {
  if (unsubscribe) return;
  unsubscribe = subscribeCharacterFaceRenderSource(() => {
    const source = readCharacterFaceRenderSource();
    if (!active || (source && source.modelKey === active.modelKey)) return;
    void enqueueCharacterShaperOffscreenJob(() => {
      const current = readCharacterFaceRenderSource();
      if (active && (!current || current.modelKey !== active.modelKey)) dropActiveHead();
    });
  });
}

function createLitScene(head: THREE.Object3D, frontSign: 1 | -1, normalizedHead: THREE.Object3D): THREE.Scene {
  const scene = new THREE.Scene();
  scene.add(head);
  scene.add(new THREE.AmbientLight(LIGHTS.ambient.color, LIGHTS.ambient.intensity));
  scene.add(new THREE.HemisphereLight(LIGHTS.hemisphere.sky, LIGHTS.hemisphere.ground, LIGHTS.hemisphere.intensity));
  const toWorld = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(normalizedHead.matrixWorld);
  const right = toWorld(frontSign, 0, 0);
  const up = toWorld(0, 1, 0);
  const front = toWorld(0, 0, frontSign);
  for (const light of LIGHTS.directional) {
    const directional = new THREE.DirectionalLight(light.color, light.intensity);
    directional.position.copy(right).multiplyScalar(light.right).addScaledVector(up, light.up).addScaledVector(front, light.front);
    scene.add(directional);
  }
  return scene;
}

function headFor(source: CharacterFaceRenderSource): ActiveHead {
  if (active?.modelKey === source.modelKey) return active;
  dropActiveHead();
  const start = now();
  let build: CharacterFaceHeadCloneBuild;
  try {
    build = buildCharacterFaceHeadClone(source.vrm, source.faceController);
  } catch (error) {
    // 예상하지 못한 모델 구조는 이 모델 동안 도해로 고정한다(카드마다 다시 시도하며 경고를 쌓지 않게).
    console.warn("[character-shaper] 얼굴 카드용 머리 복제본을 만들지 못해 도해를 유지해요.", error);
    build = { status: "unsupported", reason: CLONE_FAILED };
  }
  mark("clone", start);
  const scene = build.status === "ready"
    ? createLitScene(build.clone.root, build.clone.landmarks.frontSign, build.clone.normalizedHead)
    : null;
  const signature = build.status === "ready" ? characterFaceHeadStyleSignature(build.clone.meshPairs) : "";
  active = { modelKey: source.modelKey, build, scene, materialsSignature: signature, publishedSignature: signature };
  if (build.status === "ready") startStylePoll();
  return active;
}

/** 머리 본 로컬 크롭을 월드 카메라로. 화면 비율 · 시야각에 맞춰 틀 전체가 들어오는 거리를 잡는다. */
export function characterFaceCropCamera(crop: CharacterFaceCrop, headMatrixWorld: THREE.Matrix4, aspect: number): THREE.PerspectiveCamera {
  const linear = new THREE.Matrix3().setFromMatrix4(headMatrixWorld);
  const localDirection = new THREE.Vector3(...crop.viewDirection);
  const localUp = new THREE.Vector3(...crop.up);
  const localRight = new THREE.Vector3().crossVectors(localUp, localDirection).normalize();
  const target = new THREE.Vector3(...crop.target).applyMatrix4(headMatrixWorld);
  const direction = localDirection.clone().applyMatrix3(linear).normalize();
  const up = localUp.clone().applyMatrix3(linear).normalize();
  const halfHeight = localUp.clone().multiplyScalar(crop.halfHeight).applyMatrix3(linear).length();
  const halfWidth = localRight.clone().multiplyScalar(crop.halfWidth).applyMatrix3(linear).length();
  const depth = localDirection.clone().multiplyScalar(crop.depthRadius).applyMatrix3(linear).length();
  const distance = Math.max(halfHeight, halfWidth / aspect) / Math.tan(THREE.MathUtils.degToRad(FOV_DEG / 2));
  const camera = new THREE.PerspectiveCamera(FOV_DEG, aspect, Math.max(distance * 0.05, distance - depth * 2.5), distance + depth * 3);
  camera.position.copy(target).addScaledVector(direction, distance);
  camera.up.copy(up);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  return camera;
}

async function renderNow(head: ActiveHead, request: CharacterFaceRenderRequest): Promise<string | null> {
  if (head.build.status !== "ready" || !head.scene) return null;
  const renderer = acquireCharacterShaperOffscreenRenderer(CHARACTER_FACE_THUMBNAIL_SIZE);
  if (!renderer) return null;
  const start = now();
  const { clone } = head.build;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // 크롭은 카드 슬롯의 기준 얼굴(얼굴형 카드는 배율 1)로 고정해 같은 슬롯의 카드끼리 같은 틀에서 비교된다.
  applyCharacterFaceHeadScale(clone, request.base.face);
  const aspect = CHARACTER_FACE_THUMBNAIL_SIZE.width / CHARACTER_FACE_THUMBNAIL_SIZE.height;
  const camera = characterFaceCropCamera(characterFaceCrop(request.kind, clone.landmarks, aspect), clone.normalizedHead.matrixWorld, aspect);
  const restore = applyCharacterFaceHeadState(clone, request.state);
  try {
    // 공유 preserveDrawingBuffer WebGLRenderer 잔상으로 인한 얼굴 이중 겹침 방지
    renderer.clear(true, true, true);
    renderer.render(head.scene, camera);
  } finally {
    restore();
  }
  mark("render", start);
  const url = await encodeCharacterShaperCanvas(renderer.domElement);
  // 카드 한 장 전체(배율 · 조형 · 그리기 · PNG 인코딩) 시간. 브라우저 측정은 이 항목으로 잰다.
  mark("card", start);
  return url;
}

function settle(url: string | null): CharacterFaceThumbnailResult {
  return url ? { status: "rendered", url } : { status: "failed" };
}

/**
 * 얼굴 카드 썸네일. 시작 전에 `signal` 이 abort 되면(카드가 화면 밖으로 나감) 그리지 않고 cancelled. 지금 셰이퍼 모델과
 * 요청 모델이 다르면 cancelled, 머리 복제본을 만들 수 없는 모델이면 unsupported(이유 포함)다.
 */
export async function renderCharacterFaceThumbnail(
  request: CharacterFaceRenderRequest,
  signal?: AbortSignal,
): Promise<CharacterFaceThumbnailResult> {
  ensureSourceSubscription();
  if (active?.modelKey === request.modelKey) {
    if (active.build.status === "unsupported") return { status: "unsupported", reason: active.build.reason };
    const hit = cache.get(`${request.key}|${active.publishedSignature}`);
    if (hit) return settle(await hit);
  }
  const result = await enqueueCharacterShaperOffscreenJob(async (): Promise<CharacterFaceThumbnailResult> => {
    const source = readCharacterFaceRenderSource();
    if (!source || source.modelKey !== request.modelKey) return { status: "cancelled" };
    const head = headFor(source);
    if (head.build.status === "unsupported") return { status: "unsupported", reason: head.build.reason };
    const signature = characterFaceHeadStyleSignature(head.build.clone.meshPairs);
    if (signature !== head.materialsSignature) {
      head.build.clone.refreshMaterials();
      head.materialsSignature = signature;
    }
    head.publishedSignature = signature;
    const key = `${request.key}|${signature}`;
    const hit = cache.get(key);
    if (hit) return settle(await hit);
    const pending = renderNow(head, request).catch((error: unknown) => {
      console.warn("[character-shaper] 얼굴 카드 썸네일을 그리지 못해 도해를 유지해요.", error);
      return null;
    });
    cache.set(key, pending);
    const url = await pending;
    // 실패한 렌더는 캐시에 남기지 않아 다음에 보일 때 다시 시도한다.
    if (!url) cache.delete(key);
    return settle(url);
  }, { signal, idle: true });
  return result === CHARACTER_SHAPER_OFFSCREEN_CANCELLED ? { status: "cancelled" } : result;
}
