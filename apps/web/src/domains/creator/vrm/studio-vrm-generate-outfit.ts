/**
 * 생성 VRM 의 **의상(하의)** 저작 설정 — 몸에 붙는 기본 하의 대신 흔들리는 치마를 고른다.
 *
 * VRoid Studio 공개 작업 흐름의 의상 템플릿과, CC0 출력이 가진 치마 흔들림 묶음(Skirt)에 대응한다. 설정은
 * 생성 VRM 에만 들어가므로 조형 상태의 `authoring.outfit` 에 둔다(studio-vrm-avatar-forge-authoring). 고르지
 * 않으면 키가 없고 출력은 지금과 같다.
 *
 * 이 모듈은 저작 값(모양·범위·정규화)과 치마 조인트 이름 규칙만 다루고 아무것도 가져오지 않는다. 조형 패널이
 * 처음부터 불러오는 저작 검증기가 이 모듈을 쓰므로, 체형에 맞춘 치마 계획(뿌리·밑단 높이, 퍼짐, 흔들림 세기)은
 * 리그 모듈(studio-vrm-generate-skirt-rig)에 둔다.
 */

export const STUDIO_VRM_OUTFIT_BOTTOMS_STYLES = ["skirt"] as const;
export type StudioVrmOutfitBottomsStyle = (typeof STUDIO_VRM_OUTFIT_BOTTOMS_STYLES)[number];

export type StudioVrmSkirtAuthoring = {
  readonly style: "skirt";
  /** 0 = 엉덩이 아래(기본 하의 밑단), 1 = 허벅지 중간(무릎 위 여유까지). 없으면 기본값. */
  readonly length?: number;
  /** 0 = 좁게(최소 퍼짐), 1 = 넓게. 없으면 기본값. */
  readonly flare?: number;
};

export type StudioVrmOutfitAuthoring = {
  readonly bottoms?: StudioVrmSkirtAuthoring;
};

export type StudioVrmSkirtParamKey = "length" | "flare";

export type StudioVrmSkirtLimit = {
  readonly label: string;
  readonly hint: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly fallback: number;
};

export const STUDIO_VRM_SKIRT_LIMITS: Readonly<Record<StudioVrmSkirtParamKey, StudioVrmSkirtLimit>> = Object.freeze({
  length: { label: "치마 길이", hint: "0% 는 엉덩이 바로 아래, 100% 는 허벅지 가운데예요.", min: 0, max: 1, step: 0.01, fallback: 0.3 },
  flare: { label: "퍼짐", hint: "높을수록 밑단이 넓게 퍼져요.", min: 0, max: 1, step: 0.01, fallback: 0 },
});

/** 치마 체인 하나의 흔들리는 마디 수. 메시는 마디 하나에 3행을 둔다. */
export const STUDIO_VRM_SKIRT_BONES = 3;

/**
 * 치마 조인트 노드 이름. 포저의 실행 중 체형 보정(studio-vrm-proportion-skirt-roots)이 이 이름으로 체인 뿌리를
 * 찾으므로, 바꾸면 이미 내보낸 파일에서 그 보정이 꺼진다.
 */
export function studioVrmSkirtJointName(chainId: string, step: number): string {
  return `SkirtJoint_${chainId}_${step}`;
}

/** 치마 체인 뿌리(첫 조인트, `hips` 의 직계 자식)의 노드 이름인지. */
export function isStudioVrmSkirtRootName(name: string): boolean {
  return /^SkirtJoint_.+_0$/.test(name);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const VALUE_PRECISION = 1000;

function sanitizeFraction(value: unknown, fallback: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const bounded = Math.round(Math.min(1, Math.max(0, value)) * VALUE_PRECISION) / VALUE_PRECISION;
  return bounded === fallback ? undefined : bounded;
}

/** 저장본을 정규화한다. 치마가 아니면(모르는 스타일 포함) `undefined` — 기본 하의다. */
export function sanitizeStudioVrmOutfitAuthoring(raw: unknown): StudioVrmOutfitAuthoring | undefined {
  if (!isRecord(raw) || !isRecord(raw.bottoms) || raw.bottoms.style !== "skirt") return undefined;
  const length = sanitizeFraction(raw.bottoms.length, STUDIO_VRM_SKIRT_LIMITS.length.fallback);
  const flare = sanitizeFraction(raw.bottoms.flare, STUDIO_VRM_SKIRT_LIMITS.flare.fallback);
  return {
    bottoms: {
      style: "skirt",
      ...(length === undefined ? {} : { length }),
      ...(flare === undefined ? {} : { flare }),
    },
  };
}

/** 치마 설정 하나의 현재 값(저장되지 않았으면 기본값). */
export function resolveStudioVrmSkirtParam(bottoms: StudioVrmSkirtAuthoring, key: StudioVrmSkirtParamKey): number {
  return bottoms[key] ?? STUDIO_VRM_SKIRT_LIMITS[key].fallback;
}

/** 치마 설정 하나를 바꾼다. 기본값과 같으면 키를 지운다. */
export function setStudioVrmSkirtParam(
  outfit: StudioVrmOutfitAuthoring | undefined,
  key: StudioVrmSkirtParamKey,
  value: number,
): StudioVrmOutfitAuthoring | undefined {
  const bottoms: StudioVrmSkirtAuthoring = outfit?.bottoms ?? { style: "skirt" };
  return sanitizeStudioVrmOutfitAuthoring({ bottoms: { ...bottoms, [key]: value } });
}
