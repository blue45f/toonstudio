/**
 * 말풍선 안전영역(Balloon Safe-Zone) 배제 마스크 & ControlNet Lineart 구도 가이드 합성기.
 *
 * 세로 스크롤 웹툰(375px 모바일 기준)에서 생성 이미지의 인물 얼굴·시선 축과 말풍선이 겹쳐
 * 재작업이 발생하는 병목을 줄이기 위해, 말풍선이 배치될 영역을 순백색(255) 여백으로 비우고
 * 피사체 앵커를 보완 구도 영역으로 유도하는 ControlNet Lineart 가이드를 합성한다.
 */

import { inspectComfyInputRasterBytes } from "@toonstudio/contracts/scenario-node-pipeline";

export const BALLOON_SAFE_ZONE_LAYOUTS = [
  "none",
  "top-right-lead",
  "top-left-lead",
  "dual-diagonal",
] as const;

export type BalloonSafeZoneMaskLayout =
  (typeof BALLOON_SAFE_ZONE_LAYOUTS)[number];

export const BALLOON_SAFE_ZONE_LABELS_KO: Readonly<
  Record<BalloonSafeZoneMaskLayout, string>
> = Object.freeze({
  none: "말풍선 마스크 없음 (원본 선화 전체)",
  "top-right-lead": "우상단 도입 말풍선 여백 (좌측 인물 포커스)",
  "top-left-lead": "좌상단 도입 말풍선 여백 (우측 인물 포커스)",
  "dual-diagonal": "대각 S-커브 2단 여백 (중앙 인물 포커스)",
});

export interface SafeZoneMaskRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly roleKo: string;
}

export interface SafeZoneCompositionPlan {
  readonly layout: BalloonSafeZoneMaskLayout;
  readonly exclusionRects: readonly SafeZoneMaskRect[];
  readonly subjectAnchor: {
    readonly cx: number;
    readonly headCy: number;
    readonly headRadius: number;
    readonly shoulderWidth: number;
    readonly torsoBottomY: number;
  };
}

export interface BalloonSafeZoneNormBox {
  readonly xNorm: number;
  readonly yNorm: number;
  readonly widthNorm: number;
  readonly heightNorm: number;
  readonly roleKo: string;
}

export function resolveNormalizedBalloonSafeZonePlacement(
  layout: BalloonSafeZoneMaskLayout,
): {
  readonly layout: BalloonSafeZoneMaskLayout;
  readonly boxes: readonly BalloonSafeZoneNormBox[];
  readonly subjectFocus: { readonly x: number; readonly y: number };
} {
  const refSize = 1000;
  const plan = resolveBalloonSafeZonePlan(refSize, refSize, layout);
  return {
    layout,
    boxes: plan.exclusionRects.map((rect) => ({
      xNorm: Number((rect.x / refSize).toFixed(4)),
      yNorm: Number((rect.y / refSize).toFixed(4)),
      widthNorm: Number((rect.width / refSize).toFixed(4)),
      heightNorm: Number((rect.height / refSize).toFixed(4)),
      roleKo: rect.roleKo,
    })),
    subjectFocus: {
      x: Number((plan.subjectAnchor.cx / refSize).toFixed(4)),
      y: Number((plan.subjectAnchor.headCy / refSize).toFixed(4)),
    },
  };
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let c = index;
  for (let bit = 0; bit < 8; bit += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

export function isBalloonSafeZoneMaskLayout(
  value: unknown,
): value is BalloonSafeZoneMaskLayout {
  return (
    typeof value === "string" &&
    (BALLOON_SAFE_ZONE_LAYOUTS as readonly string[]).includes(value)
  );
}

export function balloonSafeZoneShortBadgeKo(
  layout: BalloonSafeZoneMaskLayout | undefined,
): string | null {
  switch (layout) {
    case "top-right-lead":
      return "말풍선 여백: 우상단 비움";
    case "top-left-lead":
      return "말풍선 여백: 좌상단 비움";
    case "dual-diagonal":
      return "말풍선 여백: 대각 S-커브 2단";
    case "none":
    case undefined:
      return null;
  }
}

export function resolveBalloonSafeZonePlan(
  width: number,
  height: number,
  layout: BalloonSafeZoneMaskLayout,
): SafeZoneCompositionPlan {
  const w = Math.max(32, Math.floor(width));
  const h = Math.max(32, Math.floor(height));
  const padX = Math.max(4, Math.round(w * 0.04));
  const padY = Math.max(4, Math.round(h * 0.035));

  if (layout === "top-right-lead") {
    const boxW = Math.round(w * 0.52);
    const boxH = Math.round(h * 0.25);
    return {
      layout,
      exclusionRects: [
        {
          x: w - padX - boxW,
          y: padY,
          width: boxW,
          height: boxH,
          roleKo: "우상단 도입 말풍선 보호 여백",
        },
      ],
      subjectAnchor: {
        cx: Math.round(w * 0.34),
        headCy: Math.round(h * 0.42),
        headRadius: Math.max(8, Math.round(Math.min(w, h) * 0.095)),
        shoulderWidth: Math.max(20, Math.round(w * 0.36)),
        torsoBottomY: Math.round(h * 0.92),
      },
    };
  }

  if (layout === "top-left-lead") {
    const boxW = Math.round(w * 0.52);
    const boxH = Math.round(h * 0.25);
    return {
      layout,
      exclusionRects: [
        {
          x: padX,
          y: padY,
          width: boxW,
          height: boxH,
          roleKo: "좌상단 도입 말풍선 보호 여백",
        },
      ],
      subjectAnchor: {
        cx: Math.round(w * 0.66),
        headCy: Math.round(h * 0.42),
        headRadius: Math.max(8, Math.round(Math.min(w, h) * 0.095)),
        shoulderWidth: Math.max(20, Math.round(w * 0.36)),
        torsoBottomY: Math.round(h * 0.92),
      },
    };
  }

  if (layout === "dual-diagonal") {
    const topW = Math.round(w * 0.46);
    const topH = Math.round(h * 0.21);
    const botW = Math.round(w * 0.46);
    const botH = Math.round(h * 0.21);
    return {
      layout,
      exclusionRects: [
        {
          x: padX,
          y: padY,
          width: topW,
          height: topH,
          roleKo: "좌상단 선행 말풍선 보호 여백",
        },
        {
          x: w - padX - botW,
          y: h - padY - botH,
          width: botW,
          height: botH,
          roleKo: "우하단 클리프행어 말풍선 보호 여백",
        },
      ],
      subjectAnchor: {
        cx: Math.round(w * 0.52),
        headCy: Math.round(h * 0.44),
        headRadius: Math.max(8, Math.round(Math.min(w, h) * 0.09)),
        shoulderWidth: Math.max(20, Math.round(w * 0.34)),
        torsoBottomY: Math.round(h * 0.78),
      },
    };
  }

  return {
    layout: "none",
    exclusionRects: [],
    subjectAnchor: {
      cx: Math.round(w * 0.5),
      headCy: Math.round(h * 0.36),
      headRadius: Math.max(8, Math.round(Math.min(w, h) * 0.1)),
      shoulderWidth: Math.max(20, Math.round(w * 0.38)),
      torsoBottomY: Math.round(h * 0.92),
    },
  };
}

export function applyBalloonSafeZoneMaskToRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  layout: BalloonSafeZoneMaskLayout,
): SafeZoneCompositionPlan {
  const plan = resolveBalloonSafeZonePlan(width, height, layout);
  if (plan.exclusionRects.length === 0) return plan;

  for (const rect of plan.exclusionRects) {
    const x0 = Math.max(0, Math.min(width, rect.x));
    const y0 = Math.max(0, Math.min(height, rect.y));
    const x1 = Math.max(x0, Math.min(width, rect.x + rect.width));
    const y1 = Math.max(y0, Math.min(height, rect.y + rect.height));
    for (let y = y0; y < y1; y += 1) {
      const rowOffset = y * width * 4;
      for (let x = x0; x < x1; x += 1) {
        const idx = rowOffset + x * 4;
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
        rgba[idx + 3] = 255;
      }
    }
  }
  return plan;
}

export function applyBalloonSafeZoneMaskToCanvas(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  layout: BalloonSafeZoneMaskLayout,
): SafeZoneCompositionPlan {
  const plan = resolveBalloonSafeZonePlan(width, height, layout);
  if (plan.exclusionRects.length === 0) return plan;

  context.save();
  context.fillStyle = "rgb(255, 255, 255)";
  for (const rect of plan.exclusionRects) {
    context.fillRect(rect.x, rect.y, rect.width, rect.height);
  }
  context.restore();
  return plan;
}

function buildPngChunk(typeAscii: string, payload: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + payload.byteLength);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.byteLength, false);
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = typeAscii.charCodeAt(i);
  }
  chunk.set(payload, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + payload.byteLength; i += 1) {
    crc = CRC_TABLE[(crc ^ chunk[i]!) & 255]! ^ (crc >>> 8);
  }
  view.setUint32(8 + payload.byteLength, (crc ^ 0xffffffff) >>> 0, false);
  return chunk;
}

function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += step) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(parts.join(""));
}

/**
 * 8비트 그레이스케일(`colorType = 0`) 비압축 Stored-DEFLATE PNG 인코더.
 * 브라우저 네이티브 `canvas.toDataURL`이 비활성화된 헤드리스/테스트 런타임에서도
 * `inspectStudioPngStructure` 및 `inspectComfyInputRasterBytes`를 100% 통과하는 PNG를 보장한다.
 */
export function encodeGrayscaleLineartPngDataUrl(
  width: number,
  height: number,
  luminance: Uint8Array,
): string {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (luminance.byteLength < w * h) {
    throw new Error("그레이스케일 픽셀 버퍼 길이가 이미지 크기보다 작아요.");
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, w, false);
  ihdrView.setUint32(4, h, false);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 0; // grayscale
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = 1 + w;
  const rawScanlines = new Uint8Array(h * rowStride);
  for (let y = 0; y < h; y += 1) {
    const dstRow = y * rowStride;
    rawScanlines[dstRow] = 0; // filter: None
    rawScanlines.set(luminance.subarray(y * w, (y + 1) * w), dstRow + 1);
  }

  // Adler-32 체크섬 계산
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < rawScanlines.byteLength; i += 1) {
    s1 = (s1 + rawScanlines[i]!) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  const adler = ((s2 << 16) | s1) >>> 0;

  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(rawScanlines.byteLength / maxBlock));
  const zlibBytes = new Uint8Array(2 + blockCount * 5 + rawScanlines.byteLength + 4);
  zlibBytes[0] = 0x78;
  zlibBytes[1] = 0x01;

  let zOffset = 2;
  let srcOffset = 0;
  for (let b = 0; b < blockCount; b += 1) {
    const isLast = b === blockCount - 1;
    const len = isLast
      ? rawScanlines.byteLength - srcOffset
      : Math.min(maxBlock, rawScanlines.byteLength - srcOffset);
    const nlen = ~len & 0xffff;
    zlibBytes[zOffset] = isLast ? 0x01 : 0x00;
    zlibBytes[zOffset + 1] = len & 0xff;
    zlibBytes[zOffset + 2] = (len >>> 8) & 0xff;
    zlibBytes[zOffset + 3] = nlen & 0xff;
    zlibBytes[zOffset + 4] = (nlen >>> 8) & 0xff;
    zlibBytes.set(rawScanlines.subarray(srcOffset, srcOffset + len), zOffset + 5);
    zOffset += 5 + len;
    srcOffset += len;
  }
  const adlerView = new DataView(zlibBytes.buffer, zOffset, 4);
  adlerView.setUint32(0, adler, false);

  const ihdrChunk = buildPngChunk("IHDR", ihdr);
  const idatChunk = buildPngChunk("IDAT", zlibBytes);
  const iendChunk = buildPngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(
    PNG_SIGNATURE.byteLength +
      ihdrChunk.byteLength +
      idatChunk.byteLength +
      iendChunk.byteLength,
  );
  let pos = 0;
  png.set(PNG_SIGNATURE, pos);
  pos += PNG_SIGNATURE.byteLength;
  png.set(ihdrChunk, pos);
  pos += ihdrChunk.byteLength;
  png.set(idatChunk, pos);
  pos += idatChunk.byteLength;
  png.set(iendChunk, pos);

  inspectComfyInputRasterBytes(png);
  return `data:image/png;base64,${bytesToBase64(png)}`;
}

export function encodeRgbaToLineartPngDataUrl(
  width: number,
  height: number,
  rgba: Uint8Array | Uint8ClampedArray,
): string {
  const total = width * height;
  const lum = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    const o = i * 4;
    const alpha = (rgba[o + 3] ?? 255) / 255;
    const r = rgba[o] ?? 255;
    const g = rgba[o + 1] ?? 255;
    const b = rgba[o + 2] ?? 255;
    const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    lum[i] = Math.max(0, Math.min(255, Math.round(gray * alpha + 255 * (1 - alpha))));
  }
  return encodeGrayscaleLineartPngDataUrl(width, height, lum);
}

function drawLineOnLum(
  lum: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  tone: number,
): void {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - cx);
  const dy = -Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx + dy;
  for (let step = 0; step < width + height + 4; step += 1) {
    if (cx >= 0 && cx < width && cy >= 0 && cy < height) {
      lum[cy * width + cx] = tone;
    }
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      cx += sx;
    }
    if (e2 <= dx) {
      err += dx;
      cy += sy;
    }
  }
}

/**
 * 스토리보드 콘티 컷의 샷 코드와 말풍선 안전영역 레이아웃으로부터
 * 말풍선 위치가 순백색(255)으로 비워진 결정론 ControlNet Lineart 가이드 PNG를 생성한다.
 */
export function renderStoryboardCutSafeZoneGuideDataUrl(params: {
  readonly width?: number;
  readonly height?: number;
  readonly layout: BalloonSafeZoneMaskLayout;
  readonly cameraShotCode?: string;
}): {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly plan: SafeZoneCompositionPlan;
} {
  const width = Math.max(64, Math.min(512, Math.floor(params.width ?? 240)));
  const height = Math.max(64, Math.min(640, Math.floor(params.height ?? 320)));
  const plan = resolveBalloonSafeZonePlan(width, height, params.layout);
  const lum = new Uint8Array(width * height);
  lum.fill(255);

  // 1) 컷 외곽 프레임과 소실점 지평선 가이드
  const horizonY =
    params.cameraShotCode === "LOW"
      ? Math.round(height * 0.66)
      : params.cameraShotCode === "HIGH"
        ? Math.round(height * 0.34)
        : Math.round(height * 0.52);
  drawLineOnLum(lum, width, height, 6, horizonY, width - 7, horizonY, 120);
  drawLineOnLum(lum, width, height, 4, 4, width - 5, 4, 48);
  drawLineOnLum(lum, width, height, width - 5, 4, width - 5, height - 5, 48);
  drawLineOnLum(lum, width, height, width - 5, height - 5, 4, height - 5, 48);
  drawLineOnLum(lum, width, height, 4, height - 5, 4, 4, 48);

  // 2) 말풍선 여백을 피한 보완 구도 위치에 인물 헤드·어깨 실루엣 가이드 배치
  const { cx, headCy, headRadius, shoulderWidth, torsoBottomY } = plan.subjectAnchor;
  const steps = 36;
  for (let i = 0; i < steps; i += 1) {
    const a0 = (i / steps) * Math.PI * 2;
    const a1 = ((i + 1) / steps) * Math.PI * 2;
    drawLineOnLum(
      lum,
      width,
      height,
      cx + Math.cos(a0) * headRadius,
      headCy + Math.sin(a0) * headRadius,
      cx + Math.cos(a1) * headRadius,
      headCy + Math.sin(a1) * headRadius,
      24,
    );
  }
  const shoulderY = headCy + Math.round(headRadius * 1.35);
  const halfShoulder = Math.round(shoulderWidth * 0.5);
  const halfWaist = Math.round(shoulderWidth * 0.36);
  drawLineOnLum(
    lum,
    width,
    height,
    cx - halfShoulder,
    shoulderY,
    cx + halfShoulder,
    shoulderY,
    24,
  );
  drawLineOnLum(
    lum,
    width,
    height,
    cx - halfShoulder,
    shoulderY,
    cx - halfWaist,
    torsoBottomY,
    24,
  );
  drawLineOnLum(
    lum,
    width,
    height,
    cx + halfShoulder,
    shoulderY,
    cx + halfWaist,
    torsoBottomY,
    24,
  );

  // 3) 말풍선 안전영역 배제 박스는 마지막에 다시 순백색(255)으로 덮어 선 침범을 원천 차단
  for (const rect of plan.exclusionRects) {
    const x0 = Math.max(0, Math.min(width, rect.x));
    const y0 = Math.max(0, Math.min(height, rect.y));
    const x1 = Math.max(x0, Math.min(width, rect.x + rect.width));
    const y1 = Math.max(y0, Math.min(height, rect.y + rect.height));
    for (let y = y0; y < y1; y += 1) {
      lum.fill(255, y * width + x0, y * width + x1);
    }
  }

  return {
    dataUrl: encodeGrayscaleLineartPngDataUrl(width, height, lum),
    width,
    height,
    plan,
  };
}
