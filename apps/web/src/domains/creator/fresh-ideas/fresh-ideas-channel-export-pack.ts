/**
 * Fresh Ideas Mode B & Quality Inspector Export Pack.
 *
 * 1) 3종 대안 제목(`직설 테제` / `질문 긴장` / `장면·지표`) 중 선택된 제목을 대표 헤드라인으로 직렬화,
 * 2) `shorts-reels-60s` 타임코드 대본(`[00:00-00:03]` 등)을 표준 SubRip(`.srt`) 자막 포맷으로 변환,
 * 3) 캐러셀·스레드·쇼츠 다중 섹션을 개별 복사 카드(`charCount` 포함)로 분해,
 * 4) 사내 기밀 후보 엔티티 건수 사전 탐지 및 품질 감사 마크다운 리포트 직렬화.
 */

import type { ExpandedChannelDraftV2 } from "./fresh-ideas-channels-localization";
import {
  deidentifyInternalDraftText,
  evaluateSubjectSwapSpecificity,
  type QualitySafetyAuditReport,
} from "./fresh-ideas-quality-ecosystem";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import { wrapKoreanBalloonLinesOptical } from "./fresh-ideas-storyboard-scroll-preflight";

export type HeadlineVariantKey = "directThesisKo" | "tensionQuestionKo" | "metricOrSceneKo";

export const HEADLINE_VARIANT_OPTIONS: readonly {
  readonly key: HeadlineVariantKey;
  readonly labelKo: string;
}[] = Object.freeze([
  { key: "directThesisKo", labelKo: "직설 테제형" },
  { key: "tensionQuestionKo", labelKo: "질문 긴장형" },
  { key: "metricOrSceneKo", labelKo: "장면·지표형" },
]);

export interface StandaloneChannelSliceCard {
  readonly index: number;
  readonly badgeKo: string;
  readonly bodyKo: string;
  readonly nonSpaceChars: number;
}

export interface ConfidentialEntityScanSummary {
  readonly partnerCount: number;
  readonly projectCodenameCount: number;
  readonly krwAmountCount: number;
  readonly contactCount: number;
  readonly totalDetected: number;
}

function countNonSpace(text: string): number {
  return text.replace(/\s+/gu, "").length;
}

export function serializeChannelDraftWithHeadline(
  draft: ExpandedChannelDraftV2,
  selectedHeadlineKey: HeadlineVariantKey = "directThesisKo",
  options?: { readonly maskConfidential?: boolean },
): string {
  const apply = (raw: string) => (options?.maskConfidential ? deidentifyInternalDraftText(raw) : raw);
  const chosenHeadline = draft.headlineVariants[selectedHeadlineKey];
  const alternateKeys = HEADLINE_VARIANT_OPTIONS.filter((opt) => opt.key !== selectedHeadlineKey);

  const lines = [
    `# [${draft.channelLabelKo}] ${apply(chosenHeadline)}`,
    ...alternateKeys.map((opt) => `- 대안 제목 (${opt.labelKo}): ${apply(draft.headlineVariants[opt.key])}`),
    "",
    ...draft.bodySectionsKo.map(apply),
    "",
    `예상 반박 선제 대응: ${apply(draft.preemptiveObjectionKo)}`,
    `마무리 제안 (CTA): ${apply(draft.closingCtaKo)}`,
  ];

  if (draft.socialThreeLineCutKo) {
    lines.push("", "## SNS 3줄 요약 컷", ...draft.socialThreeLineCutKo.map(apply));
  }
  return lines.join("\n");
}

function formatSrtTimestamp(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = String(Math.floor(clamped / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((clamped % 3600) / 60)).padStart(2, "0");
  const seconds = String(clamped % 60).padStart(2, "0");
  return `${hours}:${minutes}:${seconds},000`;
}

const TIMECODE_HEADER_RE = /^\[(\d{2}):(\d{2})-(\d{2}):(\d{2})[^\]]*\]\s*([\s\S]+)$/u;

/**
 * 60초 쇼츠·릴스 4구간 대본을 영상 편집기(Premiere·CapCut·DaVinci) 호환 `.srt` 자막으로 직렬화한다.
 */
export function buildShortsSrtSubtitles(
  draft: ExpandedChannelDraftV2,
  options?: { readonly maskConfidential?: boolean },
): string {
  const apply = (raw: string) => (options?.maskConfidential ? deidentifyInternalDraftText(raw) : raw);
  const fallbackWindows: ReadonlyArray<readonly [number, number]> = [
    [0, 3],
    [3, 18],
    [18, 48],
    [48, 60],
  ];

  const cues: string[] = [];
  let cueNumber = 1;

  draft.bodySectionsKo.forEach((rawSection, idx) => {
    if (rawSection.startsWith("참고 원문 출처:")) return;
    const match = TIMECODE_HEADER_RE.exec(rawSection.trim());
    const startSec = match
      ? Number(match[1]) * 60 + Number(match[2])
      : (fallbackWindows[idx]?.[0] ?? idx * 12);
    const endSec = match
      ? Number(match[3]) * 60 + Number(match[4])
      : (fallbackWindows[idx]?.[1] ?? startSec + 12);
    const spokenText = apply(match ? match[5]!.trim() : rawSection.replace(/^\[[^\]]+\]\s*/u, "").trim());
    const wrapped = wrapKoreanBalloonLinesOptical(spokenText, 18).join("\n");

    cues.push(
      `${cueNumber}\n${formatSrtTimestamp(startSec)} --> ${formatSrtTimestamp(endSec)}\n${wrapped}`,
    );
    cueNumber += 1;
  });

  return cues.join("\n\n");
}

/**
 * 캐러셀 슬라이드·X 스레드·쇼츠 구간별 본문을 카드 단위로 추출해 개별 복사와 글자 수 점검을 지원한다.
 */
export function extractStandaloneChannelCards(
  draft: ExpandedChannelDraftV2,
  options?: { readonly maskConfidential?: boolean },
): readonly StandaloneChannelSliceCard[] {
  if (
    draft.channelId !== "ig-carousel" &&
    draft.channelId !== "x-threads" &&
    draft.channelId !== "shorts-reels-60s" &&
    draft.channelId !== "podcast-sheet" &&
    draft.channelId !== "internal-1pager" &&
    draft.channelId !== "frontend-product-spec" &&
    draft.channelId !== "web3d-blender-choreography"
  ) {
    return Object.freeze([]);
  }
  const apply = (raw: string) => (options?.maskConfidential ? deidentifyInternalDraftText(raw) : raw);

  return Object.freeze(
    draft.bodySectionsKo
      .filter((sec) => !sec.startsWith("참고 원문 출처:"))
      .map((sec, index) => {
        const masked = apply(sec);
        const labelMatch =
          /^(슬라이드\s*[\d-]+\s*\([^)]+\)|[1-9]\/|\[\d{2}:\d{2}-\d{2}:\d{2}[^\]]*\]|\[[^\]]{2,44}\]|(?:콜드\s*오픈\s*티저\s*\([^)]+\)|진행자\s*A\/B\s*핑퐁\s*질문\s*\d+|청취자\s*테이크어웨이)|[1-3]\.\s*[^:]{2,24})/u.exec(
            masked.trim(),
          );
        const rawBadge = labelMatch ? labelMatch[1]!.replace(/\/$/u, "번 카드") : `섹션 ${index + 1}`;
        const badgeKo = rawBadge.startsWith("[") && rawBadge.endsWith("]") && !/^\[\d{2}:\d{2}/u.test(rawBadge)
          ? rawBadge.slice(1, -1).trim()
          : rawBadge;
        return Object.freeze({
          index,
          badgeKo,
          bodyKo: masked,
          nonSpaceChars: countNonSpace(masked),
        });
      }),
  );
}

export function scanConfidentialEntitiesSummary(rawText: string): ConfidentialEntityScanSummary {
  const partnerCount = [
    ...rawText.matchAll(/(?:\(주\)|㈜)?[가-힣A-Za-z0-9]{1,20}\s*(?:고객사|파트너사|거래처)/g),
  ].length;
  const projectCodenameCount = [...rawText.matchAll(/\bProject\s+[A-Z][A-Za-z0-9_-]*/g)].length;
  const krwAmountCount = [
    ...rawText.matchAll(/(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?\s*(?:조|억|천만|백만|만))\s*원/g),
  ].length;
  const contactCount =
    [...rawText.matchAll(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g)].length +
    [...rawText.matchAll(/(?<!\d)0\d{1,2}-\d{3,4}-\d{4}(?!\d)/g)].length;

  return Object.freeze({
    partnerCount,
    projectCodenameCount,
    krwAmountCount,
    contactCount,
    totalDetected: partnerCount + projectCodenameCount + krwAmountCount + contactCount,
  });
}

export function formatQualityAuditReportMarkdown(params: {
  readonly lens: FreshIdeaLensCardV2;
  readonly audit: QualitySafetyAuditReport;
  readonly privacyMaskEnabled: boolean;
}): string {
  const { lens, audit, privacyMaskEnabled } = params;
  const specificity = evaluateSubjectSwapSpecificity(lens.headlineKo, lens.angleKo);
  const registerDriftViolation = audit.violations.some((v) => v.code === "REGISTER_DRIFT");

  return [
    `# [Fresh Ideas Unslop 품질·기밀 감사 리포트] ${lens.indexTag} · ${lens.labelKo}`,
    `- 종합 점수: ${audit.score100}/100 (${audit.passed ? "통과" : `위반 ${audit.violations.length}건`})`,
    `- 렌즈 간 최대 중복률: ${Math.round(audit.maxPairwiseOverlap * 100)}% (허용 한계 45% 미만)`,
    `- 주어 치환 구체성 토큰 (${specificity.concreteTokenCount}개): ${specificity.concreteTokens.join(", ") || "없음"}`,
    `- 직접 인용구 원문 일치: ${audit.verbatimQuotesVerified ? "검증 통과" : "미일치 인용 감지"}`,
    `- 한국어 종결어미 잠금 정합성: ${registerDriftViolation ? "어미 혼용 감지" : "정합 통과"}`,
    `- 사내 기밀 비식별화 모드: ${privacyMaskEnabled ? "활성 (마스킹 적용됨)" : "비활성 (원문 표시)"}`,
    ...(audit.violations.length > 0
      ? ["", "## 감지된 위반 항목", ...audit.violations.map((v) => `- [${v.code}] ${v.detailKo}`)]
      : []),
  ].join("\n");
}
