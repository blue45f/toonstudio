/**
 * Studio Shading Assist — 광원 방향 미리보기형 음영 초안 생성기.
 *
 * 보유 검증(2026-10-14, main 실측): 광원 방향 지정 UI(StudioLightShadowPanel —
 * 3D 씬 방위각/고도각), 음영 "색" 생성(StudioWebtoonCelShadePanel — 색상별
 * hue-shift 팔레트), 명암 보정(studio-shadow-highlight — 사진 톤 보정)은 있으나,
 * 2D 플랫 채색 이미지에 광원 방향을 지정하면 음영 초안(그림자 마스크 레이어)을
 * 만들어 주는 기능은 없었다. 이 모듈이 그 빈틈이다(CSP Shading Assist 대응).
 *
 * 방식(결정적·순수·외부 호출 없음):
 *  - 불투명 영역(alpha>0)의 바운딩 박스를 기준으로, 각 픽셀 위치를 광원 방향
 *    축에 투영해 0..1로 정규화한다. 광원에 가까운 쪽이 밝고 먼 쪽이 음영이다.
 *  - 음영 경계(coverage)와 부드러움(softness)으로 smoothstep 전이를 만들고,
 *    toneSteps>=2면 셀식 단차로 양자화한다.
 *  - 산출은 두 가지: (1) 음영 마스크 — 별도 레이어로 얹을 수 있는 단일 음영색
 *    이미지(알파=음영량×강도×원본 알파), (2) 미리보기 — 원본 위에 마스크를
 *    일반 합성한 결과. 호스트는 마스크를 새 레이어로 커밋하면 작가가 그 위에
 *    다듬는 "초안" 동선이 된다.
 *  - 입력은 절대 변형하지 않는다. 투명 픽셀은 마스크·미리보기 모두 원본 유지
 *    (마스크 알파 0).
 *  - (REA 9회차) shadingModel "depth": 형태 필드(shading/studio-shading-depth-geometry.ts, 기기 안 깊이 추정 +
 *    실루엣 팽창, Y 위 법선)를 받아 t = 0.5 + 0.5·(N·L)로 음영을 정한다. 경계 50이 명암 경계선(N·L = 0)이다.
 *  - (REA 9회차) lightLayer: 림·하이라이트를 미리보기 대신 빛 버퍼(light, 스크린 레이어용)에 쓴다. 알파는 원본
 *    알파로 미리 잘려 있다. 끄면 예전처럼 미리보기에 림을 섞는다(호환).
 *  - (REA 10회차) 선 벽(lineWalls): 실루엣 모델에서 참조 선화의 선을 투명처럼 다뤄 선으로 나뉜 부위마다 거리 필드를
 *    따로 만들고, 바깥 실루엣 들어올림과 세기 β로 섞는다. 림도 바깥 테두리 림과 부위 테두리 림을 β로 섞어 β가 0에서
 *    조금 움직여도 결과가 뛰지 않는다. 선 벽이 없거나 β = 0이면 예전과 바이트까지 같다. 입력 data는 바꾸지 않는다.
 *
 * 광원 방위각 규약(화면 공간): 0°=위쪽 광원, 시계 방향 증가(90°=오른쪽,
 * 180°=아래쪽, 270°=왼쪽). 3D용 studio-light-shadow-gizmo의 구면 규약과
 * 다르므로 이 모듈 안에서만 쓴다.
 */

import type { StudioImageDataLike } from "./studio-filters";

// ---------------------------------------------------------------------------
// 옵션 타입·기본값·범위
// ---------------------------------------------------------------------------

export type ShadingAssistBlendMode = "normal" | "multiply" | "linear-burn";
export type ShadingAssistModel = "linear" | "spherical-volume" | "depth";

export interface ShadingAssistOptions {
  /** 광원 방위각(도, 화면 공간: 0=위·90=오른쪽·180=아래·270=왼쪽). */
  readonly azimuthDeg: number;
  /** 음영 강도 0..100 — 마스크 알파 상한(%). */
  readonly strength: number;
  /** 음영 경계 0..100 — 불투명 영역 투영 구간의 몇 % 지점부터 음영인지. */
  readonly coverage: number;
  /** 경계 부드러움 0..100 — 전이 구간 너비. */
  readonly softness: number;
  /** 음영 단차: 0=부드러운 그라데이션, 2/3=셀식 단차. */
  readonly toneSteps: 0 | 2 | 3;
  /** 음영색 RGB(0..255 각 채널). 기본은 차가운 보라 — 웹툰 음영 관례. */
  readonly shadowColor: readonly [number, number, number];
  /** 미리보기 합성 블렌드 모드 (기본 "normal", 웹툰 채색 시 "multiply" | "linear-burn" 지원). */
  readonly blendMode?: ShadingAssistBlendMode;
  /** 음영 투영 모델: "linear"(평면 투영) | "spherical-volume"(실루엣 거리 기반 3D 구면 볼륨). */
  readonly shadingModel?: ShadingAssistModel;
  /** 광원 방향 실루엣 가장자리 림라이트 강도 0..100 (기본 0). */
  readonly rimLightStrength?: number;
  /** 림라이트 두께(px, 1..24, 기본 3). */
  readonly rimLightWidthPx?: number;
  /** 림라이트 RGB 색상 (기본 따뜻한 아이보리 하이라이트 [255, 248, 220]). 빛 레이어의 "빛 색"이다. */
  readonly rimLightColor?: readonly [number, number, number];
  /** true면 림·하이라이트를 미리보기 대신 빛 버퍼(light)에 쓴다. */
  readonly lightLayer?: boolean;
  /** 빛 세기 0..100 — depth 모델의 하이라이트 상한(기본 60). 림은 rimLightStrength를 따른다. */
  readonly lightStrength?: number;
  /** 광원 고도(도, depth 모델 전용 0..85, 기본 45). */
  readonly elevationDeg?: number;
}

/** 기본값: 왼쪽 위 광원(315°), 중간 강도·경계, 2단 셀 음영. */
export const DEFAULT_SHADING_ASSIST_OPTIONS: ShadingAssistOptions = {
  azimuthDeg: 315,
  strength: 55,
  coverage: 50,
  softness: 40,
  toneSteps: 2,
  shadowColor: [88, 80, 160],
};

export const SHADING_ASSIST_STRENGTH_RANGE = { min: 0, max: 100, step: 1 } as const;
export const SHADING_ASSIST_COVERAGE_RANGE = { min: 0, max: 100, step: 1 } as const;
export const SHADING_ASSIST_SOFTNESS_RANGE = { min: 0, max: 100, step: 1 } as const;

/** 한 번에 처리할 최대 픽셀 수 — 자동채색 힌트 예산(8MP)의 2배까지 허용. */
export const SHADING_ASSIST_MAX_PIXELS = 16 * 1024 * 1024;

// ---------------------------------------------------------------------------
// 결과 타입
// ---------------------------------------------------------------------------

/** 원본 해상도 적용 강도. 생략하면 기존 전체 영역 출력을 그대로 유지한다. */
export interface StudioShadingOutputMask {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export type ShadingAssistRefusalReason =
  | "invalid-source"
  | "source-too-large"
  | "no-opaque-pixels"
  | "geometry-required"
  | "invalid-region"
  | "empty-region";

export type ShadingAssistDraft =
  | {
      readonly status: "created";
      /** 별도 레이어로 얹는 음영 마스크(음영색 + 알파=음영량). */
      readonly mask: StudioImageDataLike;
      /** 원본 위에 마스크를 합성한 미리보기(원본 크기·불변 복사본 기반). */
      readonly preview: StudioImageDataLike;
      readonly opaquePixelCount: number;
      readonly shadedPixelCount: number;
      /** 림라이트가 적용된 실루엣 가장자리 픽셀 수(빛 레이어면 빛이 걸린 픽셀 수). */
      readonly rimLightPixelCount?: number;
      /** lightLayer일 때만: 빛 색 + 알파(빛 양 × 원본 알파). 스크린 레이어로 얹는다. */
      readonly light?: StudioImageDataLike;
      /** 불투명 픽셀 중 음영이 조금이라도 걸린 비율 0..1. */
      readonly coverageRatio: number;
      readonly options: ShadingAssistOptions;
    }
  | {
      readonly status: "refused";
      readonly reason: ShadingAssistRefusalReason;
      readonly detail: string;
    };

// ---------------------------------------------------------------------------
// 정규화
// ---------------------------------------------------------------------------

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function normalizeChannel(value: number, fallback: number): number {
  return Math.round(clampNumber(value, 0, 255, fallback));
}

export function normalizeShadingAssistOptions(
  partial?: Partial<ShadingAssistOptions> | null,
): ShadingAssistOptions {
  const base = DEFAULT_SHADING_ASSIST_OPTIONS;
  if (!partial) return base;
  const azimuthRaw = partial.azimuthDeg ?? base.azimuthDeg;
  const azimuth = Number.isFinite(azimuthRaw)
    ? ((azimuthRaw % 360) + 360) % 360
    : base.azimuthDeg;
  const toneStepsRaw = partial.toneSteps ?? base.toneSteps;
  const toneSteps: ShadingAssistOptions["toneSteps"] =
    toneStepsRaw === 2 || toneStepsRaw === 3 ? toneStepsRaw : 0;
  const color = partial.shadowColor ?? base.shadowColor;
  const normalized: ShadingAssistOptions = {
    azimuthDeg: azimuth,
    strength: clampNumber(partial.strength ?? base.strength, 0, 100, base.strength),
    coverage: clampNumber(partial.coverage ?? base.coverage, 0, 100, base.coverage),
    softness: clampNumber(partial.softness ?? base.softness, 0, 100, base.softness),
    toneSteps,
    shadowColor: [
      normalizeChannel(color[0], base.shadowColor[0]),
      normalizeChannel(color[1], base.shadowColor[1]),
      normalizeChannel(color[2], base.shadowColor[2]),
    ],
  };

  if (partial.blendMode === "normal" || partial.blendMode === "multiply" || partial.blendMode === "linear-burn") {
    (normalized as { blendMode?: ShadingAssistBlendMode }).blendMode = partial.blendMode;
  }
  if (partial.shadingModel === "linear" || partial.shadingModel === "spherical-volume" || partial.shadingModel === "depth") {
    (normalized as { shadingModel?: ShadingAssistModel }).shadingModel = partial.shadingModel;
  }
  if (partial.rimLightStrength !== undefined) {
    (normalized as { rimLightStrength?: number }).rimLightStrength = clampNumber(
      partial.rimLightStrength,
      0,
      100,
      0,
    );
  }
  if (partial.rimLightWidthPx !== undefined) {
    (normalized as { rimLightWidthPx?: number }).rimLightWidthPx = Math.round(
      clampNumber(partial.rimLightWidthPx, 1, 24, 3),
    );
  }
  if (partial.rimLightColor !== undefined) {
    (normalized as { rimLightColor?: readonly [number, number, number] }).rimLightColor = [
      normalizeChannel(partial.rimLightColor[0], 255),
      normalizeChannel(partial.rimLightColor[1], 248),
      normalizeChannel(partial.rimLightColor[2], 220),
    ];
  }
  const extra = normalized as { lightLayer?: boolean; lightStrength?: number; elevationDeg?: number };
  if (partial.lightLayer === true) extra.lightLayer = true;
  if (partial.lightStrength !== undefined) extra.lightStrength = clampNumber(partial.lightStrength, 0, 100, 60);
  if (partial.elevationDeg !== undefined) extra.elevationDeg = clampNumber(partial.elevationDeg, 0, 85, 45);
  return normalized;
}

/**
 * 참조 선화에서 읽은 선 벽(작업 해상도, 1 = 선). 엔진은 원본 크기로 옮겨 읽는다(줄이면 최대 풀링, 키우면 가장 가까운 표본).
 * strength β 0..1(기본 0.5)은 부위별 들어올림과 바깥 실루엣 들어올림의 섞기 비율이다.
 */
export interface StudioShadingLineWalls {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly strength?: number;
}

/** 선 벽 세기 β(0..1). 숫자가 아니면 0.5. */
export function studioShadingLineWallStrength(walls: StudioShadingLineWalls | null | undefined): number {
  if (!walls) return 0;
  const value = walls.strength;
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
}

/**
 * 선 벽 한 축의 표본 구간 [start, end)(원본 칸). 줄일 때는 출력 칸이 덮는 원본 칸 전체(최대 풀링: 하나라도 벽이면 벽)라
 * 1~2px 선이 끊기지 않고, 키우거나 같을 때는 가장 가까운 한 칸이다.
 */
function wallSampleSpan(index: number, from: number, to: number): readonly [number, number] {
  if (from > to) {
    const start = Math.floor((index * from) / to);
    return [start, Math.max(start + 1, Math.min(from, Math.ceil(((index + 1) * from) / to)))];
  }
  const nearest = Math.min(from - 1, Math.floor(((index + 0.5) * from) / to));
  return [nearest, nearest + 1];
}

/** 선 벽을 width×height 픽셀로 옮긴다(줄이면 최대 풀링, 키우면 가장 가까운 표본). 크기가 맞지 않는 벽은 null. */
export function sampleStudioShadingLineWalls(walls: StudioShadingLineWalls, width: number, height: number): Uint8Array | null {
  if (walls.width < 1 || walls.height < 1 || walls.data.length < walls.width * walls.height) return null;
  const out = new Uint8Array(width * height);
  const columns = Array.from({ length: width }, (_, x) => wallSampleSpan(x, walls.width, width));
  for (let y = 0; y < height; y += 1) {
    const [rowStart, rowEnd] = wallSampleSpan(y, walls.height, height);
    for (let x = 0; x < width; x += 1) {
      const [columnStart, columnEnd] = columns[x]!;
      let hit = 0;
      for (let row = rowStart; row < rowEnd && !hit; row += 1) {
        const offset = row * walls.width;
        for (let column = columnStart; column < columnEnd; column += 1) {
          if (walls.data[offset + column]) {
            hit = 1;
            break;
          }
        }
      }
      out[y * width + x] = hit;
    }
  }
  return out;
}

/** 방위각(화면 공간) → 광원이 위치한 방향의 단위 벡터 [dx, dy] (y는 아래가 +). */
export function shadingAssistLightVector(azimuthDeg: number): readonly [number, number] {
  const rad = ((azimuthDeg % 360) * Math.PI) / 180;
  // 0°=위쪽(0,-1), 90°=오른쪽(1,0) — 시계 방향.
  return [Math.sin(rad), -Math.cos(rad)];
}

/** 방위각·고도 → 광원 쪽 단위 벡터 [x, y, z] (Y 위, z는 화면 밖). 노멀 맵 필터와 같은 규약이다. */
export function shadingAssistLightVector3(azimuthDeg: number, elevationDeg: number): readonly [number, number, number] {
  const az = ((azimuthDeg % 360) * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
}

/** 형태 필드의 법선(작업 해상도, Y 위, 픽셀마다 x·y·z 3개). */
export interface StudioShadingNormalField {
  readonly width: number;
  readonly height: number;
  readonly normals: Float32Array;
}

/** 법선 필드를 (x, y)(필드 픽셀 중심 좌표)에서 쌍선형으로 읽고 정규화해 out에 쓴다. 범위 밖은 가장자리로 자른다. */
export function sampleShadingNormalField(field: StudioShadingNormalField, x: number, y: number, out: Float32Array): void {
  const { width, height, normals } = field;
  const cx = Math.min(width - 1, Math.max(0, x));
  const cy = Math.min(height - 1, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  const a = (y0 * width + x0) * 3;
  const b = (y0 * width + x1) * 3;
  const c = (y1 * width + x0) * 3;
  const d = (y1 * width + x1) * 3;
  let length = 0;
  for (let k = 0; k < 3; k += 1) {
    const value = normals[a + k] * w00 + normals[b + k] * w10 + normals[c + k] * w01 + normals[d + k] * w11;
    out[k] = value;
    length += value * value;
  }
  if (length < 1e-12) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 1;
    return;
  }
  const inverse = 1 / Math.sqrt(length);
  out[0] *= inverse;
  out[1] *= inverse;
  out[2] *= inverse;
}

/**
 * 불투명 실루엣 내부 픽셀마다 가장 가까운 투명 경계(또는 캔버스 외곽)까지의
 * 맨해튼/챔퍼 근사 거리 필드(px, 1 이상)를 2-패스 O(N)으로 계산한다.
 * blocked(픽셀마다 1 = 벽)를 주면 그 픽셀도 투명처럼 다룬다(REA 10회차 선 벽).
 */
export function computeOpaqueSilhouetteDistanceField(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  blocked?: Uint8Array | null,
): Float32Array {
  const dist = new Float32Array(width * height);
  const inf = width + height + 1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      if (data[idx * 4 + 3]! <= 0 || (blocked && blocked[idx])) {
        dist[idx] = 0;
        continue;
      }
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        dist[idx] = 1;
        continue;
      }
      const top = dist[(y - 1) * width + x]!;
      const left = dist[y * width + (x - 1)]!;
      const diag = dist[(y - 1) * width + (x - 1)]!;
      dist[idx] = Math.min(inf, Math.min(top + 1, left + 1, diag + 1.4142));
    }
  }

  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const idx = y * width + x;
      if (dist[idx]! === 0) continue;
      let d = dist[idx]!;
      if (y + 1 < height) d = Math.min(d, dist[(y + 1) * width + x]! + 1);
      if (x + 1 < width) d = Math.min(d, dist[y * width + (x + 1)]! + 1);
      if (x + 1 < width && y + 1 < height) {
        d = Math.min(d, dist[(y + 1) * width + (x + 1)]! + 1.4142);
      }
      dist[idx] = d;
    }
  }

  return dist;
}

function compositeShadowChannel(
  srcChannel: number,
  shadowChannel: number,
  alpha01: number,
  blendMode: ShadingAssistBlendMode,
): number {
  let target = shadowChannel;
  if (blendMode === "multiply") {
    target = (srcChannel * shadowChannel) / 255;
  } else if (blendMode === "linear-burn") {
    target = Math.max(0, srcChannel + shadowChannel - 255);
  }
  return Math.round(target * alpha01 + srcChannel * (1 - alpha01));
}

// ---------------------------------------------------------------------------
// 초안 생성
// ---------------------------------------------------------------------------

export function buildStudioShadingAssistDraft(
  source: StudioImageDataLike,
  options?: Partial<ShadingAssistOptions> | null,
  geometry?: StudioShadingNormalField | null,
  lineWalls?: StudioShadingLineWalls | null,
  outputMask?: StudioShadingOutputMask | null,
): ShadingAssistDraft {
  const opts = normalizeShadingAssistOptions(options);
  const { width, height, data } = source;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !data ||
    data.length < width * height * 4
  ) {
    return {
      status: "refused",
      reason: "invalid-source",
      detail: "이미지 크기나 픽셀 데이터가 올바르지 않아요.",
    };
  }
  if (width * height > SHADING_ASSIST_MAX_PIXELS) {
    return {
      status: "refused",
      reason: "source-too-large",
      detail: `이미지가 너무 커요(최대 ${SHADING_ASSIST_MAX_PIXELS.toLocaleString()}픽셀).`,
    };
  }
  if (outputMask && (outputMask.width !== width || outputMask.height !== height
    || !(outputMask.data instanceof Uint8Array) || outputMask.data.length !== width * height)) {
    return { status: "refused", reason: "invalid-region", detail: "적용 영역과 원본 크기가 맞지 않아요." };
  }
  const shadingModel: ShadingAssistModel = opts.shadingModel ?? "linear";
  if (shadingModel === "depth" && (!geometry || geometry.width < 1 || geometry.height < 1 || geometry.normals.length < geometry.width * geometry.height * 3)) {
    return {
      status: "refused",
      reason: "geometry-required",
      detail: "AI 입체 형태를 아직 읽지 않았어요. 형태 읽기를 먼저 눌러 주세요.",
    };
  }

  // 불투명 영역 바운딩 박스 — 투영 정규화 기준.
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let opaquePixelCount = 0;
  let includedPixelCount = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 0) {
        opaquePixelCount += 1;
        if (!outputMask || outputMask.data[y * width + x] > 0) includedPixelCount += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (opaquePixelCount === 0) {
    return {
      status: "refused",
      reason: "no-opaque-pixels",
      detail: "채색된(불투명한) 영역이 없어 음영 초안을 만들 수 없어요.",
    };
  }

  if (includedPixelCount === 0) {
    return { status: "refused", reason: "empty-region", detail: "선택 영역에 명암을 넣을 픽셀이 없어요." };
  }

  const [lx, ly] = shadingAssistLightVector(opts.azimuthDeg);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  // 바운딩 박스 네 모서리의 투영 최소/최대 — 정규화 구간.
  let pMin = Number.POSITIVE_INFINITY;
  let pMax = Number.NEGATIVE_INFINITY;
  for (const [px, py] of [
    [minX, minY],
    [maxX, minY],
    [minX, maxY],
    [maxX, maxY],
  ] as const) {
    const p = (px - cx) * lx + (py - cy) * ly;
    if (p < pMin) pMin = p;
    if (p > pMax) pMax = p;
  }
  const pSpan = pMax - pMin;

  const boundary = opts.coverage / 100; // 투영 t(이 값보다 작으면 음영)에서 경계
  const soft = 0.02 + (opts.softness / 100) * 0.96; // 전이 너비(t 단위)
  const strengthRatio = opts.strength / 100;
  const [sr, sg, sb] = opts.shadowColor;
  const blendMode: ShadingAssistBlendMode = opts.blendMode ?? "normal";
  const rimStrength01 = (opts.rimLightStrength ?? 0) / 100;
  const rimWidthPx = opts.rimLightWidthPx ?? 3;
  const [rr, rg, rb] = opts.rimLightColor ?? [255, 248, 220];
  const lightLayer = opts.lightLayer === true;
  // depth: 빛 세기는 하이라이트(key), 림 강도는 실루엣 쪽 림을 정한다. 림 두께가 두꺼울수록 θ가 낮아 림 띠가 넓다.
  const keyStrength01 = (opts.lightStrength ?? 60) / 100;
  const rimTheta = Math.min(0.44, Math.max(0.1, 0.45 - 0.015 * rimWidthPx));
  const [l3x, l3y, l3z] = shadingAssistLightVector3(opts.azimuthDeg, opts.elevationDeg ?? 45);
  const lxyLength = Math.hypot(l3x, l3y);
  const normal = new Float32Array(3);
  const fieldScaleX = geometry ? geometry.width / width : 1;
  const fieldScaleY = geometry ? geometry.height / height : 1;

  const needSilhouetteField = shadingModel === "spherical-volume" || (shadingModel !== "depth" && rimStrength01 > 0);
  const silhouetteDist = needSilhouetteField
    ? computeOpaqueSilhouetteDistanceField(data, width, height)
    : null;
  let maxSilhouetteDist = 1;
  if (silhouetteDist) {
    for (let i = 0; i < silhouetteDist.length; i += 1) {
      if (silhouetteDist[i] > maxSilhouetteDist) {
        maxSilhouetteDist = silhouetteDist[i];
      }
    }
  }
  // 선 벽(실루엣 모델만): 부위별 거리 필드. 림은 바깥 테두리 림과 부위 테두리 림을 β로 섞는다(β에 연속).
  const partBeta = shadingModel === "spherical-volume" ? studioShadingLineWallStrength(lineWalls) : 0;
  const blocked = partBeta > 0 && lineWalls ? sampleStudioShadingLineWalls(lineWalls, width, height) : null;
  const partDist = blocked ? computeOpaqueSilhouetteDistanceField(data, width, height, blocked) : null;
  let maxPartDist = 1;
  if (partDist) for (let i = 0; i < partDist.length; i += 1) if (partDist[i] > maxPartDist) maxPartDist = partDist[i];
  /** 거리 d인 픽셀의 림 알파(림 띠 밖이거나 광원 반대쪽이면 0). */
  const rimAlphaAt = (d: number, t: number): number => {
    if (!(d > 0 && d <= rimWidthPx && t >= 0.55)) return 0;
    return Math.min(1, (1 - (d - 1) / Math.max(1, rimWidthPx)) * rimStrength01 * ((t - 0.5) * 2));
  };

  const maskData = new Uint8ClampedArray(width * height * 4);
  const previewData = new Uint8ClampedArray(data); // 원본 복사 — 입력 불변 보장
  const lightData = lightLayer ? new Uint8ClampedArray(width * height * 4) : null;
  let shadedPixelCount = 0;
  let rimLightPixelCount = 0;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const pixelIndex = y * width + x;
      const idx = pixelIndex * 4;
      const alpha = data[idx + 3];
      const regionAlpha = outputMask ? outputMask.data[pixelIndex] / 255 : 1;
      if (alpha <= 0 || regionAlpha <= 0) continue;
      // t: 1=광원에 가장 가까움, 0=가장 멂. 단면(선) 영역은 0.5.
      let t = pSpan > 0 ? ((x - cx) * lx + (y - cy) * ly - pMin) / pSpan : 0.5;
      let lightAmount = 0;

      if (shadingModel === "depth" && geometry) {
        // 원본 픽셀 중심을 형태 필드 픽셀 좌표로 옮겨 법선을 읽는다(늘린 비율은 필드가 이미 되돌렸다).
        sampleShadingNormalField(geometry, (x + 0.5) * fieldScaleX - 0.5, (y + 0.5) * fieldScaleY - 0.5, normal);
        const nDotL = normal[0] * l3x + normal[1] * l3y + normal[2] * l3z;
        t = 0.5 + 0.5 * nDotL;
        if (lightLayer) {
          const edge = Math.min(1, Math.max(0, (t - 0.82) / 0.15));
          const key = edge * edge * (3 - 2 * edge); // smoothstep(0.82, 0.97, t)
          const nxyLength = Math.hypot(normal[0], normal[1]);
          const facing = nxyLength > 1e-6 && lxyLength > 1e-6
            ? Math.min(1, Math.max(0, (normal[0] * l3x + normal[1] * l3y) / (nxyLength * lxyLength)))
            : 0;
          const rim = Math.min(1, Math.max(0, (1 - normal[2] - rimTheta) / 0.45)) * facing;
          lightAmount = Math.min(1, Math.max(0.6 * key * keyStrength01, rim * rimStrength01));
        }
      } else if (shadingModel === "spherical-volume" && silhouetteDist) {
        const distNorm = Math.min(1, silhouetteDist[pixelIndex] / Math.max(1, maxSilhouetteDist));
        // 구면 볼륨 보정: 중심부는 볼록하게 빛을 더 받고 외곽 실루엣으로 갈수록 곡면 감쇠
        let sphericalLift = Math.sqrt(Math.max(0, 1 - (1 - distNorm) * (1 - distNorm))) * 0.22;
        if (partDist) {
          const partNorm = Math.min(1, partDist[pixelIndex] / maxPartDist);
          sphericalLift = (1 - partBeta) * sphericalLift + partBeta * Math.sqrt(Math.max(0, 1 - (1 - partNorm) * (1 - partNorm))) * 0.22;
        }
        t = Math.min(1, Math.max(0, t * 0.82 + sphericalLift));
      }

      let factor = (boundary - t) / soft + 0.5;
      factor = Math.min(1, Math.max(0, factor));
      if (opts.toneSteps >= 2) {
        const levels = opts.toneSteps - 1;
        factor = Math.round(factor * levels) / levels;
      }

      if (factor > 0) {
        shadedPixelCount += 1;
        const maskAlpha = Math.round(factor * strengthRatio * alpha * regionAlpha);
        maskData[idx] = sr;
        maskData[idx + 1] = sg;
        maskData[idx + 2] = sb;
        maskData[idx + 3] = maskAlpha;
        // 미리보기 합성 (normal / multiply / linear-burn 지원).
        const a = maskAlpha / 255;
        previewData[idx] = compositeShadowChannel(data[idx], sr, a, blendMode);
        previewData[idx + 1] = compositeShadowChannel(data[idx + 1], sg, a, blendMode);
        previewData[idx + 2] = compositeShadowChannel(data[idx + 2], sb, a, blendMode);
        previewData[idx + 3] = alpha;
      }

      // 광원을 향한 실루엣 외곽 림라이트(평면·실루엣 모델)
      if (shadingModel !== "depth" && rimStrength01 > 0 && silhouetteDist) {
        const outerRim = rimAlphaAt(silhouetteDist[pixelIndex], t);
        const rimAlpha = partDist ? (1 - partBeta) * outerRim + partBeta * rimAlphaAt(partDist[pixelIndex], t) : outerRim;
        if (rimAlpha > 0.01) {
          if (lightData) {
            lightAmount = rimAlpha;
          } else {
            rimLightPixelCount += 1;
            previewData[idx] = Math.round(previewData[idx] + (rr - previewData[idx]) * rimAlpha * regionAlpha);
            previewData[idx + 1] = Math.round(previewData[idx + 1] + (rg - previewData[idx + 1]) * rimAlpha * regionAlpha);
            previewData[idx + 2] = Math.round(previewData[idx + 2] + (rb - previewData[idx + 2]) * rimAlpha * regionAlpha);
          }
        }
      }

      // 빛 버퍼: 빛 색, 알파 = 빛 양 × 원본 알파(원본 모양으로 미리 자른다).
      if (lightData && lightAmount > 0.01) {
        rimLightPixelCount += 1;
        lightData[idx] = rr;
        lightData[idx + 1] = rg;
        lightData[idx + 2] = rb;
        lightData[idx + 3] = Math.round(lightAmount * alpha * regionAlpha);
      }
    }
  }

  return {
    status: "created",
    mask: { data: maskData, width, height },
    preview: { data: previewData, width, height },
    ...(lightData ? { light: { data: lightData, width, height } } : {}),
    opaquePixelCount: includedPixelCount,
    shadedPixelCount,
    ...(rimStrength01 > 0 || lightData ? { rimLightPixelCount } : {}),
    coverageRatio: shadedPixelCount / includedPixelCount,
    options: opts,
  };
}
