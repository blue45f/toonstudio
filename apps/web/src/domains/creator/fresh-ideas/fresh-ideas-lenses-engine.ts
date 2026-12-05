/**
 * Core 5 Lenses Precision Upgrade & 9-Lens Extended Pack + Orthogonality Auto-Pivot (REQ-031 ~ REQ-050, REQ-083, REQ-090).
 */

import type {
  AnyLensId,
  CoreLensId,
  ExtendedLensId,
  FreshIdeasSourceKind,
} from "./fresh-ideas-contracts";
import type {
  MultiSourceIngestionBundle,
  ThesisDeconstructionResult,
} from "./fresh-ideas-ingest-deconstruct";

export type ContrarianIntensityMode =
  | "conditional-nuance"
  | "root-cause-flip"
  | "priority-inversion";

export type BlindSpotAxisId =
  | "hidden-cost"
  | "legal-ip-risk"
  | "maintenance-debt"
  | "org-politics"
  | "local-market-asymmetry";

export interface BlindSpotAxisFinding {
  readonly axis: BlindSpotAxisId;
  readonly labelKo: string;
  readonly score100: number;
  readonly headlineKo: string;
  readonly summaryKo: string;
}

export interface FreshIdeasReviewFeedbackSignal {
  readonly feedbackId: string;
  readonly openFindingCount: number;
  readonly criticalCount: number;
  readonly dominantPerspectiveLabelKo: string;
  readonly recommendedBlindSpotAxis: BlindSpotAxisId;
  readonly recommendedCoreLensId: CoreLensId;
  readonly recommendedExtendedLensId: ExtendedLensId;
  readonly summaryBadgeKo: string;
  readonly findingDigestLinesKo: readonly string[];
}

export interface FreshIdeaLensCardV2 {
  readonly id: AnyLensId;
  readonly indexTag: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly headlineKo: string;
  readonly angleKo: string;
  readonly effortTagKo: string;
  readonly contrarianMode?: ContrarianIntensityMode;
  readonly falsifiableBoundaryKo?: string;
  readonly regulatedSafetyNoteKo?: string;
  readonly experienceSlotPromptKo?: string;
  readonly boundExperienceKo?: string;
  readonly fourBeatArcKo?: readonly [string, string, string, string];
  readonly dataFlipToMicroStory?: boolean;
  readonly lowDensitySkipNoteKo?: string;
  readonly lowDensityReinforcementKo?: string;
  readonly retrievalPlaceholdersKo?: readonly string[];
  readonly playbookStepsKo?: readonly { readonly actionKo: string; readonly doneCriteriaKo: string }[];
  readonly blindSpotAxis?: BlindSpotAxisId;
  readonly preservedUrls: readonly string[];
  readonly orthogonalityPivoted?: boolean;
  readonly recommendedForUser?: boolean;
  readonly secondaryLensId?: AnyLensId;
  readonly secondaryLabelKo?: string;
  readonly secondaryHeadlineKo?: string;
  readonly secondaryAngleKo?: string;
}

export function bindPersonalExperienceToLensCard(
  lens: FreshIdeaLensCardV2,
  experienceNoteKo?: string,
): FreshIdeaLensCardV2 {
  const cleaned = (experienceNoteKo ?? "").replace(/[🔥📖📊✅🎯💡✨🚀🎉]/gu, "").trim();
  if (lens.id !== "personal-story-hook" || !cleaned) return lens;
  const baseBeats = lens.fourBeatArcKo ?? [
    "기존 통념 점검",
    "예상 밖의 마찰 장면",
    "관점 전환 계기",
    "바뀐 행동 원칙",
  ];
  return Object.freeze({
    ...lens,
    angleKo: `실제 현장 회고(${cleaned})를 출발점으로 삼아 원문 원칙이 작동하는 조건을 4박자로 입증해요.`,
    experienceSlotPromptKo: `실제 경험 바인딩됨: ${cleaned}`,
    boundExperienceKo: cleaned,
    fourBeatArcKo: Object.freeze([
      baseBeats[0] ?? "기존 통념 점검",
      `실제 마찰 장면: ${cleaned}`,
      baseBeats[2] ?? "관점 전환 계기",
      baseBeats[3] ?? "바뀐 행동 원칙",
    ] as const),
  });
}

export interface ExtendedLensDefinition {
  readonly id: ExtendedLensId;
  readonly indexTag: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly bestForSourceKinds: readonly FreshIdeasSourceKind[];
  readonly buildCard: (
    bundle: MultiSourceIngestionBundle,
    decon: ThesisDeconstructionResult,
  ) => FreshIdeaLensCardV2;
}

export interface LensSwapRecommendation {
  readonly replaceCoreLensId: CoreLensId;
  readonly withExtendedLensId: ExtendedLensId;
  readonly rationaleKo: string;
}

export const CONTRARIAN_MODE_OPTIONS: readonly {
  readonly id: ContrarianIntensityMode;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "conditional-nuance", labelKo: "조건부 경계 세분화" },
  { id: "root-cause-flip", labelKo: "근본 원인 역전" },
  { id: "priority-inversion", labelKo: "실행 우선순위 전복" },
]);

function tokenizeKoreanEn(text: string): Set<string> {
  const tokens = text.toLocaleLowerCase("ko-KR").match(/[가-힣a-z0-9]{2,}/g) ?? [];
  const stop = new Set(["이유", "방법", "기준", "실무", "구조", "전환", "과정", "위한", "대한"]);
  return new Set(tokens.filter((t) => !stop.has(t)));
}

export function computeHeadlineOverlapRatio(a: string, b: string): number {
  const setA = tokenizeKoreanEn(a);
  const setB = tokenizeKoreanEn(b);
  const union = new Set([...setA, ...setB]);
  if (union.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  return Number((intersection / union.size).toFixed(3));
}

function resolveRegulatedSafetyNoteKo(bundle: MultiSourceIngestionBundle): string | undefined {
  if (bundle.regulatedDomain === "none") return undefined;
  return `민감 도메인(${bundle.regulatedDomain}) 안전선 적용: 의학적·법률적·투자 자문 단정을 배제하고 제도·운영 절차의 조건부 한계만 다뤄요.`;
}

export function scanFiveBlindSpotAxes(
  bundle: MultiSourceIngestionBundle,
  decon: ThesisDeconstructionResult,
): readonly BlindSpotAxisFinding[] {
  const topic = bundle.primaryTopic;
  const text = bundle.normalizedBodyText.toLocaleLowerCase("ko-KR");
  const hasIpSignal = /저작권|라이선스|판권|트레이닝|초상권|cc0|계약/.test(text);
  const hasCostSignal = /비용|단가|예산|시간|인건비|구독료|마진/.test(text);
  const hasOrgSignal = /승인|결재|어시|협업|팀장|담당자|회의/.test(text);

  const raw: readonly BlindSpotAxisFinding[] = [
    {
      axis: "maintenance-debt",
      labelKo: "유지보수 부채",
      score100: 88,
      headlineKo: `도입 6개월 뒤 ${topic}에서 조용히 쌓이는 유지보수 부채와 권한 충돌`,
      summaryKo: `${decon.secondOrderChainKo} 특히 ${decon.stakeholderAsymmetryKo}`,
    },
    {
      axis: "hidden-cost",
      labelKo: "숨은 전환 비용",
      score100: hasCostSignal ? 92 : 81,
      headlineKo: `겉으로 안 보이는 ${topic} 초기 4주 재교육·컨텍스트 전환 비용`,
      summaryKo: `도입 비용만 계산하고 기존 숙련 공정과의 병행 기간에 발생하는 산출량 저하를 빠뜨리는 사각지대예요. ${decon.survivorshipBiasNoteKo}`,
    },
    {
      axis: "legal-ip-risk",
      labelKo: "저작권·권리 정합성",
      score100: hasIpSignal ? 94 : 78,
      headlineKo: `상용 납품 직전에 발목 잡는 ${topic} 소재 출처·2차 판권 계약 공백`,
      summaryKo: `제작 속도만 높였다가 외부 라이선스 증빙과 2차 저작물 권리 범위가 비어 납품이 보류되는 리스크를 점검해요.`,
    },
    {
      axis: "org-politics",
      labelKo: "조직 권한·검수 병목",
      score100: hasOrgSignal ? 90 : 79,
      headlineKo: `실무자 속도는 빨라졌는데 최종 승인 대기열에서 멈추는 ${topic} 의사결정 병목`,
      summaryKo: decon.stakeholderAsymmetryKo,
    },
    {
      axis: "local-market-asymmetry",
      labelKo: "국내 시장 비대칭",
      score100: bundle.isForeignContext ? 93 : 76,
      headlineKo: `해외 베스트 프랙티스를 국내 주간 마감 체계에 그대로 옮길 때 깨지는 지점`,
      summaryKo: `국내 플랫폼의 주간 연재 호흡, 고밀도 모바일 세로 스크롤 규격, 승인 문화를 반영해 적용 조건을 재설계해야 해요.`,
    },
  ];

  return Object.freeze([...raw].sort((a, b) => b.score100 - a.score100));
}

export function generateFiveOrthogonalLenses(
  bundle: MultiSourceIngestionBundle,
  decon: ThesisDeconstructionResult,
  options?: {
    readonly contrarianMode?: ContrarianIntensityMode;
    readonly preferredLensId?: CoreLensId;
    readonly blindSpotAxisOverride?: BlindSpotAxisId;
    readonly personalExperienceNoteKo?: string;
  },
): readonly FreshIdeaLensCardV2[] {
  const isRegulated = bundle.regulatedDomain !== "none";
  const effectiveContrarianMode: ContrarianIntensityMode = isRegulated
    ? "conditional-nuance"
    : options?.contrarianMode ?? (bundle.isMultiDoc ? "priority-inversion" : "root-cause-flip");

  const topic = bundle.primaryTopic;
  const isLowDensity = bundle.densityTier === "low-density";
  const lowDensityReinforcementKo = isLowDensity
    ? "원문이 짧은 단문·인용구이므로 표면 재진술을 피하고 현장에서 실패하는 경계 조건과 반대 사례를 보강했어요."
    : undefined;

  const tabularBadge = bundle.structuralAnchors?.tabular
    ? `표(${bundle.structuralAnchors.tabular.headers.slice(0, 3).join("·")} · ${bundle.structuralAnchors.tabular.dataRowCount}행)`
    : "";
  const metricsText =
    bundle.extractedMetrics.length > 0
      ? [tabularBadge, ...bundle.extractedMetrics.slice(0, 3)].filter(Boolean).join(", ")
      : tabularBadge || "[최근 4주간 팀 1인당 주간 수정 소요시간 중앙값(분)]";

  const contrarianHeadlineByMode: Record<ContrarianIntensityMode, string> = {
    "conditional-nuance": `${topic} 원칙이 5인 소팀에서는 통하지만 다중 분업 단계에서 역효과를 내는 경계선`,
    "root-cause-flip": `${topic}의 발목을 잡는 건 기능 부족이 아니라 검증 없는 파라미터 과잉이다`,
    "priority-inversion": `${topic} 속도를 높이려 하기 전에 검수 기준선부터 잠가야 재작업이 멈춘다`,
  };

  const contrarianAngleByMode: Record<ContrarianIntensityMode, string> = {
    "conditional-nuance": `무조건적인 찬반 대신 팀 규모와 숙련도 경계를 세분화해요. ${decon.boundaryConditionKo}`,
    "root-cause-flip": `흔히 기능을 더 얹으면 해결된다고 보지만 실제 병목은 ${decon.concreteBehaviorTerms[0] ?? "공정 간 핸드오프"}에 있어요. ${decon.boundaryConditionKo}`,
    "priority-inversion": `실행 순서를 뒤집어 산출량 확대보다 검수 반려 기준 합의를 첫 단계에 배치해요. ${decon.logicalLeapKo}을 먼저 교정해요.`,
  };

  const regulatedSafetyNoteKo = resolveRegulatedSafetyNoteKo(bundle);

  const contrarianCard: FreshIdeaLensCardV2 = {
    id: "contrarian-take",
    indexTag: "01",
    labelKo: "통념 뒤집기",
    labelEn: "Contrarian Take",
    headlineKo: contrarianHeadlineByMode[effectiveContrarianMode],
    angleKo: [contrarianAngleByMode[effectiveContrarianMode], regulatedSafetyNoteKo]
      .filter(Boolean)
      .join(" "),
    effortTagKo: "15분 단문 · 40분 칼럼",
    contrarianMode: effectiveContrarianMode,
    falsifiableBoundaryKo: decon.boundaryConditionKo,
    regulatedSafetyNoteKo,
    lowDensityReinforcementKo,
    preservedUrls: bundle.preservedUrls,
    recommendedForUser: options?.preferredLensId === "contrarian-take",
  };

  const rawStoryCard: FreshIdeaLensCardV2 = {
    id: "personal-story-hook",
    indexTag: "02",
    labelKo: "경험담 오프닝",
    labelEn: "Personal Story Hook",
    headlineKo: `${topic} 체크리스트에서 불필요한 3단계를 덜어낸 첫 주에 벌어진 일`,
    angleKo: `가짜 무용담 대신 본인의 실제 전환 장면을 채워 넣는 4박자 회고 구조예요. ${decon.invertedMetaphorKo}`,
    effortTagKo: "20분 회고 에세이",
    experienceSlotPromptKo: `[실제 경험 슬롯: ${topic} 작업을 진행하며 수동 재작업 때문에 마감 직전 병목을 겪고 규칙을 바꿨던 구체적 사건]`,
    fourBeatArcKo: Object.freeze([
      `기존 통념: ${decon.unspokenAssumptionsKo[0]}`,
      "예상 밖의 마찰 장면: 수정 요청 1건이 연쇄 재작업으로 번진 마감 직전 상황",
      `관점 전환 계기: ${decon.elevatedCaveatKo}`,
      "바뀐 행동 원칙: 변경 전 기준선 잠금과 단일 검수 게이트 선행 적용",
    ] as const),
    regulatedSafetyNoteKo,
    lowDensityReinforcementKo,
    preservedUrls: bundle.preservedUrls,
    recommendedForUser: options?.preferredLensId === "personal-story-hook",
  };
  const storyCard = bindPersonalExperienceToLensCard(rawStoryCard, options?.personalExperienceNoteKo);

  const lowDensitySkipNoteKo = isLowDensity
    ? "원문이 짧은 인용구라 무리한 외부 통계 추정을 생략하고, 내일 당장 직접 측정할 수 있는 현장 관찰 지표 2건으로 전환했어요."
    : undefined;

  const dataCard: FreshIdeaLensCardV2 = bundle.isDataHeavy
    ? {
        id: "data-evidence-angle",
        indexTag: "03",
        labelKo: "데이터 검증",
        labelEn: "Data & Evidence",
        headlineKo: `숫자(${metricsText}) 이면에서 현장 작업자의 1시간을 갉아먹던 숨은 병목 해부`,
        angleKo: `원문이 이미 수치 중심이므로 통계를 더 얹지 않고, 핵심 수치 1건(${bundle.extractedMetrics[0] ?? "핵심 지표"})을 만들어낸 현장 행동 패턴을 미시 사례로 역추적해요. 상관관계를 인과로 과장하지 않도록 표본 조건을 함께 명시해요.`,
        effortTagKo: "30분 미시 케이스",
        dataFlipToMicroStory: true,
        regulatedSafetyNoteKo,
        retrievalPlaceholdersKo: Object.freeze([
          "[지난 분기 동일 공정 투입 인원 수 및 주당 수정 횟수 중앙값]",
        ]),
        preservedUrls: bundle.preservedUrls,
        recommendedForUser: options?.preferredLensId === "data-evidence-angle",
      }
    : {
        id: "data-evidence-angle",
        indexTag: "03",
        labelKo: "데이터 검증",
        labelEn: "Data & Evidence",
        headlineKo: `감각적 논쟁 대신 주간 수정 리드타임과 검수 반려율로 검증하는 ${topic} 효율`,
        angleKo: `${decon.logicalLeapKo}을 바로잡기 위해 실제 측정 지표(${metricsText})를 전후 대조해요. 표본 조건과 팀 규모 차이를 분리해 상관관계 왜곡을 차단해요.`,
        effortTagKo: "35분 리서치·지표",
        dataFlipToMicroStory: false,
        regulatedSafetyNoteKo,
        lowDensitySkipNoteKo,
        retrievalPlaceholdersKo: Object.freeze([
          "[최근 4주간 팀 1인당 컷·작업 단위 리터칭 소요시간 중앙값(분)]",
          "[최근 1개 분기 검수 1차 반려율(%) 및 재작업 리드타임(시간)]",
        ]),
        preservedUrls: bundle.preservedUrls,
        recommendedForUser: options?.preferredLensId === "data-evidence-angle",
      };

  const playbookCard: FreshIdeaLensCardV2 = {
    id: "practical-playbook",
    indexTag: "04",
    labelKo: "실전 플레이북",
    labelEn: "Practical Playbook",
    headlineKo: `전사 결재 없이 오늘 오후 30분 안에 끝내는 ${topic} 기준선 점검표`,
    angleKo: `개인 또는 소팀 권한으로 당장 실행해 산출물을 손에 쥐는 3단계 실행안이에요. ${isLowDensity ? "짧은 원문의 공백을 메우기 위해 단계별 실패 역지표를 함께 제시해요." : ""}`.trim(),
    effortTagKo: "25분 실전 가이드",
    regulatedSafetyNoteKo,
    lowDensityReinforcementKo,
    playbookStepsKo: Object.freeze([
      {
        actionKo: "30분 진단: 최근 완료한 작업물 3건에서 가장 오래 걸린 수정 구간 1곳만 표시해요.",
        doneCriteriaKo: "완료 기준 (Done): 반복 병목 Top 1과 평균 소요시간(분) 메모 1장 확보",
      },
      {
        actionKo: "기준선 잠금: 팀 내 임의 변형이 잦은 핵심 규격·톤 파라미터 2개만 기본값으로 고정해요.",
        doneCriteriaKo: "완료 기준 (Done): 팀 공용 프리셋 또는 5줄 체크리스트 문서 저장",
      },
      {
        actionKo: "1회 파일럿 검증: 다음 1건에 새 규칙을 적용해 수정 횟수와 검수 통과 여부를 기록해요.",
        doneCriteriaKo: "완료 기준 (Done): 전후 리드타임 비교표 1행 및 다음 주 유지/폐기 판정 완료",
      },
    ]),
    preservedUrls: bundle.preservedUrls,
    recommendedForUser: options?.preferredLensId === "practical-playbook",
  };

  const scannedAxes = scanFiveBlindSpotAxes(bundle, decon);
  const chosenAxis =
    (options?.blindSpotAxisOverride
      ? scannedAxes.find((item) => item.axis === options.blindSpotAxisOverride)
      : scannedAxes.find((item) => item.axis === "maintenance-debt")) ?? scannedAxes[0]!;

  let missedHeadline = chosenAxis.headlineKo;
  let missedAxis = chosenAxis.axis;
  let missedAngle = chosenAxis.summaryKo;
  let orthogonalityPivoted = false;

  if (computeHeadlineOverlapRatio(contrarianCard.headlineKo, missedHeadline) >= 0.45) {
    const fallbackAxis = scannedAxes.find(
      (item) =>
        item.axis !== chosenAxis.axis &&
        computeHeadlineOverlapRatio(contrarianCard.headlineKo, item.headlineKo) < 0.45,
    );
    missedHeadline =
      fallbackAxis?.headlineKo ??
      "국내 협업 팀이 2차 파급효과인 검수 대기열과 저작권 정합성을 놓치는 지점";
    missedAxis = fallbackAxis?.axis ?? "local-market-asymmetry";
    missedAngle = fallbackAxis?.summaryKo ?? chosenAxis.summaryKo;
    orthogonalityPivoted = true;
  }

  const missedCard: FreshIdeaLensCardV2 = {
    id: "what-they-missed",
    indexTag: "05",
    labelKo: "놓친 사각지대",
    labelEn: "What They Missed",
    headlineKo: missedHeadline,
    angleKo: missedAngle,
    effortTagKo: "30분 구조 분석",
    blindSpotAxis: missedAxis,
    regulatedSafetyNoteKo,
    orthogonalityPivoted,
    lowDensityReinforcementKo,
    preservedUrls: bundle.preservedUrls,
    recommendedForUser: options?.preferredLensId === "what-they-missed",
  };

  return Object.freeze([contrarianCard, storyCard, dataCard, playbookCard, missedCard]);
}

function withExtendedSafety(
  bundle: MultiSourceIngestionBundle,
  card: FreshIdeaLensCardV2,
): FreshIdeaLensCardV2 {
  const safety = resolveRegulatedSafetyNoteKo(bundle);
  if (!safety) return Object.freeze(card);
  return Object.freeze({
    ...card,
    angleKo: `${card.angleKo} ${safety}`.trim(),
    regulatedSafetyNoteKo: safety,
  });
}

export const EXTENDED_LENS_PACK: readonly ExtendedLensDefinition[] = Object.freeze([
  {
    id: "historical-parallel",
    indexTag: "06",
    labelKo: "역사적 평행이론",
    labelEn: "Historical Parallel",
    bestForSourceKinds: ["article", "multi-doc", "newsletter-bundle"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "historical-parallel",
        indexTag: "06",
        labelKo: "역사적 평행이론",
        labelEn: "Historical Parallel",
        headlineKo: `${b.primaryTopic} 전환기가 DTP·컨테이너 표준화 초기와 닮은 구조`,
        angleKo: `과거 산업 전환기에도 승자는 도구 제작사가 아니라 표준 포맷과 검수 규격을 선점한 쪽이었어요. ${d.boundaryConditionKo}`,
        effortTagKo: "35분 비교 칼럼",
        falsifiableBoundaryKo:
          "단일 1인 실험 단계에서는 비정형 실험이 유리하지만 다인원 납품 체제로 넘어가는 순간 표준 규격 선점이 성과를 가른다.",
        fourBeatArcKo: Object.freeze([
          "과거 전환기: 신기술 초기마다 개별 도구가 난립하며 호환 비용이 폭증했다",
          "구조적 분기점: 속도를 뽐낸 팀보다 입출력 규격과 검수 기준을 통일한 팀이 시장을 장악했다",
          `현재 평행 구조: ${b.primaryTopic} 역시 기능 경쟁보다 공정 간 핸드오프 규격이 진짜 병목이다`,
          "실무 적용 원칙: 도구 종속 설정 대신 포맷·선굵기·레이어 명명 기준선부터 먼저 잠근다",
        ] as const),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "failure-autopsy",
    indexTag: "07",
    labelKo: "안티 패턴 부검",
    labelEn: "Failure Autopsy",
    bestForSourceKinds: ["changelog-pr", "meeting-transcript", "self-past-post"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "failure-autopsy",
        indexTag: "07",
        labelKo: "안티 패턴 부검",
        labelEn: "Failure Autopsy",
        headlineKo: `${b.primaryTopic} 조언을 어설프게 따라 하다 마감 직전 무너지는 3가지 패턴`,
        angleKo: `${d.survivorshipBiasNoteKo} 기준선 미고정, 예외 케이스 방치, 사후 검수 누락이 연쇄 붕괴를 불러요.`,
        effortTagKo: "25분 실패 부검",
        falsifiableBoundaryKo:
          "사전 샘플 1컷 파일럿 없이 전 회차에 일괄 적용할 때 마감 직전 재작업 위험이 급증한다.",
        playbookStepsKo: Object.freeze([
          {
            actionKo: "실패 징후 격리: 최근 반려된 작업물에서 반복된 오류 유형 1순위만 분리해요.",
            doneCriteriaKo: "완료 기준 (Done): 오류 재현 사례 2건과 발생 공정 단계 기록 완료",
          },
          {
            actionKo: "안전핀 삽입: 본 작업 진입 전에 핵심 규격 이탈을 막는 3항목 프리플라이트를 걸어요.",
            doneCriteriaKo: "완료 기준 (Done): 핸드오프 직전 자동/수동 점검 항목 3개 고정",
          },
          {
            actionKo: "롤백 경로 확보: 예외 장면 발생 시 즉시 복귀할 수 있는 기준 레이어 사본을 남겨요.",
            doneCriteriaKo: "완료 기준 (Done): 비파괴 원본 그룹 보존 규칙 팀 공지 완료",
          },
        ]),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "cross-domain-analogy",
    indexTag: "08",
    labelKo: "이종 산업 비유",
    labelEn: "Cross-Domain Analogy",
    bestForSourceKinds: ["visual-diagram", "slide-pdf", "article"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "cross-domain-analogy",
        indexTag: "08",
        labelKo: "이종 산업 비유",
        labelEn: "Cross-Domain Analogy",
        headlineKo: `항공기 이륙 전 체크리스트와 주방 브리게이드로 풀어낸 ${b.primaryTopic} 작동 원리`,
        angleKo: `${d.invertedMetaphorKo} 전문 주방이 피크 타임에 레시피를 즉흥 변경하지 않듯, 창작 공정도 사전 준비와 실행을 분리해야 해요.`,
        effortTagKo: "20분 비유 에세이",
        falsifiableBoundaryKo:
          "탐색적 컨셉 스케치 구간에서는 즉흥 변주가 유효하나 본 마감 라인에서는 사전 세팅 분리가 필수다.",
        fourBeatArcKo: Object.freeze([
          "타 산업 원칙: 파인다이닝 주방은 영업 시작 전에 재료 계량과 동선 세팅을 끝낸다",
          "창작 현장의 착시: 마감 중반에 브러시·조명·규격을 즉흥 탐색하며 실행 리듬을 끊는다",
          `원리 치환: ${b.primaryTopic}의 세팅 단계와 본 작화·집필 단계를 시간적으로 완전히 분리한다`,
          "현장 정착: 시작 첫 15분 세팅 잠금만으로 본 작업 중 의사결정 피로를 절반 이하로 줄인다",
        ] as const),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "three-year-backcast",
    indexTag: "09",
    labelKo: "3년 뒤 미래 역산",
    labelEn: "3-Year Backcast",
    bestForSourceKinds: ["newsletter-bundle", "multi-doc", "youtube-transcript"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "three-year-backcast",
        indexTag: "09",
        labelKo: "3년 뒤 미래 역산",
        labelEn: "3-Year Backcast",
        headlineKo: `2029년 시점에서 되돌아보면 지금 ${b.primaryTopic} 논쟁의 80%는 과도기 소음이다`,
        angleKo: `3년 뒤 기본 인프라가 된 상태에서 살아남는 경쟁력은 툴 숙련도가 아니라 ${d.concreteBehaviorTerms[0] ?? "품질 기준선 설계"} 역량이에요.`,
        effortTagKo: "30분 전망 글",
        falsifiableBoundaryKo:
          "단기 유행 기능 단축키는 12개월 내 대체되지만 팀 고유의 연출·검수 기준선 데이터는 3년 뒤에도 복리 자산으로 남는다.",
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "unit-economics",
    indexTag: "10",
    labelKo: "비용·단위경제 해부",
    labelEn: "Unit Economics Lens",
    bestForSourceKinds: ["sheet-csv", "slide-pdf"],
    buildCard: (b) =>
      withExtendedSafety(b, {
        id: "unit-economics",
        indexTag: "10",
        labelKo: "비용·단위경제 해부",
        labelEn: "Unit Economics Lens",
        headlineKo: `도입 라이선스 비용보다 4배 크게 작용하는 ${b.primaryTopic} 전환·재교육 단위경제`,
        angleKo: `겉으로 보이는 구독료보다 팀원 1인당 학습 곡선과 초기 4주간의 산출량 저하를 손익분기점 계산식에 넣어야 정확한 ROI가 나와요.`,
        effortTagKo: "40분 재무 분석",
        falsifiableBoundaryKo:
          "초기 4주 재교육 손실 시간보다 주간 반복 절감 시간이 커지는 회차부터 실질 순이익 구간에 진입한다.",
        retrievalPlaceholdersKo: Object.freeze(["[팀원 1인당 시간당 인건비(원) 및 초기 적응 기간(주)]"]),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "myth-vs-reality",
    indexTag: "11",
    labelKo: "초심자 오해 교정",
    labelEn: "Myth vs. Reality",
    bestForSourceKinds: ["community-comments", "youtube-transcript"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "myth-vs-reality",
        indexTag: "11",
        labelKo: "초심자 오해 교정",
        labelEn: "Myth vs. Reality",
        headlineKo: `${b.primaryTopic} 입문자가 가장 먼저 믿었다가 3개월 뒤 버리는 오해 3가지`,
        angleKo: `${d.unspokenAssumptionsKo[0]}와 현장 실무의 실제 제약 조건을 1:1 대조해 시행착오 기간을 줄여요.`,
        effortTagKo: "20분 대조표",
        falsifiableBoundaryKo:
          "튜토리얼 단일 예제와 주간 연속 납품 현장의 조건 차이를 구분하지 않으면 3개월 내 재세팅 비용이 발생한다.",
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "workflow-stack",
    indexTag: "12",
    labelKo: "실전 도구 파이프라인",
    labelEn: "Workflow & Stack",
    bestForSourceKinds: ["changelog-pr", "visual-diagram"],
    buildCard: (b) =>
      withExtendedSafety(b, {
        id: "workflow-stack",
        indexTag: "12",
        labelKo: "실전 도구 파이프라인",
        labelEn: "Workflow & Stack",
        headlineKo: `${b.primaryTopic} 개념을 내일 업무에 바로 꽂는 최소 도구 조합과 핸드오프 규칙`,
        angleKo: `거창한 올인원 교체 대신 입력·검증·배포 3단계 경계에 가벼운 자동 검수 게이트만 끼워 넣는 실전 스택을 정리해요.`,
        effortTagKo: "30분 스택 가이드",
        falsifiableBoundaryKo:
          "기존 주력 도구를 유지한 채 핸드오프 입출력 포맷만 고정해도 재작업의 과반이 줄어든다.",
        playbookStepsKo: Object.freeze([
          {
            actionKo: "입력 포맷 단일화: 파일 명명·해상도·레이어 폴더 트리를 1장 템플릿으로 고정해요.",
            doneCriteriaKo: "완료 기준 (Done): 신규 작업 생성용 기본 템플릿 파일 1종 배포",
          },
          {
            actionKo: "중간 검수 자동화: 다음 담당자에게 넘기기 전 필수 체크 3항목 통과 여부를 표시해요.",
            doneCriteriaKo: "완료 기준 (Done): 핸드오프 체크 배지 누락 건수 0건 확인",
          },
          {
            actionKo: "출고 패키지 검증: 최종 내보내기 직전 모바일 가독성과 권리 출처 목록을 스캔해요.",
            doneCriteriaKo: "완료 기준 (Done): 출고 직전 수정 회귀 횟수 전주 대비 감소 기록",
          },
        ]),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "uncomfortable-tradeoff",
    indexTag: "13",
    labelKo: "윤리·역량 트레이드오프",
    labelEn: "Uncomfortable Trade-off",
    bestForSourceKinds: ["article", "community-comments"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "uncomfortable-tradeoff",
        indexTag: "13",
        labelKo: "윤리·역량 트레이드오프",
        labelEn: "Uncomfortable Trade-off",
        headlineKo: `${b.primaryTopic} 자동화로 속도를 얻는 대신 팀이 조용히 잃어가는 주니어 기본기`,
        angleKo: `${d.secondOrderChainKo} 단기 효율을 높일수록 기초 판단력을 훈련할 기회가 줄어드는 역설을 정면으로 짚어요.`,
        effortTagKo: "35분 성찰 칼럼",
        falsifiableBoundaryKo:
          "반복 밑작업은 위임하되 핵심 연출·구조 판단 구간에 의도적 수동 리뷰 슬롯을 남겨야 팀 역량 퇴화를 막는다.",
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "scale-10x-01x",
    indexTag: "14",
    labelKo: "10x·0.1x 스케일 실험",
    labelEn: "10x / 0.1x Scale Test",
    bestForSourceKinds: ["meeting-transcript", "self-past-post", "sheet-csv"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "scale-10x-01x",
        indexTag: "14",
        labelKo: "10x·0.1x 스케일 실험",
        labelEn: "10x / 0.1x Scale Test",
        headlineKo: `1인 제작실(0.1x)과 50인 스튜디오(10x)에서 ${b.primaryTopic} 법칙이 정반대로 뒤집히는 순간`,
        angleKo: `${d.boundaryConditionKo} 규모가 10배 커지면 의사소통 비용이, 10분의 1로 줄면 의사결정 속도가 승부를 갈라요.`,
        effortTagKo: "25분 스케일 분석",
        falsifiableBoundaryKo:
          "인원 5명 미만에서는 경량 자율 규칙이, 15명 이상 분업 라인에서는 명문화된 표준 게이트가 더 높은 산출 효율을 낸다.",
        preservedUrls: b.preservedUrls,
      }),
  },
]);

export function recommendExtendedLensSwap(
  bundle: MultiSourceIngestionBundle,
): LensSwapRecommendation {
  if (bundle.sourceKindTags.includes("sheet-csv") || bundle.sourceKindTags.includes("slide-pdf")) {
    return Object.freeze({
      replaceCoreLensId: "personal-story-hook",
      withExtendedLensId: "unit-economics",
      rationaleKo: "정량 표·보고서 소스이므로 경험담 대신 비용·단위경제 해부(10) 렌즈 결합이 설득력이 높아요.",
    });
  }
  if (bundle.sourceKindTags.includes("changelog-pr") || bundle.sourceKindTags.includes("meeting-transcript")) {
    return Object.freeze({
      replaceCoreLensId: "personal-story-hook",
      withExtendedLensId: "failure-autopsy",
      rationaleKo: "릴리즈 로그·회의록은 안티 패턴 부검(07) 렌즈로 실무 리스크를 짚을 때 반응이 좋아요.",
    });
  }
  if (bundle.sourceKindTags.includes("community-comments") || bundle.sourceKindTags.includes("youtube-transcript")) {
    return Object.freeze({
      replaceCoreLensId: "what-they-missed",
      withExtendedLensId: "myth-vs-reality",
      rationaleKo: "댓글·자막 소스는 초심자 오해 교정(11) 렌즈로 현장 오해를 바로잡을 때 공유율이 높아요.",
    });
  }
  return Object.freeze({
    replaceCoreLensId: "what-they-missed",
    withExtendedLensId: "scale-10x-01x",
    rationaleKo: "일반 아티클은 10x·0.1x 스케일 실험(14)을 덧붙이면 조직 규모별 적용 경계가 선명해져요.",
  });
}

export function buildExtendedLensCardById(
  extendedLensId: ExtendedLensId,
  bundle: MultiSourceIngestionBundle,
  decon: ThesisDeconstructionResult,
): FreshIdeaLensCardV2 {
  const def =
    EXTENDED_LENS_PACK.find((item) => item.id === extendedLensId) ?? EXTENDED_LENS_PACK[0]!;
  return def.buildCard(bundle, decon);
}

export function applyExtendedLensSwap(
  coreLenses: readonly FreshIdeaLensCardV2[],
  swap: LensSwapRecommendation,
  bundle: MultiSourceIngestionBundle,
  decon: ThesisDeconstructionResult,
): readonly FreshIdeaLensCardV2[] {
  const others = coreLenses.filter((lens) => lens.id !== swap.replaceCoreLensId);
  let replacement = buildExtendedLensCardById(swap.withExtendedLensId, bundle, decon);
  const collides = others.some(
    (other) => computeHeadlineOverlapRatio(other.headlineKo, replacement.headlineKo) >= 0.45,
  );

  if (collides) {
    for (const candidateDef of EXTENDED_LENS_PACK) {
      if (candidateDef.id === swap.withExtendedLensId) continue;
      const alt = candidateDef.buildCard(bundle, decon);
      const altCollides = others.some(
        (other) => computeHeadlineOverlapRatio(other.headlineKo, alt.headlineKo) >= 0.45,
      );
      if (!altCollides) {
        replacement = Object.freeze({ ...alt, orthogonalityPivoted: true });
        break;
      }
    }
  }

  return Object.freeze(
    coreLenses.map((lens) => (lens.id === swap.replaceCoreLensId ? replacement : lens)),
  );
}
