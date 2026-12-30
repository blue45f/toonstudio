import type { SpeechRegister } from "../../writing-polish/dialogue-voice-cadence-guard";

export type EvidenceBasis = "measured" | "inferred";

export const EVIDENCE_BASIS_LABELS: Readonly<Record<EvidenceBasis, string>> = Object.freeze({
  measured: "실측",
  inferred: "추정",
});

export type EpisodeSourceFormat =
  | "script"
  | "prose"
  | "storyworld-json"
  | "dialogue-json";

/** Explicit links from the structured project; never inferred from a dialogue label. */
export interface EpisodeForeshadowLink {
  readonly contractId: string;
  readonly label: string;
  readonly phase: "setup" | "payoff";
  readonly requiredPayoffCount: number;
}

export interface EpisodeSource {
  readonly episodeNumber: number;
  readonly title: string;
  readonly rawText: string;
  readonly format?: EpisodeSourceFormat;
  readonly foreshadowRows?: readonly { readonly lineIndex: number; readonly links: readonly EpisodeForeshadowLink[] }[];
}

export type EpisodeSourceInput = EpisodeSource;

export interface AnalysisEvidence {
  readonly episodeNumber: number;
  readonly episodeTitle: string;
  readonly quote: string;
  readonly basis: EvidenceBasis;
}

export interface ParsedEpisodeLine {
  readonly episodeNumber: number;
  readonly episodeTitle: string;
  readonly lineIndex: number;
  readonly cutNumber: number;
  readonly kind: "dialogue" | "narration" | "action" | "silence" | "header" | "blank";
  readonly rawText: string;
  readonly text: string;
  readonly speakerName?: string;
  readonly foreshadowLinks?: readonly EpisodeForeshadowLink[];
  readonly locationHint?: string;
  readonly propHints: readonly string[];
  readonly shotTags: readonly string[];
  readonly isFlashback: boolean;
}

export interface ExtractedCharacter {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly mentionCount: number;
  readonly dialogueLineCount: number;
  readonly episodeNumbers: readonly number[];
  readonly basis: EvidenceBasis;
  readonly evidence: readonly AnalysisEvidence[];
}

export interface CharacterRelationEdge {
  readonly fromCharacterId: string;
  readonly toCharacterId: string;
  readonly fromName: string;
  readonly toName: string;
  readonly coOccurrenceCount: number;
  readonly episodeNumbers: readonly number[];
  readonly basis: "measured";
  readonly evidence: readonly AnalysisEvidence[];
}

export interface NamedFrequencyEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: "location" | "faction" | "prop";
  readonly count: number;
  readonly episodeNumbers: readonly number[];
  readonly basis: EvidenceBasis;
  readonly evidence: readonly AnalysisEvidence[];
}

export interface TimelineMilestone {
  readonly episodeNumber: number;
  readonly episodeTitle: string;
  readonly timeCues: readonly string[];
  readonly characterNames: readonly string[];
  readonly locationNames: readonly string[];
  readonly basis: EvidenceBasis;
  readonly evidence: readonly AnalysisEvidence[];
}

export type ForeshadowStatus = "open" | "paid" | "check-needed";

export interface ForeshadowEvidence extends AnalysisEvidence {
  // 이전 보고서에는 구분과 컷 번호가 없다. 추정한 블록 번호는 기록하지 않는다.
  readonly phase?: "setup" | "payoff";
  readonly cutNumber?: number;
}

export interface ForeshadowCandidate {
  readonly id: string;
  readonly keyword: string;
  readonly status: ForeshadowStatus;
  readonly openEpisodes: readonly number[];
  readonly payoffEpisodes: readonly number[];
  readonly basis: EvidenceBasis;
  readonly evidence: readonly ForeshadowEvidence[];
}

export type ContinuityConflictKind =
  | "age-or-time"
  | "location-jump"
  | "status-reversal"
  | "speech-shift";

export interface ContinuityConflictCandidate {
  readonly id: string;
  readonly kind: ContinuityConflictKind;
  readonly summary: string;
  readonly episodeNumbers: readonly number[];
  readonly basis: "inferred";
  readonly evidence: readonly AnalysisEvidence[];
}

export type SpeechRegisterBucket = SpeechRegister | "neutral";

export interface RankedTermCount {
  readonly term: string;
  readonly count: number;
}

export interface CharacterVoiceFingerprint {
  readonly characterId: string;
  readonly characterName: string;
  readonly lineCount: number;
  readonly averageLengthChars: number;
  readonly dominantRegister: SpeechRegisterBucket;
  readonly registerCounts: Readonly<Record<SpeechRegisterBucket, number>>;
  readonly registerRatios: Readonly<Record<SpeechRegisterBucket, number>>;
  readonly topEndings: readonly RankedTermCount[];
  readonly addressTerms: readonly RankedTermCount[];
  readonly signatureWords: readonly string[];
  readonly suggestedForbiddenWords: readonly string[];
  readonly basis: EvidenceBasis;
  readonly sampleQuotes: readonly AnalysisEvidence[];
}

export type CliffhangerKind =
  | "question"
  | "revelation"
  | "danger"
  | "decision"
  | "ellipsis"
  | "calm-close";

export const CLIFFHANGER_LABELS: Readonly<Record<CliffhangerKind, string>> = Object.freeze({
  question: "의문·질문형",
  revelation: "반전·진실 공개",
  danger: "위기·충돌 직전",
  decision: "결심·행동 개시",
  ellipsis: "여운·침묵 마무리",
  "calm-close": "차분한 장면 전환",
});

export interface EpisodePacingMetric {
  readonly episodeNumber: number;
  readonly episodeTitle: string;
  readonly cutCount: number;
  readonly cutCountBasis: EvidenceBasis;
  readonly lineCount: number;
  readonly dialogueCharCount: number;
  readonly narrationCharCount: number;
  readonly silenceCutCount: number;
  readonly averageBalloonChars: number;
  readonly averageSentenceChars: number;
  readonly actionTagCount: number;
  readonly shotTagCounts: Readonly<Record<string, number>>;
  readonly cliffhangerKind: CliffhangerKind;
  readonly cliffhangerEvidence: AnalysisEvidence | null;
}

export interface DirectingDnaSummary {
  readonly episodeCount: number;
  readonly averageCutsPerEpisode: number;
  readonly cutCountBasis: EvidenceBasis;
  readonly totalDialogueChars: number;
  readonly averageBalloonChars: number;
  readonly averageSentenceChars: number;
  readonly actionRatio: number;
  readonly dialogueRatio: number;
  readonly silenceRatio: number;
  readonly shotTagDistribution: readonly {
    readonly tag: string;
    readonly count: number;
    readonly ratio: number;
  }[];
  readonly cliffhangerDistribution: readonly {
    readonly kind: CliffhangerKind;
    readonly count: number;
  }[];
  readonly episodes: readonly EpisodePacingMetric[];
}

export type AiEnrichmentCategory =
  | "faction-motive"
  | "hidden-conflict"
  | "foreshadow-reading"
  | "branch-seed";

export interface AiEnrichmentCandidate {
  readonly id: string;
  readonly category: AiEnrichmentCategory;
  readonly title: string;
  readonly summary: string;
  readonly basedOnEpisodes: readonly number[];
  readonly basis: "inferred";
  readonly source: "ai-candidate";
}

export interface AiEnrichmentResult {
  readonly providerLabel: string;
  readonly model: string;
  readonly redactedCount: number;
  readonly candidates: readonly AiEnrichmentCandidate[];
  readonly disclaimer: string;
}

export interface ReverseWorldviewReport {
  readonly projectTitle: string;
  readonly generatedAtIso: string;
  readonly episodeCount: number;
  readonly totalChars: number;
  readonly characters: readonly ExtractedCharacter[];
  readonly relations: readonly CharacterRelationEdge[];
  readonly locations: readonly NamedFrequencyEntry[];
  readonly factions: readonly NamedFrequencyEntry[];
  readonly props: readonly NamedFrequencyEntry[];
  readonly timeline: readonly TimelineMilestone[];
  readonly foreshadows: readonly ForeshadowCandidate[];
  readonly conflicts: readonly ContinuityConflictCandidate[];
  readonly voiceFingerprints: readonly CharacterVoiceFingerprint[];
  readonly directingDna: DirectingDnaSummary;
  readonly directingPromptHint: string;
  readonly warnings: readonly string[];
  readonly aiEnrichment: AiEnrichmentResult | null;
}

export interface ReverseWorldviewCoreResult {
  readonly projectTitle: string;
  readonly episodeCount: number;
  readonly totalChars: number;
  readonly parsedLines: readonly ParsedEpisodeLine[];
  readonly hasExplicitCutMarkersByEpisode: ReadonlyMap<number, boolean>;
  readonly characters: readonly ExtractedCharacter[];
  readonly relations: readonly CharacterRelationEdge[];
  readonly locations: readonly NamedFrequencyEntry[];
  readonly factions: readonly NamedFrequencyEntry[];
  readonly props: readonly NamedFrequencyEntry[];
  readonly timeline: readonly TimelineMilestone[];
  readonly foreshadows: readonly ForeshadowCandidate[];
  readonly conflicts: readonly ContinuityConflictCandidate[];
  readonly warnings: readonly string[];
}
