import type { StudioAsset } from "./studio-asset-library";

export const STUDIO_CC0_DELIVERY_ROOT = "/assets/studio/cc0-20260906/";
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const SHA256 = /^[a-f0-9]{64}$/u;
const CC0_LICENSE_URL = "https://creativecommons.org/publicdomain/zero/1.0/";
const CC0_PROVIDER_HOSTS = new Map<string, string>([
  ["Kenney", "kenney.nl"],
  ["ambientCG", "ambientcg.com"],
  ["Poly Haven", "polyhaven.com"],
]);

export type StudioCc0AssetKind = "model" | "effect-mask" | "surface-texture" | "background" | "prop-image";
export interface StudioCc0OriginalDelivery {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly estimatedDecodedImageBytes: number;
  readonly licenseId: "CC0-1.0";
  readonly sourceUrl: string;
  readonly visuallyEquivalentToDefault: boolean;
}

export interface StudioCc0Asset {
  readonly original?: StudioCc0OriginalDelivery;
  readonly id: string;
  readonly name: string;
  readonly kind: StudioCc0AssetKind;
  readonly category: string;
  readonly path: string;
  readonly previewPath?: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly width?: number;
  readonly height?: number;
  readonly browserRenderVerified: boolean;
  readonly provider: string;
  readonly sourceUrl: string;
  /** Expression style is independent of technical and visual approval. */
  readonly style?: string;
  readonly visualReviewed?: boolean;
  readonly visualReviewLevel?: string;
  readonly visualReviewSource?: string;
  readonly role?: string;
  readonly curationStatus?: string;
  readonly studioRuntimeVerified?: boolean;
  readonly allAnglesArtisticallyApproved?: boolean;
}

export const STUDIO_CC0_CATEGORY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  furniture: "가구 · 실내 소품",
  food: "음식 · 식기",
  nature: "나무 · 꽃 · 바위",
  architecture: "건축 · 거리",
  "outdoor-prop": "야외 · 캠핑 소품",
  "pbr-detailed-prop": "디테일 가구 · 생활 소품",
  "effect-mask": "투명 효과 마스크",
  "surface-material": "표면 재질",
  "background-street": "거리 · 골목 · 건축 배경",
  "background-nature": "숲 · 정원 · 해안 배경",
  "background-interior": "실내 · 홀 · 창고 배경",
  "rendered-prop": "2D 투명 소품 · 3D 원본 렌더",
});

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function originalDelivery(asset: Record<string, unknown>): StudioCc0OriginalDelivery | undefined {
  if (asset.original === undefined) return undefined;
  const original = record(asset.original);
  const license = record(asset.license);
  if (
    asset.kind !== "model"
    || typeof asset.path !== "string"
    || !original
    || typeof original.path !== "string"
    || !/^assets\/[a-z0-9-]+\/[a-z0-9][a-z0-9._-]*\.glb$/u.test(original.path)
    || original.path.slice(0, original.path.lastIndexOf("/") + 1)
      !== asset.path.slice(0, asset.path.lastIndexOf("/") + 1)
    || original.path === asset.path
    || typeof original.bytes !== "number"
    || !Number.isSafeInteger(original.bytes)
    || original.bytes <= 0
    || typeof original.sha256 !== "string"
    || !/^[a-f0-9]{64}$/u.test(original.sha256)
    || typeof original.estimatedDecodedImageBytes !== "number"
    || !Number.isSafeInteger(original.estimatedDecodedImageBytes)
    || original.estimatedDecodedImageBytes <= 0
    || original.licenseId !== "CC0-1.0"
    || license?.id !== "CC0-1.0"
    || typeof original.sourceUrl !== "string"
    || !original.sourceUrl.startsWith("https://")
    || original.sourceUrl !== license.sourceUrl
    || typeof original.visuallyEquivalentToDefault !== "boolean"
  ) {
    throw new TypeError("소재 원본 파일의 경로, 무결성, CC0 출처 기록이 올바르지 않아요.");
  }
  return Object.freeze({
    path: original.path,
    bytes: original.bytes,
    sha256: original.sha256,
    estimatedDecodedImageBytes: original.estimatedDecodedImageBytes,
    licenseId: original.licenseId,
    sourceUrl: original.sourceUrl,
    visuallyEquivalentToDefault: original.visuallyEquivalentToDefault,
  });
}

function curationText(asset: Record<string, unknown>, key: string, fallback: string, maximum = 160): string {
  const value = asset[key];
  if (value === undefined) return fallback;
  if (
    typeof value !== "string"
    || value.length > maximum
    || Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  ) {
    throw new TypeError("소재 검수 기록 형식이 올바르지 않아요.");
  }
  return value.trim() || fallback;
}

function curationBoolean(asset: Record<string, unknown>, key: string): boolean {
  const value = asset[key];
  if (value !== undefined && typeof value !== "boolean") {
    throw new TypeError("소재 검수 기록 형식이 올바르지 않아요.");
  }
  return value === true;
}

function parseCurationMetadata(asset: Record<string, unknown>) {
  const original = originalDelivery(asset);
  return {
    ...(original ? { original } : {}),
    style: curationText(asset, "style", "unspecified", 80),
    visualReviewed: curationBoolean(asset, "visualReviewed"),
    visualReviewLevel: curationText(asset, "visualReviewLevel", "unreviewed", 80),
    visualReviewSource: curationText(asset, "visualReviewSource", "", 512),
    role: curationText(asset, "role", "unclassified", 80),
    curationStatus: curationText(asset, "curationStatus", "unreviewed", 80),
    studioRuntimeVerified: curationBoolean(asset, "studioRuntimeVerified"),
    allAnglesArtisticallyApproved: curationBoolean(asset, "allAnglesArtisticallyApproved"),
  };
}

export function studioCc0AssetUrl(relativePath: string): string {
  if (!/^(?:assets|previews)\/[a-zA-Z0-9_./-]+\.(?:glb|webp|png|jpg)$/u.test(relativePath)
    || relativePath.split("/").some(part => !part || part === "." || part === "..")) {
    throw new TypeError("허용되지 않은 내장 소재 경로예요.");
  }
  return STUDIO_CC0_DELIVERY_ROOT + relativePath;
}

export function parseStudioCc0Catalog(value: unknown): readonly StudioCc0Asset[] {
  const manifest = record(value);
  if (manifest?.schema !== "toonstudio.asset-delivery.v1" || !Array.isArray(manifest.assets)
    || manifest.assets.length > 2400) throw new TypeError("소재 목록 형식이 올바르지 않아요.");
  const ids = new Set<string>();
  return Object.freeze(manifest.assets.map((input: unknown): StudioCc0Asset => {
    const asset = record(input);
    const license = record(asset?.license);
    if (!asset || typeof asset.id !== "string" || !/^[a-z0-9-]{1,200}$/u.test(asset.id)
      || ids.has(asset.id) || typeof asset.name !== "string" || asset.name.length > 160
      || !["model", "effect-mask", "surface-texture", "background", "prop-image"].includes(String(asset.kind))
      || typeof asset.category !== "string" || asset.category.length > 80
      || typeof asset.path !== "string" || typeof asset.sha256 !== "string" || !SHA256.test(asset.sha256)
      || !Number.isSafeInteger(asset.bytes) || Number(asset.bytes) <= 0 || Number(asset.bytes) > 64 * 1024 * 1024
      || license?.id !== "CC0-1.0" || license.commercialUse !== true || license.redistributionAllowed !== true
      || typeof license.provider !== "string" || typeof license.sourceUrl !== "string"
      || (license.url !== undefined && license.url !== CC0_LICENSE_URL)
      || (license.checkedOn !== undefined
        && (typeof license.checkedOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(license.checkedOn)))) {
      throw new TypeError("소재의 출처, 해시, 라이선스 검증에 실패했어요.");
    }
    const source = new URL(license.sourceUrl);
    const expectedHost = CC0_PROVIDER_HOSTS.get(license.provider);
    if (!expectedHost || source.protocol !== "https:" || source.hostname !== expectedHost
      || source.username || source.password || source.port) throw new TypeError("확인되지 않은 소재 공급처예요.");
    studioCc0AssetUrl(asset.path);
    if (asset.previewPath !== undefined) {
      if (typeof asset.previewPath !== "string") throw new TypeError("소재 미리보기 경로가 올바르지 않아요.");
      studioCc0AssetUrl(asset.previewPath);
    }
    const kind = asset.kind as StudioCc0AssetKind;
    if ((kind === "model") !== asset.path.endsWith(".glb")) throw new TypeError("소재 형식이 맞지 않아요.");
    if (kind === "model") {
      if (asset.browserRenderVerified !== true || typeof asset.previewPath !== "string") {
        throw new TypeError("렌더링 검증을 통과하지 않은 3D 소재예요.");
      }
      studioCc0AssetUrl(asset.previewPath);
    } else if (!asset.path.endsWith(".webp") || !Number.isSafeInteger(asset.width) || !Number.isSafeInteger(asset.height)
      || Number(asset.width) < 1 || Number(asset.height) < 1 || Number(asset.width) * Number(asset.height) > 32 * 1024 * 1024
      || Number(asset.bytes) > MAX_IMAGE_BYTES) throw new TypeError("이미지 크기나 형식이 맞지 않아요.");
    ids.add(asset.id);
    return Object.freeze({id: asset.id, name: asset.name, kind, category: asset.category,
      path: asset.path, ...(typeof asset.previewPath === "string" ? {previewPath: asset.previewPath} : {}),
      bytes: Number(asset.bytes), sha256: asset.sha256,
      ...(kind !== "model" ? {width: Number(asset.width), height: Number(asset.height)} : {}),
      browserRenderVerified: asset.browserRenderVerified === true,
      provider: license.provider, sourceUrl: license.sourceUrl,
      ...parseCurationMetadata(asset)});
  }));
}

export function filterStudioCc0Assets(assets: readonly StudioCc0Asset[], query: string, kind?: StudioCc0AssetKind): readonly StudioCc0Asset[] {
  const terms = query.normalize("NFKC").toLocaleLowerCase("ko-KR").split(/\s+/u).filter(Boolean);
  return assets.filter(asset => (!kind || asset.kind === kind) && terms.every(term =>
    [asset.name, asset.category, STUDIO_CC0_CATEGORY_LABELS[asset.category] ?? "", asset.provider]
      .join(" ").normalize("NFKC").toLocaleLowerCase("ko-KR").includes(term)));
}

async function boundedBytes(url: string, limit: number, signal?: AbortSignal, cache: RequestCache = "default"): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url, {signal, credentials: "same-origin", redirect: "error", cache});
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > limit) throw new Error("소재를 불러오지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.");
  if (!response.body) throw new Error("소재 응답이 비어 있어요. 잠시 뒤 다시 시도해 주세요.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error("소재가 다운로드 크기 제한을 넘었어요."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export async function loadStudioCc0Catalog(signal?: AbortSignal): Promise<readonly StudioCc0Asset[]> {
  const bytes = await boundedBytes(STUDIO_CC0_DELIVERY_ROOT + "manifest.json?v=diversity-20260913", MAX_MANIFEST_BYTES, signal, "no-cache");
  return parseStudioCc0Catalog(JSON.parse(new TextDecoder().decode(bytes)) as unknown);
}

export async function createStudioCc0ImageRecord(asset: StudioCc0Asset, signal?: AbortSignal): Promise<StudioAsset> {
  if (asset.kind === "model") throw new TypeError("3D 소재는 3D 모델 가져오기로 넣어 주세요.");
  const bytes = await boundedBytes(studioCc0AssetUrl(asset.path), MAX_IMAGE_BYTES, signal);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
  if (bytes.byteLength !== asset.bytes || hash !== asset.sha256) throw new Error("소재 무결성 검증에 실패했어요. 다시 시도해 주세요.");
  const bitmap = await createImageBitmap(new Blob([bytes], {type: "image/webp"}));
  try {
    if (bitmap.width !== asset.width || bitmap.height !== asset.height) throw new Error("소재 이미지 크기가 기록과 맞지 않아요.");
  } finally { bitmap.close(); }
  signal?.throwIfAborted();
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return {id: `cc0:${asset.id}`, name: asset.name, dataUrl: `data:image/webp;base64,${btoa(binary)}`,
    contentHash: `sha256:${hash}`, width: asset.width!, height: asset.height!, createdAt: Date.UTC(2026, 8, 6), kind: "imported",
    rights: {sourceKind: "imported", sourceId: asset.id, licenseId: "CC0-1.0", licenseLabel: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", attributionRequired: false,
      attributionText: `${asset.provider} — ${asset.sourceUrl}`, rightsConfirmed: true}};
}

/** 3D 모델(`kind === "model"`)의 검증된 렌더링 미리보기 PNG(`previews/*.png`)를 2D 캔버스 레이어용 StudioAsset으로 변환한다. */
export async function createStudioCc0ModelPreviewImageRecord(asset: StudioCc0Asset, signal?: AbortSignal): Promise<StudioAsset> {
  signal?.throwIfAborted();
  if (asset.kind !== "model" || typeof asset.previewPath !== "string" || !asset.previewPath.endsWith(".png")) {
    throw new TypeError("렌더링 미리보기가 있는 3D 소재가 아니에요.");
  }
  const bytes = await boundedBytes(studioCc0AssetUrl(asset.previewPath), MAX_IMAGE_BYTES, signal);
  if (bytes.byteLength < 24) throw new Error("3D 미리보기 PNG 헤더가 올바르지 않아요.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    view.getUint32(0, false) !== 0x89504e47
    || view.getUint32(4, false) !== 0x0d0a1a0a
    || view.getUint32(12, false) !== 0x49484452
  ) {
    throw new Error("3D 미리보기 PNG 시그니처가 올바르지 않아요.");
  }
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width < 1 || height < 1 || width > 4096 || height > 4096) {
    throw new Error("3D 미리보기 이미지 크기가 허용 범위를 벗어났어요.");
  }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(new Blob([bytes], {type: "image/png"}));
    try {
      if (bitmap.width !== width || bitmap.height !== height) throw new Error("소재 이미지 크기가 기록과 맞지 않아요.");
    } finally { bitmap.close(); }
  }
  signal?.throwIfAborted();
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return {
    id: `cc0-preview:${asset.id}`,
    name: `${asset.name} (3D 미리보기)`,
    dataUrl: `data:image/png;base64,${btoa(binary)}`,
    contentHash: `sha256:${hash}`,
    width,
    height,
    createdAt: Date.UTC(2026, 8, 6),
    kind: "imported",
    rights: {
      sourceKind: "imported",
      sourceId: asset.id,
      licenseId: "CC0-1.0",
      licenseLabel: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      attributionRequired: false,
      attributionText: `${asset.provider} — ${asset.sourceUrl}`,
      rightsConfirmed: true,
    },
  };
}

/** The resulting file still requires the existing GLB structural/device admission pipeline. */
export async function createStudioCc0ModelFile(asset: StudioCc0Asset, signal?: AbortSignal): Promise<File> {
  signal?.throwIfAborted();
  if (asset.kind !== "model" || !asset.path.endsWith(".glb")) throw new TypeError("3D 모델 참조가 아니에요.");
  const bytes = await boundedBytes(studioCc0AssetUrl(asset.path), asset.bytes, signal);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
  if (bytes.byteLength !== asset.bytes || hash !== asset.sha256) throw new Error("3D 소재 무결성 검증에 실패했어요. 다시 시도해 주세요.");
  if (bytes.byteLength < 20) throw new Error("GLB 헤더가 올바르지 않아요.");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.byteLength) {
    throw new Error("GLB 헤더가 올바르지 않아요.");
  }
  signal?.throwIfAborted();
  return new File([bytes], `${asset.id}.glb`, { type: "model/gltf-binary" });
}

export interface StudioCc0SceneObjectInstance {
  readonly id: string;
  readonly modelUrl: string;
  readonly name: string;
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
  readonly scale: readonly [number, number, number];
  readonly visible: boolean;
}

const CC0_MODEL_CATEGORY_DEFAULT_POSITIONS: Readonly<Record<string, readonly [number, number, number]>> = Object.freeze({
  furniture: [0, 0, -0.8],
  architecture: [0, 0, -2.5],
  food: [0, 0.78, -0.3],
  nature: [-1.2, 0, -1.6],
  "outdoor-prop": [0.8, 0, -1.2],
  "pbr-detailed-prop": [0, 0, -0.8],
});

/**
 * 1,139종 CC0 3D 모델(`Poly Haven` 141종 + `Kenney` 998종)을
 * 3D 다중 오브젝트 씬 인스턴스(`Studio3DObjectInstance` 호환)로 즉시 변환한다.
 */
export function createStudioCc0SceneObjectInstance(
  asset: StudioCc0Asset,
  existingCount = 0,
): StudioCc0SceneObjectInstance {
  if (asset.kind !== "model" || !asset.path.endsWith(".glb")) {
    throw new TypeError("3D 모델 소재만 3D 씬 인스턴스로 배치할 수 있어요.");
  }
  const modelUrl = studioCc0AssetUrl(asset.path);
  const basePos = CC0_MODEL_CATEGORY_DEFAULT_POSITIONS[asset.category] ?? [0, 0, -1.0];
  const safeCount = Math.max(0, Math.floor(existingCount));
  const jitterX = ((safeCount % 5) - 2) * 0.35;
  const x = Math.round((basePos[0] + jitterX) * 100) / 100;
  return Object.freeze({
    id: `cc0_3d_${asset.id}_${safeCount + 1}`,
    modelUrl,
    name: `${asset.name} (${asset.provider})`,
    position: Object.freeze([x, basePos[1], basePos[2]] as const),
    rotation: Object.freeze([0, 0, 0] as const),
    scale: Object.freeze([1, 1, 1] as const),
    visible: true,
  });
}

