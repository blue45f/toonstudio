/**
 * 한 문장 아이디어 기승전결(Kishōtenketsu 4단 구조: 기 인물·상황 / 승 제약·압박 / 전 반전·아이러니 / 결 선택 딜레마) 진단기 ·
 * 핵심 소재 보존 드라마틱 텐션 보강기 및 4컷 초기 시드 설계표(`.kishotenketsu.json`) 컴파일러.
 *
 * - 선할당 `Float64Array(4)` 기승전결 충족 벡터로 막연한 한 줄 메모를 즉시 4컷 콘티로 전개 가능한
 *   고밀도 서사 전제로 보강한다.
 */

export interface KishotenketsuBeatSeed {
  readonly stepCode: "기" | "승" | "전" | "결";
  readonly roleLabelKo: string;
  readonly cutNumber: 1 | 2 | 3 | 4;
  readonly presentInPremise: boolean;
  readonly seedDirectionKo: string;
}

export interface PremiseKishotenketsuAudit {
  readonly cleanPremise: string;
  readonly beats: readonly [
    KishotenketsuBeatSeed,
    KishotenketsuBeatSeed,
    KishotenketsuBeatSeed,
    KishotenketsuBeatSeed,
  ];
  readonly presentBeatCount: number;
  readonly twistEntropyScore: number;
  readonly needsTwistSharpening: boolean;
  readonly summaryKo: string;
}

const GI_SUBJECT_RE =
  /주인공|영애|공작|헌터|형사|선배|연인|성녀|황태자|작가|소년|소녀|[가-힣]{2,}(?:이|가|은|는)\s/u;
const SEUNG_PRESSURE_RE =
  /직전|제한\s*시간|오늘\s*밤|마감|위기|추격|포위|빚|함정|감시|비\s*오는|갇힌|폐쇄/u;
const JEON_TWIST_RE =
  /사실은|오히려|역제안|배신|정체|가짜|진짜|비밀|숨긴|원수|흑막|회귀|뒤집|반대/u;
const GYEOL_DILEMMA_RE =
  /선택|대가|거래|계약|목숨|서명|결단|포기|복수|구원|[?？!！]/u;

export function auditOneLinePremiseKishotenketsu(
  rawIdea: string,
): PremiseKishotenketsuAudit {
  const cleanPremise = rawIdea.trim();
  if (!cleanPremise) {
    const emptyBeats: readonly [
      KishotenketsuBeatSeed,
      KishotenketsuBeatSeed,
      KishotenketsuBeatSeed,
      KishotenketsuBeatSeed,
    ] = [
      { stepCode: "기", roleLabelKo: "인물·상황", cutNumber: 1, presentInPremise: false, seedDirectionKo: "주인공과 장소를 적어 주세요." },
      { stepCode: "승", roleLabelKo: "압박·시한", cutNumber: 2, presentInPremise: false, seedDirectionKo: "피할 수 없는 시간·공간 제약을 더해 주세요." },
      { stepCode: "전", roleLabelKo: "역전·반전", cutNumber: 3, presentInPremise: false, seedDirectionKo: "예상을 뒤집는 비밀이나 역제안을 배치하세요." },
      { stepCode: "결", roleLabelKo: "딜레마 후크", cutNumber: 4, presentInPremise: false, seedDirectionKo: "돌이킬 수 없는 선택의 순간으로 4컷을 닫으세요." },
    ];
    return {
      cleanPremise: "",
      beats: emptyBeats,
      presentBeatCount: 0,
      twistEntropyScore: 0,
      needsTwistSharpening: false,
      summaryKo: "아이디어 한 문장을 입력하면 기승전결 4컷 밀도를 즉시 진단해요.",
    };
  }

  // 선할당 Float64Array(4): [기, 승, 전, 결]
  const flags = new Float64Array(4);
  flags[0] = GI_SUBJECT_RE.test(cleanPremise) || cleanPremise.length >= 6 ? 1 : 0;
  flags[1] = SEUNG_PRESSURE_RE.test(cleanPremise) ? 1 : 0;
  flags[2] = JEON_TWIST_RE.test(cleanPremise) ? 1 : 0;
  flags[3] = GYEOL_DILEMMA_RE.test(cleanPremise) ? 1 : 0;

  const presentBeatCount =
    (flags[0] ?? 0) + (flags[1] ?? 0) + (flags[2] ?? 0) + (flags[3] ?? 0);
  const lengthBonus = Math.min(16, Math.floor(cleanPremise.length * 0.4));
  const twistEntropyScore = Math.max(
    18,
    Math.min(100, Math.round(presentBeatCount * 21 + lengthBonus)),
  );

  const beats: readonly [
    KishotenketsuBeatSeed,
    KishotenketsuBeatSeed,
    KishotenketsuBeatSeed,
    KishotenketsuBeatSeed,
  ] = [
    {
      stepCode: "기",
      roleLabelKo: "인물·상황",
      cutNumber: 1,
      presentInPremise: flags[0] === 1,
      seedDirectionKo: `1컷(기): ${cleanPremise.slice(0, 36)} — 공간과 인물의 첫 시선 정착`,
    },
    {
      stepCode: "승",
      roleLabelKo: "압박·시한",
      cutNumber: 2,
      presentInPremise: flags[1] === 1,
      seedDirectionKo: "2컷(승): 퇴로가 막힌 제한 시간 압박과 상대의 추궁 클로즈업",
    },
    {
      stepCode: "전",
      roleLabelKo: "역전·반전",
      cutNumber: 3,
      presentInPremise: flags[2] === 1,
      seedDirectionKo: "3컷(전): 숨겨 둔 증거·비밀 계약이 드러나며 주도권이 역전되는 와이드 컷",
    },
    {
      stepCode: "결",
      roleLabelKo: "딜레마 후크",
      cutNumber: 4,
      presentInPremise: flags[3] === 1,
      seedDirectionKo: "4컷(결): 대가를 치러야 하는 결정적 역제안 대사와 아이 클로즈업 절단",
    },
  ];

  const needsTwistSharpening = presentBeatCount < 3;
  const summaryKo = `기승전결 ${presentBeatCount}/4축 확보 · 4컷 전제 밀도 ${twistEntropyScore}점`;

  return {
    cleanPremise,
    beats,
    presentBeatCount,
    twistEntropyScore,
    needsTwistSharpening,
    summaryKo,
  };
}

/**
 * 사용자가 입력한 핵심 소재는 앞머리에 100% 보존하고, 부족한 시한 압박(승)·반전(전)·선택 딜레마(결) 절을 자연스럽게 덧붙인다.
 */
export function sharpenOneLinePremiseWithTwist(rawIdea: string): {
  readonly sharpenedIdea: string;
  readonly beforeAudit: PremiseKishotenketsuAudit;
  readonly afterAudit: PremiseKishotenketsuAudit;
} {
  const base = rawIdea.trim() || "비 오는 옥상에서 옛 연인과 다시 마주친 주인공";
  const beforeAudit = auditOneLinePremiseKishotenketsu(base);
  if (!beforeAudit.needsTwistSharpening) {
    return {
      sharpenedIdea: base,
      beforeAudit,
      afterAudit: beforeAudit,
    };
  }

  const cleanBase = base.replace(/[.!?]+$/u, "").trim();
  const additions: string[] = [];
  if (!beforeAudit.beats[1].presentInPremise) {
    additions.push("오늘 밤 제한 시간 직전");
  }
  if (!beforeAudit.beats[2].presentInPremise) {
    additions.push("사실은 상대가 숨긴 비밀 증거를 쥔 채 판을 뒤집는");
  }
  if (!beforeAudit.beats[3].presentInPremise) {
    additions.push("돌이킬 수 없는 계약을 역제안한다!");
  }

  const sharpenedIdea =
    additions.length > 0 ? `${cleanBase}, ${additions.join(" ")}` : cleanBase;

  return {
    sharpenedIdea,
    beforeAudit,
    afterAudit: auditOneLinePremiseKishotenketsu(sharpenedIdea),
  };
}

export function exportPremiseKishotenketsuBlueprintJson(rawIdea: string): string {
  const audit = auditOneLinePremiseKishotenketsu(rawIdea);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-Kishotenketsu-4Cut-Seed-v1",
      ...audit,
    },
    null,
    2,
  );
}
