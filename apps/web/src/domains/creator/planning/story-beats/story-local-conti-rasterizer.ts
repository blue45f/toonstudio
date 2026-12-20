/**
 * 온디바이스 제로 비용 다중 피사체 로컬 콘티 이미지 래스터라이저.
 *
 * - 외부 유료 API 연결이 없거나 오프라인 환경에서도 장면별 프롬프트, 카메라 구도, 2인 대치 구도,
 *   조명 분위기, 인물 OKLCH 팔레트, 효과선, 말풍선 배치를 반영한 표준 PNG(`origin: "rendered"`)를 즉시 생성한다.
 */
import { PLOTR_LIGHTING_MOOD_PRESETS, inferCutCameraFraming, inferCutLightingMood } from "./story-beat-visual-cut-renderer";
import { storyImageFingerprint } from "./story-image-generation";
import { STORY_LOCAL_PNG_MAX_DIMENSION } from "./story-local-conti-png-limits";
import { isStoryRasterDataUrl } from "./story-image-model";
import type {
  PlotrArtStyleDna,
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrDocumentState,
  PlotrOutputFormat,
  StoryCutImage,
} from "./story-beat-types";

interface SrgbTuple {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const FORMAT_DIMENSIONS: Readonly<Record<PlotrOutputFormat, { readonly width: number; readonly height: number }>> =
  Object.freeze({
    webtoon: { width: 360, height: 480 },
    cuttoon: { width: 384, height: 384 },
    "print-manga": { width: 360, height: 460 },
    "video-storyboard": { width: 448, height: 252 },
    "promo-shorts": { width: 324, height: 576 },
    "ai-drama": { width: 480, height: 204 },
  });

/** `oklch(L C H)` 문자열을 표준 OKLab -> 선형 sRGB -> 감마 보정 바이트로 변환한다. */
export function parseOklchToSrgbBytes(oklchText: string, fallback: SrgbTuple = { r: 64, g: 82, b: 126 }): SrgbTuple {
  const match = /oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/iu.exec(oklchText);
  if (!match) return fallback;
  const L = Math.max(0, Math.min(1, Number(match[1])));
  const C = Math.max(0, Math.min(0.4, Number(match[2])));
  const hRad = ((Number(match[3]) % 360) * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const linToByte = (v: number): number => {
    const clamped = Math.max(0, Math.min(1, v));
    const gamma = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(gamma * 255)));
  };

  return {
    r: linToByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: linToByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: linToByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = (CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + (bytes[i] ?? 0)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function makePngChunk(typeAscii: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeUint32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i += 1) chunk[4 + i] = typeAscii.charCodeAt(i);
  chunk.set(data, 8);
  writeUint32BE(chunk, 8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x4000;
  for (let offset = 0; offset < bytes.length; offset += step) {
    const slice = bytes.subarray(offset, Math.min(bytes.length, offset + step));
    for (let i = 0; i < slice.length; i += 1) binary += String.fromCharCode(slice[i] ?? 0);
  }
  return btoa(binary);
}

export function encodeRgbaPixelsToPngDataUrl(w: number, h: number, rgbaPixels: Uint8Array): string {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1
    || w > STORY_LOCAL_PNG_MAX_DIMENSION || h > STORY_LOCAL_PNG_MAX_DIMENSION || rgbaPixels.length !== w * h * 4) {
    throw new Error("PNG 원본 크기를 보존할 수 없어 이미지 변경을 중단했어요.");
  }
  const rowStride = 1 + w * 4;
  const rawScanlines = new Uint8Array(h * rowStride);
  for (let y = 0; y < h; y += 1) {
    const rowOffset = y * rowStride;
    rawScanlines[rowOffset] = 0;
    const srcStart = y * w * 4;
    rawScanlines.set(rgbaPixels.subarray(srcStart, srcStart + w * 4), rowOffset + 1);
  }

  const blocks: Uint8Array[] = [];
  let cursor = 0;
  while (cursor < rawScanlines.length) {
    const len = Math.min(65535, rawScanlines.length - cursor);
    const isLast = cursor + len >= rawScanlines.length ? 1 : 0;
    const nlen = (~len) & 0xffff;
    blocks.push(
      new Uint8Array([isLast, len & 0xff, (len >>> 8) & 0xff, nlen & 0xff, (nlen >>> 8) & 0xff]),
      rawScanlines.subarray(cursor, cursor + len),
    );
    cursor += len;
  }
  const blockLen = blocks.reduce((acc, b) => acc + b.length, 0);
  const zlibData = new Uint8Array(2 + blockLen + 4);
  zlibData[0] = 0x78;
  zlibData[1] = 0x01;
  let zOff = 2;
  for (const b of blocks) {
    zlibData.set(b, zOff);
    zOff += b.length;
  }
  writeUint32BE(zlibData, zOff, adler32(rawScanlines));

  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, w);
  writeUint32BE(ihdr, 4, h);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk("IHDR", ihdr);
  const idatChunk = makePngChunk("IDAT", zlibData);
  const iendChunk = makePngChunk("IEND", new Uint8Array(0));
  const full = new Uint8Array(signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let pos = 0;
  for (const part of [signature, ihdrChunk, idatChunk, iendChunk]) {
    full.set(part, pos);
    pos += part.length;
  }
  return `data:image/png;base64,${bytesToBase64(full)}`;
}

export function encodeProceduralContiPngDataUrl(options: {
  readonly width: number;
  readonly height: number;
  readonly skyTop: SrgbTuple;
  readonly skyBottom: SrgbTuple;
  readonly ground: SrgbTuple;
  readonly subject: SrgbTuple;
  readonly secondarySubject?: SrgbTuple;
  readonly accent: SrgbTuple;
  readonly framing: "closeup" | "bust" | "full" | "high-angle";
  readonly hasBubble?: boolean;
  readonly effectLine?: PlotrCutCard["effectLine"];
}): string {
  const w = Math.max(16, Math.min(160, Math.round(options.width)));
  const h = Math.max(16, Math.min(160, Math.round(options.height)));
  const rgba = new Uint8Array(w * h * 4);
  const horizonY = Math.round(h * 0.68);
  const headRadius = options.framing === "closeup" ? w * 0.23 : options.framing === "bust" ? w * 0.14 : w * 0.09;
  const hasTwo = Boolean(options.secondarySubject) && options.framing !== "closeup";
  const headCenterX = hasTwo ? w * 0.36 : w * 0.5;
  const headCenterY = options.framing === "closeup" ? h * 0.44 : h * 0.38;
  const torsoHalfW = headRadius * 1.6;
  const secX = w * 0.66;
  const secY = headCenterY + headRadius * 0.22;
  const secR = headRadius * 0.86;

  for (let y = 0; y < h; y += 1) {
    const t = y / Math.max(1, horizonY);
    const isGround = y >= horizonY;
    const bgR = isGround ? options.ground.r : Math.round(options.skyTop.r + (options.skyBottom.r - options.skyTop.r) * Math.min(1, t));
    const bgG = isGround ? options.ground.g : Math.round(options.skyTop.g + (options.skyBottom.g - options.skyTop.g) * Math.min(1, t));
    const bgB = isGround ? options.ground.b : Math.round(options.skyTop.b + (options.skyBottom.b - options.skyTop.b) * Math.min(1, t));

    for (let x = 0; x < w; x += 1) {
      const px = (y * w + x) * 4;
      const dx = x - headCenterX;
      const dy = y - headCenterY;
      const inHead = dx * dx + dy * dy <= headRadius * headRadius;
      const inTorso = y >= headCenterY + headRadius * 0.78 && y <= h * 0.94 && Math.abs(dx) <= torsoHalfW;
      const sdx = x - secX;
      const sdy = y - secY;
      const inSec = hasTwo && (sdx * sdx + sdy * sdy <= secR * secR || (y >= secY + secR * 0.78 && y <= h * 0.94 && Math.abs(sdx) <= secR * 1.5));
      const inBubble = Boolean(options.hasBubble) && y >= 5 && y <= Math.max(14, Math.round(h * 0.19)) && x >= Math.round(w * 0.14) && x <= Math.round(w * 0.86);
      const isEffectStreak =
        (options.effectLine === "speed" && y % 9 === 0 && (x < w * 0.18 || x > w * 0.82)) ||
        (options.effectLine === "fall" && x % 9 === 0 && y < h * 0.28);
      const isBorder = x < 2 || x >= w - 2 || y < 2 || y >= h - 2;

      if (isBorder || isEffectStreak) {
        rgba[px] = options.accent.r;
        rgba[px + 1] = options.accent.g;
        rgba[px + 2] = options.accent.b;
      } else if (inBubble) {
        rgba[px] = 248;
        rgba[px + 1] = 248;
        rgba[px + 2] = 252;
      } else if (inHead || inTorso) {
        rgba[px] = options.subject.r;
        rgba[px + 1] = options.subject.g;
        rgba[px + 2] = options.subject.b;
      } else if (inSec && options.secondarySubject) {
        rgba[px] = options.secondarySubject.r;
        rgba[px + 1] = options.secondarySubject.g;
        rgba[px + 2] = options.secondarySubject.b;
      } else {
        rgba[px] = bgR;
        rgba[px + 1] = bgG;
        rgba[px + 2] = bgB;
      }
      rgba[px + 3] = 255;
    }
  }
  return encodeRgbaPixelsToPngDataUrl(w, h, rgba);
}

function tryBrowserCanvasRender(options: {
  readonly width: number;
  readonly height: number;
  readonly cut: PlotrCutCard;
  readonly artStyle: PlotrArtStyleDna;
  readonly skyTopOklch: string;
  readonly skyBottomOklch: string;
  readonly groundOklch: string;
  readonly accentOklch: string;
  readonly subjectOklch: string;
  readonly secondaryOklch?: string;
  readonly framing: "closeup" | "bust" | "full" | "high-angle";
}): string | null {
  if (typeof document === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = options.width;
    canvas.height = options.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const grad = ctx.createLinearGradient(0, 0, 0, options.height);
    grad.addColorStop(0, options.skyTopOklch);
    grad.addColorStop(0.68, options.skyBottomOklch);
    grad.addColorStop(1, options.groundOklch);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, options.width, options.height);

    const horizonY = Math.round(options.height * 0.68);
    ctx.strokeStyle = options.accentOklch;
    ctx.lineWidth = Math.max(1.5, options.artStyle.lineWeight);
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(options.width, horizonY);
    ctx.stroke();

    const hasTwo = Boolean(options.secondaryOklch) && options.framing !== "closeup";
    const cx = hasTwo
      ? options.width * 0.35
      : options.cut.cameraSide === "left"
        ? options.width * 0.36
        : options.cut.cameraSide === "right"
          ? options.width * 0.64
          : options.width * 0.5;
    const headR = options.framing === "closeup" ? options.width * 0.2 : options.framing === "bust" ? options.width * 0.12 : options.width * 0.08;
    const headY = options.framing === "closeup" ? options.height * 0.42 : options.height * 0.36;

    const drawFigure = (fx: number, fy: number, fr: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(fx, fy + fr * 2.35, fr * 1.55, fr * 1.65, 0, Math.PI, Math.PI * 2, false);
      ctx.lineTo(fx + fr * 1.65, options.height * 0.96);
      ctx.lineTo(fx - fr * 1.65, options.height * 0.96);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    if (hasTwo && options.secondaryOklch) {
      drawFigure(options.width * 0.67, headY + headR * 0.2, headR * 0.86, options.secondaryOklch);
    }
    drawFigure(cx, headY, headR, options.subjectOklch);

    if (options.cut.bubblesApplied && options.cut.dialogues[0]) {
      ctx.fillStyle = "oklch(0.98 0.01 260)";
      ctx.fillRect(16, 42, options.width - 32, 34);
      ctx.strokeRect(16, 42, options.width - 32, 34);
      ctx.fillStyle = "oklch(0.20 0.02 260)";
      ctx.font = "600 11px sans-serif";
      ctx.fillText(options.cut.dialogues[0].text.slice(0, 26), 24, 63);
    }

    ctx.fillStyle = options.groundOklch;
    ctx.fillRect(10, 10, Math.min(options.width - 20, 220), 26);
    ctx.fillStyle = options.accentOklch;
    ctx.font = "bold 12px sans-serif";
    ctx.fillText(`${options.cut.sceneTitle} · ${options.cut.cameraShot}`.slice(0, 26), 16, 27);

    const url = canvas.toDataURL("image/png");
    return isStoryRasterDataUrl(url) ? url : null;
  } catch {
    return null;
  }
}

export function renderLocalContiCutImage(doc: PlotrDocumentState, cut: PlotrCutCard): StoryCutImage {
  const dims = FORMAT_DIMENSIONS[doc.format] ?? FORMAT_DIMENSIONS.webtoon;
  const framing = inferCutCameraFraming(cut);
  const moodId = inferCutLightingMood(cut, doc.helper.worldSettingNote, doc.helper.mood);
  const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const refChars: readonly PlotrConsistencyAsset[] = doc.assets.filter(
    (a) => a.category === "character" && cut.referencedAssetIds.includes(a.id),
  );
  const primaryChar = refChars[0] ?? doc.assets.find((a) => a.category === "character");
  const secondaryChar = refChars[1];

  const subjectOklch =
    primaryChar?.characterBible?.palette.outfitOklch ?? primaryChar?.swatchOklch ?? mood.accentOklch;
  const secondaryOklch =
    secondaryChar?.characterBible?.palette.outfitOklch ?? secondaryChar?.swatchOklch;

  const canvasUrl = tryBrowserCanvasRender({
    width: dims.width,
    height: dims.height,
    cut,
    artStyle: doc.artStyle,
    skyTopOklch: mood.skyTopOklch,
    skyBottomOklch: mood.skyBottomOklch,
    groundOklch: mood.groundOklch,
    accentOklch: mood.accentOklch,
    subjectOklch,
    ...(secondaryOklch ? { secondaryOklch } : {}),
    framing,
  });

  const fallbackWidth = 96;
  const fallbackHeight = Math.max(54, Math.round((96 * dims.height) / dims.width));
  const dataUrl =
    canvasUrl ??
    encodeProceduralContiPngDataUrl({
      width: fallbackWidth,
      height: fallbackHeight,
      skyTop: parseOklchToSrgbBytes(mood.skyTopOklch),
      skyBottom: parseOklchToSrgbBytes(mood.skyBottomOklch),
      ground: parseOklchToSrgbBytes(mood.groundOklch),
      subject: parseOklchToSrgbBytes(subjectOklch),
      ...(secondaryOklch ? { secondarySubject: parseOklchToSrgbBytes(secondaryOklch) } : {}),
      accent: parseOklchToSrgbBytes(mood.accentOklch),
      framing,
      hasBubble: cut.bubblesApplied && cut.dialogues.length > 0,
      effectLine: cut.effectLine,
    });

  const promptUsed = cut.scenePrompt?.trim() || cut.compositionBrief || cut.actionSummary;
  const actualWidth = canvasUrl ? dims.width : fallbackWidth;
  const actualHeight = canvasUrl ? dims.height : fallbackHeight;

  return Object.freeze({
    dataUrl,
    width: actualWidth,
    height: actualHeight,
    model: "local-conti-compositor",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: promptUsed,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: cut.id,
      prompt: promptUsed,
      framing,
      moodId,
      style: doc.artStyle.presetId,
      castCount: refChars.length,
    }),
  });
}

export function renderLocalMindmapNodeImageDataUrl(options: {
  readonly titleKo: string;
  readonly bodyKo: string;
  readonly swatchOklch?: string;
}): string {
  const accent = parseOklchToSrgbBytes(options.swatchOklch ?? "oklch(0.65 0.18 255)");
  return encodeProceduralContiPngDataUrl({
    width: 96,
    height: 72,
    skyTop: { r: 28, g: 34, b: 52 },
    skyBottom: { r: 44, g: 54, b: 82 },
    ground: { r: 22, g: 26, b: 38 },
    subject: accent,
    accent,
    framing: /소품|단서|눈|클로즈업/u.test(`${options.titleKo} ${options.bodyKo}`) ? "closeup" : "bust",
  });
}
