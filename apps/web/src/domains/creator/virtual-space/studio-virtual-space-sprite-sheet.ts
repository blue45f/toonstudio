import { z } from "zod";

import type { StudioVirtualSpaceFacing } from "./studio-virtual-space-model";
import type { StudioSpriteDirection } from "./studio-virtual-space-sprite";
import { spriteDirectionToFacing } from "./studio-virtual-space-sprite";
import type { StudioCharacterAtlasClip, StudioCharacterSkin } from "./studio-virtual-space-character-skins";
import {
  buildProceduralCharacterSheet,
  defaultProceduralSheetDeps,
  PROCEDURAL_TEXTURE_FRAME_HEIGHT,
  PROCEDURAL_TEXTURE_FRAME_WIDTH,
  type ProceduralCharacterPalette,
  type ProceduralCharacterParts,
  type ProceduralSheetDeps,
} from "./studio-virtual-space-character-procedural";

/**
 * 커스텀 스프라이트 시트 설정
 *
 * 사용자가 직접 올린 PNG 시트(RPG Maker식 그리드)나 내장 프리셋 팩을
 * 가상 오피스의 캐릭터 렌더링에 쓰는 설정. 순수 로직 모듈이며,
 * 실제 렌더링(2D 미리보기·Phaser)은 호출 측이 담당한다.
 *
 * 시트 배치 규약:
 * - 4방향: 행 순서 down, left, right, up (RPG Maker 규약)
 * - 8방향: 행 순서 down, down-left, left, up-left, up, up-right, right, down-right
 *   (`studio-virtual-space-sprite.ts`의 DIRECTION_ROW과 동일)
 * - 각 행의 0..walkFrames-1열이 걷기 사이클, 이후 열은 정지 프레임으로 쓸 수 있다.
 */

/** 업로드 가능한 최대 PNG 크기 (localStorage 저장 한도를 고려한다). */
export const STUDIO_SPRITE_SHEET_MAX_FILE_BYTES = 768 * 1024;

/** 업로드 이미지 한 변의 최대 픽셀. */
export const STUDIO_SPRITE_SHEET_MAX_IMAGE_DIMENSION = 2048;

/** 커스텀 시트 스킨의 표시 높이 기준 (Phaser 로컬 스프라이트 visualHeight 131에 맞춘다). */
export const STUDIO_CUSTOM_SPRITE_REFERENCE_HEIGHT = 131;

export const spriteSheetConfigSchema = z.object({
  /** PNG data URL 또는 `preset:<프리셋 키>`. */
  image: z.string().min(1).max(2_000_000),
  /** 셀 너비(px). */
  frameWidth: z.number().int().min(8).max(1024),
  /** 셀 높이(px). */
  frameHeight: z.number().int().min(8).max(1024),
  /** 방향당 열 수 (걷기 + 정지 프레임 전체). */
  framesPerDirection: z.number().int().min(1).max(16),
  /** 방향 수. */
  directionCount: z.union([z.literal(4), z.literal(8)]),
  /** 행 안에서 걷기 사이클에 쓸 앞쪽 프레임 수. 생략하면 방향당 전체 열을 쓴다. */
  walkFrames: z.number().int().min(1).max(16).optional(),
  /** 앵커 X (0~1, 셀 기준). 발 중심이 보통 0.5다. */
  anchorX: z.number().min(0).max(1).default(0.5),
  /** 앵커 Y (0~1, 셀 기준). 발바닥이 보통 0.9~1이다. */
  anchorY: z.number().min(0).max(1).default(0.95),
  /** 앵커 보정 X (px). */
  offsetX: z.number().int().min(-512).max(512).default(0),
  /** 앵커 보정 Y (px). */
  offsetY: z.number().int().min(-512).max(512).default(0),
  /** 걷기 사이클 초당 프레임. */
  frameRate: z.number().int().min(1).max(30).default(8),
  /** 화면 표시 높이(px). 너비는 셀 비율을 유지한다. */
  displayHeight: z.number().int().min(48).max(256).default(128),
}).refine((config) => (config.walkFrames ?? config.framesPerDirection) <= config.framesPerDirection, {
  message: "걷기 프레임 수는 방향당 프레임 수를 넘을 수 없어요.",
  path: ["walkFrames"],
});

export type StudioSpriteSheetConfig = z.infer<typeof spriteSheetConfigSchema>;

/** 4방향 시트의 facing → 행 (RPG Maker 규약). */
const FACING_ROWS_4: Readonly<Record<StudioVirtualSpaceFacing, number>> = Object.freeze({
  down: 0,
  left: 1,
  right: 2,
  up: 3,
});

/** 8방향 시트의 방향 → 행. */
const DIRECTION_ROWS_8: Readonly<Record<StudioSpriteDirection, number>> = Object.freeze({
  "down": 0,
  "down-left": 1,
  "left": 2,
  "up-left": 3,
  "up": 4,
  "up-right": 5,
  "right": 6,
  "down-right": 7,
});

export const STUDIO_SPRITE_SHEET_DIRECTIONS_4: readonly StudioVirtualSpaceFacing[] =
  Object.freeze(["down", "left", "right", "up"]);

export const STUDIO_SPRITE_SHEET_DIRECTIONS_8: readonly StudioSpriteDirection[] =
  Object.freeze(["down", "down-left", "left", "up-left", "up", "up-right", "right", "down-right"]);

/** facing에 해당하는 시트 행. 4방향 시트에 대각선을 물으면 가장 가까운 facing 행을 쓴다. */
export function spriteSheetFacingRow(config: Pick<StudioSpriteSheetConfig, "directionCount">, facing: StudioVirtualSpaceFacing): number {
  if (config.directionCount === 4) return FACING_ROWS_4[facing];
  return DIRECTION_ROWS_8[facing] ?? 0;
}

/** 8방향 질의에 해당하는 시트 행. 4방향 시트면 facing으로 접는다. */
export function spriteSheetDirectionRow(
  config: Pick<StudioSpriteSheetConfig, "directionCount">,
  direction: StudioSpriteDirection,
): number {
  if (config.directionCount === 8) return DIRECTION_ROWS_8[direction] ?? 0;
  return FACING_ROWS_4[spriteDirectionToFacing(direction)];
}

/** 걷기에 실제 쓸 프레임 수 (walkFrames 생략 시 방향당 전체 열). */
export function spriteSheetWalkFrameCount(config: Pick<StudioSpriteSheetConfig, "framesPerDirection" | "walkFrames">): number {
  return Math.min(config.walkFrames ?? config.framesPerDirection, config.framesPerDirection);
}

/** 정지 자세에 쓸 열. 걷기 프레임 뒤 첫 열이 있으면 그것을, 없으면 0열을 쓴다. */
export function spriteSheetIdleColumn(config: Pick<StudioSpriteSheetConfig, "framesPerDirection" | "walkFrames">): number {
  const walkFrames = spriteSheetWalkFrameCount(config);
  return walkFrames < config.framesPerDirection ? walkFrames : 0;
}

export interface StudioSpriteSheetCell {
  readonly row: number;
  readonly column: number;
  /** Phaser spritesheet 숫자 프레임 인덱스 (행 우선). */
  readonly frameIndex: number;
}

/** 방향·걷기 프레임 → 시트 셀. frame은 0부터 걷기 프레임 수 미만으로 클램프된다. */
export function spriteSheetCell(
  config: Pick<StudioSpriteSheetConfig, "directionCount" | "framesPerDirection" | "walkFrames">,
  direction: StudioSpriteDirection,
  frame: number,
): StudioSpriteSheetCell {
  const walkFrames = spriteSheetWalkFrameCount(config);
  const safeFrame = Number.isFinite(frame) ? Math.max(0, Math.min(walkFrames - 1, Math.floor(frame))) : 0;
  const row = spriteSheetDirectionRow(config, direction);
  const column = safeFrame;
  return Object.freeze({ row, column, frameIndex: row * config.framesPerDirection + column });
}

/** facing 정지 셀 → 시트 셀. */
export function spriteSheetIdleCell(
  config: Pick<StudioSpriteSheetConfig, "directionCount" | "framesPerDirection" | "walkFrames">,
  facing: StudioVirtualSpaceFacing,
): StudioSpriteSheetCell {
  const row = spriteSheetFacingRow(config, facing);
  const column = spriteSheetIdleColumn(config);
  return Object.freeze({ row, column, frameIndex: row * config.framesPerDirection + column });
}

/** 앵커+오프셋을 Phaser origin(0~1)으로 합친다. */
export function spriteSheetOrigin(config: Pick<StudioSpriteSheetConfig, "anchorX" | "anchorY" | "offsetX" | "offsetY" | "frameWidth" | "frameHeight">): {
  readonly originX: number;
  readonly originY: number;
} {
  return Object.freeze({
    originX: config.anchorX - config.offsetX / config.frameWidth,
    originY: config.anchorY - config.offsetY / config.frameHeight,
  });
}

/**
 * 미리보기·걷기 사이클의 프레임 인덱스 (0 ~ walkFrames-1).
 * reducedMotion이면 항상 0 (정지 자세).
 */
export function spriteSheetPreviewFrame(
  elapsedMs: number,
  frameRate: number,
  walkFrames: number,
  reducedMotion: boolean,
): number {
  if (reducedMotion || !Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
  const safeRate = Number.isFinite(frameRate) && frameRate > 0 ? frameRate : 8;
  const safeFrames = Number.isFinite(walkFrames) && walkFrames > 0 ? Math.floor(walkFrames) : 1;
  return Math.floor(elapsedMs / (1000 / safeRate)) % safeFrames;
}

/* ---------------- 내장 프리셋 팩 ----------------
 * 런타임에 코드로 그려내는 프리셋이라 라이선스 문제가 없다.
 * 프로시저럴 시트(8방향 × 10열 = 걷기 6 + 정지 4)를 그대로 쓴다.
 */

export interface StudioSpriteSheetPreset {
  readonly key: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly palette: ProceduralCharacterPalette;
  readonly parts: ProceduralCharacterParts;
}

export const STUDIO_SPRITE_SHEET_PRESETS: readonly StudioSpriteSheetPreset[] = Object.freeze([
  {
    key: "pixel-warrior",
    labelKo: "픽셀 전사",
    labelEn: "Pixel Warrior",
    descriptionKo: "강철 갑주와 헤어밴드의 전사 스타일",
    descriptionEn: "Steel armor warrior with a headband",
    palette: Object.freeze({ skin: "#f2c49b", hair: "#3d2b1f", hairHighlight: "#6b4a2f", outfit: "#4a5568", accent: "#c53030" }),
    parts: Object.freeze({ hairStyle: "crop", outfitStyle: "jacket", accessory: "headband" }),
  },
  {
    key: "chibi-mage",
    labelKo: "치비 마법사",
    labelEn: "Chibi Mage",
    descriptionKo: "별 장식 코발트 로브의 마법사 스타일",
    descriptionEn: "Playful mage in a star-trimmed cobalt robe",
    palette: Object.freeze({ skin: "#ffe0bd", hair: "#1e3a8a", hairHighlight: "#38bdf8", outfit: "#0f766e", accent: "#f59e0b" }),
    parts: Object.freeze({ hairStyle: "long", outfitStyle: "dress", accessory: "star" }),
  },
  {
    key: "forest-ranger",
    labelKo: "숲 레인저",
    labelEn: "Forest Ranger",
    descriptionKo: "나뭇잎 장식 후드티의 레인저 스타일",
    descriptionEn: "Ranger in a leaf-trimmed hoodie",
    palette: Object.freeze({ skin: "#e8b58a", hair: "#22543d", hairHighlight: "#38a169", outfit: "#276749", accent: "#d69e2e" }),
    parts: Object.freeze({ hairStyle: "ponytail", outfitStyle: "hoodie", accessory: "leaf" }),
  },
  {
    key: "webtoon-director",
    labelKo: "웹툰 총괄 작가",
    labelEn: "Webtoon Director",
    descriptionKo: "작가 베레모와 아틀리에 재킷의 메인 작가 스타일",
    descriptionEn: "Lead creator in an atelier beret and tailored jacket",
    palette: Object.freeze({ skin: "#f6d3b8", hair: "#292524", hairHighlight: "#57534e", outfit: "#c2410c", accent: "#fbbf24" }),
    parts: Object.freeze({ hairStyle: "bob", outfitStyle: "jacket", accessory: "beret" }),
  },
  {
    key: "bg3d-architect",
    labelKo: "3D 배경 감독",
    labelEn: "3D Stage Architect",
    descriptionKo: "헤드폰과 테크 후드의 3D 공간 아티스트 스타일",
    descriptionEn: "3D stage artist with studio headphones and tech hoodie",
    palette: Object.freeze({ skin: "#eec3a3", hair: "#0f172a", hairHighlight: "#0284c7", outfit: "#1e3a5f", accent: "#14b8a6" }),
    parts: Object.freeze({ hairStyle: "crop", outfitStyle: "hoodie", accessory: "headphones" }),
  },
  {
    key: "color-specialist",
    labelKo: "채색·조명 디렉터",
    labelEn: "Color & Light Specialist",
    descriptionKo: "꽃 장식과 에메랄드 작업복의 채색 아티스트 스타일",
    descriptionEn: "Colorist in an emerald tunic with floral pin",
    palette: Object.freeze({ skin: "#fde2cc", hair: "#7c2d12", hairHighlight: "#ea580c", outfit: "#047857", accent: "#f59e0b" }),
    parts: Object.freeze({ hairStyle: "bun", outfitStyle: "overalls", accessory: "flower" }),
  },
]);

export function studioSpriteSheetPreset(key: string): StudioSpriteSheetPreset | undefined {
  return STUDIO_SPRITE_SHEET_PRESETS.find((preset) => preset.key === key);
}

/** 프리셋의 기본 설정 (이미지는 `preset:<키>` 참조로, data URL은 런타임에 생성).
 * 프레임 크기는 프로시저럴 시트의 물리 텍스처 치수(렌더 배율 적용)와 일치해야 한다. */
export function studioSpriteSheetPresetConfig(preset: StudioSpriteSheetPreset): StudioSpriteSheetConfig {
  return spriteSheetConfigSchema.parse({
    image: `preset:${preset.key}`,
    frameWidth: PROCEDURAL_TEXTURE_FRAME_WIDTH,
    frameHeight: PROCEDURAL_TEXTURE_FRAME_HEIGHT,
    framesPerDirection: 10,
    walkFrames: 6,
    directionCount: 8,
    anchorX: 0.5,
    anchorY: 0.95,
    frameRate: 8,
    displayHeight: 128,
  });
}

/**
 * 아바타 커스터마이저의 팔레트·파츠 조합을 즉시 8방향 × 10프레임 커스텀 스프라이트 시트 설정으로 굽는다.
 */
export function buildProceduralCharacterSheetConfig(
  palette: ProceduralCharacterPalette,
  parts: ProceduralCharacterParts,
  deps: ProceduralSheetDeps = defaultProceduralSheetDeps(),
): StudioSpriteSheetConfig {
  const sheet = buildProceduralCharacterSheet(palette, parts, deps);
  return spriteSheetConfigSchema.parse({
    image: sheet.dataUrl,
    frameWidth: PROCEDURAL_TEXTURE_FRAME_WIDTH,
    frameHeight: PROCEDURAL_TEXTURE_FRAME_HEIGHT,
    framesPerDirection: 10,
    walkFrames: 6,
    directionCount: 8,
    anchorX: 0.5,
    anchorY: 0.95,
    frameRate: 10,
    displayHeight: 128,
  });
}

const PRESET_IMAGE_CACHE = new Map<string, string>();

/**
 * 설정의 이미지를 실제 URL로 푼다. 프리셋은 첫 사용 때 프로시저럴 시트를
 * 그려 data URL로 만들고 이후에는 캐시를 쓴다. 업로드 이미지는 data URL 그대로.
 */
export function resolveCustomSpriteSheetImage(
  config: Pick<StudioSpriteSheetConfig, "image">,
  deps: ProceduralSheetDeps = defaultProceduralSheetDeps(),
): string {
  if (!config.image.startsWith("preset:")) return config.image;
  const key = config.image.slice("preset:".length);
  const cached = PRESET_IMAGE_CACHE.get(key);
  if (cached) return cached;
  const preset = studioSpriteSheetPreset(key);
  if (!preset) throw new Error(`알 수 없는 스프라이트 프리셋이에요: ${key}`);
  const sheet = buildProceduralCharacterSheet(preset.palette, preset.parts, deps);
  PRESET_IMAGE_CACHE.set(key, sheet.dataUrl);
  return sheet.dataUrl;
}

/* ---------------- 업로드 검증·격자 추론·스트립 자동 합성·피벗 보정 ---------------- */

export type StudioSpriteSheetFileError = "type" | "size" | "dimensions" | "grid";

const ACCEPTED_SPRITE_MIME_TYPES: ReadonlySet<string> = new Set(["image/png", "image/webp"]);

/** PNG 및 WebP 타입·용량을 검사한다. 실제 파일(File)의 부분집합만 요구한다. */
export function validateSpriteSheetFile(file: { readonly type: string; readonly size: number }):
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "type" | "size" } {
  if (!ACCEPTED_SPRITE_MIME_TYPES.has(file.type)) return { ok: false, reason: "type" };
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > STUDIO_SPRITE_SHEET_MAX_FILE_BYTES) {
    return { ok: false, reason: "size" };
  }
  return { ok: true };
}

export interface StudioSpriteSheetGridGuess {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly framesPerDirection: number;
}

const CANDIDATE_GRID_COLUMNS = [4, 3, 6, 8, 9, 10, 12, 2, 1] as const;

/**
 * 이미지 크기에서 셀 격자를 추측한다. directionCount 행으로 정확히 나뉘어야 하고,
 * 세로형·정방형 캐릭터 셀 비율(aspect = frameWidth / frameHeight ∈ [0.48, 1.22])에 가까운 열 수를 우선 선택한다.
 */
export function guessSpriteSheetGrid(
  imageWidth: number,
  imageHeight: number,
  directionCount: 4 | 8,
): StudioSpriteSheetGridGuess | null {
  if (!Number.isSafeInteger(imageWidth) || !Number.isSafeInteger(imageHeight)
    || imageWidth <= 0 || imageHeight <= 0
    || imageWidth > STUDIO_SPRITE_SHEET_MAX_IMAGE_DIMENSION
    || imageHeight > STUDIO_SPRITE_SHEET_MAX_IMAGE_DIMENSION) {
    return null;
  }
  if (imageHeight % directionCount !== 0) return null;
  const frameHeight = imageHeight / directionCount;
  if (frameHeight < 8 || frameHeight > 1024) return null;

  let bestScore = -Infinity;
  let bestNatural: StudioSpriteSheetGridGuess | null = null;
  let fallbackValid: StudioSpriteSheetGridGuess | null = null;
  for (const columns of CANDIDATE_GRID_COLUMNS) {
    if (imageWidth % columns !== 0) continue;
    const frameWidth = imageWidth / columns;
    if (frameWidth < 8 || frameWidth > 1024) continue;
    const candidate = { frameWidth, frameHeight, framesPerDirection: columns };
    if (!fallbackValid) fallbackValid = candidate;
    const aspect = frameWidth / frameHeight;
    if (aspect < 0.48 || aspect > 1.22) continue;
    const targetAspect = frameHeight >= 128 ? 2 / 3 : 1;
    const aspectScore = 1 - Math.abs(aspect - targetAspect);
    const powerOfTwoBonus = (frameWidth & (frameWidth - 1)) === 0 ? 0.18 : 0;
    const rpgStandardBonus = (columns === 4 || columns === 3) && Math.abs(aspect - 1) <= 0.08 ? 0.35 : 0;
    const score = aspectScore + powerOfTwoBonus + rpgStandardBonus;
    if (score > bestScore) {
      bestScore = score;
      bestNatural = candidate;
    }
  }
  return bestNatural ?? fallbackValid;
}

/**
 * 단일 행(1×N) 가로 애니메이션 스트립인지 판별하고 프레임 치수를 돌려준다.
 * Aseprite·클립스튜디오 등에서 가로 1줄 보행 스트립만 내보낸 경우 4방향 시트로 자동 확장하는 데 쓴다.
 */
export function detectHorizontalSpriteStrip(
  imageWidth: number,
  imageHeight: number,
): StudioSpriteSheetGridGuess | null {
  if (!Number.isSafeInteger(imageWidth) || !Number.isSafeInteger(imageHeight)
    || imageWidth <= 0 || imageHeight < 16
    || imageWidth > STUDIO_SPRITE_SHEET_MAX_IMAGE_DIMENSION
    || imageHeight > 512
    || imageWidth < imageHeight * 2) {
    return null;
  }
  for (const columns of [8, 6, 4, 10, 9, 12, 3, 2] as const) {
    if (imageWidth % columns !== 0) continue;
    const frameWidth = imageWidth / columns;
    const aspect = frameWidth / imageHeight;
    if (frameWidth >= 16 && aspect >= 0.45 && aspect <= 1.35) {
      return { frameWidth, frameHeight: imageHeight, framesPerDirection: columns };
    }
  }
  return null;
}

/**
 * 단일 행(1×N) 가로 스트립 이미지를 4방향(down, left(좌우 반전), right, up) RPG Maker 표준 시트 PNG data URL로 합성한다.
 */
export function synthesizeFourDirectionSheetFromStrip(
  source: CanvasImageSource,
  frameWidth: number,
  frameHeight: number,
  framesPerDirection: number,
  createCanvas: (width: number, height: number) => HTMLCanvasElement = (w, h) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  },
): string {
  const safeCols = Math.max(1, Math.min(16, Math.round(framesPerDirection)));
  const sheetWidth = frameWidth * safeCols;
  const sheetHeight = frameHeight * 4;
  const canvas = createCanvas(sheetWidth, sheetHeight);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스 2D 컨텍스트를 열 수 없어요.");
  ctx.clearRect(0, 0, sheetWidth, sheetHeight);
  ctx.imageSmoothingEnabled = false;

  ctx.drawImage(source, 0, 0, sheetWidth, frameHeight, 0, 0, sheetWidth, frameHeight);
  for (let col = 0; col < safeCols; col += 1) {
    const sx = col * frameWidth;
    ctx.save();
    ctx.translate(sx + frameWidth, frameHeight);
    ctx.scale(-1, 1);
    ctx.drawImage(source, sx, 0, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
    ctx.restore();
  }
  ctx.drawImage(source, 0, 0, sheetWidth, frameHeight, 0, frameHeight * 2, sheetWidth, frameHeight);
  ctx.drawImage(source, 0, 0, sheetWidth, frameHeight, 0, frameHeight * 3, sheetWidth, frameHeight);

  return canvas.toDataURL("image/png");
}

export interface CalibratedSpriteAnchor {
  readonly anchorX: number;
  readonly anchorY: number;
  readonly opaquePixelCount: number;
}

/**
 * RGBA8 픽셀 버퍼의 첫 행(정면 프레임들)에서 불투명 픽셀(`alpha >= 16`)의 좌우 무게중심과 최하단 발끝 Y좌표를 스캔해
 * 캐릭터가 접지 그림자 위에 정확히 서도록 `anchorX`, `anchorY`를 자동 보정한다.
 */
export function calibrateSpriteSheetFootAnchor(
  rgba: Uint8ClampedArray | Uint8Array,
  sheetWidth: number,
  sheetHeight: number,
  frameWidth: number,
  frameHeight: number,
  framesPerDirection: number,
): CalibratedSpriteAnchor {
  if (
    sheetWidth <= 0 ||
    sheetHeight <= 0 ||
    frameWidth <= 0 ||
    frameHeight <= 0 ||
    rgba.length < sheetWidth * sheetHeight * 4
  ) {
    return { anchorX: 0.5, anchorY: 0.95, opaquePixelCount: 0 };
  }
  const sampleCols = Math.max(1, Math.min(framesPerDirection, Math.floor(sheetWidth / frameWidth)));
  const maxY = Math.min(frameHeight, sheetHeight);
  let weightedX = 0;
  let totalAlpha = 0;
  let maxFootY = -1;
  let opaqueCount = 0;

  for (let col = 0; col < sampleCols; col += 1) {
    const xOffset = col * frameWidth;
    for (let y = 0; y < maxY; y += 1) {
      const rowBase = (y * sheetWidth + xOffset) * 4;
      for (let localX = 0; localX < frameWidth; localX += 1) {
        const alpha = rgba[rowBase + localX * 4 + 3] ?? 0;
        if (alpha < 16) continue;
        opaqueCount += 1;
        weightedX += (localX + 0.5) * alpha;
        totalAlpha += alpha;
        if (y > maxFootY) maxFootY = y;
      }
    }
  }

  if (opaqueCount === 0 || totalAlpha === 0 || maxFootY < 0) {
    return { anchorX: 0.5, anchorY: 0.95, opaquePixelCount: 0 };
  }

  const rawAnchorX = weightedX / totalAlpha / frameWidth;
  const rawAnchorY = (maxFootY + 1) / frameHeight;
  return {
    anchorX: Number(Math.max(0.15, Math.min(0.85, rawAnchorX)).toFixed(3)),
    anchorY: Number(Math.max(0.5, Math.min(1, rawAnchorY)).toFixed(3)),
    opaquePixelCount: opaqueCount,
  };
}

/**
 * 2D 속도 벡터(vx, vy)에서 8방향(`StudioSpriteDirection`)을 안정적으로 계산한다.
 * 속도가 정지 임계값 이하이면 4방향 `fallbackFacing`을 그대로 반환한다.
 */
export function resolveSpriteDirectionFromVelocity(
  vx: number,
  vy: number,
  fallbackFacing: StudioVirtualSpaceFacing,
): StudioSpriteDirection {
  const speed = Math.hypot(vx, vy);
  if (!Number.isFinite(speed) || speed < 14) return fallbackFacing;
  const deg = ((Math.atan2(vy, vx) * 180) / Math.PI + 360) % 360;
  if (deg >= 337.5 || deg < 22.5) return "right";
  if (deg < 67.5) return "down-right";
  if (deg < 112.5) return "down";
  if (deg < 157.5) return "down-left";
  if (deg < 202.5) return "left";
  if (deg < 247.5) return "up-left";
  if (deg < 292.5) return "up";
  return "up-right";
}

export interface Office2dCustomSpriteDrawPlan {
  readonly row: number;
  readonly column: number;
  readonly sourceX: number;
  readonly sourceY: number;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly destX: number;
  readonly destY: number;
  readonly destWidth: number;
  readonly destHeight: number;
}

/**
 * Office2dRenderer(2D 메인 무대)에서 사용자 커스텀 스프라이트 시트를 보폭 동기화·8방향·앵커 보정으로 그리기 위한
 * 소스/목적지 사각형을 계산한다.
 */
export function planOffice2dCustomSpriteDraw(
  config: StudioSpriteSheetConfig,
  input: {
    readonly direction: StudioSpriteDirection;
    readonly facing: StudioVirtualSpaceFacing;
    readonly moving: boolean;
    readonly seated: boolean;
    readonly stridePx: number;
    readonly baseActorHeight: number;
    readonly scaleMultiplier?: number;
  },
): Office2dCustomSpriteDrawPlan {
  const walkFrames = spriteSheetWalkFrameCount(config);
  const strideCycle = spriteSheetStrideDistance(config);
  let row: number;
  let column: number;
  if (!input.moving || input.seated) {
    const idle =
      config.directionCount === 8 && !input.seated
        ? { row: spriteSheetDirectionRow(config, input.direction), column: spriteSheetIdleColumn(config) }
        : spriteSheetIdleCell(config, input.facing);
    row = idle.row;
    column = idle.column;
  } else {
    const normalized = ((input.stridePx % strideCycle) + strideCycle) % strideCycle;
    const frameIdx = Math.floor((normalized / strideCycle) * walkFrames) % walkFrames;
    const cell = spriteSheetCell(config, input.direction, frameIdx);
    row = cell.row;
    column = cell.column;
  }

  const cropRatio = input.seated ? 0.88 : 1;
  const scaleMult = input.scaleMultiplier ?? 1;
  const worldHeight =
    input.baseActorHeight * (config.displayHeight / STUDIO_CUSTOM_SPRITE_REFERENCE_HEIGHT) * cropRatio * scaleMult;
  const aspect = config.frameWidth / Math.max(1, config.frameHeight * cropRatio);
  const worldWidth = worldHeight * aspect;
  const origin = spriteSheetOrigin(config);

  return {
    row,
    column,
    sourceX: column * config.frameWidth,
    sourceY: row * config.frameHeight,
    sourceWidth: config.frameWidth,
    sourceHeight: Math.round(config.frameHeight * cropRatio),
    destX: -worldWidth * origin.originX,
    destY: -worldHeight * origin.originY,
    destWidth: worldWidth,
    destHeight: worldHeight,
  };
}

/** 브라우저에서 PNG/WebP 파일의 data URL을 읽는다. */
export function readSpriteSheetDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (
        typeof reader.result === "string" &&
        (reader.result.startsWith("data:image/png") || reader.result.startsWith("data:image/webp"))
      ) {
        resolve(reader.result);
      } else {
        reject(new Error("PNG 또는 WebP data URL을 읽지 못했어요."));
      }
    };
    reader.onerror = () => reject(new Error("파일을 읽지 못했어요."));
    reader.readAsDataURL(file);
  });
}

/** 브라우저에서 이미지의 픽셀 크기를 잰다. */
export function readSpriteSheetDimensions(dataUrl: string): Promise<{ readonly width: number; readonly height: number }> {
  return new Promise((resolve, reject) => {
    if (typeof createImageBitmap !== "undefined") {
      fetch(dataUrl)
        .then((response) => response.blob())
        .then((blob) => createImageBitmap(blob))
        .then(
          (bitmap) => {
            const size = { width: bitmap.width, height: bitmap.height };
            bitmap.close();
            resolve(size);
          },
          () => loadViaImageElement(),
        );
      return;
    }
    loadViaImageElement();
    function loadViaImageElement(): void {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error("이미지 크기를 재지 못했어요."));
      image.src = dataUrl;
    }
  });
}

/* ---------------- Phaser 스킨 변환 ---------------- */

const CUSTOM_SKIN_CACHE = new Map<string, StudioCharacterSkin>();

/** 설정이 바뀌면 텍스처 키도 바뀌도록 짧은 해시를 붙인다 (구 시트 잔상 방지). */
export function studioCustomSpriteSheetSkinKey(config: StudioSpriteSheetConfig): string {
  const basis = [
    config.image.length,
    config.image.slice(0, 48),
    config.image.slice(-48),
    config.frameWidth,
    config.frameHeight,
    config.framesPerDirection,
    config.directionCount,
    config.walkFrames ?? "",
    config.frameRate,
  ].join("|");
  let hash = 2166136261;
  for (let index = 0; index < basis.length; index += 1) {
    hash ^= basis.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `custom-sheet-${(hash >>> 0).toString(36)}`;
}

/**
 * 커스텀 시트의 걷기 한 순환 보폭(월드 px). 표준 캐릭터(표시 높이 131px ↔ 보폭 84px)의
 * 비율을 표시 높이에 비례시켜, 시간 기반 고정 재생이 아니라 이동 거리에 잠긴 게이트로
 * 걷게 한다 — 속도가 바뀌어도 발이 땅에 붙고, 방향을 바꿔도 위상이 이어진다.
 */
export function spriteSheetStrideDistance(config: Pick<StudioSpriteSheetConfig, "displayHeight">): number {
  const ratio = 84 / STUDIO_CUSTOM_SPRITE_REFERENCE_HEIGHT;
  const raw = Number.isFinite(config.displayHeight) ? config.displayHeight * ratio : 84;
  return Math.round(Math.max(48, Math.min(160, raw)));
}

/**
 * 커스텀 시트 설정을 Phaser 캐릭터 스킨으로 바꾼다.
 * 4 facing의 걷기 클립이 같은 시트 텍스처(sharedAtlas)를 행 단위로 나눠 쓰고,
 * 정지 자세는 각 행의 idle 열을 쓴다. 미설정 시 호출 측이 기존 스킨으로 폴백한다.
 */
export function customSpriteSheetSkin(
  config: StudioSpriteSheetConfig,
  deps: ProceduralSheetDeps = defaultProceduralSheetDeps(),
): StudioCharacterSkin {
  const key = studioCustomSpriteSheetSkinKey(config);
  const cached = CUSTOM_SKIN_CACHE.get(key);
  if (cached) return cached;
  const textureUrl = resolveCustomSpriteSheetImage(config, deps);
  const walkFrames = spriteSheetWalkFrameCount(config);
  const origin = spriteSheetOrigin(config);
  const atlas = Object.freeze({
    width: config.frameWidth * config.framesPerDirection,
    height: config.frameHeight * config.directionCount,
    slicing: "rounded-grid" as const,
    columns: config.framesPerDirection,
    rows: config.directionCount,
  });
  const presentation = Object.freeze({
    originX: origin.originX,
    originY: origin.originY,
    displayHeightRatio: config.displayHeight / STUDIO_CUSTOM_SPRITE_REFERENCE_HEIGHT,
  });
  const frames = Object.freeze(Array.from({ length: walkFrames }, () => presentation));
  const clipFor = (facing: StudioVirtualSpaceFacing): StudioCharacterAtlasClip => {
    const row = spriteSheetFacingRow(config, facing);
    const start = row * config.framesPerDirection;
    return Object.freeze({
      textureUrl,
      frameWidth: config.frameWidth,
      frameHeight: config.frameHeight,
      atlas,
      start,
      end: start + walkFrames - 1,
      frameRate: config.frameRate,
      repeat: -1,
      distancePerCycle: spriteSheetStrideDistance(config),
      frames,
    });
  };
  const idleFrame = (facing: StudioVirtualSpaceFacing): number =>
    spriteSheetFacingRow(config, facing) * config.framesPerDirection + spriteSheetIdleColumn(config);
  const skin: StudioCharacterSkin = Object.freeze({
    key,
    labelKo: "커스텀 스프라이트 시트",
    labelEn: "Custom sprite sheet",
    sharedAtlas: true,
    directional: Object.freeze({ down: textureUrl, left: textureUrl, right: textureUrl, up: textureUrl }),
    clips: Object.freeze({
      "walk-down": clipFor("down"),
      "walk-left": clipFor("left"),
      "walk-right": clipFor("right"),
      "walk-up": clipFor("up"),
    }),
    idleFrames: Object.freeze({ down: idleFrame("down"), left: idleFrame("left"), right: idleFrame("right"), up: idleFrame("up") }),
  });
  CUSTOM_SKIN_CACHE.set(key, skin);
  return skin;
}

/* ---------------- 활성 설정 캐시 ----------------
 * Phaser 캔버스는 매 프레임 이 캐시를 읽는다. 저장(UI)이 바뀌면 notify로 갱신하고,
 * 다른 탭에서 바뀌면 storage 이벤트로 따라간다. localStorage 직접 조회는 최초 1회뿐이다.
 */

let activeConfigCache: StudioSpriteSheetConfig | null | undefined;
let activeConfigReader: (() => StudioSpriteSheetConfig | null) | null = null;
const activeConfigListeners = new Set<() => void>();

/** 저장소 읽기 함수를 등록한다 (avatar-store가 설정, 순환 import 방지). */
export function setActiveSpriteSheetConfigReader(reader: () => StudioSpriteSheetConfig | null): void {
  activeConfigReader = reader;
  activeConfigCache = undefined;
}

/** 현재 활성 커스텀 시트 설정. 미설정 시 null. */
export function getActiveSpriteSheetConfig(): StudioSpriteSheetConfig | null {
  if (activeConfigCache === undefined) {
    activeConfigCache = activeConfigReader ? activeConfigReader() : null;
  }
  return activeConfigCache;
}

/** 저장 후 호출하면 캔버스가 다음 프레임부터 새 설정을 쓴다. */
export function notifySpriteSheetConfigChanged(): void {
  activeConfigCache = activeConfigReader ? activeConfigReader() : null;
  for (const listener of activeConfigListeners) listener();
}

export function onSpriteSheetConfigChanged(listener: () => void): () => void {
  activeConfigListeners.add(listener);
  return () => { activeConfigListeners.delete(listener); };
}

if (typeof window !== "undefined") {
  // 다른 탭에서 프로필이 바뀌면 다음 조회 때 다시 읽는다 (같은 탭은 notify로 갱신).
  window.addEventListener("storage", () => {
    activeConfigCache = undefined;
  });
}
