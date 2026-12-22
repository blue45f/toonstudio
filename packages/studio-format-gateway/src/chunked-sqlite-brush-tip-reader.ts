/**
 * @file chunked-sqlite-brush-tip-reader.ts
 * @description `.clip`의 끝 모양 묶음(`BrushPatternStyle`)과 브러시 그림(`BrushPatternImage`: 끝 모양과 종이 질감)을 읽는다(31차 개정, 설계 문서 3.19·
 * 3.20절).
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)의 브러시 관리자 읽기 코드를 정적 분석하고(R1), CELSYS 공식 샘플(R0)의 표와 맞춰 보았다. 디컴파일한
 * 코드는 옮기지 않았다.
 * - 두 표 모두 관리자 행에서 시작하는 사슬이다(`FirstPattern`, `FirstPatternImage`). 행을 고르는 규칙은 브러시 설정과 같다(`chunked-sqlite-style-chain.ts`).
 * - 묶음의 `ImageIndex`는 그림 번호를 u32(빅엔디언)로 `ImageNumber`개 이어 적은 것이다. 남는 바이트는 보지 않는다. 모자라거나 `ImageNumber`가 음수면
 *   CSP는 캔버스 읽기를 그만둔다. 판독기는 그 묶음만 싣지 않는다.
 * - 사슬에 없는 그림 번호의 자리는 빈 채로 차례에 든다.
 * - `OrderType`·`Reverse2`·`ImageNumber`의 NULL과 없는 열은 0이다. 옛 열 `Reverse`는 CSP 5.1.5가 읽지 않는다.
 * - 종이 질감은 묶음 없이 브러시 설정의 `TexturePattern`이 그림을 바로 가리키고, 그림의 불투명도만 쓴다.
 * - 그림의 화소는 `Mipmap`이 가리키는 밉맵의 첫 단계에 있다. R0에서는 줄인 단계에 화소가 저장되어 있지 않다.
 */

import { clipBrushInt32 } from "./chunked-sqlite-brush-defaults";
import { CLIP_BRUSH_TEXTURE_FLAG, type ClipBrushTexture } from "./chunked-sqlite-brush-texture";
import { chunkClipIds, resolveClipMipmapChains, tableColumns, type ClipOffscreenRow, type ClipOffscreenRowReader, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import {
  CLIP_SQLITE_MAX_IN_VALUES,
  ClipDocumentError,
  type ClipSqliteColumn,
  type ClipSqliteValue,
} from "./chunked-sqlite-document-types";
import { clipDiagnosticText, type ClipIssueList } from "./chunked-sqlite-issues";
import { clipNumberColumn } from "./chunked-sqlite-layer-model";
import { decodeClipImageOffscreen, releaseClipDecodedBytes, type ClipPixelDecodeSetup } from "./chunked-sqlite-pixels";
import { CLIP_STYLE_CHAIN_LIMITS, listedClipStyleIds, readClipStyleChain, readClipStyleManager, readClipStyleRows, type ClipStyleReadScope } from "./chunked-sqlite-style-chain";

import type { ClipBrushPictures, ClipBrushTipImage } from "./chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "./chunked-sqlite-brush-types";

export const CLIP_BRUSH_TIP_LIMITS = Object.freeze({
  /** 묶음 하나의 그림 수(R0 최대 7). 넘는 묶음은 싣지 않는다. */
  maxImagesPerStyle: 4_096,
});

/** 그림 번호 하나의 바이트 수. */
const IMAGE_ID_BYTES = 4;
/** 불투명도만 저장한 그림을 채우는 회색. 검정은 획의 주색이 된다. */
const INK_GRAY = 0;
/** 끝 모양 그림을 쓰는 브러시 설정(`StyleFlag`). */
const TIP_IMAGE_FLAG = 0x10;
/** 한 번에 읽는 오프스크린 행의 수. */
const OFFSCREEN_BATCH = 16;

/** 브러시 설정들이 쓰는 그림의 번호. */
export interface ClipBrushPictureIds {
  /** 끝 모양 묶음(`PatternStyle`). */
  readonly tips: ReadonlySet<number>;
  /** 종이 질감 그림(`TexturePattern`). */
  readonly textures: ReadonlySet<number>;
}

/** 브러시 설정들이 찍을 때 쓰는 끝 모양 묶음과 종이 질감의 번호. 이중 브러시의 둘째 설정도 본다. */
export function clipBrushPictureIds(styles: Iterable<ClipBrushStyle>): ClipBrushPictureIds {
  const tips = new Set<number>();
  const textures = new Set<number>();
  for (const style of styles) {
    for (const { integers } of style.dualStyle === null ? [style] : [style, style.dualStyle]) {
      if ((integers.StyleFlag & TIP_IMAGE_FLAG) !== 0 && integers.PatternStyle !== 0) tips.add(integers.PatternStyle);
      if ((integers.TextureFlag & CLIP_BRUSH_TEXTURE_FLAG.enabled) !== 0 && integers.TexturePattern !== 0) textures.add(integers.TexturePattern);
    }
  }
  return { tips, textures };
}

/** 묶음 행 하나. 그림은 번호만 안다. */
interface TipStyleRow {
  readonly order: number;
  readonly flips: number;
  readonly imageIds: readonly number[];
}

/** 묶음 행의 칸을 푼다. CSP가 읽기를 그만두는 칸이면 알리고 null이다. */
function decodeStyle(scope: ClipStyleReadScope, id: number, names: readonly string[], row: readonly ClipSqliteValue[]): TipStyleRow | null {
  const { ctx, unsupported } = scope;
  const cell = (name: string): ClipSqliteValue | undefined => (names.includes(name) ? row[names.indexOf(name)] : undefined);
  const broken = (why: string): null => {
    ctx.warnings.add("semantic", "clip-tip-images-invalid", `끝 모양 묶음 ${id}의 ${why} 싣지 않았다(CSP는 이런 행에서 캔버스 읽기를 그만둔다)`);
    return null;
  };
  const integer = (name: string): number | null => {
    const value = cell(name);
    return value === null || value === undefined ? 0 : clipBrushInt32(value, false);
  };
  const [count, order, flips] = [integer("ImageNumber"), integer("OrderType"), integer("Reverse2")];
  if (count === null || order === null || flips === null) {
    ctx.warnings.add("semantic", "clip-tip-images-invalid", `끝 모양 묶음 ${id}의 ImageNumber·OrderType·Reverse2 가운데 수가 아닌 칸이 있어 싣지 않았다(판독기의 규칙이다)`);
    return null;
  }
  if (count < 0) return broken("ImageNumber가 음수라");
  if (count > CLIP_BRUSH_TIP_LIMITS.maxImagesPerStyle) {
    unsupported.add("resource", "clip-tip-too-many-images", `끝 모양 묶음 ${id}의 그림이 ${count}장이라 한도 ${CLIP_BRUSH_TIP_LIMITS.maxImagesPerStyle}장을 넘어 싣지 않았다`);
    return null;
  }
  const list = cell("ImageIndex");
  const bytes = list instanceof Uint8Array ? list : new Uint8Array();
  if (bytes.byteLength < count * IMAGE_ID_BYTES) return broken(`ImageIndex가 그림 ${count}장의 번호보다 짧아`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { order, flips, imageIds: Array.from({ length: count }, (_, index) => view.getUint32(index * IMAGE_ID_BYTES, false)) };
}

/** 그림을 푸는 데 드는 것. 픽셀 해독과 예산을 같이 쓴다. */
export interface ClipBrushTipPixelSource {
  readonly setup: ClipPixelDecodeSetup;
  readonly readOffscreens: ClipOffscreenRowReader | null;
}

/** RGBA 그림에서 불투명도만 뽑는다. */
function alphaPlane(pixels: Uint8Array): Uint8Array {
  const alpha = new Uint8Array(pixels.length / 4);
  for (let at = 0; at < alpha.length; at += 1) alpha[at] = pixels[at * 4 + 3]!;
  return alpha;
}

/** 끝 모양 그림과 종이 질감. */
interface BrushImages {
  readonly tips: ReadonlyMap<number, ClipBrushTipImage>;
  readonly textures: ReadonlyMap<number, ClipBrushTexture>;
}

/** 끝 모양 그림 `tipIds`와 종이 질감 `textureIds`의 화소를 읽는다. 읽지 못한 그림은 알리고 뺀다. */
async function readImages(scope: ClipStyleReadScope, head: Parameters<typeof readClipStyleChain>[2], tipIds: ReadonlySet<number>, textureIds: ReadonlySet<number>, source: ClipBrushTipPixelSource): Promise<BrushImages> {
  const { ctx, unsupported } = scope;
  const tips = new Map<number, ClipBrushTipImage>();
  const textures = new Map<number, ClipBrushTexture>();
  if (tipIds.size === 0 && textureIds.size === 0) return { tips, textures };
  const table = await readClipStyleChain(scope, "BrushPatternImage", head);
  if (table === null) return { tips, textures };
  const missing = (ids: ReadonlySet<number>): number => [...ids].filter((id) => !table.chain.has(id)).length;
  if (missing(tipIds) > 0) {
    ctx.warnings.add("semantic", "clip-tip-image-unresolved", `끝 모양 묶음이 가리키는 그림 ${missing(tipIds)}장이 관리자 사슬에 없어 그 자리를 비워 두었다`);
  }
  if (missing(textureIds) > 0) {
    ctx.warnings.add("semantic", "clip-tip-texture-unresolved", `브러시 설정이 가리키는 종이 질감 ${missing(textureIds)}장이 관리자 사슬에 없어 싣지 않았다`);
  }
  const listed = [...new Set([...tipIds, ...textureIds])].filter((id) => table.chain.has(id)).sort((left, right) => left - right);
  if (listed.length === 0) return { tips, textures };
  const mipmaps = new Map<number, number>();
  if ((await tableColumns(ctx, "BrushPatternImage"))?.has("Mipmap") === true) {
    await readClipStyleRows(scope, "BrushPatternImage", [clipNumberColumn("Mipmap")], listed, table.rows, (id, row) => {
      const mipmap = row[0] === null || row[0] === undefined ? 0 : clipBrushInt32(row[0], true);
      if (mipmap !== null && mipmap !== 0) mipmaps.set(id, mipmap);
    });
  }
  const chains = await resolveClipMipmapChains(ctx, [...mipmaps.values()]);
  const byOffscreen = new Map<number, number[]>();
  const lost = (id: number, why: string): void => unsupported.add("resource", "clip-tip-image-unreadable", `브러시 그림 ${id}을 읽지 못했다: ${why}`);
  for (const id of listed) {
    const link = chains.get(mipmaps.get(id) ?? 0);
    if (link === undefined || typeof link === "string") lost(id, "화소를 담은 밉맵이나 오프스크린을 찾지 못했다");
    else byOffscreen.set(link.offscreenId, [...(byOffscreen.get(link.offscreenId) ?? []), id]);
  }
  // 줄여 그릴 때 그림의 크기가 배율을 정하므로, 레이어의 화소와 달리 저장된 블록만 잘라 담지 않는다.
  const setup: ClipPixelDecodeSetup = { ...source.setup, sink: null };
  for (const batch of chunkClipIds([...byOffscreen.keys()], Math.min(OFFSCREEN_BATCH, CLIP_SQLITE_MAX_IN_VALUES))) {
    const rows = (await source.readOffscreens?.(batch)) ?? new Map<number, ClipOffscreenRow>();
    for (const offscreenId of batch) {
      const row = rows.get(offscreenId);
      const outcome = row === undefined ? null : await decodeClipImageOffscreen(setup, row, INK_GRAY);
      const ids = byOffscreen.get(offscreenId)!;
      if (outcome === null || !outcome.ok) {
        for (const id of ids) lost(id, outcome === null ? "오프스크린 행이 없다" : outcome.message);
        continue;
      }
      const { width, height, pixels, kind } = outcome.pixels;
      if (pixels === null) continue;
      const alpha = ids.some((id) => textureIds.has(id)) ? alphaPlane(pixels) : null;
      for (const id of ids) {
        if (tipIds.has(id)) tips.set(id, { id, width, height, data: pixels, isColored: kind === "rgba" });
        if (alpha !== null && textureIds.has(id)) textures.set(id, { id, width, height, alpha });
      }
      // 질감은 불투명도만 남기므로 색이 차지하던 몫을 돌려준다.
      if (!ids.some((id) => tipIds.has(id))) releaseClipDecodedBytes(source.setup, pixels.byteLength - width * height);
    }
  }
  return { tips, textures };
}

/** 묶음 행을 읽는다. 사슬에 없거나 풀지 못한 묶음은 알리고 뺀다. */
async function readTipStyles(scope: ClipStyleReadScope, head: Parameters<typeof readClipStyleChain>[2], ids: readonly number[]): Promise<ReadonlyMap<number, TipStyleRow>> {
  const styles = new Map<number, TipStyleRow>();
  if (ids.length === 0) return styles;
  const table = await readClipStyleChain(scope, "BrushPatternStyle", head);
  if (table === null) return styles;
  const listed = listedClipStyleIds(scope, "BrushPatternStyle", table, ids);
  const present = (await tableColumns(scope.ctx, "BrushPatternStyle")) ?? new Set<string>();
  const columns: readonly ClipSqliteColumn[] = [
    ...["ImageNumber", "OrderType", "Reverse2"].map(clipNumberColumn),
    { name: "ImageIndex", limit: CLIP_BRUSH_TIP_LIMITS.maxImagesPerStyle * IMAGE_ID_BYTES, textLimit: 0 },
  ].filter(({ name }) => present.has(name));
  const names = columns.map(({ name }) => name);
  await readClipStyleRows(scope, "BrushPatternStyle", columns, listed, table.rows, (id, row) => {
    const style = decodeStyle(scope, id, names, row);
    if (style !== null) styles.set(id, style);
  });
  return new Map(listed.flatMap((id) => (styles.has(id) ? [[id, styles.get(id)!] as const] : [])));
}

/**
 * 브러시 설정이 쓰는 끝 모양 묶음과 종이 질감을 그림과 함께 읽는다(`ids`는 `clipBrushPictureIds`의 번호). 사슬에 없는 것은 `clip-tip-style-unresolved`·
 * `clip-tip-texture-unresolved`로 알리고 싣지 않는다. 판독기가 실패하면 `clip-tip-unreadable`을 남기고 그때까지 읽은 것도 버린 빈 결과를
 * 돌려준다(중단 신호는 그대로 던진다).
 */
export async function readClipBrushPictures(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  canvasId: number,
  ids: ClipBrushPictureIds,
  source: ClipBrushTipPixelSource,
): Promise<ClipBrushPictures> {
  const scope: ClipStyleReadScope = {
    ctx,
    unsupported,
    canvasId,
    limits: CLIP_STYLE_CHAIN_LIMITS,
    pace: source.setup.pace,
    code: "clip-tip",
    subject: "끝 모양 묶음",
    pointedBy: "브러시 설정이",
  };
  const nothing: ClipBrushPictures = { tips: new Map(), textures: new Map() };
  if (ids.tips.size === 0 && ids.textures.size === 0) return nothing;
  try {
    const heads = await readClipStyleManager(scope, ["FirstPattern", "FirstPatternImage"]);
    if (heads === null) return nothing;
    const styles = await readTipStyles(scope, heads[0], [...ids.tips].sort((left, right) => left - right));
    const images = await readImages(scope, heads[1], new Set([...styles.values()].flatMap(({ imageIds }) => imageIds)), ids.textures, source);
    const tips = new Map([...styles].map(([id, { order, flips, imageIds }]) => [id, { id, order, flips, images: imageIds.map((image) => images.tips.get(image) ?? null) }] as const));
    return { tips, textures: images.textures };
  } catch (error) {
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-tip-unreadable", `끝 모양과 종이 질감을 읽지 못했다: ${clipDiagnosticText(error.message, 200)}`);
      return nothing;
    }
    throw error;
  }
}
