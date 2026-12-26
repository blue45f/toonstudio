import { buildEpisodeAudioCueSheet, formatSmpteTimecode, formatWebVttTimestamp, type EpisodeAudioCueSheet, type ExportWebVttOptions, type ExportAudioCueJsonOptions, type AudioCueEdlEvent, type ScheduledAudioCut } from "./audio-cue-director-engine";
import { MAX_AUDIO_CUTS } from "./audio-cue-input-contract";

function checkExportNumber(value: number | undefined, maximum = 86400000): void {
  if (value !== undefined && (!Number.isFinite(value) || Math.abs(value) > maximum)) throw new RangeError("오디오 큐 수치가 예제에서 쓸 수 있는 범위를 벗어났어요.");
}
function checkExportText(value: string, maximum = 2048): void {
  if (typeof value !== "string" || value.length > maximum) throw new RangeError("오디오 큐 원문이 길이 한도를 넘었어요.");
}
function minimumDurationForRebuild(cut: ScheduledAudioCut): number {
  if (!cut.lipSync.hasSpokenDialogue) return cut.durationMs;
  const lower = Math.round((cut.lipSync.durationMs + 220) * 10) / 10;
  const upper = Math.round((cut.lipSync.durationMs + 750) * 10) / 10;
  if (cut.durationMs === lower) return 400;
  if (cut.durationMs === upper) return 600000;
  return cut.durationMs;
}
function matches(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) return true;
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((value, index) => matches(actual[index], value));
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object" || Array.isArray(actual)) return false;
  const keys = Object.keys(expected);
  return Object.keys(actual).length === keys.length && keys.every((key) => matches(Reflect.get(actual, key), Reflect.get(expected, key)));
}
function assertAudioCueExport(sheet: EpisodeAudioCueSheet): void {
  const ancestors = new WeakSet<object>(); let nodes = 0; let textLength = 0;
  function visit(value: unknown, depth: number): void {
    nodes += 1;
    if (nodes > 5000000 || depth > 20) throw new RangeError("큐시트 크기·깊이 상한을 넘었어요.");
    if (typeof value === "number") checkExportNumber(value);
    if (typeof value === "string") { checkExportText(value, 8192); textLength += value.length; if (textLength > 8000000) throw new RangeError("큐시트 원문 상한을 넘었어요."); }
    if (!value || typeof value !== "object") return;
    if (ancestors.has(value)) throw new RangeError("순환 큐시트는 지원하지 않아요.");
    ancestors.add(value);
    if (Array.isArray(value) && value.length > 300000) throw new RangeError("큐시트 목록 상한을 넘었어요.");
    for (const child of Object.values(value)) visit(child, depth + 1);
    ancestors.delete(value);
  }
  visit(sheet, 0);
  if (sheet.cuts.length > MAX_AUDIO_CUTS) throw new RangeError("컷 상한은 64개예요.");
  const model = buildEpisodeAudioCueSheet({
    episodeTitle: sheet.originalEpisodeTitle ?? sheet.episodeTitle, episodeNumber: sheet.episodeNumber, fps: sheet.fps,
    targetLufs: sheet.targetLufs, dialogueDuckingDb: sheet.dialogueDuckingDb,
    duckingAttackMs: sheet.duckingAttackMs, duckingReleaseMs: sheet.duckingReleaseMs,
    cuts: sheet.cuts.map((cut) => ({
      id: cut.cutId, label: cut.label, panelHeightPx: cut.panelHeightPx, speaker: cut.speaker, dialogue: cut.dialogue,
      emotionTone: cut.emotionTone, bgmMood: cut.bgmMood, syllablesPerSecond: cut.lipSync.baseSyllablesPerSecond,
      crossfadeMs: cut.crossfadeMs, minCutDurationMs: minimumDurationForRebuild(cut),
      sfxMarkers: cut.sfxEvents.map((marker) => ({ id: marker.eventId, category: marker.category, label: marker.label, offsetRatio01: marker.offsetRatio01, gainDb: marker.gainDb, pan: marker.pan, durationMs: marker.durationMs })),
    })),
  });
  if (!matches({ ...sheet, originalEpisodeTitle: sheet.originalEpisodeTitle ?? sheet.episodeTitle }, model)) throw new RangeError("외부 큐시트가 현재 모델과 일치하지 않아요.");
}

function round1(value: number): number { return Math.round(value * 10) / 10; }

function sanitizeWebVttText(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/[\r\n]+/gu, " ");
}

/** 에피소드 오디오 큐시트를 표준 WebVTT(`.vtt`) 자막 문자열로 직렬화한다. */
export function exportAudioCueWebVtt(cueSheet: EpisodeAudioCueSheet, options?: ExportWebVttOptions): string {
  assertAudioCueExport(cueSheet);
  const includeCueNotes = options?.includeCueNotes ?? true;
  const includeSfxCaptions = options?.includeSfxCaptions ?? true;
  const lines: string[] = ["WEBVTT", ""];

  if (includeCueNotes) {
    lines.push(
      `NOTE ${sanitizeWebVttText(cueSheet.episodeTitle)} | dataSourceKind=${cueSheet.dataSourceKind} | target=${cueSheet.targetLufs} LUFS | ducking=${cueSheet.dialogueDuckingDb} dB | fps=${cueSheet.fps}`,
      "",
    );
  }

  let cueNumber = 1;
  for (const cut of cueSheet.cuts) {
    if (cut.lipSync.hasSpokenDialogue && cut.dialogue.length > 0) {
      const startTs = formatWebVttTimestamp(cut.lipSync.startTimeMs);
      const endTs = formatWebVttTimestamp(Math.max(cut.lipSync.startTimeMs + 100, cut.lipSync.endTimeMs));
      if (includeCueNotes) {
        lines.push(`NOTE cut=${sanitizeWebVttText(cut.cutId)} scroll=${cut.scrollStartPct}%..${cut.scrollEndPct}% mood=${cut.bgmMood} tone=${cut.emotionTone} duck=${cut.isDuckingActive ? `${cueSheet.dialogueDuckingDb}dB` : "0dB"}`, "");
      }
      lines.push(String(cueNumber), `${startTs} --> ${endTs}`, `<v ${sanitizeWebVttText(cut.speaker || "화자")}>${sanitizeWebVttText(cut.dialogue)}`, "");
      cueNumber += 1;
    }
    if (includeSfxCaptions) {
      for (const sfx of cut.sfxEvents) {
        const startTs = formatWebVttTimestamp(sfx.triggerTimeMs);
        const endTs = formatWebVttTimestamp(Math.max(sfx.triggerTimeMs + 120, sfx.endTimeMs));
        lines.push(String(cueNumber), `${startTs} --> ${endTs}`, `[SFX: ${sanitizeWebVttText(sfx.label)}]`, "");
        cueNumber += 1;
      }
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

/** 에피소드 오디오 큐시트를 SMPTE 타임코드 기반 EDL/JSON 문자열로 직렬화한다. */
export function exportAudioCueJson(cueSheet: EpisodeAudioCueSheet, options?: ExportAudioCueJsonOptions): string {
  assertAudioCueExport(cueSheet);
  const includeLipSyncFrames = options?.includeLipSyncFrames ?? false;
  const pretty = options?.pretty ?? true;
  const edlEvents: AudioCueEdlEvent[] = [];
  let edlIndex = 1;

  for (const tr of cueSheet.bgmTransitions) {
    const outMs = tr.triggerTimeMs + Math.max(100, tr.crossfadeMs);
    edlEvents.push({
      edlIndex: edlIndex++, track: "BGM", cutId: tr.cutId, cutIndex: tr.cutIndex, triggerScrollPct: tr.triggerScrollPct,
      inTimeMs: tr.triggerTimeMs, outTimeMs: round1(outMs),
      inTimecode: formatSmpteTimecode(tr.triggerTimeMs, cueSheet.fps), outTimecode: formatSmpteTimecode(outMs, cueSheet.fps),
      label: `${tr.fromMood ?? "START"} -> ${tr.toMood}`, detail: `crossfade=${tr.crossfadeMs}ms curve=${tr.curve} target=${tr.targetLufs}LUFS`,
    });
  }
  for (const cut of cueSheet.cuts) {
    if (cut.lipSync.hasSpokenDialogue) {
      edlEvents.push({
        edlIndex: edlIndex++, track: "VOICE", cutId: cut.cutId, cutIndex: cut.cutIndex, triggerScrollPct: cut.scrollStartPct,
        inTimeMs: cut.lipSync.startTimeMs, outTimeMs: cut.lipSync.endTimeMs,
        inTimecode: formatSmpteTimecode(cut.lipSync.startTimeMs, cueSheet.fps), outTimecode: formatSmpteTimecode(cut.lipSync.endTimeMs, cueSheet.fps),
        label: `${cut.speaker || "화자"} (${cut.emotionTone})`, detail: `syllables=${cut.lipSync.hangulSyllableCount} frames=${cut.lipSync.totalFrames}`,
      });
    }
  }
  for (const env of cueSheet.duckingEnvelopes) {
    edlEvents.push({
      edlIndex: edlIndex++, track: "DUCK", cutId: env.cutId, cutIndex: env.cutIndex, triggerScrollPct: env.triggerScrollPct,
      inTimeMs: env.startTimeMs, outTimeMs: env.endTimeMs,
      inTimecode: formatSmpteTimecode(env.startTimeMs, cueSheet.fps), outTimecode: formatSmpteTimecode(env.endTimeMs, cueSheet.fps),
      label: `BGM Duck ${env.duckingDb}dB`, detail: `base=${env.baseLufs}LUFS ducked=${env.duckedLufs}LUFS attack=${env.attackMs}ms release=${env.releaseMs}ms`,
    });
  }
  for (const sfx of cueSheet.sfxSchedule) {
    edlEvents.push({
      edlIndex: edlIndex++, track: "SFX", cutId: sfx.cutId, cutIndex: sfx.cutIndex, triggerScrollPct: sfx.triggerScrollPct,
      inTimeMs: sfx.triggerTimeMs, outTimeMs: sfx.endTimeMs,
      inTimecode: formatSmpteTimecode(sfx.triggerTimeMs, cueSheet.fps), outTimecode: formatSmpteTimecode(sfx.endTimeMs, cueSheet.fps),
      label: sfx.label, detail: `category=${sfx.category} gain=${sfx.gainDb}dB pan=${sfx.pan} peakLimit=${sfx.peakLimitDbfs}dBFS`,
    });
  }

  edlEvents.sort((a, b) => a.inTimeMs - b.inTimeMs || a.edlIndex - b.edlIndex);

  const payload = {
    schemaVersion: "webtoon-audio-cue-edl/v1" as const,
    dataSourceKind: cueSheet.dataSourceKind,
    estimateNoticeKo: cueSheet.estimateNoticeKo,
    metadata: {
      episodeTitle: cueSheet.episodeTitle, originalEpisodeTitle: cueSheet.originalEpisodeTitle ?? cueSheet.episodeTitle, episodeNumber: cueSheet.episodeNumber, fps: cueSheet.fps,
      targetLufs: cueSheet.targetLufs, dialogueDuckingDb: cueSheet.dialogueDuckingDb,
      duckingAttackMs: cueSheet.duckingAttackMs, duckingReleaseMs: cueSheet.duckingReleaseMs,
      totalDurationMs: cueSheet.totalDurationMs, totalDurationTimecode: formatSmpteTimecode(cueSheet.totalDurationMs, cueSheet.fps),
      totalPanelHeightPx: cueSheet.totalPanelHeightPx,
    },
    summary: cueSheet.summary,
    edlEvents: edlEvents.map((ev, idx) => ({ ...ev, edlIndex: idx + 1 })),
    bgmTransitions: cueSheet.bgmTransitions,
    duckingEnvelopes: cueSheet.duckingEnvelopes,
    sfxSchedule: cueSheet.sfxSchedule,
    cuts: cueSheet.cuts.map((cut) => ({
      cutId: cut.cutId, cutIndex: cut.cutIndex, label: cut.label,
      scrollStartPct: cut.scrollStartPct, scrollEndPct: cut.scrollEndPct,
      inTimecode: formatSmpteTimecode(cut.startTimeMs, cueSheet.fps), outTimecode: formatSmpteTimecode(cut.endTimeMs, cueSheet.fps),
      bgmMood: cut.bgmMood, crossfadeMs: cut.crossfadeMs, speaker: cut.speaker, dialogue: cut.dialogue,
      emotionTone: cut.emotionTone, bgmTargetLufs: cut.bgmTargetLufs, bgmDuckedLufs: cut.bgmDuckedLufs, isDuckingActive: cut.isDuckingActive,
      lipSync: {
        dataSourceKind: cut.lipSync.dataSourceKind, hangulSyllableCount: cut.lipSync.hangulSyllableCount,
        totalFrames: cut.lipSync.totalFrames, effectiveSyllablesPerSecond: cut.lipSync.effectiveSyllablesPerSecond,
        visemeDistribution: cut.lipSync.visemeDistribution, segments: cut.lipSync.segments,
        ...(includeLipSyncFrames ? { frames: cut.lipSync.frames } : {}),
      },
      sfxEvents: cut.sfxEvents,
    })),
  };

  return JSON.stringify(payload, null, pretty ? 2 : 0);
}
