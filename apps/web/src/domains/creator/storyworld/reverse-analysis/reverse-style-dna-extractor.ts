import { panelMarker } from "../../planning/episode-reference/script-markers";
import type { StoryworldProject } from "../studio-storyworld-causality";
import {
  SPEECH_REGISTER_LABELS,
  classifyKoreanSentenceRegister,
} from "../../writing-polish/dialogue-voice-cadence-guard";
import { cleanSentenceTail } from "../../writing-polish/korean-sentence-register";
import {
  CLIFFHANGER_LABELS,
  type AnalysisEvidence,
  type CharacterVoiceFingerprint,
  type CliffhangerKind,
  type ContinuityConflictCandidate,
  type DirectingDnaSummary,
  type EpisodePacingMetric,
  type EpisodeSource,
  type ExtractedCharacter,
  type ParsedEpisodeLine,
  type RankedTermCount,
  type ReverseWorldviewReport,
  type SpeechRegisterBucket,
} from "./reverse-analysis-types";
import { extractReverseWorldviewCore } from "./reverse-worldview-extractor";

const REGISTER_BUCKETS: readonly SpeechRegisterBucket[] = [
  "banmal",
  "haeyo",
  "hapsyo",
  "haoche",
  "archaic",
  "neutral",
];

const ADDRESS_TERMS: readonly string[] = [
  "선배", "후배", "형님", "누님", "대표님", "팀장님", "부장님", "사장님",
  "선생님", "교수님", "주인님", "전하", "폐하", "대장", "오빠", "언니",
  "누나", "형", "당신", "그대", "자네", "너",
];

const WORD_STOPWORDS = new Set([
  "그냥", "정말", "진짜", "지금", "오늘", "어제", "내일", "여기", "거기", "이건",
  "저건", "그건", "나는", "너는", "내가", "네가", "우리", "그녀", "아니", "그래",
  "하지만", "그래서", "그런데", "그리고", "모두", "아직", "이미", "다시", "조금",
  "너무", "계속", "바로", "있다", "없다", "한다", "된다", "같은", "있는", "없는",
]);

const SAFE_BANMAL_FORBIDDEN_CANDIDATES: readonly string[] = ["습니다", "십시오"];
const SAFE_POLITE_FORBIDDEN_CANDIDATES: readonly string[] = ["ㅋㅋ", "ㅎㅎ", "레전드"];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function splitSentences(text: string): readonly string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function topRanked(counts: Map<string, number>, limit: number, minCount = 1): readonly RankedTermCount[] {
  return [...counts.entries()]
    .filter(([, count]) => count >= minCount)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"))
    .slice(0, limit)
    .map(([term, count]) => ({ term, count }));
}

function extractEndingToken(sentence: string): string | null {
  const cleaned = cleanSentenceTail(sentence);
  if (cleaned.length < 2) return null;
  const tail = cleaned.slice(-2);
  if (!/^[가-힣]{2}$/u.test(tail)) return null;
  return `~${tail}`;
}

export function detectCliffhangerKind(lines: readonly ParsedEpisodeLine[]): CliffhangerKind {
  const contentLines = lines.filter((line) => line.kind !== "blank" && line.kind !== "header");
  const tailText = contentLines.slice(-2).map((line) => line.rawText).join(" ");
  if (!tailText.trim()) return "calm-close";
  if (/(?:위험|비명|습격|쓰러|폭발|함정|추락|칼날|피투성이|총성)/u.test(tailText)) return "danger";
  if (/(?:정체|사실은|진실|비밀|알고\s*보니|드러났|그가\s*바로)/u.test(tailText)) return "revelation";
  if (/(?:\?|누구|무엇|설마|어째서)/u.test(tailText)) return "question";
  if (/(?:결심|시작하자|돌아가지\s*않|반드시|선택|가자)/u.test(tailText)) return "decision";
  if (/(?:\.{2,}|…)/u.test(tailText)) return "ellipsis";
  return "calm-close";
}

function buildVoiceAnalysis(
  parsedLines: readonly ParsedEpisodeLine[],
  characters: readonly ExtractedCharacter[],
): {
  readonly fingerprints: readonly CharacterVoiceFingerprint[];
  readonly speechShiftConflicts: readonly ContinuityConflictCandidate[];
} {
  const charByName = new Map<string, ExtractedCharacter>();
  for (const character of characters) {
    charByName.set(character.name.toLowerCase(), character);
    for (const alias of character.aliases) charByName.set(alias.toLowerCase(), character);
  }
  const linesByCharacterId = new Map<string, ParsedEpisodeLine[]>();
  for (const line of parsedLines) {
    if (line.kind !== "dialogue" || !line.speakerName) continue;
    const target = charByName.get(line.speakerName.toLowerCase());
    if (!target) continue;
    const list = linesByCharacterId.get(target.id) ?? [];
    list.push(line);
    linesByCharacterId.set(target.id, list);
  }

  const fingerprints: CharacterVoiceFingerprint[] = [];
  const speechShiftConflicts: ContinuityConflictCandidate[] = [];

  for (const character of characters) {
    const speakerLines = linesByCharacterId.get(character.id) ?? [];
    if (speakerLines.length === 0) continue;

    const registerCounts: Record<SpeechRegisterBucket, number> = {
      banmal: 0,
      haeyo: 0,
      hapsyo: 0,
      haoche: 0,
      archaic: 0,
      neutral: 0,
    };
    const endingCounts = new Map<string, number>();
    const addressCounts = new Map<string, number>();
    const wordCounts = new Map<string, number>();
    const evidenceByRegister = new Map<SpeechRegisterBucket, AnalysisEvidence>();
    let totalChars = 0;

    for (const line of speakerLines) {
      totalChars += line.text.length;
      const sentences = splitSentences(line.text);
      for (const sentence of sentences.length > 0 ? sentences : [line.text]) {
        const register = classifyKoreanSentenceRegister(sentence);
        registerCounts[register] += 1;
        if (!evidenceByRegister.has(register)) {
          evidenceByRegister.set(register, {
            episodeNumber: line.episodeNumber,
            episodeTitle: line.episodeTitle,
            quote: line.rawText.trim().slice(0, 120),
            basis: "measured",
          });
        }
        const ending = extractEndingToken(sentence);
        if (ending) endingCounts.set(ending, (endingCounts.get(ending) ?? 0) + 1);
      }

      for (const address of ADDRESS_TERMS) {
        if (line.text.includes(address)) {
          addressCounts.set(address, (addressCounts.get(address) ?? 0) + 1);
        }
      }
      for (const token of line.text.match(/[가-힣]{2,8}/gu) ?? []) {
        if (WORD_STOPWORDS.has(token) || token === character.name) continue;
        wordCounts.set(token, (wordCounts.get(token) ?? 0) + 1);
      }
    }

    const totalSentences = REGISTER_BUCKETS.reduce((sum, key) => sum + registerCounts[key], 0) || 1;
    const registerRatios = {
      banmal: round2(registerCounts.banmal / totalSentences),
      haeyo: round2(registerCounts.haeyo / totalSentences),
      hapsyo: round2(registerCounts.hapsyo / totalSentences),
      haoche: round2(registerCounts.haoche / totalSentences),
      archaic: round2(registerCounts.archaic / totalSentences),
      neutral: round2(registerCounts.neutral / totalSentences),
    };

    const nonNeutral = (["banmal", "haeyo", "hapsyo", "haoche", "archaic"] as const)
      .filter((key) => registerCounts[key] > 0)
      .sort((a, b) => registerCounts[b] - registerCounts[a]);
    const dominantRegister: SpeechRegisterBucket = nonNeutral[0] ?? "neutral";
    const joinedText = speakerLines.map((line) => line.text).join(" ");
    const suggestedForbiddenWords = dominantRegister === "banmal"
      ? SAFE_BANMAL_FORBIDDEN_CANDIDATES.filter((word) => !joinedText.includes(word))
      : (dominantRegister === "haeyo" || dominantRegister === "hapsyo" || dominantRegister === "haoche" || dominantRegister === "archaic")
        ? SAFE_POLITE_FORBIDDEN_CANDIDATES.filter((word) => !joinedText.includes(word))
        : [];

    if (nonNeutral.length >= 2) {
      const firstReg = nonNeutral[0]!;
      const secondReg = nonNeutral[1]!;
      const nonNeutralTotal = nonNeutral.reduce((sum, key) => sum + registerCounts[key], 0);
      if (registerCounts[secondReg] >= 2 && registerCounts[secondReg] / nonNeutralTotal >= 0.25) {
        const firstEv = evidenceByRegister.get(firstReg);
        const secondEv = evidenceByRegister.get(secondReg);
        speechShiftConflicts.push({
          id: `conflict-speech-${character.id}`,
          kind: "speech-shift",
          summary: `${character.name} 대사에서 ${SPEECH_REGISTER_LABELS[firstReg]}(${registerCounts[firstReg]}회)와 ${SPEECH_REGISTER_LABELS[secondReg]}(${registerCounts[secondReg]}회)가 섞여 나와요. 상대별 말투인지 확인해 주세요.`,
          episodeNumbers: character.episodeNumbers,
          basis: "inferred",
          evidence: [firstEv, secondEv].filter((item): item is AnalysisEvidence => Boolean(item)),
        });
      }
    }

    fingerprints.push({
      characterId: character.id,
      characterName: character.name,
      lineCount: speakerLines.length,
      averageLengthChars: round2(totalChars / speakerLines.length),
      dominantRegister,
      registerCounts,
      registerRatios,
      topEndings: topRanked(endingCounts, 5),
      addressTerms: topRanked(addressCounts, 5),
      signatureWords: topRanked(wordCounts, 6, 2).map((item) => item.term),
      suggestedForbiddenWords,
      basis: speakerLines.length >= 3 ? "measured" : "inferred",
      sampleQuotes: speakerLines.slice(0, 3).map((line) => ({
        episodeNumber: line.episodeNumber,
        episodeTitle: line.episodeTitle,
        quote: line.rawText.trim().slice(0, 120),
        basis: "measured",
      })),
    });
  }

  return {
    fingerprints: fingerprints.sort((a, b) => b.lineCount - a.lineCount || a.characterName.localeCompare(b.characterName, "ko")),
    speechShiftConflicts,
  };
}

function hasCompletePanelSequence(lines: readonly ParsedEpisodeLine[]) {
  let expected = 1;
  for (const line of lines) {
    if (!panelMarker.test(line.rawText.trim())) continue;
    if (line.cutNumber !== expected) return false;
    expected++;
  }
  return expected > 1;
}

function extractDirectingDna(
  episodes: readonly EpisodeSource[],
  parsedLines: readonly ParsedEpisodeLine[],
  hasExplicitCutMarkersByEpisode: ReadonlyMap<number, boolean>,
): DirectingDnaSummary {
  const sorted = [...episodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const episodeMetrics: EpisodePacingMetric[] = [];
  const totalShotCounts = new Map<string, number>();
  const cliffCounts = new Map<CliffhangerKind, number>();
  let totalCuts = 0;
  let totalDialogueLines = 0;
  let totalDialogueChars = 0;
  let totalSentences = 0;
  let totalSentenceChars = 0;
  let totalActionEvents = 0;
  let totalSilenceCuts = 0;
  let allExplicitCuts = sorted.length > 0;

  for (const episode of sorted) {
    const epLines = parsedLines.filter((line) => line.episodeNumber === episode.episodeNumber);
    const contentLines = epLines.filter((line) => line.kind !== "blank");
    const explicit = hasExplicitCutMarkersByEpisode.get(episode.episodeNumber) === true && hasCompletePanelSequence(contentLines);
    if (!explicit) allExplicitCuts = false;
    const cutNumbers = new Set(contentLines.map((line) => line.cutNumber));
    const cutCount = Math.max(contentLines.length > 0 ? 1 : 0, cutNumbers.size);
    const dialogueLines = contentLines.filter((line) => line.kind === "dialogue");
    const narrationLines = contentLines.filter((line) => line.kind === "narration");
    const actionLines = contentLines.filter((line) => line.kind === "action");
    const dialogueChars = dialogueLines.reduce((sum, line) => sum + line.text.length, 0);
    const narrationChars = narrationLines.reduce((sum, line) => sum + line.text.length, 0);
    const dialogueCutSet = new Set(dialogueLines.map((line) => line.cutNumber));
    const silenceCutSet = new Set(contentLines.filter((line) => line.kind === "silence").map((line) => line.cutNumber));
    for (const cut of cutNumbers) {
      if (!dialogueCutSet.has(cut) && contentLines.some((line) => line.cutNumber === cut && line.kind === "silence")) {
        silenceCutSet.add(cut);
      }
    }
    const shotTagCounts: Record<string, number> = {};
    for (const line of contentLines) {
      for (const tag of line.shotTags) {
        shotTagCounts[tag] = (shotTagCounts[tag] ?? 0) + 1;
        totalShotCounts.set(tag, (totalShotCounts.get(tag) ?? 0) + 1);
      }
    }
    let epSentenceCount = 0;
    let epSentenceChars = 0;
    for (const line of dialogueLines) {
      for (const sentence of splitSentences(line.text)) {
        epSentenceCount += 1;
        epSentenceChars += sentence.length;
      }
    }
    const cliffhangerKind = detectCliffhangerKind(contentLines);
    cliffCounts.set(cliffhangerKind, (cliffCounts.get(cliffhangerKind) ?? 0) + 1);
    const lastLine = [...contentLines].reverse().find((line) => line.kind !== "header");
    episodeMetrics.push({
      episodeNumber: episode.episodeNumber,
      episodeTitle: episode.title,
      cutCount,
      cutCountBasis: explicit ? "measured" : "inferred",
      lineCount: contentLines.length,
      dialogueCharCount: dialogueChars,
      narrationCharCount: narrationChars,
      silenceCutCount: silenceCutSet.size,
      averageBalloonChars: dialogueLines.length > 0 ? round2(dialogueChars / dialogueLines.length) : 0,
      averageSentenceChars: epSentenceCount > 0 ? round2(epSentenceChars / epSentenceCount) : 0,
      actionTagCount: actionLines.length,
      shotTagCounts,
      cliffhangerKind,
      cliffhangerEvidence: lastLine
        ? {
            episodeNumber: episode.episodeNumber,
            episodeTitle: episode.title,
            quote: lastLine.rawText.trim().slice(0, 120),
            basis: "measured",
          }
        : null,
    });
    totalCuts += cutCount;
    totalDialogueLines += dialogueLines.length;
    totalDialogueChars += dialogueChars;
    totalSentences += epSentenceCount;
    totalSentenceChars += epSentenceChars;
    totalActionEvents += actionLines.length;
    totalSilenceCuts += silenceCutSet.size;
  }

  const ratioTotal = totalActionEvents + totalDialogueLines + totalSilenceCuts;
  const actionRatio = ratioTotal > 0 ? round2(totalActionEvents / ratioTotal) : 0;
  const dialogueRatio = ratioTotal > 0 ? round2(totalDialogueLines / ratioTotal) : 0;
  const silenceRatio = ratioTotal > 0 ? round2(Math.max(0, 1 - actionRatio - dialogueRatio)) : 0;
  const shotSum = [...totalShotCounts.values()].reduce((sum, count) => sum + count, 0);
  const shotTagDistribution = [...totalShotCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"))
    .map(([tag, count]) => ({
      tag,
      count,
      ratio: shotSum > 0 ? round2(count / shotSum) : 0,
    }));
  const cliffhangerDistribution = [...cliffCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, count]) => ({ kind, count }));

  return {
    episodeCount: sorted.length,
    averageCutsPerEpisode: sorted.length > 0 ? round2(totalCuts / sorted.length) : 0,
    cutCountBasis: allExplicitCuts ? "measured" : "inferred",
    totalDialogueChars,
    averageBalloonChars: totalDialogueLines > 0 ? round2(totalDialogueChars / totalDialogueLines) : 0,
    averageSentenceChars: totalSentences > 0 ? round2(totalSentenceChars / totalSentences) : 0,
    actionRatio,
    dialogueRatio,
    silenceRatio,
    shotTagDistribution,
    cliffhangerDistribution,
    episodes: episodeMetrics,
  };
}

export function buildDirectingDnaPromptHint(
  report: Pick<
    ReverseWorldviewReport,
    "projectTitle" | "directingDna" | "voiceFingerprints" | "locations" | "props"
  >,
): string {
  const dna = report.directingDna;
  const topShots = dna.shotTagDistribution.slice(0, 3).map((item) => `${item.tag} ${Math.round(item.ratio * 100)}%`).join(", ");
  const topCliff = dna.cliffhangerDistribution[0];
  const topLocations = report.locations.slice(0, 3).map((item) => item.name).join(", ");
  const topProps = report.props.slice(0, 3).map((item) => item.name).join(", ");
  const lines: string[] = [
    `[연출 DNA 참고 — ${report.projectTitle}]`,
    `- 회차당 컷 수(${dna.cutCountBasis === "measured" ? "실측" : "추정"}): 평균 ${dna.averageCutsPerEpisode}컷`,
    `- 말풍선 호흡(실측): 평균 ${dna.averageBalloonChars}자 / 문장 평균 ${dna.averageSentenceChars}자`,
    `- 장면 비중(추정): 대화 ${Math.round(dna.dialogueRatio * 100)}% · 액션 ${Math.round(dna.actionRatio * 100)}% · 침묵 ${Math.round(dna.silenceRatio * 100)}%`,
  ];
  if (topShots) lines.push(`- 주요 샷 구성: ${topShots}`);
  if (topCliff) lines.push(`- 최다 엔딩 패턴: ${CLIFFHANGER_LABELS[topCliff.kind]} (${topCliff.count}회)`);
  if (topLocations) lines.push(`- 반복 로케이션: ${topLocations}`);
  if (topProps) lines.push(`- 반복 소품: ${topProps}`);
  const voiceLines = report.voiceFingerprints.slice(0, 5).map((voice) => {
    const regLabel = voice.dominantRegister === "neutral"
      ? "판단 유보(중립)"
      : SPEECH_REGISTER_LABELS[voice.dominantRegister];
    const endings = voice.topEndings.slice(0, 3).map((item) => item.term).join("/");
    return `  · ${voice.characterName}: ${regLabel}, 평균 ${voice.averageLengthChars}자${endings ? `, 자주 쓰는 어미 ${endings}` : ""}`;
  });
  if (voiceLines.length > 0) {
    lines.push("- 캐릭터 말투 지문:");
    lines.push(...voiceLines);
  }
  return lines.join("\n");
}

export function analyzeReverseWorldview(
  episodes: readonly EpisodeSource[],
  options: { readonly projectTitle?: string; readonly seedProject?: StoryworldProject } = {},
): ReverseWorldviewReport {
  const core = extractReverseWorldviewCore(episodes, options);
  const { fingerprints, speechShiftConflicts } = buildVoiceAnalysis(core.parsedLines, core.characters);
  const directingDna = extractDirectingDna(episodes, core.parsedLines, core.hasExplicitCutMarkersByEpisode);
  const draft: ReverseWorldviewReport = {
    projectTitle: core.projectTitle,
    generatedAtIso: new Date().toISOString(),
    episodeCount: core.episodeCount,
    totalChars: core.totalChars,
    characters: core.characters,
    relations: core.relations,
    locations: core.locations,
    factions: core.factions,
    props: core.props,
    timeline: core.timeline,
    foreshadows: core.foreshadows,
    conflicts: [...core.conflicts, ...speechShiftConflicts],
    voiceFingerprints: fingerprints,
    directingDna,
    directingPromptHint: "",
    warnings: core.warnings,
    aiEnrichment: null,
  };
  return {
    ...draft,
    directingPromptHint: buildDirectingDnaPromptHint(draft),
  };
}
