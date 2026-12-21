/**
 * Jylänki MaxRects-BSSF(Best Short Side Fit + Best Area Fit) 2D 직교 직사각형 빈 패커 및
 * 1px 경계 외삽(Edge-Clamp Extrusion — GPU 바이리니어 UV 밉맵 번짐 방지) Power-of-Two 스프라이트 텍스처 아틀라스
 * (`.png` + PixiJS · Phaser · Unity · Godot 표준 TexturePacker JSON Hash `.json`) 직렬화 엔진.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import { loadCutEditSource } from "./story-cut-canvas-edit-engine";
import { encodeLargeRgbaToPngDataUrl } from "./story-vertical-webtoon-strip-compositor";

export interface PackableRectInput {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

export interface PackedRectPlacement {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface MaxRectsBinPackResult {
  readonly atlasWidth: number;
  readonly atlasHeight: number;
  readonly placements: readonly PackedRectPlacement[];
  readonly occupancyRatio: number;
  readonly hasZeroOverlap: boolean;
}

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsIntersect(a: FreeRect, b: FreeRect): boolean {
  return !(b.x >= a.x + a.w || b.x + b.w <= a.x || b.y >= a.y + a.h || b.y + b.h <= a.y);
}

function isContainedIn(inner: FreeRect, outer: FreeRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

function tryPackFixedBinMaxRectsBssf(
  sortedItems: readonly PackableRectInput[],
  binW: number,
  binH: number,
  paddingPx: number,
): readonly PackedRectPlacement[] | null {
  let freeRects: FreeRect[] = [{ x: 0, y: 0, w: binW, h: binH }];
  const placements: PackedRectPlacement[] = [];

  for (const item of sortedItems) {
    const reqW = item.width + paddingPx * 2;
    const reqH = item.height + paddingPx * 2;

    let bestShortSide = Number.POSITIVE_INFINITY;
    let bestAreaFit = Number.POSITIVE_INFINITY;
    let bestNode: FreeRect | null = null;

    for (const fr of freeRects) {
      if (fr.w >= reqW && fr.h >= reqH) {
        const leftoverH = fr.w - reqW;
        const leftoverV = fr.h - reqH;
        const shortSide = Math.min(leftoverH, leftoverV);
        const areaFit = fr.w * fr.h - reqW * reqH;
        if (
          shortSide < bestShortSide ||
          (shortSide === bestShortSide && areaFit < bestAreaFit)
        ) {
          bestShortSide = shortSide;
          bestAreaFit = areaFit;
          bestNode = { x: fr.x, y: fr.y, w: reqW, h: reqH };
        }
      }
    }

    if (!bestNode) return null;

    placements.push({
      id: item.id,
      x: bestNode.x + paddingPx,
      y: bestNode.y + paddingPx,
      width: item.width,
      height: item.height,
    });

    const nextFree: FreeRect[] = [];
    for (const fr of freeRects) {
      if (!rectsIntersect(fr, bestNode)) {
        nextFree.push(fr);
        continue;
      }
      if (bestNode.x > fr.x) {
        nextFree.push({ x: fr.x, y: fr.y, w: bestNode.x - fr.x, h: fr.h });
      }
      if (bestNode.x + bestNode.w < fr.x + fr.w) {
        const rightX = bestNode.x + bestNode.w;
        nextFree.push({ x: rightX, y: fr.y, w: fr.x + fr.w - rightX, h: fr.h });
      }
      if (bestNode.y > fr.y) {
        nextFree.push({ x: fr.x, y: fr.y, w: fr.w, h: bestNode.y - fr.y });
      }
      if (bestNode.y + bestNode.h < fr.y + fr.h) {
        const botY = bestNode.y + bestNode.h;
        nextFree.push({ x: fr.x, y: botY, w: fr.w, h: fr.y + fr.h - botY });
      }
    }

    // 다른 자유 사각형 내부에 완전히 포함되는 잉여 조각 제거(Prune)
    const pruned: FreeRect[] = [];
    for (let i = 0; i < nextFree.length; i += 1) {
      let dominated = false;
      const cand = nextFree[i]!;
      for (let j = 0; j < nextFree.length; j += 1) {
        if (i !== j && isContainedIn(cand, nextFree[j]!)) {
          dominated = true;
          break;
        }
      }
      if (!dominated) pruned.push(cand);
    }
    freeRects = pruned;
  }

  return placements;
}

export function verifyZeroPairwiseOverlap(placements: readonly PackedRectPlacement[]): boolean {
  for (let i = 0; i < placements.length; i += 1) {
    const a = placements[i]!;
    for (let j = i + 1; j < placements.length; j += 1) {
      const b = placements[j]!;
      const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (overlapX > 0 && overlapY > 0) return false;
    }
  }
  return true;
}

const POT_CANDIDATES: readonly (readonly [number, number])[] = [
  [128, 128],
  [256, 128],
  [256, 256],
  [512, 256],
  [512, 512],
  [1024, 512],
  [1024, 1024],
  [2048, 1024],
  [2048, 2048],
  [4096, 2048],
  [4096, 4096],
];

/**
 * 직사각형 집합을 최소 면적의 2의 거듭제곱(Power-of-Two) 텍스처 빈 안에 MaxRects-BSSF로 패킹한다.
 */
export function packRectanglesMaxRectsBssf(
  items: readonly PackableRectInput[],
  paddingPx = 2,
): MaxRectsBinPackResult {
  if (items.length === 0) {
    return {
      atlasWidth: 64,
      atlasHeight: 64,
      placements: [],
      occupancyRatio: 0,
      hasZeroOverlap: true,
    };
  }

  const sorted = [...items].sort(
    (a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height) || b.width * b.height - a.width * a.height,
  );
  const usedArea = sorted.reduce((acc, it) => acc + it.width * it.height, 0);

  for (const [binW, binH] of POT_CANDIDATES) {
    if (binW * binH < usedArea) continue;
    const packed = tryPackFixedBinMaxRectsBssf(sorted, binW, binH, paddingPx);
    if (packed) {
      return {
        atlasWidth: binW,
        atlasHeight: binH,
        placements: packed,
        occupancyRatio: Number((usedArea / (binW * binH)).toFixed(4)),
        hasZeroOverlap: verifyZeroPairwiseOverlap(packed),
      };
    }
  }

  // 초대형 폴백: 세로 스택
  const maxW = Math.max(64, ...sorted.map((s) => s.width + paddingPx * 2));
  let curY = paddingPx;
  const fallback: PackedRectPlacement[] = sorted.map((it) => {
    const pl: PackedRectPlacement = {
      id: it.id,
      x: paddingPx,
      y: curY,
      width: it.width,
      height: it.height,
    };
    curY += it.height + paddingPx * 2;
    return pl;
  });
  return {
    atlasWidth: maxW,
    atlasHeight: Math.max(64, curY),
    placements: fallback,
    occupancyRatio: Number((usedArea / (maxW * Math.max(64, curY))).toFixed(4)),
    hasZeroOverlap: verifyZeroPairwiseOverlap(fallback),
  };
}

export interface SpriteAtlasFrameSpec {
  readonly frame: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly rotated: false;
  readonly trimmed: false;
  readonly spriteSourceSize: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly sourceSize: { readonly w: number; readonly h: number };
  readonly uvRect: readonly [number, number, number, number];
  readonly cutNumber: number;
  readonly sceneTitle: string;
}

export interface SpriteTextureAtlasManifest {
  readonly frames: Readonly<Record<string, SpriteAtlasFrameSpec>>;
  readonly meta: {
    readonly app: "ToonStudio Story Atelier MaxRects-BSSF";
    readonly version: "1.0";
    readonly image: string;
    readonly format: "RGBA8888";
    readonly size: { readonly w: number; readonly h: number };
    readonly scale: "1";
    readonly occupancyRatio: number;
  };
}

export interface CompiledSpriteTextureAtlas {
  readonly atlasWidth: number;
  readonly atlasHeight: number;
  readonly occupancyRatio: number;
  readonly hasZeroOverlap: boolean;
  readonly atlasPngDataUrl: string;
  readonly atlasJson: string;
  readonly manifest: SpriteTextureAtlasManifest;
}

/**
 * 회차의 모든 컷 이미지를 MaxRects-BSSF Power-of-Two 아틀라스에 1px 가장자리 외삽(Edge-Clamp)과 함께 블리팅하고,
 * 게임/인터랙티브 웹툰 엔진 표준 PNG + TexturePacker JSON Hash 쌍을 생성한다.
 */
export function buildEpisodeSpriteTextureAtlas(
  doc: PlotrDocumentState,
  options?: { readonly maxSpriteSidePx?: number; readonly imageFileName?: string },
): CompiledSpriteTextureAtlas {
  const maxSide = Math.max(48, Math.min(320, Math.round(options?.maxSpriteSidePx ?? 128)));
  const imageFileName = options?.imageFileName ?? "episode-sprite-atlas.png";

  const preparedSprites = doc.cuts.map((cut, idx) => {
    const raw = loadCutEditSource(doc, cut, false);
    const scale = Math.min(1, maxSide / Math.max(1, raw.width, raw.height));
    const sw = Math.max(16, Math.round(raw.width * scale));
    const sh = Math.max(16, Math.round(raw.height * scale));
    return {
      key: `cut_${String(idx + 1).padStart(2, "0")}_${cut.id}`,
      cutNumber: idx + 1,
      sceneTitle: cut.sceneTitle,
      raw,
      width: sw,
      height: sh,
    };
  });

  const packed = packRectanglesMaxRectsBssf(
    preparedSprites.map((s) => ({ id: s.key, width: s.width, height: s.height })),
    2,
  );

  const aw = packed.atlasWidth;
  const ah = packed.atlasHeight;
  const atlasRgba = new Uint8Array(aw * ah * 4);
  const spriteByKey = new Map(preparedSprites.map((s) => [s.key, s]));
  const framesRecord: Record<string, SpriteAtlasFrameSpec> = {};

  for (const pl of packed.placements) {
    const sp = spriteByKey.get(pl.id);
    if (!sp) continue;

    // -1..width, -1..height 루프로 1px 바깥 테두리에 가장자리 픽셀을 외삽(Edge-Clamp Extrusion)하여 UV 경계 번짐 차단
    for (let dy = -1; dy <= pl.height; dy += 1) {
      const dstY = pl.y + dy;
      if (dstY < 0 || dstY >= ah) continue;
      const clampedY = Math.max(0, Math.min(pl.height - 1, dy));
      const srcY = Math.min(
        sp.raw.height - 1,
        Math.floor((clampedY / Math.max(1, pl.height)) * sp.raw.height),
      );

      for (let dx = -1; dx <= pl.width; dx += 1) {
        const dstX = pl.x + dx;
        if (dstX < 0 || dstX >= aw) continue;
        const clampedX = Math.max(0, Math.min(pl.width - 1, dx));
        const srcX = Math.min(
          sp.raw.width - 1,
          Math.floor((clampedX / Math.max(1, pl.width)) * sp.raw.width),
        );

        const sIdx = (srcY * sp.raw.width + srcX) * 4;
        const dIdx = (dstY * aw + dstX) * 4;
        atlasRgba[dIdx] = sp.raw.pixels[sIdx] ?? 240;
        atlasRgba[dIdx + 1] = sp.raw.pixels[sIdx + 1] ?? 240;
        atlasRgba[dIdx + 2] = sp.raw.pixels[sIdx + 2] ?? 244;
        atlasRgba[dIdx + 3] = sp.raw.pixels[sIdx + 3] ?? 255;
      }
    }

    framesRecord[pl.id] = {
      frame: { x: pl.x, y: pl.y, w: pl.width, h: pl.height },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: pl.width, h: pl.height },
      sourceSize: { w: pl.width, h: pl.height },
      uvRect: [
        Number((pl.x / aw).toFixed(5)),
        Number((pl.y / ah).toFixed(5)),
        Number(((pl.x + pl.width) / aw).toFixed(5)),
        Number(((pl.y + pl.height) / ah).toFixed(5)),
      ],
      cutNumber: sp.cutNumber,
      sceneTitle: sp.sceneTitle,
    };
  }

  const manifest: SpriteTextureAtlasManifest = {
    frames: framesRecord,
    meta: {
      app: "ToonStudio Story Atelier MaxRects-BSSF",
      version: "1.0",
      image: imageFileName,
      format: "RGBA8888",
      size: { w: aw, h: ah },
      scale: "1",
      occupancyRatio: packed.occupancyRatio,
    },
  };

  return {
    atlasWidth: aw,
    atlasHeight: ah,
    occupancyRatio: packed.occupancyRatio,
    hasZeroOverlap: packed.hasZeroOverlap,
    atlasPngDataUrl: encodeLargeRgbaToPngDataUrl(aw, ah, atlasRgba),
    atlasJson: JSON.stringify(manifest, null, 2) + "\n",
    manifest,
  };
}
