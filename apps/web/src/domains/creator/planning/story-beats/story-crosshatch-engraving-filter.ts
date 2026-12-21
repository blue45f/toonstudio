/**
 * 구조 텐서(Structure Tensor J = ∇I ⊗ ∇Iᵀ) 주곡률 접선·법선 고유벡터장 기반
 * 3단계 펜화 크로스해칭 동판 에칭(3-Tier Directional Cross-Hatching Engraving) 커널.
 *
 * - 고전 로판 문장·회상 컷·스릴러 판화 연출용 실픽셀 비사실(NPR) 동판화 렌더러
 * - 선할당 Float32Array 위에서 픽셀 루프 힙 할당 0B로 동작하며 원본 먹선 윤곽과 하이라이트를 보존한다.
 */
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";

export interface CrossHatchEngravingOptions {
  /** 해칭 선 간격 주기 (px, 기본 4.6) */
  readonly hatchPeriodPx?: number;
  /** 세피아·인디고 판화 종이 색조 ("warm-ivory" | "cool-etching") */
  readonly paperTone?: "warm-ivory" | "cool-etching";
}

/**
 * 입력 RGBA 버퍼의 국소 소벨 구조 텐서 주방향 각도 θ(x,y) = 0.5 * atan2(2 J_xy, J_xx - J_yy)를 추출하고,
 * 명도 구간별로 1단 평행 해칭(L < 0.76) · 2단 직교 크로스해칭(L < 0.50) · 3단 45° 세밀 직조 및 솔리드 먹(L < 0.24)을 합성한다.
 */
export function renderCrossHatchEngravingRgba(
  source: KernelRgbaBuffer,
  options?: CrossHatchEngravingOptions,
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  const count = Math.max(1, w * h);
  const lum = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const r = srgbByteToLinear(pixels[p] ?? 240);
    const g = srgbByteToLinear(pixels[p + 1] ?? 240);
    const b = srgbByteToLinear(pixels[p + 2] ?? 240);
    // 지각 명도 근사 (γ ≈ 1/2.2 보정)
    lum[i] = Math.sqrt(Math.max(0, 0.2126 * r + 0.7152 * g + 0.0722 * b));
  }

  // 소벨 기울기 및 구조 텐서 성분 선할당 버퍼
  const jxx = new Float32Array(count);
  const jxy = new Float32Array(count);
  const jyy = new Float32Array(count);
  const gradMag = new Float32Array(count);

  for (let y = 0; y < h; y += 1) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y + 1 < h ? y + 1 : h - 1;
    for (let x = 0; x < w; x += 1) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < w ? x + 1 : w - 1;

      const tl = lum[ym * w + xm]!;
      const tc = lum[ym * w + x]!;
      const tr = lum[ym * w + xp]!;
      const ml = lum[y * w + xm]!;
      const mr = lum[y * w + xp]!;
      const bl = lum[yp * w + xm]!;
      const bc = lum[yp * w + x]!;
      const br = lum[yp * w + xp]!;

      const gx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * 0.125;
      const gy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * 0.125;
      const idx = y * w + x;
      jxx[idx] = gx * gx;
      jxy[idx] = gx * gy;
      jyy[idx] = gy * gy;
      gradMag[idx] = Math.hypot(gx, gy);
    }
  }

  const period = Math.max(2.8, Math.min(9.0, options?.hatchPeriodPx ?? 4.6));
  const omega = (2 * Math.PI) / period;
  const isCool = options?.paperTone === "cool-etching";
  const paperR = isCool ? 245 : 250;
  const paperG = isCool ? 247 : 246;
  const paperB = isCool ? 250 : 236;
  const inkR = isCool ? 20 : 28;
  const inkG = isCool ? 26 : 24;
  const inkB = isCool ? 40 : 22;

  const out = new Uint8Array(count * 4);

  for (let y = 0; y < h; y += 1) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y + 1 < h ? y + 1 : h - 1;
    for (let x = 0; x < w; x += 1) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < w ? x + 1 : w - 1;

      // 3×3 박스 평활화된 구조 텐서로 방향장 안정화 (노이즈 위상 떨림 억제)
      let sxx = 0;
      let sxy = 0;
      let syy = 0;
      for (let ny = ym; ny <= yp; ny += 1) {
        for (let nx = xm; nx <= xp; nx += 1) {
          const k = ny * w + nx;
          sxx += jxx[k]!;
          sxy += jxy[k]!;
          syy += jyy[k]!;
        }
      }

      const idx = y * w + x;
      const lVal = lum[idx]!;
      const edge = gradMag[idx]!;

      // 평탄 영역에서는 고전 동판화 기본 사선(32°)으로 자연 귀결되도록 미소 바이어스 부여
      const aniso = Math.hypot(sxx - syy, 2 * sxy);
      const theta =
        aniso > 1e-4
          ? 0.5 * Math.atan2(2 * sxy, sxx - syy) + Math.PI * 0.5
          : (32 * Math.PI) / 180;

      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const u1 = x * cosT + y * sinT;
      const u2 = -x * sinT + y * cosT;
      const u3 = (u1 + u2) * Math.SQRT1_2;

      let inkCoverage = 0;

      // 원본 선화 윤곽(강한 에지 또는 극암부)은 날카로운 펜선 솔리드 잉크로 즉시 고정
      if (lVal < 0.16 || edge > 0.22) {
        inkCoverage = Math.min(1, 0.88 + edge * 0.8);
      } else {
        // Tier 1: 명도 < 0.76 부터 등고선 접선 방향 1차 평행 해칭 시작
        if (lVal < 0.76) {
          const duty1 = Math.min(0.72, (0.76 - lVal) / 0.62);
          const wave1 = 0.5 + 0.5 * Math.cos(omega * u1);
          if (wave1 < duty1) {
            inkCoverage = Math.max(inkCoverage, Math.min(1, (duty1 - wave1) * 4.5));
          }
        }
        // Tier 2: 명도 < 0.52 부터 직교 법선 방향 2차 크로스해칭 중첩
        if (lVal < 0.52) {
          const duty2 = Math.min(0.68, (0.52 - lVal) / 0.44);
          const wave2 = 0.5 + 0.5 * Math.cos(omega * u2);
          if (wave2 < duty2) {
            inkCoverage = Math.max(inkCoverage, Math.min(1, (duty2 - wave2) * 4.5));
          }
        }
        // Tier 3: 명도 < 0.30 부터 45° 대각 세밀 동판 직조 중첩
        if (lVal < 0.3) {
          const duty3 = Math.min(0.78, (0.3 - lVal) / 0.24);
          const wave3 = 0.5 + 0.5 * Math.cos(omega * 1.35 * u3);
          if (wave3 < duty3) {
            inkCoverage = Math.max(inkCoverage, Math.min(1, (duty3 - wave3) * 5.0));
          }
        }
      }

      const p = idx * 4;
      out[p] = Math.round(paperR * (1 - inkCoverage) + inkR * inkCoverage);
      out[p + 1] = Math.round(paperG * (1 - inkCoverage) + inkG * inkCoverage);
      out[p + 2] = Math.round(paperB * (1 - inkCoverage) + inkB * inkCoverage);
      out[p + 3] = 255;
    }
  }

  return { width: w, height: h, pixels: out };
}

export function bakeCutCrossHatchEngravingOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: CrossHatchEngravingOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const engraved = renderCrossHatchEngravingRgba(source, options);
  const dataUrl = encodeRgbaPixelsToPngDataUrl(engraved.width, engraved.height, engraved.pixels);

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: engraved.width,
    height: engraved.height,
    model: "local-structure-tensor-crosshatch",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[구조 텐서 3단 크로스해칭 동판화] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "crosshatch-engraving",
      period: options?.hatchPeriodPx ?? 4.6,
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
