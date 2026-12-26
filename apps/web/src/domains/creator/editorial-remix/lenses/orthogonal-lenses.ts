/**
 * Core 5 Lenses Precision Upgrade & 9-Lens Extended Pack + Orthogonality Auto-Pivot (REQ-031 ~ REQ-050, REQ-083, REQ-090).
 */

import type {
  AnyLensId,
  CoreLensId,
  ExtendedLensId,
  FreshIdeasSourceKind,
} from "../contracts";
import type { FreshIdeasEpisodeTelemetrySnapshot } from "../pacing/episode-cut-telemetry";
import { EXTENDED_LENS_PACK } from "./extended-lenses";
import type {
  MultiSourceIngestionBundle,
  ThesisDeconstructionResult,
} from "./source-thesis-deconstruct";
import type { MultimodalStructuralAnchors } from "./multimodal-anchors";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export { EXTENDED_LENS_PACK };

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

const DECORATIVE_EMOJI_STRIP_RE = /[🔥📖📊✅🎯💡\u2728🚀🎉]/gu;
const HEADLINE_TOKEN_RE = /[가-힣a-z0-9]{2,}/g;
const HEADLINE_STOP_WORDS = new Set([
  "이유",
  "방법",
  "기준",
  "실무",
  "구조",
  "전환",
  "과정",
  "위한",
  "대한",
]);
const HEADLINE_TOKEN_CACHE_LIMIT = 512;
const headlineTokenCache = new Map<string, ReadonlySet<string>>();

export function bindPersonalExperienceToLensCard(
  lens: FreshIdeaLensCardV2,
  experienceNoteKo?: string,
): FreshIdeaLensCardV2 {
  const raw = experienceNoteKo ?? "";
  if (lens.id !== "personal-story-hook" || !raw) return lens;
  const cleaned = raw.replace(DECORATIVE_EMOJI_STRIP_RE, "").trim();
  if (!cleaned) return lens;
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

export type RoiMatchedSignalId =
  | "numeric-telemetry"
  | "clash-assumption"
  | "vivid-experience"
  | "playbook-execution"
  | "blindspot-edge";

export interface FreshIdeasRoiRecommendation {
  readonly lensId: AnyLensId;
  readonly lensIndex: number;
  readonly indexTag: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly headlineKo: string;
  readonly reasonOneLineKo: string;
  readonly reasonOneLineEn: string;
  readonly matchedSignal: RoiMatchedSignalId;
}

export const CONTRARIAN_MODE_OPTIONS: readonly {
  readonly id: ContrarianIntensityMode;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "conditional-nuance", labelKo: "조건부 경계 세분화" },
  { id: "root-cause-flip", labelKo: "근본 원인 역전" },
  { id: "priority-inversion", labelKo: "실행 우선순위 전복" },
]);

const EXTENDED_LENS_BY_ID: ReadonlyMap<ExtendedLensId, ExtendedLensDefinition> = new Map(
  EXTENDED_LENS_PACK.map((item) => [item.id, item]),
);

function tokenizeKoreanEn(text: string): ReadonlySet<string> {
  const cached = headlineTokenCache.get(text);
  if (cached) return cached;

  const matches = text.toLocaleLowerCase("ko-KR").match(HEADLINE_TOKEN_RE);
  const tokenSet = new Set<string>();
  if (matches) {
    for (let i = 0; i < matches.length; i += 1) {
      const tok = matches[i]!;
      if (!HEADLINE_STOP_WORDS.has(tok)) {
        tokenSet.add(tok);
      }
    }
  }
  if (headlineTokenCache.size >= HEADLINE_TOKEN_CACHE_LIMIT) {
    const oldest = headlineTokenCache.keys().next().value;
    if (oldest !== undefined) headlineTokenCache.delete(oldest);
  }
  headlineTokenCache.set(text, tokenSet);
  return tokenSet;
}

export function computeHeadlineOverlapRatio(a: string, b: string): number {
  const setA = tokenizeKoreanEn(a);
  if (a === b) return setA.size === 0 ? 0 : 1;
  const setB = tokenizeKoreanEn(b);
  if (setA.size === 0 && setB.size === 0) return 0;

  const [smaller, larger] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  let intersection = 0;
  for (const token of smaller) {
    if (larger.has(token)) intersection += 1;
  }
  const unionSize = setA.size + setB.size - intersection;
  if (unionSize === 0) return 0;
  return Number((intersection / unionSize).toFixed(3));
}

function resolveRegulatedSafetyNoteKo(bundle: MultiSourceIngestionBundle): string | undefined {
  if (bundle.regulatedDomain === "none") return undefined;
  return `민감 도메인(${bundle.regulatedDomain}) 안전선 적용: 의학적·법률적·투자 자문 단정을 배제하고 제도·운영 절차의 조건부 한계만 다뤄요.`;
}

const IP_SIGNAL_RE = /저작권|라이선스|판권|트레이닝|초상권|cc0|계약/;
const COST_SIGNAL_RE = /비용|단가|예산|시간|인건비|구독료|마진/;
const ORG_SIGNAL_RE = /승인|결재|어시|협업|팀장|담당자|회의/;

export function scanFiveBlindSpotAxes(
  bundle: MultiSourceIngestionBundle,
  decon: ThesisDeconstructionResult,
): readonly BlindSpotAxisFinding[] {
  const topic = bundle.primaryTopic;
  const text = bundle.normalizedBodyText.toLocaleLowerCase("ko-KR");
  const hasIpSignal = IP_SIGNAL_RE.test(text);
  const hasCostSignal = COST_SIGNAL_RE.test(text);
  const hasOrgSignal = ORG_SIGNAL_RE.test(text);

  const raw: BlindSpotAxisFinding[] = [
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

  raw.sort((a, b) => b.score100 - a.score100);
  return Object.freeze(raw);
}

const DEFAULT_PLAYBOOK_STEPS = Object.freeze([
  Object.freeze({
    actionKo: "30분 진단: 최근 완료한 작업물 3건에서 가장 오래 걸린 수정 구간 1곳만 표시해요.",
    doneCriteriaKo: "완료 기준 (Done): 반복 병목 Top 1과 평균 소요시간(분) 메모 1장 확보",
  }),
  Object.freeze({
    actionKo: "기준선 잠금: 팀 내 임의 변형이 잦은 핵심 규격·톤 파라미터 2개만 기본값으로 고정해요.",
    doneCriteriaKo: "완료 기준 (Done): 팀 공용 프리셋 또는 5줄 체크리스트 문서 저장",
  }),
  Object.freeze({
    actionKo: "1회 파일럿 검증: 다음 1건에 새 규칙을 적용해 수정 횟수와 검수 통과 여부를 기록해요.",
    doneCriteriaKo: "완료 기준 (Done): 전후 리드타임 비교표 1행 및 다음 주 유지/폐기 판정 완료",
  }),
]);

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
      : tabularBadge || "[측정 필요: 최근 4주간 팀 1인당 주간 수정 소요시간 중앙값(분)]";

  const contrarianHeadlineByMode: Record<ContrarianIntensityMode, string> = {
    "conditional-nuance": `${topic} 원칙이 5인 소팀에서는 통하지만 다중 분업 단계에서 역효과를 내는 경계선`,
    "root-cause-flip": `${topic}의 발목을 잡는 건 기능 부족이 아니라 검증 없는 파라미터 과잉이다`,
    "priority-inversion": `${topic} 속도를 높이려 하기 전에 검수 기준선부터 잠가야 재작업이 멈춘다`,
  };

  const contrarianAngleByMode: Record<ContrarianIntensityMode, string> = {
    "conditional-nuance": `무조건적인 찬반 대신 팀 규모와 숙련도 경계를 세분화해요. ${decon.boundaryConditionKo}`,
    "root-cause-flip": `흔히 기능을 더 얹으면 해결된다고 보지만 실제 병목은 ${decon.concreteBehaviorTerms[0] ?? "공정 간 핸드오프"}에 있어요. ${decon.boundaryConditionKo}`,
    "priority-inversion": resolveJosa`실행 순서를 뒤집어 산출량 확대보다 검수 반려 기준 합의를 첫 단계에 배치해요. ${decon.logicalLeapKo}을(를) 먼저 교정해요.`,
  };

  const regulatedSafetyNoteKo = resolveRegulatedSafetyNoteKo(bundle);

  const contrarianCard: FreshIdeaLensCardV2 = Object.freeze({
    id: "contrarian-take",
    indexTag: "01",
    labelKo: "통념 뒤집기",
    labelEn: "Contrarian Take",
    headlineKo: contrarianHeadlineByMode[effectiveContrarianMode],
    angleKo: regulatedSafetyNoteKo
      ? `${contrarianAngleByMode[effectiveContrarianMode]} ${regulatedSafetyNoteKo}`
      : contrarianAngleByMode[effectiveContrarianMode],
    effortTagKo: "15분 단문 · 40분 칼럼",
    contrarianMode: effectiveContrarianMode,
    falsifiableBoundaryKo: decon.boundaryConditionKo,
    regulatedSafetyNoteKo,
    lowDensityReinforcementKo,
    preservedUrls: bundle.preservedUrls,
    recommendedForUser: options?.preferredLensId === "contrarian-take",
  });

  const rawStoryCard: FreshIdeaLensCardV2 = Object.freeze({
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
  });
  const storyCard = bindPersonalExperienceToLensCard(rawStoryCard, options?.personalExperienceNoteKo);

  const lowDensitySkipNoteKo = isLowDensity
    ? "원문이 짧은 인용구라 무리한 외부 통계 추정을 생략하고, 내일 당장 직접 측정할 수 있는 현장 관찰 지표 2건으로 전환했어요."
    : undefined;

  const dataCard: FreshIdeaLensCardV2 = bundle.isDataHeavy
    ? Object.freeze({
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
          "[측정 필요: 지난 분기 동일 공정 투입 인원 수 및 주당 수정 횟수 중앙값]",
        ]),
        preservedUrls: bundle.preservedUrls,
        recommendedForUser: options?.preferredLensId === "data-evidence-angle",
      })
    : Object.freeze({
        id: "data-evidence-angle",
        indexTag: "03",
        labelKo: "데이터 검증",
        labelEn: "Data & Evidence",
        headlineKo: `감각적 논쟁 대신 주간 수정 리드타임과 검수 반려율로 검증하는 ${topic} 효율`,
        angleKo: resolveJosa`${decon.logicalLeapKo}을(를) 바로잡기 위해 실제 측정 지표(${metricsText})를 전후 대조해요. 표본 조건과 팀 규모 차이를 분리해 상관관계 왜곡을 차단해요.`,
        effortTagKo: "35분 리서치·지표",
        dataFlipToMicroStory: false,
        regulatedSafetyNoteKo,
        lowDensitySkipNoteKo,
        retrievalPlaceholdersKo: Object.freeze([
          "[측정 필요: 최근 4주간 팀 1인당 컷·작업 단위 리터칭 소요시간 중앙값(분)]",
          "[측정 필요: 최근 1개 분기 검수 1차 반려율(%) 및 재작업 리드타임(시간)]",
        ]),
        preservedUrls: bundle.preservedUrls,
        recommendedForUser: options?.preferredLensId === "data-evidence-angle",
      });

  const playbookCard: FreshIdeaLensCardV2 = Object.freeze({
    id: "practical-playbook",
    indexTag: "04",
    labelKo: "실전 플레이북",
    labelEn: "Practical Playbook",
    headlineKo: `전사 결재 없이 오늘 오후 30분 안에 끝내는 ${topic} 기준선 점검표`,
    angleKo: isLowDensity
      ? "개인 또는 소팀 권한으로 당장 실행해 산출물을 손에 쥐는 3단계 실행안이에요. 짧은 원문의 공백을 메우기 위해 단계별 실패 역지표를 함께 제시해요."
      : "개인 또는 소팀 권한으로 당장 실행해 산출물을 손에 쥐는 3단계 실행안이에요.",
    effortTagKo: "25분 실전 가이드",
    regulatedSafetyNoteKo,
    lowDensityReinforcementKo,
    playbookStepsKo: DEFAULT_PLAYBOOK_STEPS,
    preservedUrls: bundle.preservedUrls,
    recommendedForUser: options?.preferredLensId === "practical-playbook",
  });

  const scannedAxes = scanFiveBlindSpotAxes(bundle, decon);
  const targetAxisId = options?.blindSpotAxisOverride ?? "maintenance-debt";
  const chosenAxis = scannedAxes.find((item) => item.axis === targetAxisId) ?? scannedAxes[0]!;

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

  const missedCard: FreshIdeaLensCardV2 = Object.freeze({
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
  });

  return Object.freeze([contrarianCard, storyCard, dataCard, playbookCard, missedCard]);
}

const ROI_CLASH_RE = /하지만|그러나|역설|반면|충돌|문제는|원인은|반박/;
const ROI_STORY_RE = /현장|마감 직전|회고|경험|겪|고민|감정선|인터뷰/;

export function recommendHighestRoiLens(
  lenses: readonly FreshIdeaLensCardV2[],
  deconstruction: ThesisDeconstructionResult,
  anchors?: MultimodalStructuralAnchors | null,
  telemetry?: FreshIdeasEpisodeTelemetrySnapshot | null,
): FreshIdeasRoiRecommendation {
  const poolLen = Math.min(5, lenses.length);
  const findIdx = (id: CoreLensId, fallback: number): number => {
    for (let i = 0; i < poolLen; i += 1) {
      if (lenses[i]!.id === id) return i;
    }
    return Math.min(fallback, Math.max(0, poolLen - 1));
  };

  const idxContrarian = findIdx("contrarian-take", 0);
  const idxStory = findIdx("personal-story-hook", 1);
  const idxData = findIdx("data-evidence-angle", 2);
  const idxPlaybook = findIdx("practical-playbook", 3);
  const idxMissed = findIdx("what-they-missed", 4);

  const thesisCorpus = `${deconstruction.coreThesisKo} ${deconstruction.unspokenAssumptionsKo[0]} ${deconstruction.unspokenAssumptionsKo[1]} ${deconstruction.logicalLeapKo} ${deconstruction.elevatedCaveatKo}`;

  let scoreContrarian = 12;
  if (anchors?.speakerClashSummaryKo) scoreContrarian += 36;
  if ((anchors?.readerObjections.length ?? 0) > 0) scoreContrarian += 30;
  if ((anchors?.releaseBreakdown?.breakingCount ?? 0) > 0) scoreContrarian += 24;
  if (anchors?.pivotChapter?.isPivot) scoreContrarian += 22;
  if (ROI_CLASH_RE.test(thesisCorpus)) scoreContrarian += 16;

  let scoreStory = 8;
  const storyCard = lenses[idxStory];
  if (storyCard?.boundExperienceKo) scoreStory += 60;
  if (telemetry && !telemetry.isEmptyDocument && (telemetry.averageDialogueCharsPerCut ?? 0) >= 28) {
    scoreStory += 26;
  }
  if ((anchors?.chapters.length ?? 0) > 0 && !anchors?.pivotChapter?.isPivot) scoreStory += 16;
  if (ROI_STORY_RE.test(thesisCorpus)) scoreStory += 14;

  let scoreData = 9;
  if (anchors?.tabular) scoreData += 50;
  if (telemetry && !telemetry.isEmptyDocument && telemetry.cutCount > 0) scoreData += 40;
  if (deconstruction.logicalLeapKo.includes("관찰된 수치(")) scoreData += 22;
  if (lenses[idxData]?.dataFlipToMicroStory) scoreData += 10;

  let scorePlaybook = 11;
  if ((anchors?.diagramFlows.length ?? 0) > 0) scorePlaybook += 46;
  if ((anchors?.releaseItems.length ?? 0) >= 2 && (anchors?.releaseBreakdown?.breakingCount ?? 0) === 0) {
    scorePlaybook += 30;
  }
  if (deconstruction.densityTier === "low-density") scorePlaybook += 34;
  if (telemetry?.isEmptyDocument) scorePlaybook += 20;

  let scoreMissed = 10;
  const missedCard = lenses[idxMissed];
  if (missedCard?.blindSpotAxis === "legal-ip-risk" || Boolean(lenses[0]?.regulatedSafetyNoteKo)) {
    scoreMissed += 52;
  }
  if (anchors?.temporalRefreshSummaryKo) scoreMissed += 42;
  if (
    telemetry &&
    !telemetry.isEmptyDocument &&
    ((telemetry.bg3dCutPercent ?? 0) >= 50 || (telemetry.silentActionCutPercent ?? 0) >= 45)
  ) {
    scoreMissed += 34;
  }
  if (missedCard?.orthogonalityPivoted) scoreMissed += 12;

  const candidates: readonly {
    readonly lensIndex: number;
    readonly score: number;
    readonly matchedSignal: RoiMatchedSignalId;
    readonly reasonOneLineKo: string;
    readonly reasonOneLineEn: string;
  }[] = [
    {
      lensIndex: idxData,
      score: scoreData,
      matchedSignal: "numeric-telemetry",
      reasonOneLineKo: anchors?.tabular
        ? `정량 표(${anchors.tabular.headers.slice(0, 2).join("·")}) 실측 앵커가 있어 03번 실측 근거 확장이 가장 즉각적인 설득력을 냅니다.`
        : telemetry && !telemetry.isEmptyDocument
          ? `열린 원고 ${telemetry.cutCount}컷 실측 데이터가 연결되어 03번 데이터 검증 각도의 즉각 ROI가 가장 높습니다.`
          : "관찰된 수치와 표본 경계가 확보되어 03번 데이터 검증 각도로 바로 확장할 때 설득력이 가장 높습니다.",
      reasonOneLineEn: anchors?.tabular
        ? `Structured table anchors (${anchors.tabular.dataRowCount} rows) give Lens 03 Data & Evidence the fastest proof-backed ROI.`
        : telemetry && !telemetry.isEmptyDocument
          ? `Live episode metrics (${telemetry.cutCount} measured cuts) make Lens 03 Data & Evidence the highest-leverage next move.`
          : "Observed metrics are present, making Lens 03 Data & Evidence the highest immediate ROI angle.",
    },
    {
      lensIndex: idxContrarian,
      score: scoreContrarian,
      matchedSignal: "clash-assumption",
      reasonOneLineKo: anchors?.speakerClashSummaryKo
        ? `화자 관점 충돌(${anchors.speakerClashSummaryKo})이 포착되어 01번 통념 뒤집기 각도의 주목도와 전환력이 가장 높습니다.`
        : (anchors?.readerObjections.length ?? 0) > 0
          ? `현장 질문·반론 ${anchors!.readerObjections.length}건이 감지되어 01번 통념 뒤집기 확장이 가장 빠른 공감 반전을 만듭니다.`
          : "원문 속 숨은 전제와 실행 우선순위 충돌이 뚜렷해 01번 통념 뒤집기 각도의 즉각 ROI가 가장 높습니다.",
      reasonOneLineEn: anchors?.speakerClashSummaryKo
        ? "Direct speaker tension makes Lens 01 Contrarian Take the sharpest high-leverage angle to expand first."
        : "Strong assumption tension makes Lens 01 Contrarian Take the highest immediate ROI angle.",
    },
    {
      lensIndex: idxStory,
      score: scoreStory,
      matchedSignal: "vivid-experience",
      reasonOneLineKo: storyCard?.boundExperienceKo
        ? "직접 바인딩한 현장 경험이 반영되어 02번 경험담 오프닝을 바로 초안화할 때 독자 완독률이 가장 높습니다."
        : "구체적인 현장 마찰과 대사 리듬이 뚜렷해 02번 경험담 오프닝으로 확장할 때 체감 몰입이 가장 빠릅니다.",
      reasonOneLineEn: storyCard?.boundExperienceKo
        ? "Your bound field experience makes Lens 02 Personal Story Hook the strongest high-trust draft to ship next."
        : "Vivid friction cues make Lens 02 Personal Story Hook the highest immediate ROI angle.",
    },
    {
      lensIndex: idxPlaybook,
      score: scorePlaybook,
      matchedSignal: "playbook-execution",
      reasonOneLineKo: (anchors?.diagramFlows.length ?? 0) > 0
        ? `공정 흐름(${anchors!.diagramFlows[0]})이 구조화되어 04번 실전 플레이북 체크리스트 확장이 오늘 바로 적용하기 가장 빠릅니다.`
        : deconstruction.densityTier === "low-density"
          ? "짧은 시드 원문이므로 통계 추정 대신 04번 30분 실전 플레이북으로 바로 실행안을 뽑는 ROI가 가장 높습니다."
          : "당장 오늘 적용할 단계별 완료 기준이 선명해 04번 실전 플레이북 각도의 즉각 실행 효율이 가장 높습니다.",
      reasonOneLineEn: (anchors?.diagramFlows.length ?? 0) > 0
        ? "Detected process flows make Lens 04 Practical Playbook the fastest checklist to ship today."
        : "Low-friction execution steps give Lens 04 Practical Playbook the highest immediate ROI.",
    },
    {
      lensIndex: idxMissed,
      score: scoreMissed,
      matchedSignal: "blindspot-edge",
      reasonOneLineKo: lenses[0]?.regulatedSafetyNoteKo || missedCard?.blindSpotAxis === "legal-ip-risk"
        ? "권리·민감 도메인 안전선 리스크가 감지되어 05번 놓친 사각지대 점검을 먼저 확장하는 편이 회귀 비용을 가장 크게 줄입니다."
        : anchors?.temporalRefreshSummaryKo
          ? `과거 시점(${anchors.temporalRefreshSummaryKo}) 격차가 커 05번 놓친 사각지대 각도의 차별화 ROI가 가장 높습니다.`
          : "고비중 3D·무대사 경계 구간과 2차 파급 부채가 커 05번 놓친 사각지대 확장이 완성도를 가장 크게 끌어올립니다.",
      reasonOneLineEn: lenses[0]?.regulatedSafetyNoteKo || missedCard?.blindSpotAxis === "legal-ip-risk"
        ? "IP or regulated-domain risk signals give Lens 05 What They Missed the highest risk-adjusted ROI."
        : "Critical boundary edge cases make Lens 05 What They Missed the highest immediate ROI angle.",
    },
  ];

  let winner = candidates[0]!;
  for (let i = 1; i < candidates.length; i += 1) {
    if (candidates[i]!.score > winner.score) {
      winner = candidates[i]!;
    }
  }
  const chosenLens = lenses[winner.lensIndex] ?? lenses[0]!;

  return Object.freeze({
    lensId: chosenLens.id,
    lensIndex: winner.lensIndex,
    indexTag: chosenLens.indexTag,
    labelKo: chosenLens.labelKo,
    labelEn: chosenLens.labelEn,
    headlineKo: chosenLens.headlineKo,
    reasonOneLineKo: winner.reasonOneLineKo,
    reasonOneLineEn: winner.reasonOneLineEn,
    matchedSignal: winner.matchedSignal,
  });
}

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
  const def = EXTENDED_LENS_BY_ID.get(extendedLensId) ?? EXTENDED_LENS_PACK[0]!;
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
