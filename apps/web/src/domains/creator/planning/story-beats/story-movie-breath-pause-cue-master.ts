/**
 * 한국어 성우 더빙(ADR) 호흡군(Subglottal Breath Group) 들숨 휴지기(`220ms`/`380ms`) & 과속 발화 감사기 ·
 * 방송/오디오 마스터링 호환 75fps Red-Book CD-Frame `INDEX 01 MM:SS:FF` 큐시트(`.cue`) 컴파일러.
 *
 * - 선할당 `Float64Array(n * 5)` 버퍼 위에서 각 클립의 한글 발화 음절 수, 절 경계 소휴지(`0.22s`),
 *   문장 종결 들숨 휴지(`0.38s`)를 합산해 숨찬 과속 클립을 진단한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface ClipBreathPacingAudit {
  readonly clipId: string;
  readonly cutOrderNumber: number;
  readonly speakerLabel: string;
  readonly hangulSyllableCount: number;
  readonly minorBreathPauseCount: number;
  readonly majorBreathPauseCount: number;
  readonly allocatedDurationSec: number;
  readonly recommendedDurationSec: number;
  readonly speedPressureRatio: number;
  readonly isBreathlessOverSpeed: boolean;
}

export interface TimelineBreathCueReport {
  readonly clipAudits: readonly ClipBreathPacingAudit[];
  readonly breathlessClipIds: readonly string[];
  readonly maxSpeedPressureRatio: number;
  readonly recommendedExtraDurationSec: number;
  readonly summaryKo: string;
}

const TARGET_ACTING_SYLLABLES_PER_SEC = 5.4;
const MINOR_BREATH_SEC = 0.22;
const MAJOR_BREATH_SEC = 0.38;
const CUT_GUARDBAND_SEC = 0.24;

function sanitizeCueString(raw: string): string {
  return raw.replace(/["\r\n]+/gu, " ").trim() || "Track";
}

function countHangulSyllables(text: string): number {
  const safe = text ?? "";
  let count = 0;
  for (let i = 0; i < safe.length; i += 1) {
    const c = safe.charCodeAt(i);
    if ((c >= 0xac00 && c <= 0xd7a3) || (c >= 0x30 && c <= 0x39)) {
      count += 1;
    }
  }
  return count;
}

/**
 * 초(sec)를 표준 오디오 CUE 시트 75fps 타임코드 `MM:SS:FF` (`FF` ∈ `00..74`)로 정확히 변환한다.
 */
export function formatSecondsTo75FpsCueIndex(seconds: number): string {
  const safeSec = Math.max(0, seconds);
  const totalFrames = Math.round(safeSec * 75);
  const ff = totalFrames % 75;
  const totalWholeSec = Math.floor(totalFrames / 75);
  const ss = totalWholeSec % 60;
  const mm = Math.floor(totalWholeSec / 60);
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}:${String(ff).padStart(2, "0")}`;
}

export function analyzeMovieBreathGroupPacing(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): TimelineBreathCueReport {
  const clips = timeline.clips;
  const n = clips.length;
  if (n === 0) {
    return {
      clipAudits: [],
      breathlessClipIds: [],
      maxSpeedPressureRatio: 0,
      recommendedExtraDurationSec: 0,
      summaryKo: "호흡 분석 대상 클립이 없어요.",
    };
  }

  const cutMap = new Map(doc?.cuts.map((c) => [c.id, c]) ?? []);
  // 선할당 Float64Array: [syllables, minorPauses, majorPauses, recommendedSec, pressureRatio]
  const buf = new Float64Array(n * 5);

  for (let i = 0; i < n; i += 1) {
    const clip = clips[i]!;
    const cut = cutMap.get(clip.sourceCutId);
    const spokenText = cut
      ? cut.dialogues.map((d) => d.text ?? "").join(" ")
      : (clip.cutSubtitleKo ?? "");

    const syllables = countHangulSyllables(spokenText);
    const minorPauses = (spokenText.match(/[,，·—]/gu) ?? []).length;
    const majorPauses = Math.max(
      syllables > 0 ? 1 : 0,
      (spokenText.match(/[.!?。！？…]/gu) ?? []).length,
    );

    const allocated = Math.max(0.2, effectiveClipDurationSec(clip));
    const speechSec = syllables / TARGET_ACTING_SYLLABLES_PER_SEC;
    const breathSec =
      minorPauses * MINOR_BREATH_SEC + majorPauses * MAJOR_BREATH_SEC;
    const recommendedSec =
      syllables === 0
        ? Math.min(1.2, allocated)
        : Number((speechSec + breathSec + CUT_GUARDBAND_SEC).toFixed(2));
    const pressure = Number((recommendedSec / allocated).toFixed(3));

    const base = i * 5;
    buf[base] = syllables;
    buf[base + 1] = minorPauses;
    buf[base + 2] = majorPauses;
    buf[base + 3] = recommendedSec;
    buf[base + 4] = pressure;
  }

  const clipAudits: ClipBreathPacingAudit[] = [];
  const breathlessClipIds: string[] = [];
  let maxSpeedPressureRatio = 0;
  let recommendedExtraDurationSec = 0;

  for (let i = 0; i < n; i += 1) {
    const clip = clips[i]!;
    const cut = cutMap.get(clip.sourceCutId);
    const allocated = Math.max(0.2, effectiveClipDurationSec(clip));
    const base = i * 5;
    const recommendedDurationSec = buf[base + 3] ?? allocated;
    const speedPressureRatio = buf[base + 4] ?? 0;
    const isBreathlessOverSpeed = speedPressureRatio > 1.05;

    if (speedPressureRatio > maxSpeedPressureRatio) {
      maxSpeedPressureRatio = speedPressureRatio;
    }
    if (isBreathlessOverSpeed) {
      breathlessClipIds.push(clip.id);
      recommendedExtraDurationSec += Math.max(
        0,
        recommendedDurationSec - allocated,
      );
    }

    const speakers = cut
      ? Array.from(
          new Set(
            cut.dialogues
              .map((d) => (d.speaker ?? "").trim())
              .filter(Boolean),
          ),
        )
      : [];

    clipAudits.push({
      clipId: clip.id,
      cutOrderNumber: i + 1,
      speakerLabel: speakers.join("·") || "내레이션/무음",
      hangulSyllableCount: buf[base] ?? 0,
      minorBreathPauseCount: buf[base + 1] ?? 0,
      majorBreathPauseCount: buf[base + 2] ?? 0,
      allocatedDurationSec: allocated,
      recommendedDurationSec,
      speedPressureRatio,
      isBreathlessOverSpeed,
    });
  }

  const extraRounded = Number(recommendedExtraDurationSec.toFixed(2));
  const summaryKo =
    breathlessClipIds.length > 0
      ? `성우 들숨 부족 ${breathlessClipIds.length}컷 (+${extraRounded}초 여유 권장 · 최고 압박 ${Math.round(maxSpeedPressureRatio * 100)}%)`
      : `성우 호흡군 여유 양호 (최고 발화 밀도 ${Math.round(maxSpeedPressureRatio * 100)}%)`;

  return {
    clipAudits,
    breathlessClipIds,
    maxSpeedPressureRatio,
    recommendedExtraDurationSec: extraRounded,
    summaryKo,
  };
}

/**
 * 표준 75fps Red-Book Audio `.cue` 인덱스 시트를 생성한다.
 */
export function compileMovieAudioCueIndexSheet(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  options?: {
    readonly audioFileName?: string;
    readonly document?: PlotrDocumentState;
  },
): string {
  const safeTitle = sanitizeCueString(projectTitle || "ToonStudio Episode");
  const wavFile = sanitizeCueString(
    options?.audioFileName ?? "episode-master-mix.wav",
  );
  const report = analyzeMovieBreathGroupPacing(timeline, options?.document);

  const lines: string[] = [
    `REM GENERATOR "ToonStudio-ADR-Breath-Cue-Master"`,
    `REM BREATH_SUMMARY "${sanitizeCueString(report.summaryKo)}"`,
    `TITLE "${safeTitle}"`,
    `PERFORMER "ToonStudio Voice Ensemble"`,
    `FILE "${wavFile}" WAVE`,
  ];

  let cursorSec = 0;
  timeline.clips.forEach((clip, idx) => {
    const audit = report.clipAudits[idx];
    const dur = Math.max(0.1, effectiveClipDurationSec(clip));
    const trackNo = String(idx + 1).padStart(2, "0");
    const trackTitle = sanitizeCueString(
      `Cut ${idx + 1} - ${clip.labelKo || clip.cutSubtitleKo || "Scene"}`,
    );
    const performer = sanitizeCueString(audit?.speakerLabel ?? "Cast");
    const pregapSec =
      idx > 0 && (audit?.majorBreathPauseCount ?? 0) > 0
        ? Math.min(0.18, dur * 0.1)
        : 0;

    lines.push(`  TRACK ${trackNo} AUDIO`);
    lines.push(`    TITLE "${trackTitle}"`);
    lines.push(`    PERFORMER "${performer}"`);
    if (pregapSec > 0) {
      lines.push(`    INDEX 00 ${formatSecondsTo75FpsCueIndex(cursorSec)}`);
      lines.push(
        `    INDEX 01 ${formatSecondsTo75FpsCueIndex(cursorSec + pregapSec)}`,
      );
    } else {
      lines.push(`    INDEX 01 ${formatSecondsTo75FpsCueIndex(cursorSec)}`);
    }
    cursorSec += dur;
  });

  return `${lines.join("\n")}\n`;
}
