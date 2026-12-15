/**
 * Multi-Source / Multimodal Ingestion & Pre-Lens Thesis Deconstruction Engine (REQ-011 ~ REQ-030, REQ-070, REQ-083).
 */

import {
  classifySourceDensity,
  inferDefaultTargetPersona,
  type FreshIdeasSourceKind,
  type SourceDensityTier,
} from "../contracts";
import {
  extractMultimodalStructuralAnchors,
  type MultimodalStructuralAnchors,
} from "./multimodal-anchors";

export type RegulatedDomainCategory = "none" | "medical" | "legal" | "financial";

export interface FreshIdeasSourceItem {
  readonly id: string;
  readonly title: string;
  readonly kind: FreshIdeasSourceKind;
  readonly content: string;
  readonly url?: string;
  readonly authorOrSpeaker?: string;
  readonly publishedYear?: number;
}

export interface MultiSourceIngestionBundle {
  readonly primaryTopic: string;
  readonly primaryTitle: string;
  readonly targetPersonaKo: string;
  readonly densityTier: SourceDensityTier;
  readonly sourceCount: number;
  readonly preservedUrls: readonly string[];
  readonly isDataHeavy: boolean;
  readonly isMultiDoc: boolean;
  readonly isForeignContext: boolean;
  readonly regulatedDomain: RegulatedDomainCategory;
  readonly sharedConsensusKo: string;
  readonly directClashKo: string;
  readonly mutualBlindSpotKo: string;
  readonly topSoundbites: readonly string[];
  readonly extractedMetrics: readonly string[];
  readonly extractedSpeakers: readonly string[];
  readonly structuralAnchors: MultimodalStructuralAnchors;
  readonly normalizedBodyText: string;
  readonly sourceKindTags: readonly FreshIdeasSourceKind[];
}

export interface ThesisDeconstructionResult {
  readonly coreThesisKo: string;
  readonly unspokenAssumptionsKo: readonly [string, string];
  readonly logicalLeapKo: string;
  readonly stakeholderAsymmetryKo: string;
  readonly survivorshipBiasNoteKo: string;
  readonly secondOrderChainKo: string;
  readonly boundaryConditionKo: string;
  readonly invertedMetaphorKo: string;
  readonly elevatedCaveatKo: string;
  readonly concreteBehaviorTerms: readonly string[];
  readonly densityTier: SourceDensityTier;
}

const ABSTRACT_TO_CONCRETE_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/시너지|synergy/gi, "팀 간 핸드오프 대기시간 단축"],
  [/혁신|innovation/gi, "기존 병목 공정의 30% 이상 단축"],
  [/민첩성|agility/gi, "주 단위 가설 검증 및 배포 사이클"],
  [/얼라인먼트|alignment/gi, "우선순위 3개 합의 및 비핵심 중단"],
  [/오너십|ownership/gi, "단일 의사결정 담당자와 완료 기준 명시"],
  [/확장성|scalability/gi, "인원 2배 증원 시 재교육 없는 온보딩 규격"],
];

const METRICS_EXTRACT_RE =
  /\d+(?:[.,]\d+)?\s*(?:%|시간|분|초|일|주|개월|년|컷|화|배|명|원|달러|px|mm|fps|점|h|ms)/gi;
const TIMESTAMP_TAG_RE = /\[\d{1,2}:\d{2}(?::\d{2})?\]/g;
const SENTENCE_SPLIT_RE = /(?<=[.?!。])\s+|\n+/;
const DIGIT_RE = /\d/;
const CONTRAST_CUE_RE = /하지만|그러나|반면|오히려|문제는|원인은|역설|but|however|instead/i;
const FRICTION_CUE_RE = /절감|병목|실패|이탈|지연|대비|반려/;
const MEDICAL_DOMAIN_RE = /처방|진단|투약|임상|환자|수술|의료법|증상\s*치료/;
const LEGAL_DOMAIN_RE =
  /소송|판례|세무\s*조사|탈세|위법|법률\s*자문|공정거래|저작권\s*계약|라이선스\s*계약|계약\s*조항/;
const FINANCIAL_DOMAIN_RE =
  /레버리지|종목\s*추천|원금\s*보장|수익률\s*보장|공매도|파생상품|정산\s*수익률|수익\s*배분/;
const FOREIGN_KEYWORD_RE =
  /silicon\s+valley|us\s+market|fortune\s+500|yc\s+batch|미국\s*본사|해외\s*사례/i;
const HTTP_URL_RE = /^https?:\/\//i;

const FALLBACK_SOURCES: readonly FreshIdeasSourceItem[] = Object.freeze([
  Object.freeze({
    id: "fallback",
    title: "기본 원문",
    kind: "article" as const,
    content: "작업 공정의 속도와 품질 균형을 맞추는 실무 전략",
  }),
]);

const INGEST_CACHE_LIMIT = 64;
const ingestBundleCache = new Map<string, MultiSourceIngestionBundle>();
const deconstructWeakCache = new WeakMap<MultiSourceIngestionBundle, ThesisDeconstructionResult>();

function buildSourcesCacheKey(sources: readonly FreshIdeasSourceItem[]): string {
  if (sources.length === 1) {
    const s = sources[0]!;
    return `1\u0000${s.id}\u0000${s.kind}\u0000${s.title}\u0000${s.url ?? ""}\u0000${s.authorOrSpeaker ?? ""}\u0000${s.publishedYear ?? ""}\u0000${s.content}`;
  }
  let key = String(sources.length);
  for (let i = 0; i < sources.length; i += 1) {
    const s = sources[i]!;
    key += `\u0001${s.id}\u0000${s.kind}\u0000${s.title}\u0000${s.url ?? ""}\u0000${s.authorOrSpeaker ?? ""}\u0000${s.publishedYear ?? ""}\u0000${s.content}`;
  }
  return key;
}

function extractMetricsFromText(text: string): readonly string[] {
  const matches = text.match(METRICS_EXTRACT_RE);
  if (!matches || matches.length === 0) return Object.freeze([]);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < matches.length && unique.length < 8; i += 1) {
    const trimmed = matches[i]!.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      unique.push(trimmed);
    }
  }
  return Object.freeze(unique);
}

function extractTopSoundbites(text: string): readonly string[] {
  const cleaned = text.includes("[") ? text.replace(TIMESTAMP_TAG_RE, "") : text;
  const rawParts = cleaned.split(SENTENCE_SPLIT_RE);
  const scored: { sentence: string; score: number }[] = [];
  for (let i = 0; i < rawParts.length; i += 1) {
    const sentence = rawParts[i]!.trim();
    if (sentence.length < 16 || sentence.length > 180) continue;
    let score = 0;
    if (DIGIT_RE.test(sentence)) score += 3;
    if (CONTRAST_CUE_RE.test(sentence)) score += 4;
    if (FRICTION_CUE_RE.test(sentence)) score += 2;
    scored.push({ sentence, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return Object.freeze(scored.slice(0, 3).map((item) => item.sentence));
}

function detectRegulatedDomain(text: string): RegulatedDomainCategory {
  const lower = text.toLocaleLowerCase("ko-KR");
  if (MEDICAL_DOMAIN_RE.test(lower)) return "medical";
  if (LEGAL_DOMAIN_RE.test(lower)) return "legal";
  if (FINANCIAL_DOMAIN_RE.test(lower)) return "financial";
  return "none";
}

function detectForeignContext(text: string): boolean {
  let latinChars = 0;
  let hangulChars = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
      latinChars += 1;
    } else if (c >= 0xac00 && c <= 0xd7a3) {
      hangulChars += 1;
    }
  }
  if (latinChars >= 40 && latinChars > hangulChars * 0.45) return true;
  return FOREIGN_KEYWORD_RE.test(text);
}

export function ingestFreshIdeasSources(
  sources: readonly FreshIdeasSourceItem[],
): MultiSourceIngestionBundle {
  const safeSources = sources.length > 0 ? sources : FALLBACK_SOURCES;
  const cacheKey = buildSourcesCacheKey(safeSources);
  const cached = ingestBundleCache.get(cacheKey);
  if (cached) {
    ingestBundleCache.delete(cacheKey);
    ingestBundleCache.set(cacheKey, cached);
    return cached;
  }

  let combinedText = "";
  const urlSet = new Set<string>();
  const speakerSet = new Set<string>();
  const kindSet = new Set<FreshIdeasSourceKind>();
  let hasSheetOrDiagramKind = false;
  let hasSelfRemix = false;
  let hasComments = false;
  let hasChangelog = false;
  let hasNewsletter = false;
  let hasYoutube = false;
  let hasSlidePdf = false;
  let hasMeeting = false;
  let hasVisualDiagramKind = false;

  for (let i = 0; i < safeSources.length; i += 1) {
    const s = safeSources[i]!;
    combinedText += i === 0 ? `${s.title}\n${s.content}` : `\n\n${s.title}\n${s.content}`;
    const trimmedUrl = s.url?.trim();
    if (trimmedUrl && HTTP_URL_RE.test(trimmedUrl)) {
      urlSet.add(trimmedUrl);
    }
    const trimmedSpeaker = s.authorOrSpeaker?.trim();
    if (trimmedSpeaker) {
      speakerSet.add(trimmedSpeaker);
    }
    kindSet.add(s.kind);
    switch (s.kind) {
      case "sheet-csv":
        hasSheetOrDiagramKind = true;
        break;
      case "visual-diagram":
        hasSheetOrDiagramKind = true;
        hasVisualDiagramKind = true;
        break;
      case "self-past-post":
        hasSelfRemix = true;
        break;
      case "community-comments":
        hasComments = true;
        break;
      case "changelog-pr":
        hasChangelog = true;
        break;
      case "newsletter-bundle":
        hasNewsletter = true;
        break;
      case "youtube-transcript":
        hasYoutube = true;
        break;
      case "slide-pdf":
        hasSlidePdf = true;
        break;
      case "meeting-transcript":
        hasMeeting = true;
        break;
      default:
        break;
    }
  }

  const densityTier = classifySourceDensity(combinedText, safeSources.length);
  const structuralAnchors = extractMultimodalStructuralAnchors(safeSources);
  for (let i = 0; i < structuralAnchors.speakerTurns.length; i += 1) {
    speakerSet.add(structuralAnchors.speakerTurns[i]!.speaker);
  }

  const preservedUrls = Object.freeze(Array.from(urlSet));
  const extractedMetrics = extractMetricsFromText(combinedText);
  const extractedSpeakers = Object.freeze(Array.from(speakerSet));
  const isDataHeavy =
    extractedMetrics.length >= 4 || structuralAnchors.tabular !== null || hasSheetOrDiagramKind;
  const isMultiDoc = safeSources.length >= 2;
  const isForeignContext = detectForeignContext(combinedText);
  const regulatedDomain = detectRegulatedDomain(combinedText);
  const sourceKindTags = Object.freeze(Array.from(kindSet));
  const primaryTopic = safeSources[0]!.title.trim() || "핵심 주제";
  const topSoundbites = extractTopSoundbites(combinedText);
  const hasDiagram = hasVisualDiagramKind || structuralAnchors.diagramFlows.length > 0;

  const sharedConsensusKo = isMultiDoc
    ? `${safeSources.map((s) => s.title).join("·")} 모두 기존 방식의 효율 저하를 핵심 과제로 전제해요.`
    : hasNewsletter
      ? "최근 뉴스레터 묶음 전반이 도구 도입 자체를 즉각적 생산성 향상으로 동일시해요."
      : hasYoutube
        ? "영상 발표 전반이 핵심 노하우 한 가지만 적용하면 시행착오가 사라진다고 전제해요."
        : hasSlidePdf
          ? "발표 슬라이드 요약본이 이상적인 정상 경로만 강조하고 예외 비용을 생략해요."
          : `${primaryTopic}에서 단일 요인만 고치면 전체 문제가 풀린다고 전제해요.`;

  const directClashKo = isMultiDoc
    ? `${safeSources[0]!.title}의 단기 속도 우선 관점과 ${safeSources[1]!.title}의 장기 품질·유지보수 관점이 정면 충돌해요.`
    : hasComments
      ? structuralAnchors.readerObjections[0]
        ? `현장 반응 충돌: ${structuralAnchors.readerObjections[0]}`
        : "원문 주장과 달리 현장 댓글에서는 소규모 팀 적용 시 발생하는 전환 비용을 가장 큰 걸림돌로 지목해요."
      : hasChangelog
        ? "내부 기술 변경 로그와 실제 사용자가 체감하는 작업 마찰 감소 구간 사이에 해석 간극이 있어요."
        : hasMeeting
          ? structuralAnchors.speakerClashSummaryKo ||
            "회의 참석자 간에도 마감 속도 우선파와 검수 기준선 유지파의 우선순위가 갈려요."
          : hasDiagram
            ? "도식화된 선형 화살표와 달리 실제 현장에서는 역방향 재검수 루프가 반복돼요."
            : "단기 지표 개선과 팀 전체의 지속 가능성 사이에 뚜렷한 긴장이 존재해요.";

  const mutualBlindSpotKo =
    hasSelfRemix || Boolean(structuralAnchors.temporalRefreshSummaryKo)
      ? `${structuralAnchors.temporalRefreshSummaryKo || "과거 작성 시점"} 대비 달라진 2026년 자동화 기준선 및 팀 협업 비용 변화가 빠져 있어요.`
      : "도입 6개월 이후 누적되는 유지보수 부채, 검수 병목, 그리고 의사결정 권한 충돌이 다뤄지지 않았어요.";

  const result: MultiSourceIngestionBundle = Object.freeze({
    primaryTopic,
    primaryTitle: primaryTopic,
    targetPersonaKo: inferDefaultTargetPersona(combinedText),
    densityTier,
    sourceCount: safeSources.length,
    preservedUrls,
    isDataHeavy,
    isMultiDoc,
    isForeignContext,
    regulatedDomain,
    sharedConsensusKo,
    directClashKo,
    mutualBlindSpotKo,
    topSoundbites,
    extractedMetrics,
    extractedSpeakers,
    structuralAnchors,
    normalizedBodyText: combinedText,
    sourceKindTags,
  });

  if (ingestBundleCache.size >= INGEST_CACHE_LIMIT) {
    const oldestKey = ingestBundleCache.keys().next().value;
    if (oldestKey !== undefined) ingestBundleCache.delete(oldestKey);
  }
  ingestBundleCache.set(cacheKey, result);
  return result;
}

export function deconstructFreshIdeasThesis(
  bundle: MultiSourceIngestionBundle,
): ThesisDeconstructionResult {
  const cached = deconstructWeakCache.get(bundle);
  if (cached) return cached;

  let concreteText = bundle.normalizedBodyText;
  const concreteBehaviorTerms: string[] = [];
  for (let i = 0; i < ABSTRACT_TO_CONCRETE_MAP.length; i += 1) {
    const [pattern, replacement] = ABSTRACT_TO_CONCRETE_MAP[i]!;
    pattern.lastIndex = 0;
    let matched = false;
    concreteText = concreteText.replace(pattern, () => {
      matched = true;
      return replacement;
    });
    if (matched) {
      concreteBehaviorTerms.push(replacement);
    }
  }
  if (bundle.structuralAnchors.tabular) {
    concreteBehaviorTerms.push(
      bundle.structuralAnchors.tabular.peakCellSummaryKo
        ? `표 피크(${bundle.structuralAnchors.tabular.peakCellSummaryKo})`
        : `표 핵심 열(${bundle.structuralAnchors.tabular.headers.slice(0, 2).join("·")})`,
    );
  }
  if (bundle.structuralAnchors.chapters.length > 0) {
    concreteBehaviorTerms.push(
      `전환 챕터(${bundle.structuralAnchors.chapters[0]!.timestamp} ${bundle.structuralAnchors.chapters[0]!.titleKo})`,
    );
  }
  if (bundle.structuralAnchors.diagramFlows.length > 0) {
    concreteBehaviorTerms.push(`도식 흐름(${bundle.structuralAnchors.diagramFlows[0]})`);
  }
  if (concreteBehaviorTerms.length === 0) {
    concreteBehaviorTerms.push("실무 핸드오프 시간", "주간 수정 횟수", "검수 통과율");
  }

  const coreThesisKo =
    bundle.topSoundbites[0] ??
    `${bundle.primaryTopic}의 성과를 높이려면 개별 최적화보다 공정 간 병목 해소가 우선되어야 해요.`;

  const unspokenAssumptionsKo: readonly [string, string] = Object.freeze([
    `${bundle.primaryTopic} 도입 시 팀원 전원이 동일한 숙련도와 맥락을 공유한다는 암묵적 전제`,
    "단기 지표 개선이 6개월 뒤 유지보수·검수 비용 증가로 되돌아오지 않는다는 전제",
  ]);

  const logicalLeapKo =
    bundle.extractedMetrics.length > 0
      ? `관찰된 수치(${bundle.extractedMetrics.slice(0, 2).join(", ")})만으로 인과관계를 단정하고 조직 규모 차이를 생략한 비약`
      : "특정 성공 사례의 표면 결과를 곧바로 보편적 인과 법칙으로 일반화한 논리 도약";

  const stakeholderAsymmetryKo = `${bundle.targetPersonaKo} 입장에서는 마감·품질 일관성이 최우선이지만, 개별 실무자는 잦은 맥락 전환과 검수 대기를 가장 큰 피로 요인으로 체감해요.`;

  const survivorshipBiasNoteKo =
    "성공 사례만 조명되고 동일한 방식을 도입했다가 초기 세팅 비용과 팀 반발로 중도 포기한 팀의 조건은 기록에서 빠져 있어요.";

  const secondOrderChainKo =
    "1차로 산출 속도가 빨라지면 6~12개월 뒤 2차 효과로 검수 대기열 급증과 화풍·품질 편차가 누적되고, 3차로 자동화 규칙 자체를 관리하는 운영 부채가 발생해요.";

  const boundaryConditionKo =
    "5명 이하 소팀에서는 즉시 통하지만, 다중 담당자가 동시 투입되는 주간 연재·협업 환경에서는 명확한 기준선 잠금 없이 오히려 재작업이 늘어나요.";

  const invertedMetaphorKo =
    "도구를 '만능 비서'로 비유할 때 놓치는 핵심은, 기준선 없는 자동화는 실수를 10배 빠르게 복제하는 증폭기로 작동한다는 점이에요.";

  const elevatedCaveatKo =
    bundle.structuralAnchors.readerObjections[0] ??
    (bundle.structuralAnchors.tabular?.peakCellSummaryKo
      ? `정량 표 최고 부하 구간(${bundle.structuralAnchors.tabular.peakCellSummaryKo})에서 실제 재작업 병목이 집중돼요.`
      : undefined) ??
    bundle.topSoundbites[2] ??
    "원문 말미의 단서 조항처럼 예외 케이스와 비정형 수정 요청이 실제 마감 시간의 절반 이상을 좌우해요.";

  const result: ThesisDeconstructionResult = Object.freeze({
    coreThesisKo,
    unspokenAssumptionsKo,
    logicalLeapKo,
    stakeholderAsymmetryKo,
    survivorshipBiasNoteKo,
    secondOrderChainKo,
    boundaryConditionKo,
    invertedMetaphorKo,
    elevatedCaveatKo,
    concreteBehaviorTerms: Object.freeze(concreteBehaviorTerms),
    densityTier: bundle.densityTier,
  });

  deconstructWeakCache.set(bundle, result);
  return result;
}
