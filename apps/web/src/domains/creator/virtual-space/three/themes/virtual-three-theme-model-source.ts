import type { StudioBg3dGlbMetrics } from "../../../bg3d/studio-bg3d-glb-validation";
import type { StudioBg3dAttachmentRights } from "../../../bg3d/studio-bg3d-scene-document";
import type { HeroBg3dDeliveryContext } from "../../../bg3d/studio-bg3d-hero-tier-selector";

import { STUDIO_THREE_GENERATED_ASSETS } from "../studio-virtual-space-three-generated-assets";
import { findVirtualThreeHeroBgPreset, type VirtualThreeHeroBgRoomPreset } from "./virtual-three-hero-bg-presets";
import { assertActive, awaitForCaller } from "./virtual-three-model-load-guard";
import { findVirtualThreeThemeModelRef } from "./virtual-three-theme-models";
import type {
  VirtualThreeHeroSceneTheme,
  VirtualThreeThemeModelRef,
  VirtualThreeThemeModelRefGenerated,
  VirtualThreeThemeModelRefHeroScene,
} from "./virtual-three-theme-types";

/** 검증기가 소유한 바이트만 renderer에 넘긴다. URL 자체는 GLTFLoader에 전달하지 않는다. */
export interface VirtualThreeVerifiedThemeModelSource {
  readonly ref: VirtualThreeThemeModelRef;
  readonly blob: Blob;
  readonly contentHash: `sha256:${string}`;
  readonly byteLength: number;
  readonly metrics: StudioBg3dGlbMetrics;
  /** GLTF decode·복제 등 추가 await 이후, scene 설치 직전에 다시 호출한다. */
  readonly assertCurrent: () => void;
  /** 생성 모델의 기존 metadata를 새 상업 이용 승인으로 승격하지 않는다. */
  readonly rights: StudioBg3dAttachmentRights | null;
}

function assertExpectedBytes(ref: VirtualThreeThemeModelRef): void {
  if (!Number.isSafeInteger(ref.byteLength) || ref.byteLength <= 0 || ref.byteLength > 64 * 1024 * 1024) {
    throw new TypeError("3D 테마 모델의 선언된 크기가 유효하지 않아요.");
  }
  const hash = ref.source === "generated" ? `sha256:${ref.sha256}` : ref.expectedSha256;
  if (!/^sha256:[a-f0-9]{64}$/u.test(hash)) throw new TypeError("3D 테마 모델의 예상 해시가 유효하지 않아요.");
}

async function loadGeneratedSource(
  ref: VirtualThreeThemeModelRefGenerated,
  signal?: AbortSignal,
): Promise<VirtualThreeVerifiedThemeModelSource> {
  const assertCurrent = () => {
    const original = STUDIO_THREE_GENERATED_ASSETS.find((candidate) => candidate.id === ref.provenanceId);
    if (!original || original.id !== ref.id || original.url !== ref.url
      || original.sha256 !== ref.sha256 || original.byteLength !== ref.byteLength) {
      throw new TypeError("생성 3D 모델 참조가 기존 출처 metadata와 달라요.");
    }
  };
  assertCurrent();
  const { verifyGeneratedModel } = await awaitForCaller(import("./virtual-three-generated-model-validation"), signal);
  const outcome = await verifyGeneratedModel(ref, signal);
  assertActive(signal);
  assertCurrent();
  if (!outcome.result.ok) throw new TypeError(`생성 3D 모델 검증에 실패했어요 (${outcome.result.code}).`);
  const snapshot = Uint8Array.from(outcome.result.verifiedBytes);
  return {
    ref, blob: new Blob([snapshot.buffer], { type: "model/gltf-binary" }),
    contentHash: `sha256:${ref.sha256}`, byteLength: snapshot.byteLength,
    metrics: outcome.result.metrics, rights: null, assertCurrent,
  };
}

/** registry에 등록된 ID만 받는다. 새 URL·임의 SHA·미검증 Tripo 후보를 호출자가 주입하지 않는다. */
export async function loadVirtualThreeThemeModelSource(
  modelAssetId: string,
  signal?: AbortSignal,
): Promise<VirtualThreeVerifiedThemeModelSource> {
  assertActive(signal);
  const ref = findVirtualThreeThemeModelRef(modelAssetId);
  if (!ref) throw new TypeError("3D 테마에 등록되지 않은 모델이에요.");
  assertExpectedBytes(ref);
  if (ref.source === "hero-scene") {
    throw new TypeError("Hero 3D 배경 씬은 loadVirtualThreeHeroSceneSource로 준비해야 해요.");
  }
  if (ref.source === "bundle") {
    const { loadBundleSource } = await awaitForCaller(import("./virtual-three-bundle-model-source"), signal);
    return loadBundleSource(ref, signal);
  }
  return loadGeneratedSource(ref, signal);
}

export interface VirtualThreeVerifiedHeroSceneSource {
  readonly ref: VirtualThreeThemeModelRefHeroScene;
  readonly preset: VirtualThreeHeroBgRoomPreset;
  readonly blob: Blob;
  readonly url: string;
  readonly tier: "desktop" | "mobile";
  readonly contentHash: `sha256:${string}`;
  readonly byteLength: number;
  readonly estimatedDecodedGeometryBytes: number;
  readonly estimatedDecodedImageBytes: number;
  readonly assertCurrent: () => void;
}

/**
 * Hero 3D BG 씬의 기기별 티어(Desktop 8노드 / Mobile 4노드)를 해석하고 검증된 GLB 바이트를 지연 fetch한다.
 */
export async function loadVirtualThreeHeroSceneSource(
  theme: VirtualThreeHeroSceneTheme,
  options: {
    readonly signal?: AbortSignal;
    readonly deliveryContext?: Partial<HeroBg3dDeliveryContext>;
    readonly fetchImpl?: typeof fetch;
  } = {},
): Promise<VirtualThreeVerifiedHeroSceneSource> {
  assertActive(options.signal);
  const preset = findVirtualThreeHeroBgPreset(theme.id) ?? findVirtualThreeHeroBgPreset(theme.heroSlug);
  if (!preset) {
    throw new TypeError(`등록되지 않은 Hero 3D 배경 테마예요: ${theme.id}`);
  }
  const delivery = preset.resolveDelivery(options.deliveryContext);
  const asset = delivery.asset ?? preset.entry.desktopAsset;
  const ref: VirtualThreeThemeModelRefHeroScene = {
    source: "hero-scene",
    heroSlug: preset.slug,
    assetId: asset.id,
    tier: delivery.tier,
    url: asset.url,
    expectedSha256: asset.sha256,
    byteLength: asset.byteSize,
  };
  assertExpectedBytes(ref);

  const fetcher = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetcher !== "function") {
    throw new Error("Hero 3D 배경 GLB를 내려받을 fetch 런타임이 없어요.");
  }
  const response = await fetcher(ref.url, {
    credentials: "same-origin",
    redirect: "error",
    signal: options.signal,
  });
  assertActive(options.signal);
  if (!response.ok) {
    throw new Error(`Hero 3D 배경 씬을 불러오지 못했어요 (HTTP ${response.status}).`);
  }
  const arrayBuffer = await response.arrayBuffer();
  assertActive(options.signal);
  if (arrayBuffer.byteLength < 20) {
    throw new TypeError("Hero 3D 배경 GLB 응답이 비어 있거나 손상됐어요.");
  }

  const assertCurrent = () => {
    const active = findVirtualThreeHeroBgPreset(theme.id);
    if (!active || active.slug !== preset.slug) {
      throw new TypeError("Hero 3D 배경 테마 등록 정보가 변경됐어요.");
    }
  };
  assertCurrent();

  return {
    ref,
    preset,
    blob: new Blob([arrayBuffer], { type: "model/gltf-binary" }),
    url: ref.url,
    tier: delivery.tier,
    contentHash: ref.expectedSha256,
    byteLength: arrayBuffer.byteLength,
    estimatedDecodedGeometryBytes: Math.min(24 * 1024 * 1024, arrayBuffer.byteLength * 2),
    estimatedDecodedImageBytes: Math.min(16 * 1024 * 1024, arrayBuffer.byteLength * 2),
    assertCurrent,
  };
}
