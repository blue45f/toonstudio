/**
 * 시네마 아나모픽 보케 피사계 심도(Anamorphic Bokeh Depth-of-Field, CoC) 온디바이스 래스터 베이커.
 *
 * - 컷의 3D 블로킹 초점거리(`focalLengthMm`), 카메라 사이드(`cameraSide`), Sobel 에지 에너지 무게중심을 결합해
 *   선할당 `Float32Array` 위에서 피사체 초점 평면(`CoC = 0` 데드존)과 배경 심도 맵을 생성한다.
 * - 황금각 보겔 나선(Vogel Golden-Angle Spiral) 2:1 세로 스트레치 아나모픽 조리개 디스크 커널과
 *   고휘도 스페큘러 하이라이트 가중치를 결합해 주인공 윤곽은 100% 선명하게 보존하면서
 *   산만한 배경 고주파 노이즈만 크리미한 타원형 아나모픽 보케로 정돈한다.
 */
import type {
  PlotrCameraSide,
  PlotrDocumentState,
  StoryCutImage,
} from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface AnamorphicBokehDofOptions {
  readonly cameraSide?: PlotrCameraSide;
  readonly focalLengthMm?: number;
  readonly maxCocRadiusPx?: number;
  readonly anamorphicSqueeze?: number;
  readonly specularHighlightGain?: number;
}

export interface AnamorphicBokehDofReport {
  readonly buffer: KernelRgbaBuffer;
  readonly focalCenterX: number;
  readonly focalCenterY: number;
  readonly preservedSharpCorePixels: number;
  readonly blurredBackgroundPixels: number;
  readonly backgroundEdgeReductionPct: number;
}

const VOGEL_TAPS = 16;
const GOLDEN_ANGLE_RAD = 2.399963229728653;

// 모듈 로드 시 1회 선할당되는 2:1 아나모픽 타원 보겔 나선 샘플 오프셋 (루프 내 힙 할당 0B)
const VOGEL_DX = new Float32Array(VOGEL_TAPS);
const VOGEL_DY = new Float32Array(VOGEL_TAPS);
(() => {
  for (let i = 0; i < VOGEL_TAPS; i += 1) {
    const r = Math.sqrt((i + 0.5) / VOGEL_TAPS);
    const theta = i * GOLDEN_ANGLE_RAD;
    VOGEL_DX[i] = Math.cos(theta) * r;
    VOGEL_DY[i] = Math.sin(theta) * r;
  }
})();

function measureRegionGradientEnergy(
  pixels: Uint8Array,
  w: number,
  h: number,
  depthMap: Float32Array,
  minDepth: number,
): number {
  let energy = 0;
  let samples = 0;
  for (let y = 0; y < h - 1; y += 1) {
    const row = y * w;
    for (let x = 0; x < w - 1; x += 1) {
      const idx = row + x;
      if ((depthMap[idx] ?? 0) < minDepth) continue;
      const pC = idx * 4;
      const pR = (idx + 1) * 4;
      const pD = (idx + w) * 4;
      const gx = Math.abs((pixels[pR] ?? 0) - (pixels[pC] ?? 0));
      const gy = Math.abs((pixels[pD] ?? 0) - (pixels[pC] ?? 0));
      energy += gx + gy;
      samples += 1;
    }
  }
  return samples > 0 ? energy / samples : 0;
}

/**
 * 선할당 `Float32Array` 심도 맵과 16-탭 아나모픽 보겔 디스크 커널로 배경 보케 아웃포커싱을 합성한다.
 */
export function renderAnamorphicBokehDofRgba(
  source: KernelRgbaBuffer,
  options?: AnamorphicBokehDofOptions,
): AnamorphicBokehDofReport {
  const { width: w, height: h, pixels } = source;
  const count = Math.max(1, w * h);
  const side: PlotrCameraSide = options?.cameraSide ?? "center";
  const focalMm = Math.max(24, Math.min(135, options?.focalLengthMm ?? 58));
  const maxRadius = Math.max(
    2.2,
    Math.min(9.5, options?.maxCocRadiusPx ?? 2.0 + ((focalMm - 24) / 111) * 4.5),
  );
  const squeeze = Math.max(1.0, Math.min(2.2, options?.anamorphicSqueeze ?? 1.65));
  const specGain = Math.max(0, Math.min(8, options?.specularHighlightGain ?? 3.4));

  const lum = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    lum[i] =
      (0.299 * (pixels[p] ?? 0) + 0.587 * (pixels[p + 1] ?? 0) + 0.114 * (pixels[p + 2] ?? 0)) /
      255;
  }

  // 1) Sobel 에지 에너지 + 카메라 사이드 결합 피사체 초점 중심 추론
  const priorX = side === "left" ? w * 0.35 : side === "right" ? w * 0.65 : w * 0.5;
  const priorY = h * 0.44;
  let wSum = 14;
  let wxSum = priorX * 14;
  let wySum = priorY * 14;

  for (let y = 1; y < h - 1; y += 2) {
    const row = y * w;
    for (let x = 1; x < w - 1; x += 2) {
      const gx = Math.abs((lum[row + x + 1] ?? 0) - (lum[row + x - 1] ?? 0));
      const gy = Math.abs((lum[row + w + x] ?? 0) - (lum[row - w + x] ?? 0));
      const e = gx + gy;
      if (e > 0.08) {
        wSum += e;
        wxSum += x * e;
        wySum += y * e;
      }
    }
  }
  const cx = Math.max(w * 0.18, Math.min(w * 0.82, wxSum / wSum));
  const cy = Math.max(h * 0.2, Math.min(h * 0.78, wySum / wSum));

  // 2) 착란원(Circle of Confusion) 정규화 심도 맵 [0..1] (중심 피사체 타원 내부는 0.0 데드존)
  const depthMap = new Float32Array(count);
  const coreRx = Math.max(8, w * 0.22);
  const coreRy = Math.max(8, h * 0.27);
  let preservedSharpCorePixels = 0;
  let blurredBackgroundPixels = 0;

  for (let y = 0; y < h; y += 1) {
    const ny = (y - cy) / coreRy;
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const nx = (x - cx) / coreRx;
      const radial = Math.hypot(nx, ny);
      if (radial <= 1.0) {
        depthMap[row + x] = 0;
        preservedSharpCorePixels += 1;
      } else {
        const cocNorm = Math.min(1, (radial - 1.0) / 1.35);
        depthMap[row + x] = cocNorm;
        if (cocNorm > 0.08) blurredBackgroundPixels += 1;
      }
    }
  }

  const beforeBgEnergy = measureRegionGradientEnergy(pixels, w, h, depthMap, 0.35);

  // 3) 아나모픽 타원 보겔 나선 하이라이트 가중 컨볼루션 (CoC <= 0.04 픽셀은 원본 바이트 직복사)
  const out = new Uint8Array(pixels);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const idx = row + x;
      const coc = depthMap[idx]!;
      if (coc <= 0.04) continue;

      const rx = coc * (maxRadius / squeeze);
      const ry = coc * maxRadius;

      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;
      let weightTotal = 0;

      for (let t = 0; t < VOGEL_TAPS; t += 1) {
        const sx = Math.max(0, Math.min(w - 1, Math.round(x + VOGEL_DX[t]! * rx)));
        const sy = Math.max(0, Math.min(h - 1, Math.round(y + VOGEL_DY[t]! * ry)));
        const sIdx = sy * w + sx;
        const sp = sIdx * 4;
        const sLum = lum[sIdx]!;
        const hi = sLum > 0.72 ? sLum - 0.72 : 0;
        const wTap = 1 + specGain * hi * hi * 12;

        accR += (pixels[sp] ?? 0) * wTap;
        accG += (pixels[sp + 1] ?? 0) * wTap;
        accB += (pixels[sp + 2] ?? 0) * wTap;
        accA += (pixels[sp + 3] ?? 255) * wTap;
        weightTotal += wTap;
      }

      if (weightTotal > 0) {
        const dp = idx * 4;
        const invW = 1 / weightTotal;
        out[dp] = Math.min(255, Math.round(accR * invW));
        out[dp + 1] = Math.min(255, Math.round(accG * invW));
        out[dp + 2] = Math.min(255, Math.round(accB * invW));
        out[dp + 3] = Math.min(255, Math.round(accA * invW));
      }
    }
  }

  const afterBgEnergy = measureRegionGradientEnergy(out, w, h, depthMap, 0.35);
  const reductionPct =
    beforeBgEnergy > 0.1
      ? Math.max(0, Number((((beforeBgEnergy - afterBgEnergy) / beforeBgEnergy) * 100).toFixed(1)))
      : 0;

  return {
    buffer: { width: w, height: h, pixels: out },
    focalCenterX: Number(cx.toFixed(1)),
    focalCenterY: Number(cy.toFixed(1)),
    preservedSharpCorePixels,
    blurredBackgroundPixels,
    backgroundEdgeReductionPct: reductionPct,
  };
}

/**
 * 선택한 컷의 카메라 초점거리·사이드에 맞춰 주인공 피사체는 선명하게 남기고
 * 배경만 아나모픽 타원 보케로 정돈해 온디바이스 PNG로 베이킹하고 히스토리 스택을 보존한다.
 */
export function bakeCutAnamorphicBokehDofOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: AnamorphicBokehDofOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const focalLengthMm = options?.focalLengthMm ?? target.blocking3d?.focalLengthMm ?? 58;

  const renderedReport = renderAnamorphicBokehDofRgba(source, {
    ...options,
    cameraSide: options?.cameraSide ?? target.cameraSide,
    focalLengthMm,
  });

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    renderedReport.buffer.width,
    renderedReport.buffer.height,
    renderedReport.buffer.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: renderedReport.buffer.width,
    height: renderedReport.buffer.height,
    model: "local-anamorphic-bokeh-dof",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[아나모픽 보케 심도 ${focalLengthMm}mm · 초점(${renderedReport.focalCenterX},${renderedReport.focalCenterY})] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "anamorphic-bokeh-dof",
      focalLengthMm,
      side: target.cameraSide,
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
