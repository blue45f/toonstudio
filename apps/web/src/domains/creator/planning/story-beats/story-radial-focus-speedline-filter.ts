/**
 * 만화·웹툰 G펜 집중선(Radial Focus Lines) & 운동 속도선/낙하선(Parallel Kinetic Speed Lines) 절차적 래스터 베이커.
 *
 * - Sobel 에지 에너지 무게중심과 컷 카메라 사이드를 결합해 피사체 초점 중심(cx, cy) 및 얼굴 보호 타원(Safe Aperture)을 자동 산출한다.
 * - 황금비 준난수(Quasi-Random) 각도·길이 지터와 부픽셀 서명 각거리(Signed Angular Distance) 안티앨리어싱으로
 *   인물 중심부는 깨끗하게 보존하면서 가장자리에서 초점으로 날카롭게 테이퍼링되는 수제 펜터치 먹선을 무할당 루프로 합성한다.
 */
import type {
  PlotrCameraSide,
  PlotrDocumentState,
  PlotrEffectLineKind,
  StoryCutImage,
} from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export type ProceduralActionLineMode = "focus" | "speed" | "fall";

export interface ProceduralActionLineOptions {
  readonly mode?: ProceduralActionLineMode;
  readonly cameraSide?: PlotrCameraSide;
  readonly density?: number;
  readonly safeApertureRatio?: number;
}

export interface RenderedActionLinesReport {
  readonly buffer: KernelRgbaBuffer;
  readonly mode: ProceduralActionLineMode;
  readonly focalCenterX: number;
  readonly focalCenterY: number;
  readonly inkedPixelCount: number;
  readonly centerSafeZoneClean: boolean;
}

const ANGULAR_BINS = 360;
const GOLDEN_CONJUGATE = 0.6180339887498949;

function resolveActionLineMode(effectLine: PlotrEffectLineKind): ProceduralActionLineMode {
  if (effectLine === "speed") return "speed";
  if (effectLine === "fall") return "fall";
  return "focus";
}

/**
 * 선할당 `Float32Array` 위에서 피사체 에지 살리언시 중심을 찾고 피사체 보호 타원 바깥으로만
 * 테이퍼드 G펜 집중선 또는 운동 속도선을 안티앨리어싱 합성한다.
 */
export function renderProceduralMangaFocusSpeedLinesRgba(
  source: KernelRgbaBuffer,
  options?: ProceduralActionLineOptions,
): RenderedActionLinesReport {
  const { width: w, height: h, pixels } = source;
  const count = Math.max(1, w * h);
  const mode: ProceduralActionLineMode = options?.mode ?? "focus";
  const side: PlotrCameraSide = options?.cameraSide ?? "center";
  const density = Math.max(0.35, Math.min(1.6, options?.density ?? 1.0));
  const safeRatio = Math.max(0.22, Math.min(0.55, options?.safeApertureRatio ?? 0.34));

  const lum = new Float32Array(count);
  let lumSum = 0;
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const l = (0.299 * (pixels[p] ?? 240) + 0.587 * (pixels[p + 1] ?? 240) + 0.114 * (pixels[p + 2] ?? 240)) / 255;
    lum[i] = l;
    lumSum += l;
  }
  const meanLum = lumSum / count;

  // 1) Sobel 에지 에너지 가중 무게중심 + 카메라 사이드 사전 분포 결합으로 피사체 초점 산출
  const priorX = side === "left" ? w * 0.36 : side === "right" ? w * 0.64 : w * 0.5;
  const priorY = h * 0.42;
  let weightSum = 12;
  let wxSum = priorX * 12;
  let wySum = priorY * 12;

  for (let y = 1; y < h - 1; y += 2) {
    const yc = y * w;
    for (let x = 1; x < w - 1; x += 2) {
      const gx = Math.abs((lum[yc + x + 1] ?? 0) - (lum[yc + x - 1] ?? 0));
      const gy = Math.abs((lum[yc + w + x] ?? 0) - (lum[yc - w + x] ?? 0));
      const e = gx + gy;
      if (e > 0.08) {
        weightSum += e;
        wxSum += x * e;
        wySum += y * e;
      }
    }
  }
  const cx = Math.max(w * 0.2, Math.min(w * 0.8, wxSum / weightSum));
  const cy = Math.max(h * 0.2, Math.min(h * 0.75, wySum / weightSum));

  // 어두운 야간/암전 컷은 고대비 백색 플래시 먹선, 일반 밝은 원고는 짙은 수묵 G펜 잉크 자동 선택
  const useLightInk = meanLum < 0.24;
  const inkR = useLightInk ? 246 : 20;
  const inkG = useLightInk ? 248 : 22;
  const inkB = useLightInk ? 252 : 28;

  // 2) 선할당 360-빈 스포크/스트림라인 프로파일 테이블 생성 (루프 내 힙 할당 0B)
  const spokeActive = new Uint8Array(ANGULAR_BINS);
  const spokeInnerNorm = new Float32Array(ANGULAR_BINS);
  const spokeHalfWidth = new Float32Array(ANGULAR_BINS);

  const activeThreshold = Math.min(0.88, 0.48 * density);
  for (let b = 0; b < ANGULAR_BINS; b += 1) {
    const q1 = ((b + 1) * GOLDEN_CONJUGATE) % 1;
    const q2 = ((b + 17) * GOLDEN_CONJUGATE * 1.37) % 1;
    if (q1 < activeThreshold) {
      spokeActive[b] = 1;
      spokeInnerNorm[b] = safeRatio + q2 * 0.24;
      spokeHalfWidth[b] = 0.22 + ((b * 7) % 11) * 0.032;
    }
  }

  const out = new Uint8Array(pixels);
  const maxCornerDist = Math.max(
    16,
    Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)),
  );
  const safeRx = Math.max(10, w * safeRatio * 0.52);
  const safeRy = Math.max(10, h * safeRatio * 0.52);

  let inkedPixelCount = 0;
  let innerCoreTouched = 0;

  for (let y = 0; y < h; y += 1) {
    const dy = y - cy;
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const coreEllipse = (dx * dx) / (safeRx * safeRx) + (dy * dy) / (safeRy * safeRy);
      if (coreEllipse <= 0.82) continue;

      let alpha = 0;
      if (mode === "focus") {
        const r = Math.hypot(dx, dy);
        const rNorm = r / maxCornerDist;
        const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
        const bin = Math.floor(deg) % ANGULAR_BINS;
        if (spokeActive[bin] === 1) {
          const innerStart = spokeInnerNorm[bin]!;
          if (rNorm > innerStart) {
            const frac = Math.abs(deg - (bin + 0.5));
            const taper = Math.min(1, (rNorm - innerStart) / Math.max(0.08, 1 - innerStart));
            const halfW = spokeHalfWidth[bin]! * (0.25 + 0.95 * taper);
            if (frac < halfW) {
              const edgeAa = Math.min(1, (halfW - frac) * 3.2);
              alpha = Math.min(0.92, edgeAa * Math.pow(taper, 0.72));
            }
          }
        }
      } else {
        // speed(가로·사선 질주선) 또는 fall(수직 낙하선): 피사체 중심 타원 보호 + 양 끝 테이퍼드 스트림라인
        const across = mode === "fall" ? x : y - dx * 0.08;
        const alongNorm = mode === "fall" ? y / Math.max(1, h) : x / Math.max(1, w);
        const stripeIdx = ((Math.floor(across * 0.5) % ANGULAR_BINS) + ANGULAR_BINS) % ANGULAR_BINS;
        if (spokeActive[stripeIdx] === 1 && coreEllipse > 1.08) {
          const stripePhase = Math.abs((across * 0.5) - Math.floor(across * 0.5) - 0.5);
          const edgeRamp = Math.min(1, (coreEllipse - 1.08) * 0.85);
          const borderBoost = 0.35 + 0.65 * Math.abs(alongNorm - 0.5) * 2;
          const halfW = 0.24 * borderBoost;
          if (stripePhase < halfW) {
            alpha = Math.min(0.88, (1 - stripePhase / halfW) * edgeRamp * borderBoost);
          }
        }
      }

      if (alpha > 0.04) {
        if (coreEllipse <= 0.65) innerCoreTouched += 1;
        inkedPixelCount += 1;
        const p = (y * w + x) * 4;
        const inv = 1 - alpha;
        out[p] = Math.round((out[p] ?? 240) * inv + inkR * alpha);
        out[p + 1] = Math.round((out[p + 1] ?? 240) * inv + inkG * alpha);
        out[p + 2] = Math.round((out[p + 2] ?? 240) * inv + inkB * alpha);
      }
    }
  }

  return {
    buffer: { width: w, height: h, pixels: out },
    mode,
    focalCenterX: Number(cx.toFixed(1)),
    focalCenterY: Number(cy.toFixed(1)),
    inkedPixelCount,
    centerSafeZoneClean: innerCoreTouched === 0,
  };
}

/**
 * 선택한 컷의 효과선 종류(`focus`, `speed`, `fall`)와 카메라 사이드에 맞춰
 * 피사체 얼굴을 침범하지 않는 집중선·속도선을 온디바이스 PNG로 베이킹하고 히스토리 스택을 보존한다.
 */
export function bakeCutDynamicActionLinesOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: ProceduralActionLineOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const effectiveMode = options?.mode ?? resolveActionLineMode(target.effectLine);
  const renderedReport = renderProceduralMangaFocusSpeedLinesRgba(source, {
    ...options,
    mode: effectiveMode,
    cameraSide: options?.cameraSide ?? target.cameraSide,
  });

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    renderedReport.buffer.width,
    renderedReport.buffer.height,
    renderedReport.buffer.pixels,
  );
  const modeLabelKo =
    effectiveMode === "speed" ? "운동 속도선" : effectiveMode === "fall" ? "수직 낙하선" : "방사형 G펜 집중선";

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: renderedReport.buffer.width,
    height: renderedReport.buffer.height,
    model: "local-procedural-focus-speedlines",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[${modeLabelKo} · 초점(${renderedReport.focalCenterX},${renderedReport.focalCenterY})] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "procedural-focus-speedlines",
      mode: effectiveMode,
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
            effectLine: effectiveMode,
            generatedImage: rendered,
            renderReady: true,
            ...(prevStack ? { sourceImages: prevStack } : {}),
          }
        : c,
    ),
  };
}
