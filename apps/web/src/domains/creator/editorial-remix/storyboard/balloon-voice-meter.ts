/**
 * fresh-ideas-voice-rehearsal-meter.ts
 *
 * 콘티 패킷(3·4컷) 대사 초안의 한국어 음절 수, 문장부호 휴지(쉼표·마침표·말줄임표),
 * 말풍선 발화 톤(normal / shout / thought / caption)별 분당 음절 속도(CPM)를 계산해
 * 컷별 예상 낭독 시간(초), 1컷 1호흡 적정성(<= 4.5초), 60초 숏폼 보이스오버 예산,
 * 타임코드 SRT 자막 큐시트를 생성한다.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크/스토리지 무의존).
 */

export type RehearsalVoiceToneId = "normal" | "shout" | "thought" | "caption";

export interface CutVoiceRehearsalInput {
  readonly cutNumber: 1 | 2 | 3 | 4;
  readonly beatRoleKo: string;
  readonly speakerKo?: string | null | undefined;
  readonly dialogueDraftKo: string;
  readonly toneOverride?: RehearsalVoiceToneId | null | undefined;
}

export interface CutVoiceRehearsalMetric {
  readonly cutNumber: 1 | 2 | 3 | 4;
  readonly speakerKo: string;
  readonly toneId: RehearsalVoiceToneId;
  readonly toneLabelKo: string;
  readonly syllableCount: number;
  readonly pauseBonusSeconds: number;
  readonly estimatedSeconds: number;
  readonly startSecond: number;
  readonly endSecond: number;
  readonly singleBreathPassed: boolean;
  readonly pacingStatus: "optimal" | "tight" | "over-breath";
  readonly pacingAdviceKo: string;
}

export interface StoryboardVoiceRehearsalReport {
  readonly cuts: readonly CutVoiceRehearsalMetric[];
  readonly totalSyllables: number;
  readonly totalDurationSeconds: number;
  readonly shortForm60sRemainingSeconds: number;
  readonly fitsShortForm60s: boolean;
  readonly allSingleBreathPassed: boolean;
  readonly summaryBadgeKo: string;
  readonly rehearsalScriptKo: string;
  readonly rehearsalSrtKo: string;
}

export const MAX_SINGLE_BREATH_SECONDS = 4.5;
export const SHORT_FORM_BUDGET_SECONDS = 60;

const TONE_CPM: Readonly<
  Record<RehearsalVoiceToneId, { readonly cpm: number; readonly labelKo: string }>
> = {
  normal: { cpm: 310, labelKo: "일반 대화 호흡" },
  shout: { cpm: 350, labelKo: "외침·강조 호흡" },
  thought: { cpm: 265, labelKo: "독백·속마음 호흡" },
  caption: { cpm: 285, labelKo: "내레이션 호흡" },
};

export function inferRehearsalVoiceTone(
  dialogueKo: string,
  speakerKo?: string,
): RehearsalVoiceToneId {
  if (speakerKo && /(?:내레이션|해설|캡션)/u.test(speakerKo)) return "caption";
  if (/^\s*\(.*\)\s*$/u.test(dialogueKo) || /(?:속마음|독백)/u.test(speakerKo ?? "")) {
    return "thought";
  }
  if (/[!?]{2,}/u.test(dialogueKo) || /(?:잠깐|안\s*돼|멈춰|당장)/u.test(dialogueKo)) {
    return "shout";
  }
  return "normal";
}

export function countSpokenUnits(text: string): number {
  return text.replace(/[\s"'“”‘’()[\]{}<>.,!?~…·\-:;]/gu, "").length;
}

export function computePunctuationPauseSeconds(text: string): number {
  const commaMatches = text.match(/[,，·]/gu)?.length ?? 0;
  const ellipsisMatches = text.match(/(?:\.{3,}|…)/gu)?.length ?? 0;
  const sentenceEndMatches = text.match(/[.!?。！？]/gu)?.length ?? 0;
  const rawPause =
    commaMatches * 0.22 + ellipsisMatches * 0.45 + Math.max(0, sentenceEndMatches - 1) * 0.32;
  return Math.round(Math.min(2.4, rawPause) * 100) / 100;
}

function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const mins = Math.floor(totalMs / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `00:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function evaluateStoryboardVoiceRehearsal(
  cuts: readonly CutVoiceRehearsalInput[],
  transformText: (raw: string) => string = (raw) => raw,
): StoryboardVoiceRehearsalReport {
  let cursorSeconds = 0;
  const metrics: CutVoiceRehearsalMetric[] = cuts.map((cut, index) => {
    if (index > 0) {
      cursorSeconds = Math.round((cursorSeconds + 0.4) * 10) / 10;
    }
    const cleanText = transformText(cut.dialogueDraftKo).trim();
    const speakerKo = transformText(cut.speakerKo ?? "").replace(/\s+/gu, " ").trim() || "주인공";
    const toneId = cut.toneOverride ?? inferRehearsalVoiceTone(cleanText, speakerKo);
    const toneSpec = TONE_CPM[toneId];
    const syllableCount = countSpokenUnits(cleanText);
    const pauseBonusSeconds = computePunctuationPauseSeconds(cleanText);
    const baseSeconds = syllableCount === 0 ? 0.6 : (syllableCount / toneSpec.cpm) * 60 + 0.35;
    const estimatedSeconds = Math.round((baseSeconds + pauseBonusSeconds) * 10) / 10;
    const startSecond = cursorSeconds;
    const endSecond = Math.round((startSecond + estimatedSeconds) * 10) / 10;
    cursorSeconds = endSecond;

    const singleBreathPassed = estimatedSeconds <= MAX_SINGLE_BREATH_SECONDS;
    const pacingStatus: CutVoiceRehearsalMetric["pacingStatus"] =
      estimatedSeconds <= 3.6 ? "optimal" : singleBreathPassed ? "tight" : "over-breath";

    const pacingAdviceKo =
      pacingStatus === "optimal"
        ? `1호흡 안정 (${estimatedSeconds}초)`
        : pacingStatus === "tight"
          ? `호흡 상한 근접 (${estimatedSeconds}초/${MAX_SINGLE_BREATH_SECONDS}초)`
          : `호흡 초과 (${estimatedSeconds}초 > ${MAX_SINGLE_BREATH_SECONDS}초) · 두 말풍선 분할 권장`;

    return Object.freeze({
      cutNumber: cut.cutNumber,
      speakerKo,
      toneId,
      toneLabelKo: toneSpec.labelKo,
      syllableCount,
      pauseBonusSeconds,
      estimatedSeconds,
      startSecond,
      endSecond,
      singleBreathPassed,
      pacingStatus,
      pacingAdviceKo,
    });
  });

  const totalSyllables = metrics.reduce((acc, m) => acc + m.syllableCount, 0);
  const totalDurationSeconds = cursorSeconds;
  const shortForm60sRemainingSeconds =
    Math.round((SHORT_FORM_BUDGET_SECONDS - totalDurationSeconds) * 10) / 10;
  const fitsShortForm60s = totalDurationSeconds <= SHORT_FORM_BUDGET_SECONDS;
  const allSingleBreathPassed = metrics.every((m) => m.singleBreathPassed);

  const summaryBadgeKo = `보이스 리허설 총 ${totalDurationSeconds}초 (${totalSyllables}음절) · 1호흡 ${
    allSingleBreathPassed ? "전 컷 적정" : "분할 점검"
  }`;

  const scriptLines = [
    `# [보이스 리허설 큐시트] 총 ${totalDurationSeconds}초 / 60초 예산 (여유 ${shortForm60sRemainingSeconds}초)`,
    ...metrics.map((m, idx) => {
      const lineText = transformText(cuts[idx]?.dialogueDraftKo ?? "").trim();
      return `- 컷 ${m.cutNumber} [${m.speakerKo} · ${m.toneLabelKo} · ${m.startSecond}s~${m.endSecond}s (${m.estimatedSeconds}초)]: "${lineText}" (${m.pacingAdviceKo})`;
    }),
  ];

  const srtBlocks = metrics.map((m, idx) => {
    const lineText = transformText(cuts[idx]?.dialogueDraftKo ?? "").replace(/\s+/gu, " ").trim() || "(무대사 호흡 컷)";
    return [
      String(idx + 1),
      `${formatSrtTimestamp(m.startSecond)} --> ${formatSrtTimestamp(m.endSecond)}`,
      `[${m.speakerKo}] ${lineText}`,
    ].join("\n");
  });

  return Object.freeze({
    cuts: Object.freeze(metrics),
    totalSyllables,
    totalDurationSeconds,
    shortForm60sRemainingSeconds,
    fitsShortForm60s,
    allSingleBreathPassed,
    summaryBadgeKo,
    rehearsalScriptKo: scriptLines.join("\n"),
    rehearsalSrtKo: srtBlocks.join("\n\n"),
  });
}
