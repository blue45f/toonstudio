/**
 * fresh-ideas-channel-preflight-relay.ts
 *
 * Mode B(채널·스펙 초안) 실시간 용어·조사 일관성 정규화(사용자 지정 고유명사 사전 포함),
 * 팟캐스트 토킹 포인트 큐시트·SubRip(.srt) 타임코드 자막 생성,
 * Mode B -> Mode C(보이스 카드·5인 자문단·30초 회의 브리프) 폐루프 인계 패킷 빌더.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크/스토리지 무의존).
 */

import type { TargetChannelId } from "../contracts";
import {
  serializeChannelDraftWithHeadline,
  type HeadlineVariantKey,
} from "./export-bundle";
import type { ExpandedChannelDraftV2 } from "./korean-localization";
import {
  auditAndNormalizeContinuityTerms,
  DEFAULT_STUDIO_TERM_RULES,
  type ContinuityTermGuardReport,
  type TermNormalizationRule,
} from "../lenses/continuity-term-guard";
import type { ChainingTabId } from "../advisory/meeting-brief-builder";
import { deidentifyInternalDraftText } from "./distribution-quality";
import { wrapKoreanBalloonLinesOptical } from "../storyboard/eye-flow-preflight";
import {
  evaluateStoryboardVoiceRehearsal,
  type StoryboardVoiceRehearsalReport,
} from "../storyboard/balloon-voice-meter";

export interface ChannelContinuityPreflightResult {
  readonly report: ContinuityTermGuardReport;
  readonly activeRulesCount: number;
  readonly customRulesCount: number;
  readonly rawSerializedMarkdown: string;
  readonly normalizedMarkdown: string;
}

export interface PodcastCueSheetSegment {
  readonly segmentNumber: 1 | 2 | 3 | 4;
  readonly speakerLabelKo: string;
  readonly windowLabelKo: string;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly scriptKo: string;
}

export interface PodcastCueSheetPack {
  readonly segments: readonly PodcastCueSheetSegment[];
  readonly voiceRehearsal: StoryboardVoiceRehearsalReport;
  readonly cueSheetMarkdownKo: string;
  readonly srtSubtitlesKo: string;
}

export interface RelayedModeBChannelDraft {
  readonly channelId: TargetChannelId;
  readonly channelLabelKo: string;
  readonly lensId: ExpandedChannelDraftV2["lensId"];
  readonly lensIndexTag: string;
  readonly lensIndex: number;
  readonly selectedHeadlineKey: HeadlineVariantKey;
  readonly headlineKo: string;
  readonly bodyKo: string;
  readonly normalizedMarkdownKo: string;
}

export interface ModeBSkillChainRelayRequest {
  readonly targetTab: ChainingTabId;
  readonly relayedDraft: RelayedModeBChannelDraft;
}

const PODCAST_FALLBACK_WINDOWS: ReadonlyArray<{
  readonly speakerLabelKo: string;
  readonly windowLabelKo: string;
  readonly startSeconds: number;
  readonly endSeconds: number;
}> = Object.freeze([
  { speakerLabelKo: "오프닝 내레이션", windowLabelKo: "00:00-00:30 콜드 오픈", startSeconds: 0, endSeconds: 30 },
  { speakerLabelKo: "진행자 A/B", windowLabelKo: "00:30-01:45 핑퐁 질문 1", startSeconds: 30, endSeconds: 105 },
  { speakerLabelKo: "진행자 A/B", windowLabelKo: "01:45-03:15 핑퐁 질문 2", startSeconds: 105, endSeconds: 195 },
  { speakerLabelKo: "마무리 내레이션", windowLabelKo: "03:15-04:00 테이크어웨이", startSeconds: 195, endSeconds: 240 },
]);

const PODCAST_SECTION_PREFIX_RE =
  /^(?:콜드\s*오픈\s*티저\s*\([^)]+\)|진행자\s*A\/B\s*핑퐁\s*질문\s*\d+|청취자\s*테이크어웨이)\s*:\s*/u;
const LEADING_SECTION_TAG_RE = /^\[[^\]]+\]\s*/u;
const GLOSSARY_SPLIT_RE = /[\n,;]+/u;
const GLOSSARY_ARROW_RE = /\s*(?:->|=>|→|=)\s*/u;

const EMPTY_RULES: readonly TermNormalizationRule[] = Object.freeze([]);
const GLOSSARY_CACHE_LIMIT = 64;
const parsedGlossaryCache = new Map<string, readonly TermNormalizationRule[]>();
const mergedGlossaryCache = new Map<string, readonly TermNormalizationRule[]>();

function formatSrtClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = String(Math.floor(safe / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((safe % 3600) / 60)).padStart(2, "0");
  const seconds = String(safe % 60).padStart(2, "0");
  return `${hours}:${minutes}:${seconds},000`;
}

/**
 * 쉼표·줄바꿈·세미콜론으로 구분된 `오표기->표준어` 또는 `오표기=표준어` 규칙 문자열을 파싱한다 (64-entry LRU 캐시).
 */
export function parseCustomGlossaryRules(rawSpec: string): readonly TermNormalizationRule[] {
  const trimmedSpec = rawSpec.trim();
  if (!trimmedSpec) return EMPTY_RULES;

  const cached = parsedGlossaryCache.get(trimmedSpec);
  if (cached) return cached;

  const tokens = trimmedSpec.split(GLOSSARY_SPLIT_RE);
  const rules: TermNormalizationRule[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!.trim();
    if (!token) continue;
    const parts = token.split(GLOSSARY_ARROW_RE);
    if (parts.length !== 2) continue;
    const wrongVariant = parts[0]!.trim();
    const canonicalTerm = parts[1]!.trim();
    if (!wrongVariant || !canonicalTerm || wrongVariant === canonicalTerm) continue;
    if (seen.has(wrongVariant)) continue;
    seen.add(wrongVariant);
    rules.push(Object.freeze({ wrongVariant, canonicalTerm }));
  }

  const frozen = Object.freeze(rules);
  if (parsedGlossaryCache.size >= GLOSSARY_CACHE_LIMIT) {
    const oldest = parsedGlossaryCache.keys().next().value;
    if (oldest !== undefined) parsedGlossaryCache.delete(oldest);
  }
  parsedGlossaryCache.set(trimmedSpec, frozen);
  return frozen;
}

export function mergeGlossaryNormalizationRules(
  customGlossarySpec = "",
): readonly TermNormalizationRule[] {
  const trimmedSpec = customGlossarySpec.trim();
  if (!trimmedSpec) return DEFAULT_STUDIO_TERM_RULES;

  const cached = mergedGlossaryCache.get(trimmedSpec);
  if (cached) return cached;

  const customRules = parseCustomGlossaryRules(trimmedSpec);
  if (customRules.length === 0) return DEFAULT_STUDIO_TERM_RULES;

  const overriddenSet = new Set<string>();
  for (let i = 0; i < customRules.length; i += 1) {
    overriddenSet.add(customRules[i]!.wrongVariant);
  }
  const merged = Object.freeze([
    ...customRules,
    ...DEFAULT_STUDIO_TERM_RULES.filter((rule) => !overriddenSet.has(rule.wrongVariant)),
  ]);
  if (mergedGlossaryCache.size >= GLOSSARY_CACHE_LIMIT) {
    const oldest = mergedGlossaryCache.keys().next().value;
    if (oldest !== undefined) mergedGlossaryCache.delete(oldest);
  }
  mergedGlossaryCache.set(trimmedSpec, merged);
  return merged;
}

/**
 * Mode B 채널 초안 전체에 대해 기계적 조사 병기(`이(가)`, `을(를)` 등) 및 고유명사 표기 흔들림을 점검하고
 * 즉시 배포 가능한 교정 마크다운을 생성한다.
 */
export function auditAndNormalizeChannelDraft(
  draft: ExpandedChannelDraftV2,
  options?: {
    readonly selectedHeadlineKey?: HeadlineVariantKey;
    readonly maskConfidential?: boolean;
    readonly customGlossarySpec?: string;
  },
): ChannelContinuityPreflightResult {
  const selectedHeadlineKey = options?.selectedHeadlineKey ?? "directThesisKo";
  const rawSerializedMarkdown = serializeChannelDraftWithHeadline(draft, selectedHeadlineKey, {
    maskConfidential: options?.maskConfidential,
  });
  const spec = options?.customGlossarySpec ?? "";
  const customRules = parseCustomGlossaryRules(spec);
  const mergedRules = mergeGlossaryNormalizationRules(spec);
  const report = auditAndNormalizeContinuityTerms(rawSerializedMarkdown, mergedRules);

  return Object.freeze({
    report,
    activeRulesCount: mergedRules.length,
    customRulesCount: customRules.length,
    rawSerializedMarkdown,
    normalizedMarkdown: report.normalizedText,
  });
}

/**
 * `podcast-sheet` 채널 초안을 진행자 발화 호흡 리허설 지표가 포함된 방송 큐시트(.md) 및 SubRip(.srt) 자막으로 변환한다.
 */
export function buildPodcastCueSheetPack(
  draft: ExpandedChannelDraftV2,
  options?: {
    readonly selectedHeadlineKey?: HeadlineVariantKey;
    readonly maskConfidential?: boolean;
    readonly customGlossarySpec?: string;
  },
): PodcastCueSheetPack {
  const mergedRules = mergeGlossaryNormalizationRules(options?.customGlossarySpec ?? "");
  const sanitize = (raw: string): string => {
    const masked = options?.maskConfidential ? deidentifyInternalDraftText(raw) : raw;
    return auditAndNormalizeContinuityTerms(masked, mergedRules).normalizedText;
  };

  const contentSections = draft.bodySectionsKo.filter((sec) => !sec.startsWith("참고 원문 출처:"));
  const segments: PodcastCueSheetSegment[] = PODCAST_FALLBACK_WINDOWS.map((slot, idx) => {
    const rawLine = contentSections[idx] ?? draft.closingCtaKo;
    const stripped = rawLine.replace(PODCAST_SECTION_PREFIX_RE, "").trim();
    const withCta =
      idx === PODCAST_FALLBACK_WINDOWS.length - 1
        ? `${stripped} ${draft.closingCtaKo}`.trim()
        : stripped;
    return Object.freeze({
      segmentNumber: (idx + 1) as 1 | 2 | 3 | 4,
      speakerLabelKo: slot.speakerLabelKo,
      windowLabelKo: slot.windowLabelKo,
      startSeconds: slot.startSeconds,
      endSeconds: slot.endSeconds,
      scriptKo: sanitize(withCta),
    });
  });

  const voiceRehearsal = evaluateStoryboardVoiceRehearsal(
    segments.map((seg) => ({
      cutNumber: seg.segmentNumber,
      beatRoleKo: seg.windowLabelKo,
      speakerKo: seg.speakerLabelKo,
      dialogueDraftKo: seg.scriptKo,
    })),
  );

  const chosenHeadline = sanitize(
    draft.headlineVariants[options?.selectedHeadlineKey ?? "directThesisKo"],
  );

  const cueSheetMarkdownKo = [
    `# [팟캐스트 방송 큐시트] ${chosenHeadline}`,
    `- 기준 렌즈: ${draft.indexTag} · 어조: ${draft.register} · 예상 낭독 호흡: 약 ${voiceRehearsal.totalDurationSeconds}초 (${voiceRehearsal.totalSyllables}음절)`,
    "",
    ...segments.map(
      (seg, idx) =>
        `## ${seg.segmentNumber}. [${seg.windowLabelKo}] ${seg.speakerLabelKo} (낭독 약 ${voiceRehearsal.cuts[idx]?.estimatedSeconds ?? 0}초)\n${seg.scriptKo}`,
    ),
    "",
    `- 예상 청취자 반론 케어: ${sanitize(draft.preemptiveObjectionKo)}`,
  ].join("\n");

  const srtSubtitlesKo = segments
    .map((seg) => {
      const wrapped = wrapKoreanBalloonLinesOptical(`[${seg.speakerLabelKo}] ${seg.scriptKo}`, 22).join("\n");
      return `${seg.segmentNumber}\n${formatSrtClock(seg.startSeconds)} --> ${formatSrtClock(seg.endSeconds)}\n${wrapped}`;
    })
    .join("\n\n");

  return Object.freeze({
    segments: Object.freeze(segments),
    voiceRehearsal,
    cueSheetMarkdownKo,
    srtSubtitlesKo,
  });
}

/**
 * Mode B에서 다듬은 채널·스펙 초안을 Mode C 스킬 체이닝 실행실(`voice` / `perspectives` / `meeting` / `energy`)로
 * 무손실 인계하기 위한 정규화 패킷을 생성한다.
 */
export function buildModeBToSkillChainRelayPayload(params: {
  readonly draft: ExpandedChannelDraftV2;
  readonly selectedHeadlineKey?: HeadlineVariantKey;
  readonly lensIndex: number;
  readonly maskConfidential?: boolean;
  readonly customGlossarySpec?: string;
}): RelayedModeBChannelDraft {
  const selectedHeadlineKey = params.selectedHeadlineKey ?? "directThesisKo";
  const spec = params.customGlossarySpec ?? "";
  const mergedRules = mergeGlossaryNormalizationRules(spec);
  const clean = (raw: string): string => {
    const masked = params.maskConfidential ? deidentifyInternalDraftText(raw) : raw;
    return auditAndNormalizeContinuityTerms(masked, mergedRules).normalizedText;
  };

  const headlineKo = clean(params.draft.headlineVariants[selectedHeadlineKey]);
  const primarySections: string[] = [];
  for (let i = 0; i < params.draft.bodySectionsKo.length && primarySections.length < 2; i += 1) {
    const sec = params.draft.bodySectionsKo[i]!;
    if (sec.startsWith("참고 원문 출처:")) continue;
    primarySections.push(clean(sec.replace(LEADING_SECTION_TAG_RE, "").trim()));
  }
  const bodyKo = primarySections.join("\n\n") || clean(params.draft.openingHookKo);
  const preflight = auditAndNormalizeChannelDraft(params.draft, {
    selectedHeadlineKey,
    maskConfidential: params.maskConfidential,
    customGlossarySpec: spec,
  });

  return Object.freeze({
    channelId: params.draft.channelId,
    channelLabelKo: params.draft.channelLabelKo,
    lensId: params.draft.lensId,
    lensIndexTag: params.draft.indexTag,
    lensIndex: Math.max(0, params.lensIndex),
    selectedHeadlineKey,
    headlineKo,
    bodyKo,
    normalizedMarkdownKo: preflight.normalizedMarkdown,
  });
}
