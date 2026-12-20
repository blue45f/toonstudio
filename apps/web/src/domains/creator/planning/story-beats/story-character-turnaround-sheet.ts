/**
 * 온디바이스 캐릭터 3각도 턴어라운드(0° 정면 · 35° 반측면 · 180° 후면) +
 * 2×2 4표정 매트릭스(평온 · 긴장 · 분노 · 미소) + OKLCH 3색 팔레트 스워치 모델 시트 PNG 합성 및 참조 잠금 엔진.
 */
import {
  createAssetVisualSnapshot,
  hasProtectedAssetAppearance,
  saveAssetSnapshotToVault,
} from "./story-asset-snapshot-vault";
import {
  PLOTR_EXPRESSION_LOCK_META,
  PLOTR_EXPRESSION_LOCK_ORDER,
  auditCharacterConsistencyAcrossCuts,
  type PlotrCharacterBibleProfile,
} from "./story-beat-character-sheet-model";
import { parseOklchToSrgbBytes } from "./story-local-conti-rasterizer";
import { encodeLargeRgbaToPngDataUrl } from "./story-sdf-speech-balloon-raster";
import type { PlotrDocumentState, PlotrExpressionLockId } from "./story-beat-types";

interface Rgb3 {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const SHEET_W = 360;
const SHEET_H = 216;
const SKIN_RGB: Rgb3 = { r: 238, g: 218, b: 202 };
const INK_RGB: Rgb3 = { r: 22, g: 26, b: 38 };

function blendPixel(
  rgba: Uint8Array,
  canvasW: number,
  canvasH: number,
  x: number,
  y: number,
  col: Rgb3,
  alpha: number,
): void {
  if (x < 0 || x >= canvasW || y < 0 || y >= canvasH || alpha <= 0) return;
  const a = Math.max(0, Math.min(1, alpha));
  const p = (y * canvasW + x) * 4;
  rgba[p] = Math.round(col.r * a + (rgba[p] ?? 0) * (1 - a));
  rgba[p + 1] = Math.round(col.g * a + (rgba[p + 1] ?? 0) * (1 - a));
  rgba[p + 2] = Math.round(col.b * a + (rgba[p + 2] ?? 0) * (1 - a));
  rgba[p + 3] = 255;
}

function fillRect(
  rgba: Uint8Array,
  x0: number,
  y0: number,
  w: number,
  h: number,
  col: Rgb3,
): void {
  const sx = Math.max(0, Math.round(x0));
  const sy = Math.max(0, Math.round(y0));
  const ex = Math.min(SHEET_W, Math.round(x0 + w));
  const ey = Math.min(SHEET_H, Math.round(y0 + h));
  for (let y = sy; y < ey; y += 1) {
    for (let x = sx; x < ex; x += 1) {
      const p = (y * SHEET_W + x) * 4;
      rgba[p] = col.r;
      rgba[p + 1] = col.g;
      rgba[p + 2] = col.b;
      rgba[p + 3] = 255;
    }
  }
}

function drawHorizontalGuide(rgba: Uint8Array, x0: number, x1: number, y: number, col: Rgb3): void {
  if (y < 0 || y >= SHEET_H) return;
  for (let x = Math.max(0, x0); x <= Math.min(SHEET_W - 1, x1); x += 1) {
    if (x % 4 === 3) continue;
    blendPixel(rgba, SHEET_W, SHEET_H, x, y, col, 0.55);
  }
}

function drawSdfEllipse(
  rgba: Uint8Array,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: Rgb3,
  strokeWidth = 1.3,
): void {
  const minX = Math.max(0, Math.floor(cx - rx - 3));
  const maxX = Math.min(SHEET_W - 1, Math.ceil(cx + rx + 3));
  const minY = Math.max(0, Math.floor(cy - ry - 3));
  const maxY = Math.min(SHEET_H - 1, Math.ceil(cy + ry + 3));
  const avgR = Math.max(2, (rx + ry) * 0.5);

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const nx = (x - cx) / Math.max(1, rx);
      const ny = (y - cy) / Math.max(1, ry);
      const d = (Math.hypot(nx, ny) - 1) * avgR;
      if (d > strokeWidth + 0.7) continue;
      const cov = Math.max(0, Math.min(1, strokeWidth + 0.5 - d));
      const isInk = strokeWidth > 0 && d >= -strokeWidth * 0.65;
      blendPixel(rgba, SHEET_W, SHEET_H, x, y, isInk ? INK_RGB : fill, cov);
    }
  }
}

function drawLineSegment(
  rgba: Uint8Array,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  col: Rgb3,
  thickness = 1.3,
): void {
  const steps = Math.max(4, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
  const rad = Math.ceil(thickness);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const px = ax + (bx - ax) * t;
    const py = ay + (by - ay) * t;
    for (let dy = -rad; dy <= rad; dy += 1) {
      for (let dx = -rad; dx <= rad; dx += 1) {
        const ix = Math.round(px) + dx;
        const iy = Math.round(py) + dy;
        const dist = Math.hypot(ix - px, iy - py);
        if (dist <= thickness) {
          blendPixel(rgba, SHEET_W, SHEET_H, ix, iy, col, Math.min(1, thickness + 0.4 - dist));
        }
      }
    }
  }
}

function drawFaceFeatures(
  rgba: Uint8Array,
  cx: number,
  cy: number,
  scale: number,
  eyeRgb: Rgb3,
  exprId: PlotrExpressionLockId,
  yawOffsetPx: number,
): void {
  const meta = PLOTR_EXPRESSION_LOCK_META[exprId];
  const eyeGap = 6.2 * scale;
  const lx = cx - eyeGap + yawOffsetPx;
  const rx = cx + eyeGap + yawOffsetPx * 0.82;
  const eyeY = cy + 0.5 * scale;
  const eyeRx = Math.max(1.6, 2.2 * scale);
  const eyeRy = Math.max(1.2, 2.5 * scale * meta.eyeScaleY);

  drawSdfEllipse(rgba, lx, eyeY, eyeRx, eyeRy, eyeRgb, 0.7);
  drawSdfEllipse(rgba, rx, eyeY, eyeRx * (yawOffsetPx > 0 ? 0.86 : 1), eyeRy, eyeRgb, 0.7);

  // 눈썹 기울기
  const browY = eyeY - 4.5 * scale;
  const tilt = meta.browTilt * 0.25 * scale;
  drawLineSegment(rgba, lx - 3 * scale, browY - tilt, lx + 3 * scale, browY + tilt, INK_RGB, 1.05);
  drawLineSegment(rgba, rx - 3 * scale, browY + tilt, rx + 3 * scale, browY - tilt, INK_RGB, 1.05);

  // 입 곡률(2차 베지어 6구간 선분 근사)
  const mouthY = cy + 7.2 * scale;
  const ctrlY = mouthY + meta.mouthCurve * 0.65 * scale;
  const mx0 = cx - 3.6 * scale + yawOffsetPx * 0.7;
  const mx1 = cx + 3.6 * scale + yawOffsetPx * 0.7;
  let prevX = mx0;
  let prevY = mouthY;
  for (let s = 1; s <= 6; s += 1) {
    const t = s / 6;
    const inv = 1 - t;
    const nx = inv * inv * mx0 + 2 * inv * t * (cx + yawOffsetPx * 0.7) + t * t * mx1;
    const ny = inv * inv * mouthY + 2 * inv * t * ctrlY + t * t * mouthY;
    drawLineSegment(rgba, prevX, prevY, nx, ny, INK_RGB, 1.0);
    prevX = nx;
    prevY = ny;
  }
}

function drawTurnaroundFigure(
  rgba: Uint8Array,
  cx: number,
  angle: "front" | "three-quarter" | "back",
  hairRgb: Rgb3,
  eyeRgb: Rgb3,
  outfitRgb: Rgb3,
  exprId: PlotrExpressionLockId,
): void {
  const headY = 58;
  const torsoY = 122;
  const yaw = angle === "three-quarter" ? 3.2 : 0;
  const torsoRx = angle === "three-quarter" ? 18 : 21;

  // 뒷머리 볼륨
  drawSdfEllipse(rgba, cx - yaw * 0.4, headY + 2, 17.5, 20, hairRgb, 1.2);
  // 상체·의상 실루엣
  drawSdfEllipse(rgba, cx, torsoY, torsoRx, 44, outfitRgb, 1.3);
  // 다리 스탠스 기둥
  fillRect(rgba, cx - 10, 148, 7, 26, INK_RGB);
  fillRect(rgba, cx + 3, 148, 7, 26, INK_RGB);

  if (angle === "back") {
    // 180° 후면: 얼굴 이목구비 없이 뒷머리 결·후면 칼라 라인만 표현
    drawSdfEllipse(rgba, cx, headY + 4, 16.5, 21, hairRgb, 1.3);
    drawLineSegment(rgba, cx - 12, 88, cx + 12, 88, INK_RGB, 1.2);
    return;
  }

  // 얼굴 + 앞머리 크라운 + 이목구비
  drawSdfEllipse(rgba, cx + yaw * 0.35, headY + 2, 13.5, 15.5, SKIN_RGB, 1.15);
  drawSdfEllipse(rgba, cx + yaw * 0.2, headY - 8, 15, 7.5, hairRgb, 1.0);
  drawFaceFeatures(rgba, cx, headY + 2, 1.0, eyeRgb, exprId, yaw);
}

export interface RenderedCharacterTurnaroundSheet {
  readonly assetId: string;
  readonly characterName: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly angles: readonly ["front-0", "three-quarter-35", "back-180"];
  readonly expressions: readonly PlotrExpressionLockId[];
  readonly dataUrl: string;
}

/**
 * 단일 인물의 3각도 턴어라운드(정면·반측면·후면) + 2×2 4표정 매트릭스 + 3색 OKLCH 팔레트 스워치를
 * 온디바이스에서 표준 무손실 PNG DataURL(`360×216`)로 합성한다.
 */
export function renderCharacterTurnaroundSheetPng(
  profile: PlotrCharacterBibleProfile,
): RenderedCharacterTurnaroundSheet {
  const rgba = new Uint8Array(SHEET_W * SHEET_H * 4);
  // 스튜디오 모델 시트 배경
  fillRect(rgba, 0, 0, SHEET_W, SHEET_H, { r: 244, g: 246, b: 251 });
  // 좌측 턴어라운드 보드 & 우측 4표정 보드 카드 영역
  fillRect(rgba, 10, 12, 198, 170, { r: 252, g: 253, b: 255 });
  fillRect(rgba, 216, 12, 134, 170, { r: 252, g: 253, b: 255 });

  // 등신 비례 수평 기준선 (정수리 · 눈높이 · 어깨 · 골반)
  const guideCol: Rgb3 = { r: 176, g: 188, b: 214 };
  for (const gy of [38, 60, 86, 146]) {
    drawHorizontalGuide(rgba, 16, 202, gy, guideCol);
  }

  const hairRgb = parseOklchToSrgbBytes(profile.palette.hairOklch, { r: 58, g: 64, b: 92 });
  const eyeRgb = parseOklchToSrgbBytes(profile.palette.eyeOklch, { r: 52, g: 148, b: 168 });
  const outfitRgb = parseOklchToSrgbBytes(profile.palette.outfitOklch, { r: 78, g: 96, b: 148 });

  // 1) 좌측 3각도 턴어라운드 (0° 정면 · 35° 반측면 · 180° 후면)
  drawTurnaroundFigure(rgba, 46, "front", hairRgb, eyeRgb, outfitRgb, profile.expressionLock);
  drawTurnaroundFigure(rgba, 109, "three-quarter", hairRgb, eyeRgb, outfitRgb, profile.expressionLock);
  drawTurnaroundFigure(rgba, 172, "back", hairRgb, eyeRgb, outfitRgb, profile.expressionLock);

  // 2) 우측 2×2 4표정 매트릭스 (평온 · 긴장 · 분노 · 미소)
  PLOTR_EXPRESSION_LOCK_ORDER.forEach((exprId, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cellX = 223 + col * 62;
    const cellY = 20 + row * 78;
    const isLockedExpr = exprId === profile.expressionLock;
    fillRect(
      rgba,
      cellX,
      cellY,
      56,
      70,
      isLockedExpr ? { r: 232, g: 240, b: 254 } : { r: 245, g: 247, b: 251 },
    );

    const fcx = cellX + 28;
    const fcy = cellY + 34;
    drawSdfEllipse(rgba, fcx, fcy - 1, 16.5, 18.5, hairRgb, 1.0);
    drawSdfEllipse(rgba, fcx, fcy + 24, 17, 10, outfitRgb, 1.0);
    drawSdfEllipse(rgba, fcx, fcy + 1, 13, 14.5, SKIN_RGB, 1.05);
    drawSdfEllipse(rgba, fcx, fcy - 8, 14, 6.5, hairRgb, 0.9);
    drawFaceFeatures(rgba, fcx, fcy + 1, 0.95, eyeRgb, exprId, 0);
  });

  // 3) 하단 고정 3색 팔레트 스워치 바
  fillRect(rgba, 10, 190, 110, 16, hairRgb);
  fillRect(rgba, 125, 190, 110, 16, eyeRgb);
  fillRect(rgba, 240, 190, 110, 16, outfitRgb);

  return {
    assetId: profile.assetId,
    characterName: profile.name,
    widthPx: SHEET_W,
    heightPx: SHEET_H,
    angles: ["front-0", "three-quarter-35", "back-180"],
    expressions: ["calm", "tense", "angry", "smile"],
    dataUrl: encodeLargeRgbaToPngDataUrl(SHEET_W, SHEET_H, rgba),
  };
}

/**
 * 지정한 인물의 3각도 턴어라운드·4표정 모델 시트 PNG를 생성해 해당 소재의 `referenceImageDataUrl`에 잠근다.
 * 기존 외형 정보는 30일 스냅샷 보관함에 안전하게 보존한다.
 */
export function lockCharacterTurnaroundOnAsset(
  doc: PlotrDocumentState,
  assetId: string,
): {
  readonly nextDocument: PlotrDocumentState;
  readonly renderedSheet: RenderedCharacterTurnaroundSheet | null;
} {
  const audit = auditCharacterConsistencyAcrossCuts(doc.assets, doc.cuts, doc.codexEntries);
  const profile = audit.profiles.find((p) => p.assetId === assetId);
  const targetAsset = doc.assets.find((a) => a.id === assetId && a.category === "character");
  if (!profile || !targetAsset) {
    return { nextDocument: doc, renderedSheet: null };
  }

  const renderedSheet = renderCharacterTurnaroundSheetPng(profile);
  let preservedSnapshot = targetAsset.originalVisualSnapshot;
  if (!preservedSnapshot && hasProtectedAssetAppearance(targetAsset)) {
    preservedSnapshot = createAssetVisualSnapshot({
      visualNote: targetAsset.visualNote,
      ...(targetAsset.referenceImageDataUrl
        ? { referenceImageDataUrl: targetAsset.referenceImageDataUrl }
        : {}),
      costumeOrMaterial: targetAsset.costumeOrMaterial,
    });
    saveAssetSnapshotToVault(doc.projectId, targetAsset.id, targetAsset.name, preservedSnapshot);
  }

  const nextAssets = doc.assets.map((asset) =>
    asset.id === assetId
      ? {
          ...asset,
          referenceImageDataUrl: renderedSheet.dataUrl,
          ...(preservedSnapshot ? { originalVisualSnapshot: preservedSnapshot } : {}),
        }
      : asset,
  );

  return {
    nextDocument: { ...doc, assets: nextAssets },
    renderedSheet,
  };
}
