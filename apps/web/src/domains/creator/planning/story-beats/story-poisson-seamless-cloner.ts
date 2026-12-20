/**
 * 이산 푸아송 방정식(Discrete Poisson Equation · Gauss-Seidel SOR 과완화 솔버) 기반
 * 선택 영역 경계 이음새 무결점 광원·색감 블렌딩(Poisson Seamless Seam Harmonizer) 엔진.
 *
 * - 영역 내부에서는 원본 고주파 선화·질감 그래디언트(Laplacian div v)를 보존하면서,
 *   디리클레 경계 조건(Dirichlet Boundary)으로부터 저주파 조명·색조 편차 막(Membrane)을 확산시켜
 *   부분 재생성·합성 패치의 사각 경계선 티를 자연스럽게 소거한다.
 * - 내부 반복 루프 힙 할당 0건(선할당 Float32Array · Uint8Array 재사용).
 */
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import {
  buildSyntheticCutRgbaBuffer,
  storyCutLocalEditSource,
  type NormalizedRegionRect,
  type RawRgbaBuffer,
} from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface PoissonSeamHarmonizeOptions {
  readonly region?: NormalizedRegionRect;
  readonly iterations?: number;
  readonly sorOmega?: number;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * 지정된 사각 영역(`region`)의 외곽 경계(`∂Ω`)와 내부(`Ω`) 사이의 단차(Seam Jump)에 대해
 * 라플라스 조화 막(`∇² d = 0`, `d|_{∂Ω} = I_outer - I_inner_ring`)을 풀어 경계 단차를 매끄럽게 제거한다.
 *
 * - 참고: `u = I_patch + d` 이고 `∇² d = 0` 이므로 `∇² u = ∇² I_patch` (내부 먹선·디테일 그래디언트 100% 보존!).
 */
export function harmonizeRegionSeamPoissonRgba(
  source: KernelRgbaBuffer,
  options?: PoissonSeamHarmonizeOptions,
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  if (w < 8 || h < 8) return { width: w, height: h, pixels: new Uint8Array(pixels) };

  const reg = options?.region ?? { x: 0.2, y: 0.16, width: 0.6, height: 0.64 };
  const x0 = Math.max(1, Math.min(w - 3, Math.round(reg.x * w)));
  const y0 = Math.max(1, Math.min(h - 3, Math.round(reg.y * h)));
  const x1 = Math.max(x0 + 2, Math.min(w - 2, Math.round((reg.x + reg.width) * w)));
  const y1 = Math.max(y0 + 2, Math.min(h - 2, Math.round((reg.y + reg.height) * h)));

  const subW = x1 - x0 + 3; // 바깥 디리클레 경계 테두리 1px 포함 [x0-1 .. x1+1]
  const subH = y1 - y0 + 3; // [y0-1 .. y1+1]
  const subCount = subW * subH;

  // 3채널 조화 보정량 막 dR, dG, dB 및 디리클레 고정 마스크(1 = 경계 고정, 0 = 내부 자유 격자)
  const dR = new Float32Array(subCount);
  const dG = new Float32Array(subCount);
  const dB = new Float32Array(subCount);
  const fixed = new Uint8Array(subCount);

  for (let sy = 0; sy < subH; sy += 1) {
    const gy = y0 - 1 + sy;
    const isBorderY = sy === 0 || sy === subH - 1;
    for (let sx = 0; sx < subW; sx += 1) {
      const gx = x0 - 1 + sx;
      const isBorder = isBorderY || sx === 0 || sx === subW - 1;
      const sIdx = sy * subW + sx;
      if (!isBorder) continue;

      fixed[sIdx] = 1;
      // 경계 바로 안쪽 패치 픽셀과의 단차를 디리클레 경계값으로 설정
      const innerX = sx === 0 ? gx + 1 : sx === subW - 1 ? gx - 1 : gx;
      const innerY = sy === 0 ? gy + 1 : sy === subH - 1 ? gy - 1 : gy;
      const pOuter = (gy * w + gx) * 4;
      const pInner = (innerY * w + innerX) * 4;

      const outLum =
        (pixels[pOuter] ?? 0) * 0.2126 +
        (pixels[pOuter + 1] ?? 0) * 0.7152 +
        (pixels[pOuter + 2] ?? 0) * 0.0722;
      const inLum =
        (pixels[pInner] ?? 0) * 0.2126 +
        (pixels[pInner + 1] ?? 0) * 0.7152 +
        (pixels[pInner + 2] ?? 0) * 0.0722;

      // 경계를 가로지르는 먹선 자체를 배경색 점프로 오인하지 않도록 극단 먹선 단차는 감쇠
      const inkDamp = outLum < 52 || inLum < 52 ? 0.2 : 1.0;
      dR[sIdx] = ((pixels[pOuter] ?? 0) - (pixels[pInner] ?? 0)) * inkDamp;
      dG[sIdx] = ((pixels[pOuter + 1] ?? 0) - (pixels[pInner + 1] ?? 0)) * inkDamp;
      dB[sIdx] = ((pixels[pOuter + 2] ?? 0) - (pixels[pInner + 2] ?? 0)) * inkDamp;
    }
  }

  // Gauss-Seidel SOR(Successive Over-Relaxation) 조화 솔버
  const iters = Math.max(12, Math.min(80, Math.round(options?.iterations ?? 36)));
  const omega = Math.max(1.0, Math.min(1.85, options?.sorOmega ?? 1.62));
  const oneMinusOmega = 1 - omega;

  for (let it = 0; it < iters; it += 1) {
    for (let sy = 1; sy < subH - 1; sy += 1) {
      const row = sy * subW;
      for (let sx = 1; sx < subW - 1; sx += 1) {
        const idx = row + sx;
        if (fixed[idx] === 1) continue;
        const n = idx - subW;
        const s = idx + subW;
        const l = idx - 1;
        const r = idx + 1;
        dR[idx] = oneMinusOmega * (dR[idx] ?? 0) + omega * 0.25 * ((dR[n] ?? 0) + (dR[s] ?? 0) + (dR[l] ?? 0) + (dR[r] ?? 0));
        dG[idx] = oneMinusOmega * (dG[idx] ?? 0) + omega * 0.25 * ((dG[n] ?? 0) + (dG[s] ?? 0) + (dG[l] ?? 0) + (dG[r] ?? 0));
        dB[idx] = oneMinusOmega * (dB[idx] ?? 0) + omega * 0.25 * ((dB[n] ?? 0) + (dB[s] ?? 0) + (dB[l] ?? 0) + (dB[r] ?? 0));
      }
    }
  }

  const out = new Uint8Array(pixels);
  for (let sy = 1; sy < subH - 1; sy += 1) {
    const gy = y0 - 1 + sy;
    const row = sy * subW;
    for (let sx = 1; sx < subW - 1; sx += 1) {
      const gx = x0 - 1 + sx;
      const idx = row + sx;
      const p = (gy * w + gx) * 4;
      const lum =
        (out[p] ?? 0) * 0.2126 + (out[p + 1] ?? 0) * 0.7152 + (out[p + 2] ?? 0) * 0.0722;
      // 내부 진한 먹선(<= 48)은 잉크 농도 보존
      const weight = lum <= 48 ? 0.15 : 1.0;
      out[p] = clampByte((out[p] ?? 0) + (dR[idx] ?? 0) * weight);
      out[p + 1] = clampByte((out[p + 1] ?? 0) + (dG[idx] ?? 0) * weight);
      out[p + 2] = clampByte((out[p + 2] ?? 0) + (dB[idx] ?? 0) * weight);
    }
  }

  return { width: w, height: h, pixels: out };
}

function retainHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

/** 선택 컷의 부분 편집·합성 경계 단차를 푸아송 조화 막 확산으로 매끄럽게 정합한다. */
export function bakeCutPoissonSeamBlendOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  region?: NormalizedRegionRect,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지 형식은 푸아송 경계 정합을 지원하지 않아요. 원본은 그대로 유지했어요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });
  const harmonized = harmonizeRegionSeamPoissonRgba(source, { region });
  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    harmonized.width,
    harmonized.height,
    harmonized.pixels,
  );
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: harmonized.width,
    height: harmonized.height,
    model: "local-poisson-sor-seam-harmonizer",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[푸아송 경계 이음새 정합] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "poisson-seam-harmonizer",
      region,
    }),
  });
  const retained = retainHistory(target);
  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: rendered,
            renderReady: true,
            ...(retained ? { sourceImages: retained } : {}),
          }
        : c,
    ),
  };
}
