import {
  buildOklchScenePalette,
  oklchToSrgbRgba,
  type AutoBgThemeId,
  type TimeOfDay,
} from "../auto-bg-crowd/auto-bg-crowd-palettes";
import {
  clamp01,
  createCutRgbaBuffer,
  CUT_PSD_FOLDERS,
  parseHexRgb,
  resolveCharacterPalette,
  type CutCharacterPalette,
  type CutLightingMood,
  type CutProductionLayer,
  type CutRgbaBuffer,
} from "./cut-production-types";
import { encodeRgbaToPngDataUrl } from "./cut-production-psd-and-canvas-plan";

export interface CutCreditCascadeSnapshot {
  readonly cloudflareRemaining: number | null;
  readonly cloudflareCap: number | null;
  readonly anthropicRemaining: number | null;
  readonly anthropicCap: number | null;
  readonly paidOverageBlocked: boolean;
}

export async function fetchCutCreditCascadeSnapshot(
  signal?: AbortSignal,
): Promise<CutCreditCascadeSnapshot | null> {
  try {
    const res = await fetch("/api/studio-ai/credit-cascade/status", {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      paidOverageBlocked?: boolean;
      tier2CloudPool?: {
        pools?: Array<{
          id?: string;
          active?: boolean;
          safeRequestCutoff?: number;
          usedRequests?: number;
        }>;
      };
    };
    const pools = json.tier2CloudPool?.pools ?? [];
    const cf = pools.find((p) => p.id === "cloudflare");
    const an = pools.find((p) => p.id === "anthropic");
    const isFiniteNum = (value: unknown): value is number =>
      typeof value === "number" && Number.isFinite(value);
    const cfCap = isFiniteNum(cf?.safeRequestCutoff) ? cf.safeRequestCutoff : null;
    const cfUsed = isFiniteNum(cf?.usedRequests) ? cf.usedRequests : null;
    const anCap = isFiniteNum(an?.safeRequestCutoff) ? an.safeRequestCutoff : null;
    const anUsed = isFiniteNum(an?.usedRequests) ? an.usedRequests : null;
    return {
      cloudflareCap: cfCap,
      cloudflareRemaining: cfCap !== null && cfUsed !== null ? Math.max(0, cfCap - cfUsed) : null,
      anthropicCap: anCap,
      anthropicRemaining: anCap !== null && anUsed !== null ? Math.max(0, anCap - anUsed) : null,
      paidOverageBlocked: json.paidOverageBlocked !== false,
    };
  } catch (error) {
    void error;
    return null;
  }
}

const ALLOWED_IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u;

export async function decodeImageDataUrlToRgba(
  dataUrl: string,
  targetWidth = 192,
  targetHeight = 256,
  signal?: AbortSignal,
): Promise<CutRgbaBuffer> {
  if (signal?.aborted) throw new Error("이미지 디코딩을 취소했어요.");
  if (!ALLOWED_IMAGE_DATA_URL_RE.test(dataUrl.trim())) {
    throw new Error("PNG·JPEG·WebP 형식의 이미지 데이터만 불러올 수 있어요.");
  }
  const width = Math.max(16, Math.min(1024, Math.round(targetWidth)));
  const height = Math.max(16, Math.min(1024, Math.round(targetHeight)));
  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new Error("브라우저 이미지 디코더를 사용할 수 없는 환경이에요.");
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    const onAbort = () => {
      el.onload = null;
      el.onerror = null;
      el.src = "";
      reject(new Error("이미지 디코딩을 취소했어요."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    el.onload = () => {
      signal?.removeEventListener("abort", onAbort);
      resolve(el);
    };
    el.onerror = () => {
      signal?.removeEventListener("abort", onAbort);
      reject(new Error("이미지를 불러오지 못했어요. PNG·WebP·JPEG 파일을 확인해 주세요."));
    };
    el.src = dataUrl;
  });
  if (signal?.aborted) throw new Error("이미지 디코딩을 취소했어요.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D 캔버스 컨텍스트를 열지 못했어요.");
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return {
    width,
    height,
    data: new Uint8ClampedArray(imageData.data),
  };
}

export async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("파일 내용을 읽지 못했어요."));
    };
    reader.onerror = () => reject(new Error("파일 읽기에 실패했어요."));
    reader.readAsDataURL(file);
  });
}

export function compositeLayersToDataUrl(
  width: number,
  height: number,
  layers: readonly CutProductionLayer[],
): string {
  const out = createCutRgbaBuffer(width, height);
  for (const layer of layers) {
    if (!layer.visible || layer.rgba.width !== width || layer.rgba.height !== height) continue;
    const src = layer.rgba.data;
    const dst = out.data;
    const op = clamp01(layer.opacity);
    for (let i = 0; i < dst.length; i += 4) {
      const sa = (src[i + 3]! / 255) * op;
      if (sa <= 0.002) continue;
      const da = dst[i + 3]! / 255;
      let sr = src[i]!;
      let sg = src[i + 1]!;
      let sb = src[i + 2]!;
      if (da > 0.01) {
        if (layer.blendMode === "multiply") {
          sr = (sr * dst[i]!) / 255;
          sg = (sg * dst[i + 1]!) / 255;
          sb = (sb * dst[i + 2]!) / 255;
        } else if (layer.blendMode === "screen") {
          sr = 255 - ((255 - sr) * (255 - dst[i]!)) / 255;
          sg = 255 - ((255 - sg) * (255 - dst[i + 1]!)) / 255;
          sb = 255 - ((255 - sb) * (255 - dst[i + 2]!)) / 255;
        } else if (layer.blendMode === "overlay") {
          const blendCh = (base: number, top: number) =>
            base < 128 ? (2 * base * top) / 255 : 255 - (2 * (255 - base) * (255 - top)) / 255;
          sr = blendCh(dst[i]!, sr);
          sg = blendCh(dst[i + 1]!, sg);
          sb = blendCh(dst[i + 2]!, sb);
        }
      }
      const oa = sa + da * (1 - sa);
      dst[i] = Math.round((sr * sa + dst[i]! * da * (1 - sa)) / oa);
      dst[i + 1] = Math.round((sg * sa + dst[i + 1]! * da * (1 - sa)) / oa);
      dst[i + 2] = Math.round((sb * sa + dst[i + 2]! * da * (1 - sa)) / oa);
      dst[i + 3] = Math.round(oa * 255);
    }
  }
  return encodeRgbaToPngDataUrl(out);
}

export function buildSampleCharacterCutRgba(
  width: number,
  height: number,
  palette?: Partial<CutCharacterPalette>,
): CutRgbaBuffer {
  const buf = createCutRgbaBuffer(width, height);
  const p = resolveCharacterPalette(palette);
  const hair = parseHexRgb(p.hair);
  const skin = parseHexRgb(p.skin);
  const outfit = parseHexRgb(p.primaryOutfit);
  const pants = parseHexRgb(p.secondaryOutfit);
  const ink = parseHexRgb(p.inkColor);
  const cx = width * 0.5;
  const paintEllipse = (ox: number, oy: number, rx: number, ry: number, rgb: { r: number; g: number; b: number }) => {
    for (let y = Math.max(0, Math.floor(oy - ry - 2)); y <= Math.min(height - 1, Math.ceil(oy + ry + 2)); y += 1) {
      for (let x = Math.max(0, Math.floor(ox - rx - 2)); x <= Math.min(width - 1, Math.ceil(ox + rx + 2)); x += 1) {
        const d = ((x - ox) / rx) ** 2 + ((y - oy) / ry) ** 2;
        if (d > 1.12) continue;
        const idx = (y * width + x) * 4;
        const c = d > 0.88 ? ink : rgb;
        buf.data[idx] = c.r;
        buf.data[idx + 1] = c.g;
        buf.data[idx + 2] = c.b;
        buf.data[idx + 3] = 255;
      }
    }
  };
  const h = height;
  const w = width;
  paintEllipse(cx - w * 0.08, h * 0.78, w * 0.065, h * 0.17, pants);
  paintEllipse(cx + w * 0.08, h * 0.78, w * 0.065, h * 0.17, pants);
  paintEllipse(cx, h * 0.46, w * 0.21, h * 0.23, outfit);
  paintEllipse(cx, h * 0.28, w * 0.05, h * 0.06, skin);
  paintEllipse(cx, h * 0.17, w * 0.145, h * 0.125, hair);
  paintEllipse(cx, h * 0.19, w * 0.105, h * 0.095, skin);
  return buf;
}

const MOOD_TO_TIME_OF_DAY: Readonly<Record<CutLightingMood, TimeOfDay>> = {
  "neutral-day": "day",
  "warm-sunset": "sunset",
  "cool-night": "night",
  "dramatic-rim": "sunset",
  "soft-romance": "dawn",
};

function parseOklchStringToRgba(value: string): readonly [number, number, number, number] {
  const match = /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+(-?[\d.]+)/iu.exec(value);
  if (!match) return [236, 232, 224, 255];
  const rawL = Number.parseFloat(match[1]!);
  const rawC = Number.parseFloat(match[3]!);
  const rawH = Number.parseFloat(match[4]!);
  if (!Number.isFinite(rawL) || !Number.isFinite(rawC) || !Number.isFinite(rawH)) {
    return [236, 232, 224, 255];
  }
  const l = match[2] === "%" ? rawL / 100 : rawL;
  const c = rawC;
  const h = ((rawH % 360) + 360) % 360;
  return oklchToSrgbRgba({ l, c, h });
}

/** 선택된 한국 웹툰 배경 테마와 조명 무드에 맞는 결정적 로컬 배경 레이어를 생성한다. */
export function buildLocalKoreanThemeBackdropLayer(
  width: number,
  height: number,
  theme: AutoBgThemeId,
  mood: CutLightingMood,
): CutProductionLayer {
  const palette = buildOklchScenePalette(theme, MOOD_TO_TIME_OF_DAY[mood]);
  const skyTop = parseOklchStringToRgba(palette.skyTop);
  const skyBottom = parseOklchStringToRgba(palette.skyHorizon);
  const horizon = parseOklchStringToRgba(palette.groundFar);
  const ground = parseOklchStringToRgba(palette.groundNear);
  const buf = createCutRgbaBuffer(width, height);
  const horizonY = Math.round(height * 0.62);
  for (let y = 0; y < height; y += 1) {
    const isSky = y <= horizonY;
    const t = isSky ? y / Math.max(1, horizonY) : (y - horizonY) / Math.max(1, height - horizonY);
    const a = isSky ? skyTop : horizon;
    const b = isSky ? skyBottom : ground;
    const r = Math.round(a[0] + (b[0] - a[0]) * t);
    const g = Math.round(a[1] + (b[1] - a[1]) * t);
    const bl = Math.round(a[2] + (b[2] - a[2]) * t);
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      buf.data[i] = r;
      buf.data[i + 1] = g;
      buf.data[i + 2] = bl;
      buf.data[i + 3] = 255;
    }
  }
  return {
    id: `cut-bg-${theme}`,
    name: `배경 · ${theme}`,
    role: "background",
    folder: CUT_PSD_FOLDERS.backgroundCrowd,
    rgba: buf,
    blendMode: "normal",
    opacity: 1,
    clipBelow: false,
    visible: true,
    source: { isServerAi: false },
  };
}

export function triggerBinaryDownload(bytes: Uint8Array, mimeType: string, fileName: string): void {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
