/**
 * 브러시 질감 타일 — 획이 서버 파일 없이 스스로 들고 다니는 종이·무늬 한 장.
 *
 * `grain.source`(R8 에셋 참조)는 작품에 저장된 PNG 를 가리킨다. 서버는 저장되지 않은 참조가 든 획을 거절하고, 그리는
 * 쪽은 바이트가 등록되지 않으면 획을 통째로 거절한다. 내장 질감과 사용자가 고른 그림은 파일이 필요 없으므로
 * `grain.tile`에 이름이나 작은 그림을 직접 적는다. 그래서 등록·내려받기·작품 저장과 상관없이 어디서나 같은 그림이 나온다.
 *
 * - `builtin`: 이름만 적는다. 바이트는 필요할 때 같은 식으로 굽는다.
 * - `gray4`: 정사각 회색 그림을 텍셀당 4비트로 적는다. 획 하나의 메타데이터 한도(16KiB)를 직접 만든 촉과 나눠 쓴다.
 */

import { sha256HexPortable } from "../studio-sha256";

import {
  STUDIO_BRUSH_BUILTIN_GRAIN_TILE_SIZE,
  STUDIO_BRUSH_PATTERN_STYLE_IDS_V1,
  bakeStudioBrushPatternTileBytes,
  bakeStudioPaperMediaTileBytes,
  type StudioBrushPatternStyleIdV1,
} from "./studio-brush-grain-tile-fields";
import {
  normalizeStudioBrushR8TextureGrainSource,
  type StudioBrushR8TextureGrainSource,
} from "./studio-brush-r8-grain-asset-contract";
import { STUDIO_PAPER_PRESET_IDS_V1, type StudioPaperPresetIdV1 } from "./studio-paper-media-profile";

export type StudioBrushBuiltinGrainTileId = `paper:${StudioPaperPresetIdV1}` | `pattern:${StudioBrushPatternStyleIdV1}`;

export type StudioBrushGrainTile =
  | Readonly<{ kind: "builtin"; id: StudioBrushBuiltinGrainTileId }>
  | Readonly<{ kind: "gray4"; size: number; data: string }>;

export interface StudioBrushGrainTileTexels {
  /** 그림이 같으면 같고 다르면 다른 짧은 이름. 도장 캐시의 열쇠에 들어간다. */
  readonly key: string;
  readonly size: number;
  readonly texels: Uint8Array;
}

/** `grain.scale`은 무늬 한 칸의 크기이고, 타일 한 장은 가로세로 32칸이다(직조 한 올·망점 하나가 한 칸). */
export const STUDIO_BRUSH_GRAIN_TILE_CELLS = 32;

const GRAY_TILE_SIZE_RANGE = { min: 16, max: 128 } as const;
/** 한 번에 풀어 두는 타일 수. 내장 열 장과 작품에 섞인 사용자 그림 몇 장을 담는다. */
const TEXEL_CACHE_LIMIT = 24;

export const STUDIO_BRUSH_BUILTIN_GRAIN_TILE_IDS: readonly StudioBrushBuiltinGrainTileId[] = Object.freeze([
  ...STUDIO_PAPER_PRESET_IDS_V1.map((id) => `paper:${id}` as const),
  ...STUDIO_BRUSH_PATTERN_STYLE_IDS_V1.map((id) => `pattern:${id}` as const),
]);

const BUILTIN_BY_LEGACY_ASSET_ID: ReadonlyMap<string, StudioBrushBuiltinGrainTileId> = new Map([
  ...STUDIO_PAPER_PRESET_IDS_V1.map((id) => [`studio-paper-media-v1.${id}.256`, `paper:${id}`] as const),
  ...STUDIO_BRUSH_PATTERN_STYLE_IDS_V1.map((id) => [`studio-brush-pattern-v1.${id}.256`, `pattern:${id}`] as const),
]);

function dataProperty(source: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}

function grayTileDataLength(size: number): number {
  return Math.ceil(size * size / 2 / 3) * 4;
}

/** 알 수 없는 타일은 null 이다. 다른 질감으로 바꾸지 않고 부르는 쪽이 질감을 끈다. */
export function normalizeStudioBrushGrainTile(value: unknown): StudioBrushGrainTile | null {
  if (typeof value !== "object" || value === null) return null;
  const kind = dataProperty(value, "kind");
  if (kind === "builtin") {
    const id = STUDIO_BRUSH_BUILTIN_GRAIN_TILE_IDS.find((candidate) => candidate === dataProperty(value, "id"));
    return id ? { kind, id } : null;
  }
  const size = dataProperty(value, "size"), data = dataProperty(value, "data");
  return kind === "gray4"
    && typeof size === "number" && Number.isSafeInteger(size) && size % 2 === 0
    && size >= GRAY_TILE_SIZE_RANGE.min && size <= GRAY_TILE_SIZE_RANGE.max
    && typeof data === "string" && data.length === grayTileDataLength(size)
    && /^[A-Za-z0-9+/]+={0,2}$/u.test(data)
    ? { kind, size, data }
    : null;
}

/** 예전 브러시가 파일 참조로 적어 둔 내장 질감의 이름. 작품에 저장된 파일이면 null 이다. */
function studioBrushGrainTileOfLegacySource(source: StudioBrushR8TextureGrainSource): StudioBrushGrainTile | null {
  const id = BUILTIN_BY_LEGACY_ASSET_ID.get(source.asset.assetId);
  return id ? { kind: "builtin", id } : null;
}

/**
 * 파일 참조의 크기는 타일 한 장의 폭이고 타일의 크기는 무늬 한 칸의 폭이다. 한 칸(32px)보다 작은 값은 편집기가
 * 질감을 고르면서 그대로 남긴 «한 칸의 폭»이라 옮기지 않는다.
 */
function studioBrushGrainTileScaleOfLegacySource(scale: number): number {
  return scale < STUDIO_BRUSH_GRAIN_TILE_CELLS ? scale : scale / STUDIO_BRUSH_GRAIN_TILE_CELLS;
}

type OwnProperty = Readonly<{ status: "absent" | "poisoned" }> | Readonly<{ status: "data"; value: unknown }>;

function isAuthored(property: OwnProperty): boolean {
  return property.status === "poisoned" || (property.status === "data" && property.value != null);
}

/**
 * 그레인 정규화에서 질감 그림을 붙인다. 타일 → 파일 참조 → 절차적 노이즈 순서로 고르고, 적혀 있는데 읽을 수 없으면
 * 다른 질감으로 바꾸지 않고 끈다(`amount: 0`). 그림이 없는 예전 그레인에는 열쇠를 더하지 않아 저장 글자가 그대로다.
 */
export function withStudioBrushGrainPattern<T extends { readonly amount: number; readonly scale: number }>(
  procedural: T,
  tileProperty: OwnProperty,
  sourceProperty: OwnProperty,
): T & { tile?: StudioBrushGrainTile; source?: Readonly<StudioBrushR8TextureGrainSource> } {
  if (isAuthored(tileProperty)) {
    const tile = tileProperty.status === "data" ? normalizeStudioBrushGrainTile(tileProperty.value) : null;
    return tile ? { ...procedural, tile } : { ...procedural, amount: 0 };
  }
  if (!isAuthored(sourceProperty)) return procedural;
  const source = sourceProperty.status === "data" ? normalizeStudioBrushR8TextureGrainSource(sourceProperty.value) : null;
  if (!source) return { ...procedural, amount: 0 };
  const tile = studioBrushGrainTileOfLegacySource(source);
  return tile
    ? { ...procedural, scale: studioBrushGrainTileScaleOfLegacySource(procedural.scale), tile }
    : { ...procedural, source };
}

/** 0..255 회색 바이트를 텍셀당 4비트 타일로 적는다. */
export function encodeStudioBrushGrayTile(size: number, gray: ArrayLike<number>): StudioBrushGrainTile & { kind: "gray4" } {
  let packed = "";
  for (let index = 0; index < size * size; index += 2) {
    packed += String.fromCharCode(Math.round(gray[index]! / 17) << 4 | Math.round(gray[index + 1]! / 17));
  }
  return { kind: "gray4", size, data: btoa(packed) };
}

function texelsOf(tile: StudioBrushGrainTile): StudioBrushGrainTileTexels {
  if (tile.kind === "builtin") {
    const [family, id] = tile.id.split(":") as ["paper", StudioPaperPresetIdV1] | ["pattern", StudioBrushPatternStyleIdV1];
    const texels = family === "paper" ? bakeStudioPaperMediaTileBytes(id) : bakeStudioBrushPatternTileBytes(id);
    return { key: tile.id, size: STUDIO_BRUSH_BUILTIN_GRAIN_TILE_SIZE, texels };
  }
  const packed = atob(tile.data);
  const texels = new Uint8Array(tile.size * tile.size);
  for (let index = 0; index < texels.length; index += 1) {
    texels[index] = (index % 2 === 0 ? packed.charCodeAt(index >> 1) >> 4 : packed.charCodeAt(index >> 1) & 15) * 17;
  }
  return { key: `gray4:${tile.size}:${sha256HexPortable(texels).slice(0, 32)}`, size: tile.size, texels };
}

const texelCache = new Map<string, StudioBrushGrainTileTexels>();

/** 정규화를 거친 타일의 텍셀. 같은 타일은 다시 굽지 않는다. */
export function resolveStudioBrushGrainTileTexels(tile: StudioBrushGrainTile): StudioBrushGrainTileTexels {
  const name = tile.kind === "builtin" ? tile.id : tile.data;
  const resolved = texelCache.get(name) ?? Object.freeze(texelsOf(tile));
  texelCache.delete(name);
  texelCache.set(name, resolved);
  if (texelCache.size > TEXEL_CACHE_LIMIT) texelCache.delete(texelCache.keys().next().value!);
  return resolved;
}
