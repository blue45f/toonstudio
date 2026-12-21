/**
 * 3단 깊이 평면(전경 디포커스 보케 · 중경 · 원경) 기후·감정 파티클
 * (빗줄기 Rain · 보케 눈송이 Snow · 로판 꽃잎 Petals · 마력 불티 Embers) 온디바이스 RGBA 베이커.
 *
 * - Halton(2, 3) 준-몬테카를로 저불일치 수열을 선할당 `Float32Array`에 배치해 뭉침 없는 다층 공기원근을 합성한다.
 * - 피사체 얼굴 초점 타원(Focal Face Protection Ellipse) 내부에서는 파티클 알파를 자동 감쇠해 표정 가독성을 보존한다.
 */
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export type AtmosphericParticlePresetId =
  | "rain-streaks"
  | "bokeh-snow"
  | "rofan-petals"
  | "ember-sparks";

export interface AtmosphericWeatherOptions {
  readonly preset?: AtmosphericParticlePresetId;
  readonly particleCount?: number;
  readonly focalCenterXRatio?: number;
  readonly focalCenterYRatio?: number;
  readonly windTiltDeg?: number;
}

export interface AtmosphericWeatherReport {
  readonly buffer: KernelRgbaBuffer;
  readonly preset: AtmosphericParticlePresetId;
  readonly particleCount: number;
  readonly compositedPixelCount: number;
  readonly faceProtectedRejects: number;
}

function haltonValue(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

export function inferCutAtmosphericPreset(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
): AtmosphericParticlePresetId {
  const text = `${cut.sceneEnvironment ?? ""} ${cut.actionSummary} ${cut.locationName}`;
  if (/눈|설원|겨울|빙하/u.test(text)) return "bokeh-snow";
  if (/비|폭우|빗물|우산/u.test(text) || cut.lightingMood === "rain") return "rain-streaks";
  if (
    /불꽃|화염|마력|던전|폭발|전장/u.test(text) ||
    doc.templateId === "regression-hunter" ||
    cut.lightingMood === "neon-night"
  ) {
    return "ember-sparks";
  }
  if (doc.templateId === "rofan" || doc.templateId === "campus-romance") {
    return "rofan-petals";
  }
  return cut.lightingMood === "sunset" ? "ember-sparks" : "rain-streaks";
}

function presetTintChannels(preset: AtmosphericParticlePresetId): readonly [number, number, number] {
  if (preset === "rain-streaks") return [214, 232, 255];
  if (preset === "bokeh-snow") return [246, 250, 255];
  if (preset === "rofan-petals") return [255, 206, 224];
  return [255, 174, 82];
}

export function renderAtmosphericWeatherParticlesRgba(
  source: KernelRgbaBuffer,
  options?: AtmosphericWeatherOptions,
): AtmosphericWeatherReport {
  const { width: w, height: h, pixels } = source;
  const preset = options?.preset ?? "rain-streaks";
  const count = Math.max(8, Math.min(220, Math.round(options?.particleCount ?? 56)));
  const focusX = (options?.focalCenterXRatio ?? 0.5) * w;
  const focusY = (options?.focalCenterYRatio ?? 0.42) * h;
  const focusRx = Math.max(6, w * 0.24);
  const focusRy = Math.max(6, h * 0.26);
  const tiltRad = ((options?.windTiltDeg ?? (preset === "rain-streaks" ? 16 : 24)) * Math.PI) / 180;

  // 선할당 Float32Array 파티클 테이블: [cx, cy, radiusOrHalfLen, thickness, alpha, layerDepth]
  const particleTable = new Float32Array(count * 6);
  const minDim = Math.max(16, Math.min(w, h));

  for (let i = 0; i < count; i += 1) {
    const u = haltonValue(i + 1, 2);
    const v = haltonValue(i + 1, 3);
    const layer = i % 3; // 0: 원경, 1: 중경, 2: 전경 보케
    const base = i * 6;
    particleTable[base] = u * w;
    particleTable[base + 1] = v * h;

    if (preset === "rain-streaks") {
      particleTable[base + 2] = minDim * (layer === 2 ? 0.16 : layer === 1 ? 0.1 : 0.06);
      particleTable[base + 3] = layer === 2 ? 1.45 : 0.95;
      particleTable[base + 4] = layer === 2 ? 0.52 : layer === 1 ? 0.38 : 0.24;
    } else {
      particleTable[base + 2] = Math.max(1.4, minDim * (layer === 2 ? 0.065 : layer === 1 ? 0.036 : 0.02));
      particleTable[base + 3] = preset === "rofan-petals" ? 0.58 : 1;
      particleTable[base + 4] = layer === 2 ? 0.58 : layer === 1 ? 0.46 : 0.32;
    }
    particleTable[base + 5] = layer;
  }

  const out = new Uint8Array(pixels);
  const [tr, tg, tb] = presetTintChannels(preset);
  const dirX = Math.sin(tiltRad);
  const dirY = Math.cos(tiltRad);
  let compositedPixelCount = 0;
  let faceProtectedRejects = 0;

  for (let i = 0; i < count; i += 1) {
    const base = i * 6;
    const cx = particleTable[base]!;
    const cy = particleTable[base + 1]!;
    const span = particleTable[base + 2]!;
    const aspectOrThick = particleTable[base + 3]!;
    const peakAlpha = particleTable[base + 4]!;

    // 얼굴 보호 타원 내부 감쇠 계수 [0.08 .. 1.0]
    const ndx = (cx - focusX) / focusRx;
    const ndy = (cy - focusY) / focusRy;
    const ellipseDistSq = ndx * ndx + ndy * ndy;
    if (ellipseDistSq < 0.72) {
      faceProtectedRejects += 1;
      continue;
    }
    const faceShield = ellipseDistSq < 1.35 ? 0.35 + 0.65 * ((ellipseDistSq - 0.72) / 0.63) : 1;

    const pad = Math.ceil(span + 2);
    const minX = Math.max(0, Math.floor(cx - pad));
    const maxX = Math.min(w - 1, Math.ceil(cx + pad));
    const minY = Math.max(0, Math.floor(cy - pad));
    const maxY = Math.min(h - 1, Math.ceil(cy + pad));

    for (let py = minY; py <= maxY; py += 1) {
      for (let px = minX; px <= maxX; px += 1) {
        const dx = px - cx;
        const dy = py - cy;
        let falloff = 0;

        if (preset === "rain-streaks") {
          const along = dx * dirX + dy * dirY;
          const perp = Math.abs(-dx * dirY + dy * dirX);
          if (Math.abs(along) <= span && perp <= aspectOrThick + 0.6) {
            const tipFade = 1 - Math.abs(along) / Math.max(1, span);
            const coreFade = Math.max(0, 1 - perp / (aspectOrThick + 0.6));
            falloff = tipFade * coreFade;
          }
        } else {
          const rotU = dx * dirY - dy * dirX;
          const rotV = (dx * dirX + dy * dirY) / Math.max(0.35, aspectOrThick);
          const rNorm = Math.hypot(rotU, rotV) / Math.max(1, span);
          if (rNorm <= 1) {
            falloff = (1 - rNorm * rNorm);
          }
        }

        if (falloff <= 0.02) continue;
        const alpha = Math.min(0.85, peakAlpha * falloff * faceShield);
        const p = (py * w + px) * 4;
        const r0 = out[p] ?? 0;
        const g0 = out[p + 1] ?? 0;
        const b0 = out[p + 2] ?? 0;

        // 스크린 가산 블렌딩(Screen Blend)으로 자연스러운 발광·투광 질감 형성
        const sr = 255 - ((255 - r0) * (255 - tr)) / 255;
        const sg = 255 - ((255 - g0) * (255 - tg)) / 255;
        const sb = 255 - ((255 - b0) * (255 - tb)) / 255;

        out[p] = Math.round(r0 * (1 - alpha) + sr * alpha);
        out[p + 1] = Math.round(g0 * (1 - alpha) + sg * alpha);
        out[p + 2] = Math.round(b0 * (1 - alpha) + sb * alpha);
        compositedPixelCount += 1;
      }
    }
  }

  return {
    buffer: { width: w, height: h, pixels: out },
    preset,
    particleCount: count,
    compositedPixelCount,
    faceProtectedRejects,
  };
}

export function bakeCutAtmosphericWeatherOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: AtmosphericWeatherOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const preset = options?.preset ?? inferCutAtmosphericPreset(doc, target);
  const focalCenterXRatio =
    options?.focalCenterXRatio ??
    (target.cameraSide === "left" ? 0.34 : target.cameraSide === "right" ? 0.66 : 0.5);

  const report = renderAtmosphericWeatherParticlesRgba(source, {
    ...options,
    preset,
    focalCenterXRatio,
  });

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    report.buffer.width,
    report.buffer.height,
    report.buffer.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: report.buffer.width,
    height: report.buffer.height,
    model: "local-atmospheric-weather-particles",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[3단 공기원근 기후 파티클 ${report.preset}] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "atmospheric-weather-particles",
      preset: report.preset,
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
