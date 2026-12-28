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

/** 최근에 쓴 모델·카드·스타일 조합만 보관한다. */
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
const visibleCards = new Set<AbortSignal>();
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

/** 새로 보인 카드도 이전 스타일로 찍은 사진을 다시 쓰기 전에 라이브 재질을 확인한다. */
function readStyle(head: ActiveHead): string {
  if (head.build.status !== "ready") return "";
  const signature = characterFaceHeadStyleSignature(head.build.clone.meshPairs);
  if (signature !== head.publishedSignature) {
    head.publishedSignature = signature;
    bumpCharacterFaceRenderStyleRevision();
  }
  return signature;
}

function startStylePoll(): void {
  if (stylePoll !== null || visibleCards.size === 0 || active?.build.status !== "ready" || typeof setInterval !== "function") return;
  stylePoll = setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (active) readStyle(active);
  }, STYLE_POLL_MS);
}

/** 한 카드가 여러 번 보이더라도 현재 화면에서 마지막 카드가 내려가면 재질 검사를 멈춘다. */
function watchVisibleCard(signal: AbortSignal): void {
  if (visibleCards.has(signal)) return;
  visibleCards.add(signal);
  signal.addEventListener("abort", () => {
    visibleCards.delete(signal);
    if (!visibleCards.size) stopStylePoll();
  }, { once: true });
  startStylePoll();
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
    if (!active) return;
    if (source?.modelKey === active.modelKey) {
      if (source.suspended) return stopStylePoll();
      // 같은 모델이 폐기 작업 전에 다시 열렸으면 기존 머리와 검사 주기를 복구한다.
      startStylePoll();
      return;
    }
    stopStylePoll();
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
  // 카드 한 장 전체(배율 · 조형 · 그리기 · 이미지 인코딩) 시간. 브라우저 측정은 이 항목으로 잰다.
  mark("card", start);
  return url;
}

function settle(url: string | null): CharacterFaceThumbnailResult {
  return url ? { status: "rendered", url } : { status: "failed" };
}

/**
 * 카드의 `signal`은 사진이 완성된 뒤에도 화면에 보이는 동안 유지한다.
 * 카드를 닫거나 모델이 바뀌면 진행 중인 인코딩 결과를 버린다.
 */
export async function renderCharacterFaceThumbnail(
  request: CharacterFaceRenderRequest,
  signal?: AbortSignal,
): Promise<CharacterFaceThumbnailResult> {
  const current = (source = readCharacterFaceRenderSource()) =>
    !signal?.aborted && source?.modelKey === request.modelKey && !source.suspended;
  if (!current()) return { status: "cancelled" };
  ensureSourceSubscription();
  if (signal) watchVisibleCard(signal);
  if (active?.modelKey === request.modelKey) {
    if (active.build.status === "unsupported") return { status: "unsupported", reason: active.build.reason };
    const head = active;
    // 처음 보는 카드라면 재질 계산을 큐에서만 한다. 스크롤 중에 취소된 카드의 계산을 아낀다.
    const signature = head.publishedSignature;
    const hit = cache.get(`${request.key}|${signature}`);
    if (hit && readStyle(head) === signature) {
      const url = await hit;
      return current() && head === active && head.publishedSignature === signature ? settle(url) : { status: "cancelled" };
    }
  }
  const result = await enqueueCharacterShaperOffscreenJob(async (): Promise<CharacterFaceThumbnailResult> => {
    const source = readCharacterFaceRenderSource();
    if (!source || !current(source)) return { status: "cancelled" };
    const head = headFor(source);
    if (head.build.status === "unsupported") return { status: "unsupported", reason: head.build.reason };
    if (request.kind === "expression") {
      // 색상·텍스처만 바꾸는 표정은 머리의 모프 바인드로 재현할 수 없다. 같은 무표정 사진을 반복하지 않는다.
      const { expressions } = head.build.clone;
      const weights = Object.entries(request.state.expressionWeights);
      if (weights.length && !weights.some(([name, weight]) => {
        const binding = expressions.get(name);
        return binding && weight > (binding.isBinary ? 0.5 : 0);
      })) return { status: "unsupported", reason: "이 표정은 얼굴 모양으로 재현할 수 없어 도해로 보여 줘요." };
    }
    const signature = readStyle(head);
    const key = `${request.key}|${signature}`;
    const hit = cache.get(key);
    if (hit) return settle(await hit);
    if (signature !== head.materialsSignature) {
      head.build.clone.refreshMaterials();
      head.materialsSignature = signature;
    }
    const pending = renderNow(head, request).catch((error: unknown) => {
      console.warn("[character-shaper] 얼굴 카드 썸네일을 그리지 못해 도해를 유지해요.", error);
      return null;
    });
    const url = await pending;
    // 직렬 큐에서 다음 카드로 넘어가기 전에 검증한다. 실패·취소된 사진은 96장의 자리를 차지하지 않는다.
    if (!current() || active !== head || readStyle(head) !== signature) {
      if (url?.startsWith("blob:") && typeof URL !== "undefined") URL.revokeObjectURL?.(url);
      return { status: "cancelled" };
    }
    if (url) cache.set(key, pending);
    return settle(url);
  }, { signal, idle: true });
  return result === CHARACTER_SHAPER_OFFSCREEN_CANCELLED || !current() ? { status: "cancelled" } : result;
}
