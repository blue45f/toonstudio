/**
 * 동양풍 로판 · 무협 · 각성 회상 컷용 물리 기반 한지 수묵 담채(Sumi-e Wet-Edge Ink Wash) 렌더러.
 *
 * - 모세관 커피링 습윤 경계 농축(Capillary Coffee-Ring Wet-Edge Darkening: ρ_edge ∝ |∇C|·(1 - C))
 * - 분리형 5탭 가우시안 안료 확산장 + 결정론적 닥나무 한지 섬유 이방성 입상화(Hanji Fiber Granulation)
 * - 선할당 Float32Array 버퍼 위에서 픽셀 루프 힙 할당 0B로 동작하며 칼날 같은 원화 먹선을 보존한다.
 */
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";

export interface SumieWetInkWashOptions {
  /** 담채 채색 잔류 비율 (0 = 순수 수묵화, 0.28 = 동양풍 수묵 담채화) */
  readonly colorTintRetention?: number;
  /** 습윤 번짐 경계 커피링 농축 강도 (기본 0.65) */
  readonly wetEdgeStrength?: number;
}

function hanjiFiberNoise(x: number, y: number): number {
  // 가로·대각 한지 닥나무 섬유 결을 모사하는 무할당 정수 해시 격자 노이즈 [-0.5..0.5]
  const fx = Math.floor(x * 0.45 + y * 0.12);
  const fy = Math.floor(y * 1.15);
  let h = (fx * 374761393 + fy * 668265263) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  h = h ^ (h >>> 16);
  return ((h & 0xffff) / 65535) - 0.5;
}

/**
 * 원본 RGBA 컷을 먹선 보존 + 가우시안 수묵 번짐 + 커피링 습윤 테두리 + 한지 섬유 질감의 수묵 담채화로 변환한다.
 */
export function renderSumieWetInkWashRgba(
  source: KernelRgbaBuffer,
  options?: SumieWetInkWashOptions,
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  const count = Math.max(1, w * h);
  const tintKeep = Math.max(0, Math.min(0.65, options?.colorTintRetention ?? 0.26));
  const wetStrength = Math.max(0, Math.min(1.4, options?.wetEdgeStrength ?? 0.65));

  const pigment = new Float32Array(count);
  const blurTmp = new Float32Array(count);
  const diffused = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const r = srgbByteToLinear(pixels[p] ?? 242);
    const g = srgbByteToLinear(pixels[p + 1] ?? 242);
    const b = srgbByteToLinear(pixels[p + 2] ?? 242);
    const lum = Math.sqrt(Math.max(0, 0.2126 * r + 0.7152 * g + 0.0722 * b));
    // 4단 수묵 농담 양자화 후 부드러운 S-커브로 먹 농도 C ∈ [0..1] 산출
    const rawInk = Math.max(0, Math.min(1, (0.95 - lum) / 0.88));
    pigment[i] = Math.round(rawInk * 6) / 6;
  }

  // 분리형 5탭 이항 가우시안([1, 4, 6, 4, 1] / 16) 물번짐 확산 패스 — 가로
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const xm2 = Math.max(0, x - 2);
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);
      const xp2 = Math.min(w - 1, x + 2);
      blurTmp[row + x] =
        (pigment[row + xm2]! +
          4 * pigment[row + xm1]! +
          6 * pigment[row + x]! +
          4 * pigment[row + xp1]! +
          pigment[row + xp2]!) *
        0.0625;
    }
  }

  // 세로 확산 패스
  for (let y = 0; y < h; y += 1) {
    const ym2 = Math.max(0, y - 2) * w;
    const ym1 = Math.max(0, y - 1) * w;
    const yc = y * w;
    const yp1 = Math.min(h - 1, y + 1) * w;
    const yp2 = Math.min(h - 1, y + 2) * w;
    for (let x = 0; x < w; x += 1) {
      diffused[yc + x] =
        (blurTmp[ym2 + x]! +
          4 * blurTmp[ym1 + x]! +
          6 * blurTmp[yc + x]! +
          4 * blurTmp[yp1 + x]! +
          blurTmp[yp2 + x]!) *
        0.0625;
    }
  }

  // 따뜻한 한지(닥종이) 미색 지면 및 송연묵(푸른 기가 감도는 깊은 먹) 기준색
  const paperR = 247;
  const paperG = 243;
  const paperB = 232;
  const sumiR = 22;
  const sumiG = 24;
  const sumiB = 30;

  const out = new Uint8Array(count * 4);

  for (let y = 0; y < h; y += 1) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x += 1) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const idx = y * w + x;

      const rawC = pigment[idx]!;
      const washC = diffused[idx]!;

      // 습윤 경계 기울기 |∇C_diffused| -> 물방울 가장자리에 먹 입자가 몰리는 커피링(Coffee-Ring) 테두리 효과
      const gx = diffused[y * w + xp]! - diffused[y * w + xm]!;
      const gy = diffused[yp * w + x]! - diffused[ym * w + x]!;
      const wetGrad = Math.hypot(gx, gy);
      const coffeeRing = wetGrad * (1 - washC * 0.55) * wetStrength * 1.45;

      // 한지 닥섬유 입상화(중간 담채 영역에서만 종이 결이 살아나고 여백·극암부는 깔끔함 유지)
      const fiber = hanjiFiberNoise(x, y) * 0.08 * (washC * (1 - washC) * 4);

      // 원본 진한 필압 먹선(rawC >= 0.82)은 번지지 않은 날카로운 붓선으로 유지
      const finalInk =
        rawC >= 0.82
          ? Math.min(1, rawC * 0.96 + 0.04)
          : Math.max(0, Math.min(0.95, washC * 0.88 + coffeeRing + fiber));

      const p = idx * 4;
      const washR = paperR * (1 - finalInk) + sumiR * finalInk;
      const washG = paperG * (1 - finalInk) + sumiG * finalInk;
      const washB = paperB * (1 - finalInk) + sumiB * finalInk;

      const srcR = pixels[p] ?? paperR;
      const srcG = pixels[p + 1] ?? paperG;
      const srcB = pixels[p + 2] ?? paperB;
      // 담채 색감은 중간 명도 채색 면에만 은은하게 투과
      const effTint = rawC >= 0.82 ? 0 : tintKeep * (1 - finalInk * 0.6);

      out[p] = Math.max(0, Math.min(255, Math.round(washR * (1 - effTint) + srcR * effTint)));
      out[p + 1] = Math.max(0, Math.min(255, Math.round(washG * (1 - effTint) + srcG * effTint)));
      out[p + 2] = Math.max(0, Math.min(255, Math.round(washB * (1 - effTint) + srcB * effTint)));
      out[p + 3] = 255;
    }
  }

  return { width: w, height: h, pixels: out };
}

export function bakeCutSumieWetInkWashOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: SumieWetInkWashOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const washed = renderSumieWetInkWashRgba(source, options);
  const dataUrl = encodeRgbaPixelsToPngDataUrl(washed.width, washed.height, washed.pixels);

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: washed.width,
    height: washed.height,
    model: "local-sumie-wet-ink-wash",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[한지 수묵 담채 & 커피링 습윤 번짐] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "sumie-wet-ink-wash",
      tint: options?.colorTintRetention ?? 0.26,
    }),
  });

  const prevStack = target.generatedImage
    ? target.sourceImages?.some((img) => img.dataUrl === target.generatedImage?.dataUrl)
      ? target.sourceImages
      : [...(target.sourceImages ?? []), target.generatedImage].slice(-199)
    : target.sourceImages;

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: rendered,
            renderReady: true,
            ...(prevStack ? { sourceImages: prevStack } : {}),
          }
        : c,
    ),
  };
}
