export type FandomChecklistScope = "cosplay" | "photoshoot" | "event-meetup";

const VALID_SCOPES: ReadonlySet<FandomChecklistScope> = new Set([
  "cosplay",
  "photoshoot",
  "event-meetup",
]);

export function parseFandomChecklistScope(raw: string | null): FandomChecklistScope {
  if (raw && VALID_SCOPES.has(raw as FandomChecklistScope)) {
    return raw as FandomChecklistScope;
  }
  return "cosplay";
}

export function escapeFandomCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface FandomChecklistRule {
  readonly code: string;
  readonly category: string;
  readonly requirementKo: string;
  readonly requirementEn: string;
}

const CHECKLIST_BY_SCOPE: Readonly<Record<FandomChecklistScope, readonly FandomChecklistRule[]>> = {
  cosplay: [
    {
      code: "consent-subject",
      category: "consent",
      requirementKo: "피사체·사진가 양측 업로드 범위 동의 확인",
      requirementEn: "Confirm publication scope with cosplayer and photographer",
    },
    {
      code: "credit-roles",
      category: "credit",
      requirementKo: "원작명·캐릭터명·코스어·사진가·의상 소품 제작자 분리 표기",
      requirementEn: "Credit original work, character, cosplayer, photographer, and prop maker",
    },
    {
      code: "privacy-safe",
      category: "safety",
      requirementKo: "정확한 자택·학교 위치 및 개인 연락처 노출 제거",
      requirementEn: "Strip exact private addresses, schools, and personal contact details",
    },
  ],
  photoshoot: [
    {
      code: "studio-venue-rule",
      category: "consent",
      requirementKo: "촬영 장소·행사장 반입 소품 및 촬영 허가 규정 준수",
      requirementEn: "Verify venue prop rules and photography permit requirements",
    },
    {
      code: "minor-guardian",
      category: "safety",
      requirementKo: "미성년 참가자 포함 시 보호자 동의 및 행사 안전 지침 우선",
      requirementEn: "Obtain guardian consent and follow event safety rules for minors",
    },
    {
      code: "retouch-scope",
      category: "credit",
      requirementKo: "보정·2차 편집 및 상업적 활용 범위 사전 합의",
      requirementEn: "Agree in advance on retouching and non-commercial usage boundaries",
    },
  ],
  "event-meetup": [
    {
      code: "public-venue",
      category: "safety",
      requirementKo: "오프라인 행사 동행은 공식 행사장·공개 장소에서만 진행",
      requirementEn: "Hold offline event meetups strictly at official public venues",
    },
    {
      code: "trusted-contact",
      category: "safety",
      requirementKo: "행사 일정과 이동 동선을 신뢰하는 지인에게 사전 공유",
      requirementEn: "Share meetup schedule and venue details with a trusted contact",
    },
    {
      code: "event-tags",
      category: "credit",
      requirementKo: "행사명·날짜·공개 부스 구역 태그 표준 표기",
      requirementEn: "Tag official event name, date, and public booth zone",
    },
  ],
};

export function getFandomChecklistRules(scope: FandomChecklistScope): readonly FandomChecklistRule[] {
  return CHECKLIST_BY_SCOPE[scope];
}

/** 팬덤·코스프레 업로드 전 촬영 동의·안전·크레딧 점검표를 UTF-8 BOM CSV로 직렬화한다. */
export function buildFandomCosplayChecklistCsv(
  scope: FandomChecklistScope,
  customWorkTag = "",
): string {
  const rules = CHECKLIST_BY_SCOPE[scope];
  const rows: string[][] = [
    ["scope", "workTag", "code", "category", "requirementKo", "requirementEn"],
  ];
  for (const rule of rules) {
    rows.push([
      scope,
      customWorkTag.trim(),
      rule.code,
      rule.category,
      rule.requirementKo,
      rule.requirementEn,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeFandomCsvCell).join(",")).join("\r\n")}`;
}
