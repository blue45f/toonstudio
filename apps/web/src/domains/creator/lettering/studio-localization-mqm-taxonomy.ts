export const STUDIO_LOCALIZATION_MQM_RULESET_VERSION = 1 as const;

// ── §1. 심각도와 가중치 ───────────────────────────────────────────────────────

export type StudioMqmSeverity = "neutral" | "minor" | "major" | "critical";

/**
 * MQM-Core 심각도 배수. [MQM: MQM scoring models]
 *
 * Neutral 0 은 "기록은 하되 점수에는 넣지 않는다"는 뜻이다 — 삭제하면 감사 추적이 사라지므로
 * 0 가중치로 남긴다.
 */
export const STUDIO_MQM_SEVERITY_WEIGHTS: Readonly<Record<StudioMqmSeverity, number>> =
  Object.freeze({
    neutral: 0,
    minor: 1,
    major: 5,
    critical: 25,
  });

/** 심각한 것부터 정렬하기 위한 순서(표시/정렬 전용, 점수와 무관). */
export const SEVERITY_ORDER: Readonly<Record<StudioMqmSeverity, number>> = Object.freeze({
  critical: 0,
  major: 1,
  minor: 2,
  neutral: 3,
});

/** Critical 1건이면 점수와 무관하게 자동 Fail. [MQM] */
export const STUDIO_MQM_CRITICAL_AUTO_FAIL = true as const;

/** raw passing threshold — 100점 만점에 99. 대략 "100단어당 1점"에 해당한다. [MQM] */
export const STUDIO_MQM_PASS_THRESHOLD = 99;

/** 유효한 MQM 표본 크기(단어). 이 밖이면 점수의 신뢰구간이 무의미하다. [MQM] */
export const STUDIO_MQM_SAMPLE_MIN_WORDS = 500;
export const STUDIO_MQM_SAMPLE_MAX_WORDS = 20_000;

// ── §2. MQM-Core 7 차원 · 서브타입 카탈로그 ──────────────────────────────────

export const STUDIO_MQM_DIMENSION_IDS = [
  "terminology",
  "accuracy",
  "linguistic-conventions",
  "style",
  "locale-conventions",
  "audience-appropriateness",
  "design-and-markup",
] as const;

export type StudioMqmDimensionId = (typeof STUDIO_MQM_DIMENSION_IDS)[number];

export interface StudioMqmDimension {
  readonly id: StudioMqmDimensionId;
  /** UI 표기(한국어). */
  readonly label: string;
  /** MQM-Core 원문 명칭. 번역팀·외부 벤더와 대조할 때 이 이름이 계약어다. */
  readonly mqmName: string;
  /** 출처가 명시한 이 차원의 서브타입 **개수**. 합 = 38. [MQM] */
  readonly declaredSubtypeCount: number;
  /**
   * 아래 서브타입 카탈로그가 이 차원을 **전부** 담고 있는가.
   *
   * 전부 담은 것은 Design and markup 하나뿐이다(5개 이름이 모두 인용됨). 나머지 차원은 개수만
   * 인용됐고 이름은 일부만 확인됐다 — 그래서 없는 이름을 지어내는 대신 `declaredSubtypeCount`와
   * 실제 카탈로그 길이의 차이를 이 플래그로 **드러낸다**. 상위 UI는 이걸 보고 "부분 카탈로그"임을
   * 표시할 수 있고, 나중에 원문을 더 확보하면 카탈로그만 채우면 된다.
   */
  readonly subtypeCatalogComplete: boolean;
}

export const STUDIO_MQM_DIMENSIONS: readonly StudioMqmDimension[] = Object.freeze([
  Object.freeze({
    id: "terminology",
    label: "용어",
    mqmName: "Terminology",
    declaredSubtypeCount: 3,
    subtypeCatalogComplete: false,
  }),
  Object.freeze({
    id: "accuracy",
    label: "정확성",
    mqmName: "Accuracy",
    declaredSubtypeCount: 7,
    subtypeCatalogComplete: false,
  }),
  Object.freeze({
    id: "linguistic-conventions",
    label: "언어 규범",
    mqmName: "Linguistic conventions",
    declaredSubtypeCount: 6,
    subtypeCatalogComplete: false,
  }),
  Object.freeze({
    id: "style",
    label: "문체",
    mqmName: "Style",
    declaredSubtypeCount: 7,
    subtypeCatalogComplete: false,
  }),
  Object.freeze({
    id: "locale-conventions",
    label: "로케일 규범",
    mqmName: "Locale conventions",
    declaredSubtypeCount: 8,
    subtypeCatalogComplete: false,
  }),
  Object.freeze({
    id: "audience-appropriateness",
    label: "독자 적합성",
    mqmName: "Audience appropriateness",
    declaredSubtypeCount: 2,
    subtypeCatalogComplete: false,
  }),
  Object.freeze({
    id: "design-and-markup",
    label: "디자인·마크업",
    mqmName: "Design and markup",
    declaredSubtypeCount: 5,
    subtypeCatalogComplete: true,
  }),
] satisfies readonly StudioMqmDimension[]);

/** 7 차원 서브타입 개수의 총합. [MQM: 38 subtypes] */
export const STUDIO_MQM_DECLARED_SUBTYPE_TOTAL = 38;

interface StudioMqmSubtypeRecord {
  readonly id: string;
  readonly label: string;
  readonly mqmName: string;
  readonly dimension: StudioMqmDimensionId;
  /**
   * 상위 서브타입. MQM 은 서브타입 안에 서브타입을 둔다 — False friend 등 셋은 Mistranslation 의
   * 자식이다. 이 셋이 Accuracy 의 7개 안에 포함되는지는 출처가 말하지 않으므로 **평탄화하지 않고**
   * 부모 관계를 그대로 보존한다(평탄화하면 개수를 잘못 주장하게 된다).
   */
  readonly parent: string | null;
  /**
   * 렌더러가 사람 판정 없이 **혼자** 검출할 수 있는가.
   *
   * 유일하게 true 인 것이 Truncation/text expansion 이다(§6). 나머지는 전부 원문·문맥·독자 판단이
   * 필요하다.
   */
  readonly machineCheckable: boolean;
}

/**
 * 인용으로 이름이 확인된 서브타입만 싣는다. 38개 중 11개다.
 *
 * Design and markup 5개는 출처가 이름을 모두 밝혀 완전하고(Layout, Markup tag,
 * Truncation/text expansion, Missing text, Link), Accuracy 는 Addition/Mistranslation/Omission 과
 * Mistranslation 의 자식 3개까지만 확인됐다. 나머지 다섯 차원은 개수만 확인됐다 — 이름을 추측해
 * 넣으면 그 순간 이 표는 표준이 아니라 창작물이 되므로 비워 둔다.
 */
export const STUDIO_MQM_SUBTYPES = [
  // Accuracy — 부분 카탈로그(7 중 6개 이름 확인). [MQM]
  {
    id: "addition",
    label: "추가",
    mqmName: "Addition",
    dimension: "accuracy",
    parent: null,
    machineCheckable: false,
  },
  {
    id: "mistranslation",
    label: "오역",
    mqmName: "Mistranslation",
    dimension: "accuracy",
    parent: null,
    machineCheckable: false,
  },
  {
    id: "omission",
    label: "누락",
    mqmName: "Omission",
    dimension: "accuracy",
    parent: null,
    machineCheckable: false,
  },
  {
    id: "false-friend",
    label: "가짜 동족어",
    mqmName: "False friend",
    dimension: "accuracy",
    parent: "mistranslation",
    machineCheckable: false,
  },
  {
    id: "technical-relationship-misrepresentation",
    label: "기술적 관계 왜곡",
    mqmName: "Technical-relationship misrepresentation",
    dimension: "accuracy",
    parent: "mistranslation",
    machineCheckable: false,
  },
  {
    id: "mt-hallucination",
    label: "기계번역 환각",
    mqmName: "MT hallucination",
    dimension: "accuracy",
    parent: "mistranslation",
    machineCheckable: false,
  },
  // Design and markup — 완전 카탈로그(5/5). [MQM]
  {
    id: "layout",
    label: "레이아웃",
    mqmName: "Layout",
    dimension: "design-and-markup",
    parent: null,
    machineCheckable: false,
  },
  {
    id: "markup-tag",
    label: "마크업 태그",
    mqmName: "Markup tag",
    dimension: "design-and-markup",
    parent: null,
    machineCheckable: false,
  },
  {
    id: "truncation-text-expansion",
    label: "절단·텍스트 팽창",
    mqmName: "Truncation/text expansion",
    dimension: "design-and-markup",
    parent: null,
    machineCheckable: true,
  },
  {
    id: "missing-text",
    label: "텍스트 누락",
    mqmName: "Missing text",
    dimension: "design-and-markup",
    parent: null,
    machineCheckable: false,
  },
  {
    id: "link",
    label: "링크",
    mqmName: "Link",
    dimension: "design-and-markup",
    parent: null,
    machineCheckable: false,
  },
] as const satisfies readonly StudioMqmSubtypeRecord[];

export type StudioMqmSubtypeId = (typeof STUDIO_MQM_SUBTYPES)[number]["id"];
export type StudioMqmSubtype = (typeof STUDIO_MQM_SUBTYPES)[number];

const SUBTYPE_BY_ID: ReadonlyMap<StudioMqmSubtypeId, StudioMqmSubtype> = new Map(
  STUDIO_MQM_SUBTYPES.map((subtype) => [subtype.id, subtype]),
);

const DIMENSION_BY_ID: ReadonlyMap<StudioMqmDimensionId, StudioMqmDimension> = new Map(
  STUDIO_MQM_DIMENSIONS.map((dimension) => [dimension.id, dimension]),
);

export const DIMENSION_ORDER: Readonly<Record<StudioMqmDimensionId, number>> = Object.freeze(
  Object.fromEntries(
    STUDIO_MQM_DIMENSION_IDS.map((id, index) => [id, index]),
  ) as Record<StudioMqmDimensionId, number>,
);

export function studioMqmSubtype(id: StudioMqmSubtypeId): StudioMqmSubtype {
  const found = SUBTYPE_BY_ID.get(id);
  // 유니온 타입에서 파생된 키라 런타임에 빠질 수 없다. 방어적으로만 남긴다.
  if (!found) throw new Error(`unknown MQM subtype: ${String(id)}`);
  return found;
}

export function studioMqmDimension(id: StudioMqmDimensionId): StudioMqmDimension {
  const found = DIMENSION_BY_ID.get(id);
  if (!found) throw new Error(`unknown MQM dimension: ${String(id)}`);
  return found;
}

/** 이 차원에서 **이름까지** 확인된 서브타입들. 개수는 `declaredSubtypeCount`와 다를 수 있다. */
export function studioMqmSubtypesOf(
  dimension: StudioMqmDimensionId,
): readonly StudioMqmSubtype[] {
  return STUDIO_MQM_SUBTYPES.filter((subtype) => subtype.dimension === dimension);
}
