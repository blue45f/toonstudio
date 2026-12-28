/**
 * 의상 영역 색 · 무늬를 MToon 재질에 입힌다(G09).
 *
 * 툰 호환 규칙: 무늬는 기본색 텍스처(`map`)와 같은 텍스처를 음영 곱 텍스처(`shadeMultiplyTexture`)로만 넣는다.
 * 재질 색은 흰색, 음영 색은 "영역 색의 음영 ÷ 영역 색" 비율이라 밝은 면 = 무늬, 어두운 면 = 무늬 × 같은 음영
 * 비율이다. 셀 경계(`shadingToony` · `shadingShift`) · 림 · 매트캡 · 외곽선은 영역 색에서 그대로 계산하므로 음영과
 * 하이라이트 분리가 무늬가 없을 때와 같다. 조명은 텍스처에 굽지 않는다.
 *
 * 삼평면 투영은 MToon 이 UV 채널을 하나(`uv`)만 읽으므로, 그 조각의 정점 UV 를 의상 로컬 공간(바인드 위치,
 * 미터)의 박스 투영 좌표로 바꿔 넣는다. 원래 UV 는 지오메트리에 보관했다가 무늬를 지우거나 UV 투영으로 돌아가면
 * 되돌린다. 박스 투영은 정점마다 법선이 가장 큰 축 하나를 고른다(면 안에서 섞지 않는다).
 */
import * as THREE from "three";

import { applyStudioVrmGarmentMToonStyle, STUDIO_VRM_GARMENT_PATTERN_TEXTURE_KEY } from "./studio-vrm-custom-part-material";
import {
  chooseGarmentPatternProjection,
  composeGarmentImagePattern,
  generateGarmentPatternTile,
  garmentPatternRepeat,
  type GarmentPatternRaster,
} from "./studio-vrm-garment-pattern";
import { resolveGarmentPartColor, resolveGarmentPartPattern } from "./studio-vrm-wardrobe-regions";

import type { GarmentPattern } from "../contracts/character-document/character-garment-look";
import type { GarmentPart, WardrobeEquip } from "./studio-vrm-wardrobe";
import type { MToonMaterial } from "@pixiv/three-vrm";

const SOURCE_PART_KEY = "studioVrmGarmentSourcePart";
const PATTERN_TEXTURE_KEY = STUDIO_VRM_GARMENT_PATTERN_TEXTURE_KEY;
const ORIGINAL_UV_KEY = "__studioVrmGarmentOriginalUv";
const BOX_UV_VERTICES_KEY = "__studioVrmGarmentBoxUvVertices";

/* ── 사용자 이미지 디코드 캐시 ───────────────────────────────────────── */

// 최대 256² RGBA 32장(8MiB). 디코드 중인 항목은 완료될 때까지 모든 장면이 함께 기다린다.
const MAX_DECODED_IMAGES = 32;
type ImageResult = GarmentPatternRaster | "failed";
const decodedImages = new Map<string, ImageResult>();
const waitingForImage = new Map<string, Set<() => void>>();

function finishPatternImage(dataUrl: string, result: ImageResult): void {
  decodedImages.delete(dataUrl);
  decodedImages.set(dataUrl, result);
  if (decodedImages.size > MAX_DECODED_IMAGES) {
    const oldest = decodedImages.keys().next();
    if (!oldest.done) decodedImages.delete(oldest.value);
  }
  const listeners = waitingForImage.get(dataUrl);
  waitingForImage.delete(dataUrl);
  listeners?.forEach(refresh => refresh());
}

/** 같은 무늬를 쓰는 배우와 편집 중 바뀐 구독자에게도 완료를 한 번씩 알린다. */
export function readGarmentPatternImage(dataUrl: string, onReady?: () => void): GarmentPatternRaster | null {
  const cached = decodedImages.get(dataUrl);
  if (cached) {
    decodedImages.delete(dataUrl);
    decodedImages.set(dataUrl, cached);
    return cached === "failed" ? null : cached;
  }
  const pending = waitingForImage.get(dataUrl);
  if (pending) {
    if (onReady) pending.add(onReady);
    return null;
  }
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  const listeners = new Set<() => void>();
  if (onReady) listeners.add(onReady);
  waitingForImage.set(dataUrl, listeners);
  const image = new Image();
  image.onload = () => {
    if (waitingForImage.get(dataUrl) !== listeners) return;
    let result: ImageResult;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.min(256, image.naturalWidth));
      canvas.height = Math.max(1, Math.min(256, image.naturalHeight));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("2D 캔버스를 만들 수 없어요.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = context.getImageData(0, 0, canvas.width, canvas.height);
      result = { width: data.width, height: data.height, rgba: data.data };
    } catch {
      result = "failed";
    }
    finishPatternImage(dataUrl, result);
  };
  image.onerror = () => {
    if (waitingForImage.get(dataUrl) === listeners) finishPatternImage(dataUrl, "failed");
  };
  image.src = dataUrl;
  return null;
}

/** 아직 읽고 있던 원본보다 먼저 준비된 픽셀도 같은 완료 경로로 처리한다. */
export function primeGarmentPatternImage(dataUrl: string, raster: GarmentPatternRaster): void {
  finishPatternImage(dataUrl, raster);
}

/* ── 무늬 텍스처 ───────────────────────────────────────────────────────── */

/** 무늬 픽셀(타일 한 장). 이미지가 아직 디코드되지 않았으면 null. */
export function rasterizeGarmentPattern(pattern: GarmentPattern, baseColor: string, onImageReady?: () => void): GarmentPatternRaster | null {
  if (pattern.kind !== "image") return generateGarmentPatternTile(pattern, baseColor);
  if (!pattern.image) return null;
  const image = readGarmentPatternImage(pattern.image.dataUrl, onImageReady);
  return image ? composeGarmentImagePattern(image, pattern.image.mode, baseColor) : null;
}

// 이미지 원본은 재질 복제나 직렬화에 딸려가지 않도록 텍스처 수명 동안만 따로 비교한다.
const patternPixels = new WeakMap<THREE.Texture, { key: string; dataUrl: string | undefined }>();

function createPatternTexture(raster: GarmentPatternRaster, decal: boolean): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(raster.rgba), raster.width, raster.height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = decal ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.center.set(0.5, 0.5);
  texture.name = "wardrobe-region-pattern";
  texture.needsUpdate = true;
  return texture;
}

/* ── 삼평면(박스) UV ───────────────────────────────────────────────────── */

/** 재질 번호 `materialIndex` 를 쓰는 정점 번호(그룹이 없으면 모든 정점). */
export function garmentMaterialVertexIndices(geometry: THREE.BufferGeometry, materialIndex: number): Uint32Array {
  const position = geometry.getAttribute("position");
  if (!position) return new Uint32Array(0);
  if (geometry.groups.length === 0) return Uint32Array.from({ length: position.count }, (_, index) => index);
  const index = geometry.index;
  const seen = new Uint8Array(position.count);
  const out: number[] = [];
  for (const group of geometry.groups) {
    if ((group.materialIndex ?? 0) !== materialIndex) continue;
    const end = Math.min(group.start + group.count, index ? index.count : position.count);
    for (let i = group.start; i < end; i += 1) {
      const vertex = index ? index.getX(i) : i;
      if (seen[vertex]) continue;
      seen[vertex] = 1;
      out.push(vertex);
    }
  }
  return Uint32Array.from(out);
}

/** 정점들의 UV 를 박스 투영(on) 또는 원래 UV(off)로 둔다. 바뀐 게 있으면 true. */
export function setGarmentBoxUv(geometry: THREE.BufferGeometry, vertices: Uint32Array, enabled: boolean): boolean {
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute | undefined;
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  if (!uv || !position || uv.itemSize !== 2) return false;
  const marked = (geometry.userData[BOX_UV_VERTICES_KEY] as Uint8Array | undefined) ?? new Uint8Array(uv.count);
  let original = geometry.userData[ORIGINAL_UV_KEY] as Float32Array | undefined;
  let changed = false;
  for (const vertex of vertices) {
    if (Boolean(marked[vertex]) === enabled) continue;
    if (enabled) {
      original ??= Float32Array.from(uv.array as ArrayLike<number>);
      const nx = Math.abs(normal ? normal.getX(vertex) : 0);
      const ny = Math.abs(normal ? normal.getY(vertex) : 1);
      const nz = Math.abs(normal ? normal.getZ(vertex) : 0);
      const x = position.getX(vertex);
      const y = position.getY(vertex);
      const z = position.getZ(vertex);
      // 법선이 가장 큰 축의 평면에 투영한다. 좌표는 미터라 반복 횟수 = 1 / 타일 길이다.
      if (nx >= ny && nx >= nz) uv.setXY(vertex, z, y);
      else if (ny >= nz) uv.setXY(vertex, x, z);
      else uv.setXY(vertex, x, y);
      marked[vertex] = 1;
    } else if (original) {
      uv.setXY(vertex, original[vertex * 2]!, original[vertex * 2 + 1]!);
      marked[vertex] = 0;
    }
    changed = true;
  }
  if (original) geometry.userData[ORIGINAL_UV_KEY] = original;
  geometry.userData[BOX_UV_VERTICES_KEY] = marked;
  if (changed) uv.needsUpdate = true;
  return changed;
}

/* ── 재질 적용 ─────────────────────────────────────────────────────────── */

/** 한 번의 의상 갱신에서 같은 무늬를 쓰는 몸판과 소매가 공유할 원본 픽셀. */
export type GarmentPatternTiles = Map<GarmentPattern, { color: string; raster: GarmentPatternRaster }>;

export interface GarmentRegionMaterialTarget {
  readonly material: MToonMaterial;
  /** 이 재질을 쓰는 지오메트리와 재질 번호. 삼평면 투영에 쓴다. 없으면 UV 투영만 한다. */
  readonly geometry?: THREE.BufferGeometry;
  readonly materialIndex?: number;
}

export interface GarmentRegionMaterialResult {
  readonly patterned: boolean;
  /** 이미지가 아직 디코드되지 않아 무늬를 미룬 경우. */
  readonly pendingImage: boolean;
}

/**
 * MToon 은 텍스처 반복 · 회전을 `update()` 때만 유니폼(`mapUvTransform` 등)으로 옮긴다. 의상 재질은 VRM 의 재질 갱신
 * 목록에 없어 `update()` 가 불리지 않으므로, 무늬 텍스처의 변환을 여기서 직접 옮긴다(옮기지 않으면 타일이 옷 전체에
 * 한 번만 늘어난다).
 */
export function syncGarmentPatternUvTransform(material: MToonMaterial, texture: THREE.Texture): void {
  texture.updateMatrix();
  const uniforms = material.uniforms as Record<string, { value: unknown } | undefined>;
  for (const key of ["mapUvTransform", "shadeMultiplyTextureUvTransform"]) {
    const target = uniforms[key]?.value;
    if (target instanceof THREE.Matrix3) target.copy(texture.matrix);
  }
  material.uniformsNeedUpdate = true;
}

/** 원래 조각 스펙(영역 색을 덮어쓰기 전). 처음 부를 때 재질의 조각을 원본으로 기억한다. */
export function garmentSourcePart(material: THREE.Material): GarmentPart | null {
  const stored = material.userData[SOURCE_PART_KEY] as GarmentPart | undefined;
  if (stored) return stored;
  const part = material.userData.studioVrmGarmentPart as GarmentPart | undefined;
  if (part) material.userData[SOURCE_PART_KEY] = part;
  return part ?? null;
}

function clearPattern(material: MToonMaterial): void {
  const owned = material.userData[PATTERN_TEXTURE_KEY] as THREE.Texture | undefined;
  if (!owned) return;
  if (material.map === owned) material.map = null;
  if (material.shadeMultiplyTexture === owned) material.shadeMultiplyTexture = null;
  owned.dispose();
  material.userData[PATTERN_TEXTURE_KEY] = undefined;
  material.needsUpdate = true;
}

/**
 * 장착 상태의 영역 색 · 무늬를 재질 하나에 입힌다. 직조 노멀맵 · 원단 · 매트캡 계산은 기존 스타일 함수가 그대로 한다.
 * `part` 가 없으면(천 물리 치마) 몸판 영역으로 본다.
 */
export function applyGarmentRegionMaterial(
  target: GarmentRegionMaterialTarget,
  equip: Pick<WardrobeEquip, "color" | "regions" | "fabricId">,
  weave: THREE.DataTexture | null,
  options: { readonly onImageReady?: () => void; readonly tiles?: GarmentPatternTiles } = {},
): GarmentRegionMaterialResult {
  const { material } = target;
  const source = garmentSourcePart(material);
  const region = source?.colorRegion ?? "body";
  const color = resolveGarmentPartColor(equip, source ? source : { colorRegion: "body" });
  const overridden = Boolean(equip.regions?.[region]?.color);
  // 사용자가 영역 색을 고르면 블레이저 안단(깃 · 라펠)의 명도 보정도 빼서 고른 색 그대로 보이게 한다.
  const styledPart: GarmentPart | null = source
    ? { ...source, color, ...(overridden && source.shape.kind === "lathe" && source.shape.tailoring === "blazer-facing"
      ? { shape: { ...source.shape, tailoring: undefined } } : {}) }
    : null;
  applyStudioVrmGarmentMToonStyle(material, styledPart, color, equip.fabricId, weave);
  if (source) material.userData.studioVrmGarmentPart = source;

  const pattern = resolveGarmentPartPattern(equip, source ?? { colorRegion: "body" });
  const projection = pattern ? chooseGarmentPatternProjection(source, pattern.projection) : "uv";
  if (target.geometry && (projection === "triplanar" || target.geometry.userData[ORIGINAL_UV_KEY])) {
    const vertices = garmentMaterialVertexIndices(target.geometry, target.materialIndex ?? 0);
    setGarmentBoxUv(target.geometry, vertices, Boolean(pattern) && projection === "triplanar");
  }
  if (!pattern) {
    clearPattern(material);
    return { patterned: false, pendingImage: false };
  }
  const key = JSON.stringify([pattern.kind, pattern.colors, pattern.density, pattern.image?.mode, color]);
  const dataUrl = pattern.image?.dataUrl;
  const decal = pattern.kind === "image" && pattern.image?.mode === "decal";
  let texture = material.userData[PATTERN_TEXTURE_KEY] as THREE.DataTexture | undefined;
  const pixels = texture && patternPixels.get(texture);
  if (!texture || pixels?.key !== key || pixels.dataUrl !== dataUrl) {
    const cached = options.tiles?.get(pattern);
    const raster = cached?.color === color ? cached.raster : rasterizeGarmentPattern(pattern, color, options.onImageReady);
    if (!raster) {
      clearPattern(material);
      return { patterned: false, pendingImage: Boolean(dataUrl && waitingForImage.has(dataUrl)) };
    }
    options.tiles?.set(pattern, { raster, color });
    if (texture) texture.dispose();
    texture = createPatternTexture(raster, decal);
    patternPixels.set(texture, { key, dataUrl });
    material.userData[PATTERN_TEXTURE_KEY] = texture;
  }
  // 크기·각도·위치는 픽셀을 다시 만들지 않고 두 음영 채널의 변환 행렬에 반영한다.
  const repeat = garmentPatternRepeat(source, projection, pattern.scale);
  texture.repeat.set(decal ? 1 : repeat[0], decal ? 1 : repeat[1]);
  texture.offset.set(pattern.offset[0], pattern.offset[1]);
  texture.rotation = THREE.MathUtils.degToRad(pattern.rotation);
  // 음영 비율 = 영역 색의 음영 ÷ 영역 색(선형). 0 에 가까운 채널은 비율 0.6 으로 둔다.
  const base = new THREE.Color(color);
  const shade = material.shadeColorFactor.clone();
  const ratio = (s: number, b: number) => (b > 1e-3 ? Math.min(1, Math.max(0, s / b)) : 0.6);
  material.shadeColorFactor.setRGB(ratio(shade.r, base.r), ratio(shade.g, base.g), ratio(shade.b, base.b));
  material.color.setRGB(1, 1, 1);
  if (!material.map || !material.shadeMultiplyTexture) material.needsUpdate = true;
  material.map = texture;
  material.shadeMultiplyTexture = texture;
  syncGarmentPatternUvTransform(material, texture);
  return { patterned: true, pendingImage: false };
}
