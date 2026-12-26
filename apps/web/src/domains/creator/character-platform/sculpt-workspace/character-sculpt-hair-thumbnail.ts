/**
 * 헤어 카드 썸네일 렌더러(A-07) — 실제 헤어 생성기로 머리만 크롭해 그린다.
 *
 * 카드의 선화 도해는 실제 렌더와 어긋났다(도해는 머리가 있는데 3D 는 민머리). 이 렌더러는 셰이퍼
 * 뷰포트와 **같은 함수**(`addAvatarForgeHairParts`)로 헤어 메시를 만들고, 마지막으로 잰 두상
 * (`studio-vrm-hair-preview-source`)에 씌워 머리 부분만 찍는다. 두상은 실측 타원체를 피부색 구로
 * 단순화한다 — 카드가 보여 주는 것은 "이 모델에 이 스타일을 씌우면 생기는 헤어 실루엣·색" 이다.
 *
 * WebGL 컨텍스트 · 직렬 요청 큐 · 캐시는 얼굴 파츠 카드(G11)와 함께 쓰는 공용 모듈
 * (`character-sculpt-offscreen-renderer.ts`)에 있다. 같은 요청(헤어 + 두상)은 캐시에서 바로 돌려준다.
 */
import * as THREE from "three";

import {
  AVATAR_FORGE_VERSION,
  sanitizeAvatarForgeState,
  type AvatarForgeHairParams,
  type AvatarForgeState,
} from "../../vrm/studio-vrm-avatar-forge";
import { addAvatarForgeHairParts, disposeAvatarForgeObject } from "../../vrm/studio-vrm-avatar-forge-hair-object";

import { characterHairThumbnailKey } from "./character-hair-thumbnail-source";
import {
  CHARACTER_SHAPER_OFFSCREEN_CANCELLED,
  CharacterShaperThumbnailCache,
  acquireCharacterShaperOffscreenRenderer,
  allowCharacterShaperOffscreenRetry,
  encodeCharacterShaperCanvas,
  enqueueCharacterShaperOffscreenJob,
} from "./character-sculpt-offscreen-renderer";

import type { CharacterHairView } from "./character-hair-sheets";
import type { StudioVrmHeadFit } from "../../vrm/studio-vrm-head-fit";

export const CHARACTER_HAIR_THUMBNAIL_SIZE = Object.freeze({ width: 192, height: 240 });

/** 모델을 아직 재지 않았을 때의 표준 두상(루미 실측 근사, 얼굴 +z). */
const STANDARD_HEAD: StudioVrmHeadFit = {
  source: "mesh",
  center: [0, 0.086, -0.003],
  eyeCenter: [0, 0.0626, 0.0214],
  radiusX: 0.103,
  radiusY: 0.134,
  radiusZ: 0.119,
  faceFront: 0.104,
  frontSign: 1,
};

const SKIN = "#f1d3c2";
const SHIRT = "#d9d6d0";
const CACHE_LIMIT = 96;

const cache = new CharacterShaperThumbnailCache(CACHE_LIMIT);
const queued = new Map<string, {
  readonly controller: AbortController;
  readonly result: Promise<string | null>;
  started: boolean;
  subscribers: number;
}>();

/** 얼굴이 −z 인 VRM0 두상도 카드에서는 같은 방향(+z)으로 돌려 찍는다. */
function facingFront(head: StudioVrmHeadFit): StudioVrmHeadFit {
  if (head.frontSign > 0) return head;
  return {
    ...head,
    center: [-head.center[0], head.center[1], -head.center[2]],
    eyeCenter: [-head.eyeCenter[0], head.eyeCenter[1], -head.eyeCenter[2]],
    frontSign: 1,
  };
}

function buildScene(state: AvatarForgeState, head: StudioVrmHeadFit) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8178, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(-0.6, 1.2, 1.4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.8);
  rim.position.set(0.9, 0.4, -1.2);
  scene.add(rim);

  const owned = new THREE.Group();
  const skin = new THREE.MeshToonMaterial({ color: SKIN });
  // 실측 타원체는 두개골을 감싸는 껍질이라 살짝 줄여 피부로 쓴다. 앞면은 실측 얼굴 앞면을 넘지 않게
  // 맞춘다 — 앞머리는 그 앞면을 따라 굽으므로, 구가 더 앞으로 나오면 앞머리가 구 속에 묻힌다.
  const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), skin);
  skull.scale.set(
    head.radiusX * 0.97,
    head.radiusY * 0.99,
    Math.min(head.radiusZ * 0.96, Math.max(head.radiusZ * 0.6, head.faceFront - head.center[2])),
  );
  skull.position.set(head.center[0], head.center[1] - head.radiusY * 0.12, head.center[2]);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(head.radiusX * 0.42, head.radiusX * 0.48, head.radiusY * 1.4, 24), skin);
  neck.position.set(head.center[0], head.center[1] - head.radiusY * 1.25, head.center[2] - head.radiusZ * 0.15);
  const shoulders = new THREE.Mesh(
    new THREE.CapsuleGeometry(head.radiusY * 0.55, head.radiusX * 2.6, 8, 24),
    new THREE.MeshToonMaterial({ color: SHIRT }),
  );
  shoulders.rotation.z = Math.PI / 2;
  shoulders.scale.set(1, 1, 0.75);
  shoulders.position.set(head.center[0], head.center[1] - head.radiusY * 2.05, head.center[2] - head.radiusZ * 0.2);
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: "#2b2223" });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), eyeMaterial);
    eye.scale.set(head.radiusX * 0.1, head.radiusY * 0.13, head.radiusZ * 0.05);
    eye.position.set(
      head.center[0] + side * head.radiusX * 0.36,
      head.eyeCenter[1],
      head.center[2] + head.radiusZ * 0.9,
    );
    owned.add(eye);
  }
  owned.add(skull, neck, shoulders);
  scene.add(owned);

  const hair = new THREE.Group();
  addAvatarForgeHairParts(hair, state, head);
  scene.add(hair);
  return { scene, owned, hair };
}

function frameCamera(head: StudioVrmHeadFit, hair: THREE.Object3D, view: CharacterHairView): THREE.PerspectiveCamera {
  const box = new THREE.Box3().setFromObject(hair);
  const headBox = new THREE.Box3(
    new THREE.Vector3(head.center[0] - head.radiusX, head.center[1] - head.radiusY * 1.6, head.center[2] - head.radiusZ),
    new THREE.Vector3(head.center[0] + head.radiusX, head.center[1] + head.radiusY, head.center[2] + head.radiusZ),
  );
  if (box.isEmpty()) box.copy(headBox);
  else box.union(headBox);
  // 긴 머리는 어깨 아래까지 내려간다. 카드는 머리 슬롯이므로 위에서부터 두상 높이 3배까지만 담는다.
  box.min.y = Math.max(box.min.y, head.center[1] - head.radiusY * 3.2);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const aspect = CHARACTER_HAIR_THUMBNAIL_SIZE.width / CHARACTER_HAIR_THUMBNAIL_SIZE.height;
  const fov = 24;
  const azimuth = THREE.MathUtils.degToRad(view === "hair-profile" ? 82 : view === "hair-back" ? 180 : 0);
  const cos = Math.abs(Math.cos(azimuth)), sin = Math.abs(Math.sin(azimuth));
  const width = size.x * cos + size.z * sin;
  const depth = size.z * cos + size.x * sin;
  const halfHeight = Math.max(size.y / 2, width / 2 / aspect) * 1.12;
  const distance = halfHeight / Math.tan(THREE.MathUtils.degToRad(fov / 2)) + depth / 2;
  const camera = new THREE.PerspectiveCamera(fov, aspect, distance * 0.05, distance * 4);
  camera.position.set(
    center.x + Math.sin(azimuth) * distance,
    center.y + distance * 0.08,
    center.z + Math.cos(azimuth) * distance,
  );
  camera.lookAt(center);
  return camera;
}

function renderNow(hair: AvatarForgeHairParams, headInput: StudioVrmHeadFit | null, view: CharacterHairView): Promise<string | null> {
  const target = acquireCharacterShaperOffscreenRenderer(CHARACTER_HAIR_THUMBNAIL_SIZE);
  if (!target) return Promise.resolve(null);
  // 공유 렌더러를 얼굴 카드가 톤 매핑을 켠 채로 넘겨줄 수 있으므로 헤어 카드는 예전처럼 끈다.
  target.toneMapping = THREE.NoToneMapping;
  const head = facingFront(headInput ?? STANDARD_HEAD);
  const state = sanitizeAvatarForgeState({ version: AVATAR_FORGE_VERSION, hair: { ...hair, replaceOriginal: false } });
  const { scene, owned, hair: hairGroup } = buildScene(state, head);
  try {
    const camera = frameCamera(head, hairGroup, view);
    target.render(scene, camera);
    // 그리는 도중 컨텍스트를 잃으면 투명 캔버스도 유효한 이미지로 인코딩될 수 있다.
    if (target.getContext().isContextLost()) return Promise.resolve(null);
    return encodeCharacterShaperCanvas(target.domElement);
  } finally {
    disposeAvatarForgeObject(hairGroup);
    owned.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material.dispose());
    });
  }
}

/**
 * 헤어 썸네일 URL. WebGL 이 없으면 null(호출자는 도해를 유지). 같은 헤어·두상은 캐시를 돌려준다.
 */
export function renderCharacterHairThumbnail(
  hair: AvatarForgeHairParams,
  head: StudioVrmHeadFit | null,
  signal?: AbortSignal,
  view: CharacterHairView = "hair-front",
): Promise<string | null> {
  if (signal?.aborted) return Promise.resolve(null);
  const key = characterHairThumbnailKey(hair, head, view);
  const cached = cache.get(key);
  if (cached) return cached;
  let pending = queued.get(key);
  if (!pending) {
    const controller = new AbortController();
    // 한꺼번에 요청된 카드들은 첫 시도를 공유한다. 브라우저가 거절해도 큐 안에서 반복하지 않는다.
    allowCharacterShaperOffscreenRetry();
    const result = enqueueCharacterShaperOffscreenJob(async () => {
      const job = queued.get(key);
      if (job?.controller !== controller) return null;
      job.started = true;
      const url = await renderNow(hair, head, view);
      // 실패한 사진은 다시 그릴 수 있어야 하며 정상 사진을 캐시에서 밀어내지도 않는다.
      if (url) cache.set(key, Promise.resolve(url));
      return url;
    }, { signal: controller.signal }).then((url) => url === CHARACTER_SHAPER_OFFSCREEN_CANCELLED ? null : url)
      .finally(() => {
        if (queued.get(key)?.controller === controller) queued.delete(key);
      });
    pending = { controller, result, subscribers: 0, started: false };
    queued.set(key, pending);
  }
  const job = pending;
  job.subscribers++;
  if (!signal) return job.result;
  // 같은 헤어를 선반과 상세 카드가 함께 기다릴 수 있다. 마지막 카드가 떠날 때만 예약을 취소한다.
  const release = () => {
    job.subscribers--;
    // 시작한 인코딩은 취소할 수 없다. 다시 연 카드가 같은 결과를 기다릴 수 있게 남긴다.
    if (job.subscribers === 0 && !job.started && queued.get(key) === job) {
      queued.delete(key);
      job.controller.abort();
    }
  };
  signal.addEventListener("abort", release, { once: true });
  return job.result.finally(() => signal.removeEventListener("abort", release));
}
