/**
 * Meijster-Roerdink-Hesselink 정확 O(W·H) 2패스 분리형 제곱 유클리드 거리 변환(Exact EDT) 기반
 * Lumo 반구형 2.5D 표면 법선(Tangent-Space Normal Map) 부풀리기 및 애니메이션 셀·림라이트 동적 리라이팅 엔진.
 *
 * - 2D 펜선 윤곽(`lum <= 72`)까지의 정확한 유클리드 거리를 하한 포물선 포락선(Lower Envelope Parabola)으로
 *   선형 시간에 계산하고(내부 루프 힙 할당 0건), 반구형 쿠션 높이장 Z(x, y)를 미분해 단위 표면 법선 N=(nx, ny, nz)을 생성한다.
 * - 컷의 `lightingMood` 및 `blocking3d` 주광원 방향에 맞춰 2단 셀 쉐이딩·프레넬 역광 림라이트·하이라이트를 재조명하거나,
 *   Clip Studio / Blender / Unity 2D 호환 OpenGL(+Y) 탄젠트 법선 맵 PNG를 내보낸다.
 */
import type {
  PlotrCutCard,
  PlotrDocumentState,
  PlotrLightingMoodId,
  StoryCutImage,
} from "./story-beat-types";
import {
  buildSyntheticCutRgbaBuffer,
  storyCutLocalEditSource,
  type RawRgbaBuffer,
} from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { solveThreeDStageLightingRig } from "./story-three-d-lighting-rig";

const EDT_INF = 1e9;

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * 이진 경계 마스크(`inkMask[i] === 1` 이면 거리 0)로부터 모든 픽셀의 최근접 먹선까지의
 * 정확 유클리드 거리(`px`, `Float32Array(w * h)`)를 Meijster 2패스 O(W·H) 알고리즘으로 계산한다.
 */
export function computeExactInkEuclideanDistance(
  inkMask: Uint8Array,
  width: number,
  height: number,
): Float32Array {
  const count = width * height;
  const g = new Float32Array(count);

  // Pass 1: 열(Vertical) 방향 1D 최근접 거리 g(x, y)
  for (let x = 0; x < width; x += 1) {
    let dist = (inkMask[x] ?? 0) > 0 ? 0 : EDT_INF;
    g[x] = dist;
    for (let y = 1; y < height; y += 1) {
      const idx = y * width + x;
      dist = (inkMask[idx] ?? 0) > 0 ? 0 : dist < EDT_INF ? dist + 1 : EDT_INF;
      g[idx] = dist;
    }
    for (let y = height - 2; y >= 0; y -= 1) {
      const idx = y * width + x;
      const below = (g[(y + 1) * width + x] ?? EDT_INF) + 1;
      if (below < (g[idx] ?? EDT_INF)) g[idx] = below;
    }
  }

  // Pass 2: 행(Horizontal) 방향 하한 포물선 포락선 큐(s, t) — 행마다 재사용하여 힙 할당 0건
  const out = new Float32Array(count);
  const s = new Int32Array(width);
  const t = new Int32Array(width);
  const rowG2 = new Float64Array(width);

  const fEval = (x: number, i: number): number => {
    const dx = x - i;
    return dx * dx + (rowG2[i] ?? EDT_INF);
  };
  const sep = (i: number, u: number): number => {
    const denom = 2 * (u - i);
    const num = u * u - i * i + (rowG2[u] ?? 0) - (rowG2[i] ?? 0);
    return Math.floor(num / denom);
  };

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const gv = g[rowOff + x] ?? EDT_INF;
      rowG2[x] = gv >= EDT_INF ? 1e12 : gv * gv;
    }

    let q = 0;
    s[0] = 0;
    t[0] = 0;

    for (let u = 1; u < width; u += 1) {
      while (q >= 0 && fEval(t[q] ?? 0, s[q] ?? 0) > fEval(t[q] ?? 0, u)) {
        q -= 1;
      }
      if (q < 0) {
        q = 0;
        s[0] = u;
        t[0] = 0;
      } else {
        const wCross = 1 + sep(s[q] ?? 0, u);
        if (wCross < width) {
          q += 1;
          s[q] = u;
          t[q] = wCross;
        }
      }
    }

    for (let u = width - 1; u >= 0; u -= 1) {
      out[rowOff + u] = Math.sqrt(Math.max(0, fEval(u, s[q] ?? 0)));
      if (u === (t[q] ?? -1)) q -= 1;
    }
  }

  return out;
}

export interface InflatedSurfaceNormalField {
  readonly width: number;
  readonly height: number;
  /** 인터리브드 단위 법선 `[nx, ny, nz, ...]` (`Float32Array(w * h * 3)`, OpenGL `+X` 우측, `+Y` 상방, `+Z` 정면). */
  readonly normals: Float32Array;
  readonly inkMask: Uint8Array;
}

/**
 * 2D 컷 RGBA 버퍼에서 먹선 윤곽을 분리하고 반구형 Lumo 높이장($Z = R\sqrt{1 - (1 - \min(1, d/R))^2}$)을 부풀려
 * 부드러운 단위 표면 법선장(`InflatedSurfaceNormalField`)을 생성한다.
 */
export function inflateSurfaceNormalsFromCutRgba(
  source: KernelRgbaBuffer,
  cushionRadiusPx?: number,
): InflatedSurfaceNormalField {
  const { width: w, height: h, pixels } = source;
  const count = w * h;
  const inkMask = new Uint8Array(count);
  let inkCount = 0;

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const lum =
      (pixels[p] ?? 0) * 0.2126 + (pixels[p + 1] ?? 0) * 0.7152 + (pixels[p + 2] ?? 0) * 0.0722;
    if (lum <= 72) {
      inkMask[i] = 1;
      inkCount += 1;
    }
  }

  // 먹선이 전혀 없는 순수 배경에서도 가장자리 비네트 쿠션이 형성되도록 테두리 1px 시드 부여
  if (inkCount === 0 && w >= 2 && h >= 2) {
    for (let x = 0; x < w; x += 1) {
      inkMask[x] = 1;
      inkMask[(h - 1) * w + x] = 1;
    }
    for (let y = 0; y < h; y += 1) {
      inkMask[y * w] = 1;
      inkMask[y * w + (w - 1)] = 1;
    }
  }

  const edt = computeExactInkEuclideanDistance(inkMask, w, h);
  const radius = Math.max(4, Math.min(64, cushionRadiusPx ?? Math.min(w, h) * 0.16));
  const heightField = new Float32Array(count);
  const smoothH = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const u = Math.min(1, (edt[i] ?? 0) / radius);
    const om = 1 - u;
    heightField[i] = radius * Math.sqrt(Math.max(0, 1 - om * om));
  }

  // 3×3 분리형 이항 스무딩([1, 2, 1] / 4)으로 능선(Medial Axis) 미분 불연속 완화
  const tmp = new Float32Array(count);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < w ? x + 1 : w - 1;
      tmp[row + x] =
        0.25 * (heightField[row + xm] ?? 0) +
        0.5 * (heightField[row + x] ?? 0) +
        0.25 * (heightField[row + xp] ?? 0);
    }
  }
  for (let y = 0; y < h; y += 1) {
    const ym = (y > 0 ? y - 1 : 0) * w;
    const yc = y * w;
    const yp = (y + 1 < h ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x += 1) {
      smoothH[yc + x] = 0.25 * (tmp[ym + x] ?? 0) + 0.5 * (tmp[yc + x] ?? 0) + 0.25 * (tmp[yp + x] ?? 0);
    }
  }

  const normals = new Float32Array(count * 3);
  for (let y = 0; y < h; y += 1) {
    const ym = (y > 0 ? y - 1 : 0) * w;
    const yc = y * w;
    const yp = (y + 1 < h ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x += 1) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < w ? x + 1 : w - 1;
      const dzdx = ((smoothH[yc + xp] ?? 0) - (smoothH[yc + xm] ?? 0)) * 0.5;
      // 이미지 y는 아래로 증가하므로 OpenGL +Y(위쪽) 기준 dz/dy_gl = -(H(y+1) - H(y-1))/2
      const dzdyGl = -((smoothH[yp + x] ?? 0) - (smoothH[ym + x] ?? 0)) * 0.5;
      const rawNx = -dzdx * 1.15;
      const rawNy = -dzdyGl * 1.15;
      const rawNz = 1.0;
      const invLen = 1 / (Math.hypot(rawNx, rawNy, rawNz) || 1);
      const b3 = (yc + x) * 3;
      normals[b3] = rawNx * invLen;
      normals[b3 + 1] = rawNy * invLen;
      normals[b3 + 2] = rawNz * invLen;
    }
  }

  return { width: w, height: h, normals, inkMask };
}

/** 탄젠트 공간 단위 법선장을 표준 OpenGL(+Y) RGB 노멀맵 PNG DataURL로 인코딩한다. */
export function encodeTangentNormalMapPngDataUrl(field: InflatedSurfaceNormalField): string {
  const count = field.width * field.height;
  const rgba = new Uint8Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const b3 = i * 3;
    const p = i * 4;
    rgba[p] = clampByte(((field.normals[b3] ?? 0) * 0.5 + 0.5) * 255);
    rgba[p + 1] = clampByte(((field.normals[b3 + 1] ?? 0) * 0.5 + 0.5) * 255);
    rgba[p + 2] = clampByte(((field.normals[b3 + 2] ?? 1) * 0.5 + 0.5) * 255);
    rgba[p + 3] = 255;
  }
  return encodeRgbaPixelsToPngDataUrl(field.width, field.height, rgba);
}

function resolveKeyLightDirectionAndTint(
  mood: PlotrLightingMoodId,
  azimuthOverrideDeg?: number,
  elevationOverrideDeg?: number,
): {
  readonly lx: number;
  readonly ly: number;
  readonly lz: number;
  readonly keyTint: readonly [number, number, number];
  readonly shadowTint: readonly [number, number, number];
  readonly rimTint: readonly [number, number, number];
} {
  const defaults: Record<
    PlotrLightingMoodId,
    {
      readonly az: number;
      readonly el: number;
      readonly key: readonly [number, number, number];
      readonly shd: readonly [number, number, number];
      readonly rim: readonly [number, number, number];
    }
  > = {
    sunny: { az: 36, el: 48, key: [1.06, 1.04, 0.99], shd: [0.76, 0.80, 0.92], rim: [255, 248, 224] },
    sunset: { az: -58, el: 20, key: [1.14, 0.96, 0.82], shd: [0.68, 0.64, 0.86], rim: [255, 178, 92] },
    rain: { az: 16, el: 58, key: [0.94, 1.0, 1.08], shd: [0.66, 0.74, 0.88], rim: [168, 216, 255] },
    "neon-night": { az: 132, el: 24, key: [0.96, 0.92, 1.12], shd: [0.56, 0.58, 0.78], rim: [96, 234, 255] },
  };
  const cfg = defaults[mood];
  const azRad = ((azimuthOverrideDeg ?? cfg.az) * Math.PI) / 180;
  const elRad = ((elevationOverrideDeg ?? cfg.el) * Math.PI) / 180;
  const lx = Math.sin(azRad) * Math.cos(elRad);
  const ly = Math.sin(elRad);
  const lz = Math.max(0.18, Math.cos(azRad) * Math.cos(elRad) * 0.7 + 0.35);
  const len = Math.hypot(lx, ly, lz) || 1;
  return {
    lx: lx / len,
    ly: ly / len,
    lz: lz / len,
    keyTint: cfg.key,
    shadowTint: cfg.shd,
    rimTint: cfg.rim,
  };
}

/**
 * 부풀려진 2.5D 표면 법선장 위에서 2단 애니메이션 셀 음영 · Blinn-Phong 하이라이트 · 프레넬 역광 림라이트를 합성한다.
 */
export function relightCutWithSurfaceNormalsRgba(
  source: KernelRgbaBuffer,
  options?: {
    readonly lightingMood?: PlotrLightingMoodId;
    readonly lightAzimuthDeg?: number;
    readonly lightElevationDeg?: number;
  },
): KernelRgbaBuffer {
  const field = inflateSurfaceNormalsFromCutRgba(source);
  const light = resolveKeyLightDirectionAndTint(
    options?.lightingMood ?? "sunset",
    options?.lightAzimuthDeg,
    options?.lightElevationDeg,
  );
  // Halfway vector H = normalize(L + V), V = (0, 0, 1)
  const hxRaw = light.lx;
  const hyRaw = light.ly;
  const hzRaw = light.lz + 1;
  const hInv = 1 / (Math.hypot(hxRaw, hyRaw, hzRaw) || 1);
  const hx = hxRaw * hInv;
  const hy = hyRaw * hInv;
  const hz = hzRaw * hInv;

  const { width: w, height: h, pixels } = source;
  const out = new Uint8Array(pixels);
  const count = w * h;

  for (let i = 0; i < count; i += 1) {
    if (field.inkMask[i] === 1) continue;
    const p = i * 4;
    const sr = pixels[p] ?? 0;
    const sg = pixels[p + 1] ?? 0;
    const sb = pixels[p + 2] ?? 0;

    const b3 = i * 3;
    const nx = field.normals[b3] ?? 0;
    const ny = field.normals[b3 + 1] ?? 0;
    const nz = field.normals[b3 + 2] ?? 1;

    const ndotl = nx * light.lx + ny * light.ly + nz * light.lz;
    // 부드러운 2단 셀 램프 (terminator [0.28 .. 0.44])
    const celLit = ndotl <= 0.28 ? 0 : ndotl >= 0.44 ? 1 : (ndotl - 0.28) / 0.16;
    const mulR = light.shadowTint[0] + (light.keyTint[0] - light.shadowTint[0]) * celLit;
    const mulG = light.shadowTint[1] + (light.keyTint[1] - light.shadowTint[1]) * celLit;
    const mulB = light.shadowTint[2] + (light.keyTint[2] - light.shadowTint[2]) * celLit;

    // Blinn-Phong 셀 하이라이트 & 프레넬 실루엣 역광 림라이트
    const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
    const spec = ndoth > 0.93 ? ((ndoth - 0.93) / 0.07) * 34 : 0;
    const fresnel = Math.pow(Math.max(0, 1 - nz), 2.4) * Math.max(0.2, 0.65 - ndotl * 0.45);
    const rimMix = Math.min(0.48, fresnel * 0.62);

    const baseR = sr * mulR + spec;
    const baseG = sg * mulG + spec;
    const baseB = sb * mulB + spec;

    out[p] = clampByte(baseR * (1 - rimMix) + light.rimTint[0] * rimMix);
    out[p + 1] = clampByte(baseG * (1 - rimMix) + light.rimTint[1] * rimMix);
    out[p + 2] = clampByte(baseB * (1 - rimMix) + light.rimTint[2] * rimMix);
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

/** 선택 컷의 탄젠트 공간 OpenGL(+Y) 법선 맵 PNG DataURL을 생성한다. */
export function exportCutTangentNormalMapPngDataUrl(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
  sourceBuffer?: RawRgbaBuffer,
): string {
  const existing = storyCutLocalEditSource(cut, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, cut, { lineartOnly: false });
  return encodeTangentNormalMapPngDataUrl(inflateSurfaceNormalsFromCutRgba(source));
}

/** 선택 컷에 Lumo 2.5D 표면 법선 셀·림라이트 동적 리라이팅을 베이킹한다. */
export function bakeCutLumoNormalCelRelightOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지 형식은 2.5D 법선 셀 리라이팅을 지원하지 않아요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });
  const mood = target.lightingMood ?? "sunset";
  const rig = target.blocking3d ? solveThreeDStageLightingRig(target.blocking3d, mood) : null;
  const relit = relightCutWithSurfaceNormalsRgba(source, {
    lightingMood: mood,
    lightAzimuthDeg: rig?.lightAzimuthDeg,
    lightElevationDeg: rig?.lightElevationDeg,
  });
  const dataUrl = encodeRgbaPixelsToPngDataUrl(relit.width, relit.height, relit.pixels);
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: relit.width,
    height: relit.height,
    model: "local-lumo-edt-normal-cel-relighter",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[2.5D 법선 셀 리라이팅 · ${mood}] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({ projectId: doc.projectId, cutId: target.id, op: "lumo-cel-relight", mood }),
  });
  const retained = retainHistory(target);
  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? { ...c, generatedImage: rendered, renderReady: true, ...(retained ? { sourceImages: retained } : {}) }
        : c,
    ),
  };
}
