/**
 * 셀 애니메이션 · 웹툰 클라이맥스 역광 연출용 물리 기반 프레넬 림라이트(Directional Fresnel Rim-Light) &
 * 분리형 아나모픽 하이라이트 할레이션 글로우(Anamorphic Halation Bloom) 렌더러.
 *
 * - 컷의 조명 무드(`sunset`, `neon-night`, `rain`, `sunny`) 및 카메라 사이드에 맞춘 키라이트 방향 벡터 투영
 * - 핵심 원화 먹선(`L < 0.16`)은 침범하지 않고 실루엣 경계에만 날카로운 역광 림라이트와 필름 할레이션 광채를 합성한다.
 */
import type {
  PlotrCameraSide,
  PlotrDocumentState,
  PlotrLightingMoodId,
  StoryCutImage,
} from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { linearToSrgbByte, srgbByteToLinear } from "./story-spectral-and-spline-kernels";

export interface AnimeRimLightBloomOptions {
  readonly lightingMood?: PlotrLightingMoodId;
  readonly cameraSide?: PlotrCameraSide;
  readonly rimIntensity?: number;
  readonly bloomStrength?: number;
}

const MOOD_RIM_LINEAR_RGB: Readonly<
  Record<PlotrLightingMoodId, readonly [number, number, number]>
> = Object.freeze({
  sunny: [1.0, 0.92, 0.72] as const,
  sunset: [1.0, 0.56, 0.2] as const,
  rain: [0.52, 0.76, 1.0] as const,
  "neon-night": [0.28, 0.94, 1.0] as const,
});

/**
 * 원본 RGBA 버퍼에 방향성 실루엣 프레넬 림라이트와 아나모픽(가로 확장) 하이라이트 블룸을 선할당 `Float32Array` 위에서 무할당으로 합성한다.
 */
export function renderAnimeRimLightAndHalationRgba(
  source: KernelRgbaBuffer,
  options?: AnimeRimLightBloomOptions,
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  const count = Math.max(1, w * h);
  const mood = options?.lightingMood ?? "sunset";
  const side = options?.cameraSide ?? "left";
  const rimIntensity = Math.max(0.1, Math.min(2.0, options?.rimIntensity ?? 0.95));
  const bloomStrength = Math.max(0, Math.min(1.5, options?.bloomStrength ?? 0.58));

  const [rimR, rimG, rimB] = MOOD_RIM_LINEAR_RGB[mood];
  // 상단 좌측 또는 상단 우측 역광 입사 단위 벡터
  const lightDirX = side === "right" ? 0.78 : -0.78;
  const lightDirY = -0.6258;

  const linR = new Float32Array(count);
  const linG = new Float32Array(count);
  const linB = new Float32Array(count);
  const lum = new Float32Array(count);
  const rimField = new Float32Array(count);
  const bloomTmp = new Float32Array(count);
  const bloomOut = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const r = srgbByteToLinear(pixels[p] ?? 240);
    const g = srgbByteToLinear(pixels[p + 1] ?? 240);
    const b = srgbByteToLinear(pixels[p + 2] ?? 240);
    linR[i] = r;
    linG[i] = g;
    linB[i] = b;
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  // 1) 실루엣 경계 Sobel 법선 투영으로 프레넬 역광 림 마스크 추출 + 고휘도 발광점 포착
  for (let y = 0; y < h; y += 1) {
    const ym = Math.max(0, y - 1) * w;
    const yc = y * w;
    const yp = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x += 1) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const idx = yc + x;
      const centerL = lum[idx]!;

      const gx =
        (lum[ym + xp]! + 2 * lum[yc + xp]! + lum[yp + xp]!) -
        (lum[ym + xm]! + 2 * lum[yc + xm]! + lum[yp + xm]!);
      const gy =
        (lum[yp + xm]! + 2 * lum[yp + x]! + lum[yp + xp]!) -
        (lum[ym + xm]! + 2 * lum[ym + x]! + lum[ym + xp]!);

      // 어두운/중간톤 피사체 내부 경계(0.035 <= centerL <= 0.84)에서 밝은 광원 쪽을 향하는 휘도 기울기 성분을 역광 림으로 추출
      const directional = Math.max(0, gx * lightDirX + gy * lightDirY);
      const subjectMask = centerL >= 0.035 && centerL <= 0.84 ? 1 : 0;
      const fresnelRim = Math.min(1, directional * 1.45 * subjectMask * rimIntensity);
      const specularHighlight = centerL > 0.82 ? (centerL - 0.82) * 2.2 : 0;
      rimField[idx] = Math.min(1.2, fresnelRim + specularHighlight * 0.45);
    }
  }

  // 2) 아나모픽(가로 7탭 광폭 · 세로 5탭) 할레이션 블룸 확산 패스
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const x3 = Math.max(0, x - 3);
      const x2 = Math.max(0, x - 2);
      const x1 = Math.max(0, x - 1);
      const p1 = Math.min(w - 1, x + 1);
      const p2 = Math.min(w - 1, x + 2);
      const p3 = Math.min(w - 1, x + 3);
      bloomTmp[row + x] =
        (rimField[row + x3]! +
          3 * rimField[row + x2]! +
          6 * rimField[row + x1]! +
          8 * rimField[row + x]! +
          6 * rimField[row + p1]! +
          3 * rimField[row + p2]! +
          rimField[row + p3]!) /
        28;
  }
  }

  for (let y = 0; y < h; y += 1) {
    const ym2 = Math.max(0, y - 2) * w;
    const ym1 = Math.max(0, y - 1) * w;
    const yc = y * w;
    const yp1 = Math.min(h - 1, y + 1) * w;
    const yp2 = Math.min(h - 1, y + 2) * w;
    for (let x = 0; x < w; x += 1) {
      bloomOut[yc + x] =
        (bloomTmp[ym2 + x]! +
          4 * bloomTmp[ym1 + x]! +
          6 * bloomTmp[yc + x]! +
          4 * bloomTmp[yp1 + x]! +
          bloomTmp[yp2 + x]!) *
        0.0625;
    }
  }

  // 3) 핵심 먹선(lum < 0.03) 보호 조건 아래 Screen 블렌딩 합성
  const out = new Uint8Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const baseL = lum[i]!;
    const inkProtect = baseL < 0.03 ? 0.15 : 1.0;
    const crispRim = Math.min(1, rimField[i]! * 0.72) * inkProtect;
    const softGlow = Math.min(1, bloomOut[i]! * bloomStrength) * inkProtect;
    const energy = Math.min(0.96, crispRim + softGlow);

    const addR = energy * rimR;
    const addG = energy * rimG;
    const addB = energy * rimB;

    // 물리적으로 포화 클리핑이 부드러운 Screen(1 - (1 - Base)*(1 - Light)) 합성
    const finalR = 1 - (1 - linR[i]!) * (1 - Math.min(1, addR));
    const finalG = 1 - (1 - linG[i]!) * (1 - Math.min(1, addG));
    const finalB = 1 - (1 - linB[i]!) * (1 - Math.min(1, addB));

    const p = i * 4;
    out[p] = linearToSrgbByte(finalR);
    out[p + 1] = linearToSrgbByte(finalG);
    out[p + 2] = linearToSrgbByte(finalB);
    out[p + 3] = pixels[p + 3] ?? 255;
  }

  return { width: w, height: h, pixels: out };
}

export function bakeCutAnimeRimLightBloomOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: AnimeRimLightBloomOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const effectiveMood = options?.lightingMood ?? target.lightingMood ?? "sunset";
  const effectiveSide = options?.cameraSide ?? target.cameraSide;

  const renderedBuf = renderAnimeRimLightAndHalationRgba(source, {
    ...options,
    lightingMood: effectiveMood,
    cameraSide: effectiveSide,
  });
  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    renderedBuf.width,
    renderedBuf.height,
    renderedBuf.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: renderedBuf.width,
    height: renderedBuf.height,
    model: "local-cel-rimlight-bloom",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[셀 역광 프레넬 림라이트 & 할레이션 글로우 · ${effectiveMood}] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "cel-rimlight-bloom",
      mood: effectiveMood,
      side: effectiveSide,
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
