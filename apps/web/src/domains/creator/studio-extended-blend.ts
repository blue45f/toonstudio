/**
 * Studio Extended Blend — 확장 블렌드 순수 베이크 엔진.
 *
 * Konva/Canvas 의 globalCompositeOperation 16종에는 없는 블렌드 모드
 * (선형 닷지/선형 번/비비드·선형·핀 라이트/하드 믹스/어두운·밝은 색상/빼기/나누기/반전)를
 * "아래 레이어와 병합" 베이크로 제공한다. 마커와 반전을 뺀 나머지는 레이어의 합성 모드로도 쓸 수 있고
 * 화면은 `canvas/studio-blend-planes.ts` 가 같은 식으로 그린다. 병합한 그림이 화면과 같아야
 * 하므로 식이나 끝값을 바꿀 때는 두 곳을 함께 바꾼다.
 *
 * 수식 규약:
 *   - 채널 블렌드 B(Cb, Cs) 는 포토샵/PDF 사양의 단위(0..1) 도메인 공식 그대로.
 *   - 알파 합성은 CSS Compositing & Blending Level 1 의
 *     "separable blend mode + source-over" 표준:
 *       co = αs·(1−αb)·Cs + αs·αb·B(Cb,Cs) + (1−αs)·αb·Cb
 *       αo = αs + αb·(1−αs),  출력색 = co/αo (unpremultiply)
 *     opacity 인자는 αs 에 곱해지는 상수(포토샵 레이어 불투명도와 동일 의미).
 *   - 어두운/밝은 색상은 비분리(non-separable) — 픽셀 전체를 광도
 *     Lum(C)=0.3R+0.59G+0.11B 비교로 통째로 고른다(사양의 Lum 정의). CSP 처럼 광도를 8비트로
 *     반올림해 견주고, 같으면 위 레이어의 색을 쓴다.
 *   - 반올림은 Math.round(사람이 계산한 기대값과 일치하도록 — Uint8ClampedArray 의
 *     round-half-to-even 대신 통상 반올림을 명시적으로 쓴다).
 *
 * 알파 경계:
 *   - top 픽셀이 (opacity 반영 후) 완전 투명 → base 픽셀 그대로.
 *   - base 픽셀이 완전 투명 → top 픽셀 그대로(알파에는 opacity 만 반영).
 *
 * 순수·결정적 — DOM/캔버스/난수/시간 의존 없음. 입력 버퍼는 절대 변형하지 않는다.
 * 래스터라이즈(요소 → 픽셀)와 커밋은 StudioPage 가 기존 레이어 병합 파이프라인
 * (studio-layer-merge-bake.ts)과 동일한 방식으로 담당한다.
 */

import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "./studio-blend-preview";

import type { StudioImageDataLike } from "./filter/filters";

// ---------------------------------------------------------------------------
// 카탈로그
// ---------------------------------------------------------------------------

export type StudioExtendedBlendModeId =
  | "linear-dodge"
  | "linear-burn"
  | "vivid-light"
  | "linear-light"
  | "pin-light"
  | "hard-mix"
  | "darker-color"
  | "lighter-color"
  | "subtract"
  | "divide"
  | "invert"
  | "marker";

/**
 * 병합하지 않고 레이어에 걸어 둘 수 있는 모드. 마커는 두 레이어의 알파를 함께 봐야 해서 병합할 때만 쓰고,
 * 반전은 캔버스가 아직 그리지 못한다.
 */
export type StudioExtendedLayerBlendModeId = Exclude<StudioExtendedBlendModeId, "marker" | "invert">;

type ExtendedBlendMode = { id: StudioExtendedBlendModeId; label: string; tip: string };

const CATALOGUE: readonly ExtendedBlendMode[] = [
  {
    id: "linear-dodge",
    label: "선형 닷지(더하기)",
    tip: "위아래 색을 더해 네온처럼 강하게 밝히고 발광 효과를 내요.",
  },
  {
    id: "linear-burn",
    label: "선형 번",
    tip: "곱하기보다 진하고 어둡게 눌러 깊은 그림자를 만들어요.",
  },
  {
    id: "vivid-light",
    label: "비비드 라이트",
    tip: "어두운 곳은 더 진하게, 밝은 곳은 더 환하게 대비를 강하게 끌어올려요.",
  },
  {
    id: "linear-light",
    label: "선형 라이트",
    tip: "중간 톤을 기준으로 명암 차이를 강하고 선명하게 밀어내요.",
  },
  {
    id: "pin-light",
    label: "핀 라이트",
    tip: "중간 밝기는 그대로 두고, 아주 어둡거나 밝은 색만 콕 집어 덮어요. 노이즈·질감 합성에 좋아요.",
  },
  {
    id: "hard-mix",
    label: "하드 믹스",
    tip: "중간 톤 없이 원색과 흑백 위주로 강렬한 포스터처럼 단순화해요.",
  },
  {
    id: "darker-color",
    label: "어두운 색상",
    tip: "두 레이어 중 더 어두운 색만 그대로 골라 남기고 색은 섞지 않아요.",
  },
  {
    id: "lighter-color",
    label: "밝은 색상",
    tip: "두 레이어 중 더 밝은 색만 그대로 골라 남기고 색은 섞지 않아요.",
  },
  {
    id: "subtract",
    label: "빼기",
    tip: "아래 그림에서 위 색만큼 빛을 걷어내 어둡고 대비감 있게 만들어요.",
  },
  {
    id: "divide",
    label: "나누기",
    tip: "위 색과 비슷한 색조·조명 끼를 중화해 바탕을 환하게 빼내요.",
  },
  {
    id: "invert",
    label: "반전",
    tip: "아래에 보이는 색을 뒤집어요. 밝은 곳과 어두운 곳을 함께 지나는 효과선에 좋아요. 이 레이어의 색은 쓰지 않아요.",
  },
  {
    id: "marker",
    label: "마커",
    tip: "색은 보통처럼 섞이지만 불투명도는 더 진한 쪽을 넘지 않아요.",
  },
];

/** 모드 선택 칩 목록 — 패널에서 id/라벨/설명으로 사용(HEAL_CLONE_MODES 와 동일 관례). 레이어 목록에 보이는 모드와 마커만 담는다. */
export const EXTENDED_BLEND_MODES: ExtendedBlendMode[] = CATALOGUE.filter(({ id }) =>
  id === "marker" || STUDIO_LAYER_BLEND_MODE_OPTIONS.some((option) => option.id === id));

export const EXTENDED_BLEND_MODE_DEFAULT: StudioExtendedBlendModeId = "linear-dodge";

/** 패널 불투명도 슬라이더 범위 — HEAL_CLONE_OPACITY_RANGE 와 동일 관례. */
export const EXTENDED_BLEND_OPACITY_RANGE = { min: 0.05, max: 1, step: 0.05 } as const;
export const EXTENDED_BLEND_OPACITY_DEFAULT = 1;

export function isStudioExtendedBlendModeId(
  value: string
): value is StudioExtendedBlendModeId {
  return CATALOGUE.some((mode) => mode.id === value);
}

export function isStudioExtendedLayerBlendModeId(value: string): value is StudioExtendedLayerBlendModeId {
  return value !== "marker" && value !== "invert" && isStudioExtendedBlendModeId(value);
}

/** 히스토리 라벨·상태 문구용 한글 라벨 조회(모르는 id 는 그대로 반환). */
export function extendedBlendModeLabel(id: string): string {
  return CATALOGUE.find((mode) => mode.id === id)?.label ?? id;
}

// ---------------------------------------------------------------------------
// 내부 수치 헬퍼
// ---------------------------------------------------------------------------

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * 분리(separable) 채널 블렌드 B(cb, cs) — 단위(0..1) 도메인, 포토샵 공식.
 * darker-color / lighter-color 는 비분리라 여기 없음(blendExtended 본문에서 픽셀 단위 처리).
 */
function blendChannelUnit(
  mode: Exclude<StudioExtendedBlendModeId, "darker-color" | "lighter-color">,
  cb: number,
  cs: number
): number {
  switch (mode) {
    case "linear-dodge":
      return Math.min(1, cb + cs);
    case "linear-burn":
      return Math.max(0, cb + cs - 1);
    case "vivid-light":
      // cs=0 → 0, cs=1 → 1 (번/닷지의 0-나눗셈 특이점을 포토샵 관례로 고정).
      if (cs <= 0) return 0;
      if (cs >= 1) return 1;
      return cs <= 0.5
        ? Math.max(0, 1 - (1 - cb) / (2 * cs))
        : Math.min(1, cb / (2 * (1 - cs)));
    case "linear-light":
      return clampUnit(cb + 2 * cs - 1);
    case "pin-light":
      return cs <= 0.5 ? Math.min(cb, 2 * cs) : Math.max(cb, 2 * cs - 1);
    case "hard-mix":
      return cb + cs >= 1 ? 1 : 0;
    case "subtract":
      return Math.max(0, cb - cs);
    case "divide":
      // 검은 바탕은 무엇으로 나눠도 검은색이고, 그 밖의 바탕을 0으로 나누면 흰색이다(CSP 와 Canvas 색상 닷지의 끝값).
      if (cb <= 0) return 0;
      if (cs <= 0) return 1;
      return Math.min(1, cb / cs);
    case "invert":
      return 1 - cb;
    case "marker":
      return cs;
  }
}

/** 비분리 모드용 광도(0~255 정수) — CSS Compositing Level 1 의 Lum(C) = 0.3R + 0.59G + 0.11B. */
function lumByte(r: number, g: number, b: number): number {
  return Math.round((0.3 * r + 0.59 * g + 0.11 * b) * 255);
}

/** 어두운·밝은 색상에서 위 레이어의 색을 고르는지. `lumBase`와 `lumTop`은 `lumByte`의 값이다. */
function isTopColorPicked(mode: "darker-color" | "lighter-color", lumBase: number, lumTop: number): boolean {
  return mode === "darker-color" ? lumTop <= lumBase : lumTop >= lumBase;
}

/** 불투명한 두 색(0~255)을 섞은 색. */
export function blendExtendedRgb(
  mode: StudioExtendedBlendModeId,
  base: readonly [number, number, number],
  top: readonly [number, number, number]
): [number, number, number] {
  const [cbR, cbG, cbB] = [base[0] / 255, base[1] / 255, base[2] / 255];
  const [csR, csG, csB] = [top[0] / 255, top[1] / 255, top[2] / 255];
  if (mode === "darker-color" || mode === "lighter-color") {
    const [red, green, blue] = isTopColorPicked(mode, lumByte(cbR, cbG, cbB), lumByte(csR, csG, csB)) ? top : base;
    return [red, green, blue];
  }
  return [
    blendChannelUnit(mode, cbR, csR) * 255,
    blendChannelUnit(mode, cbG, csG) * 255,
    blendChannelUnit(mode, cbB, csB) * 255,
  ];
}

function assertBufferShape(image: StudioImageDataLike, label: string): void {
  const expected = image.width * image.height * 4;
  if (
    !Number.isInteger(image.width)
    || !Number.isInteger(image.height)
    || image.width <= 0
    || image.height <= 0
    || image.data.length !== expected
  ) {
    throw new Error(`확장 블렌드: ${label} 픽셀 버퍼 크기가 올바르지 않아요.`);
  }
}

// ---------------------------------------------------------------------------
// 엔진 본체
// ---------------------------------------------------------------------------

/**
 * base(아래 레이어) 위에 top(위 레이어)을 확장 블렌드 모드로 합성한 새 픽셀 버퍼를 만든다.
 *
 * - base/top 은 같은 크기여야 한다(공유 캔버스 공간으로 래스터라이즈는 호출자 몫).
 * - opacity 는 0..1 로 클램프(비유한은 1). 0이면 결과는 base 와 동일하다.
 * - 입력은 변형하지 않고 항상 새 Uint8ClampedArray 를 돌려준다(결정적).
 */
export function blendExtended(
  base: StudioImageDataLike,
  top: StudioImageDataLike,
  mode: StudioExtendedBlendModeId,
  opacity: number
): StudioImageDataLike {
  assertBufferShape(base, "base");
  assertBufferShape(top, "top");
  if (base.width !== top.width || base.height !== top.height) {
    throw new Error("확장 블렌드: base와 top의 크기가 같아야 해요.");
  }

  const layerOpacity = Number.isFinite(opacity) ? clampUnit(opacity) : 1;
  const out = new Uint8ClampedArray(base.data.length);
  const baseData = base.data;
  const topData = top.data;

  for (let i = 0; i < baseData.length; i += 4) {
    const alphaBase = baseData[i + 3]! / 255;
    const alphaTop = (topData[i + 3]! / 255) * layerOpacity;

    // top 완전 투명(또는 opacity 0) → base 그대로.
    if (alphaTop <= 0) {
      out[i] = baseData[i]!;
      out[i + 1] = baseData[i + 1]!;
      out[i + 2] = baseData[i + 2]!;
      out[i + 3] = baseData[i + 3]!;
      continue;
    }

    // base 완전 투명 → top 그대로(알파에만 opacity 반영).
    if (alphaBase <= 0) {
      out[i] = topData[i]!;
      out[i + 1] = topData[i + 1]!;
      out[i + 2] = topData[i + 2]!;
      out[i + 3] = Math.round(alphaTop * 255);
      continue;
    }

    const cbR = baseData[i]! / 255;
    const cbG = baseData[i + 1]! / 255;
    const cbB = baseData[i + 2]! / 255;
    const csR = topData[i]! / 255;
    const csG = topData[i + 1]! / 255;
    const csB = topData[i + 2]! / 255;

    let blendR: number;
    let blendG: number;
    let blendB: number;
    if (mode === "darker-color" || mode === "lighter-color") {
      const pickTop = isTopColorPicked(mode, lumByte(cbR, cbG, cbB), lumByte(csR, csG, csB));
      blendR = pickTop ? csR : cbR;
      blendG = pickTop ? csG : cbG;
      blendB = pickTop ? csB : cbB;
    } else {
      blendR = blendChannelUnit(mode, cbR, csR);
      blendG = blendChannelUnit(mode, cbG, csG);
      blendB = blendChannelUnit(mode, cbB, csB);
    }

    const alphaOut = alphaTop + alphaBase * (1 - alphaTop);
    const alphaStored = mode === "marker" ? Math.max(alphaTop, alphaBase) : alphaOut;
    const weightTopOnly = alphaTop * (1 - alphaBase);
    const weightBlend = alphaTop * alphaBase;
    const weightBaseOnly = (1 - alphaTop) * alphaBase;
    const coR = weightTopOnly * csR + weightBlend * blendR + weightBaseOnly * cbR;
    const coG = weightTopOnly * csG + weightBlend * blendG + weightBaseOnly * cbG;
    const coB = weightTopOnly * csB + weightBlend * blendB + weightBaseOnly * cbB;

    out[i] = Math.round((coR / alphaOut) * 255);
    out[i + 1] = Math.round((coG / alphaOut) * 255);
    out[i + 2] = Math.round((coB / alphaOut) * 255);
    out[i + 3] = Math.round(alphaStored * 255);
  }

  return { data: out, width: base.width, height: base.height };
}
