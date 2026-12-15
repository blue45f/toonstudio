/**
 * 시나리오 노드 대사(`ScenarioSceneNode.dialogues`) ⇄ 모션 웹툰 타임라인·화자별 `.srt` 더빙 큐시트 동기화기.
 *
 * - `convertScenarioGraphToMotionEpisode`가 만든 컷별 타임라인 오프셋·재생 길이를 기준으로
 *   한국어 음절·문장부호 휴지 기반 발화 길이(`MAX_SINGLE_BREATH_SECONDS = 4.5s`)를 계측한다.
 * - ComfyUI 말풍선 안전영역(`BalloonSafeZoneMaskLayout`)의 정규화 좌표(`resolveNormalizedBalloonSafeZonePlacement`)를
 *   각 대사 큐에 바인딩해 모션 자막 박스가 생성 이미지의 인물 얼굴을 가리지 않도록 보장한다.
 * - 시간 자릿수를 고정한(`HH:MM:SS,mmm`) 표준 SubRip `.srt`와 화자별 더빙 큐시트를 일괄 출력한다.
 */

import type { ScenarioNodeGraphDocument } from "@toonstudio/contracts/scenario-node-pipeline";

import {
  resolveNormalizedBalloonSafeZonePlacement,
  type BalloonSafeZoneMaskLayout,
  type BalloonSafeZoneNormBox,
} from "../ai/studio-comfy-balloon-safezone-mask";
import {
  parseRecommendedCutRoutingFromDirectingRule,
  type RecommendedCutComfyRouting,
} from "../editorial-remix/storyboard/scenario-node-bridge";
import {
  computePunctuationPauseSeconds,
  countSpokenUnits,
  inferRehearsalVoiceTone,
  MAX_SINGLE_BREATH_SECONDS,
  type RehearsalVoiceToneId,
} from "../editorial-remix/storyboard/balloon-voice-meter";
import { clampCutDuration, type MotionEpisode } from "./motion-webtoon-model";
import { convertScenarioGraphToMotionEpisode } from "./scenario-node-to-motion-bridge";

const TONE_CPM_MAP: Readonly<Record<RehearsalVoiceToneId, number>> = Object.freeze({
  normal: 310,
  shout: 350,
  thought: 265,
  caption: 285,
});

export interface ScenarioMotionDubbingCueRow {
  readonly cueIndex: number;
  readonly cueId: string;
  readonly sceneNumber: number;
  readonly cutId: string;
  readonly speakerNameKo: string;
  readonly characterId: string;
  readonly voicePresetId: string;
  readonly toneId: RehearsalVoiceToneId;
  readonly lineTextKo: string;
  readonly syllableCount: number;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly spokenDurationSeconds: number;
  readonly startTimecodeSrt: string;
  readonly endTimecodeSrt: string;
  readonly singleBreathPassed: boolean;
  readonly safeZoneLayout: BalloonSafeZoneMaskLayout;
  readonly safeZoneBox: BalloonSafeZoneNormBox;
}

export interface ScenarioMotionDubbingPack {
  readonly projectId: string;
  readonly episodeTitleKo: string;
  readonly episode: MotionEpisode;
  readonly totalDurationSeconds: number;
  readonly cues: readonly ScenarioMotionDubbingCueRow[];
  readonly overBreathCueIds: readonly string[];
  readonly speakerLineCounts: Readonly<Record<string, number>>;
  readonly srtText: string;
  readonly cueSheetMarkdownKo: string;
}

export function formatSubRipTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function estimateSpokenSeconds(lineText: string, speakerKo: string): {
  readonly toneId: RehearsalVoiceToneId;
  readonly syllableCount: number;
  readonly spokenDurationSeconds: number;
} {
  const toneId = inferRehearsalVoiceTone(lineText, speakerKo);
  const syllableCount = countSpokenUnits(lineText);
  const pauseBonus = computePunctuationPauseSeconds(lineText);
  const cpm = TONE_CPM_MAP[toneId];
  const baseSec = syllableCount === 0 ? 0.6 : (syllableCount / cpm) * 60 + 0.35;
  const spokenDurationSeconds = Math.round((baseSec + pauseBonus) * 100) / 100;
  return { toneId, syllableCount, spokenDurationSeconds };
}

/**
 * 시나리오 노드 그래프의 씬별 대사를 모션 타임라인·안전영역 좌표·4.5초 단호흡 계측과 동기화해
 * 표준 `.srt` 및 화자별 더빙 큐시트 팩으로 빌드한다.
 */
export function buildScenarioMotionDubbingPack(params: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly renderedImages?: Readonly<Record<string, string>>;
  readonly cutWorkflowRouting?: Readonly<Record<string, RecommendedCutComfyRouting>>;
}): ScenarioMotionDubbingPack {
  const episode = convertScenarioGraphToMotionEpisode(
    params.graph,
    params.renderedImages ?? {},
  );
  const characterById = new Map(episode.characters.map((c) => [c.id, c]));

  const cutMetaByMotionCutId = new Map<
    string,
    {
      readonly sceneNumber: number;
      readonly cutId: string;
      readonly safeZoneLayout: BalloonSafeZoneMaskLayout;
    }
  >();
  for (const scene of params.graph.scenes) {
    for (const cut of scene.cuts) {
      const explicit = params.cutWorkflowRouting?.[cut.id]?.balloonSafeZoneLayout;
      const parsed = parseRecommendedCutRoutingFromDirectingRule(
        cut.directingRuleKo,
      ).balloonSafeZoneLayout;
      const fallback: BalloonSafeZoneMaskLayout =
        scene.dialogues.length === 0
          ? "none"
          : scene.sceneNumber % 2 === 1
            ? "top-right-lead"
            : "top-left-lead";
      cutMetaByMotionCutId.set(`${cut.id}-motion-cut`, {
        sceneNumber: scene.sceneNumber,
        cutId: cut.id,
        safeZoneLayout: explicit ?? parsed ?? fallback,
      });
    }
  }

  const cues: ScenarioMotionDubbingCueRow[] = [];
  const overBreathCueIds: string[] = [];
  const speakerLineCounts: Record<string, number> = {};
  let timelineCursorSec = 0;

  for (const motionCut of episode.cuts) {
    const cutDuration = clampCutDuration(motionCut.direction.durationSeconds);
    const cutEndSec = Number((timelineCursorSec + cutDuration).toFixed(3));
    const meta = cutMetaByMotionCutId.get(motionCut.id) ?? {
      sceneNumber: 1,
      cutId: motionCut.id.replace(/-motion-cut$/u, ""),
      safeZoneLayout: "none" as const,
    };
    const placement = resolveNormalizedBalloonSafeZonePlacement(
      meta.safeZoneLayout,
    );

    motionCut.dialogues.forEach((dlg, idx) => {
      const cleanLine = dlg.text.replace(/\s+/gu, " ").trim();
      if (!cleanLine) return;

      const character = characterById.get(dlg.characterId);
      const speakerNameKo = character?.nameKo ?? "내레이션";
      const voicePresetId = character?.presetId ?? "narrator";
      const { toneId, syllableCount, spokenDurationSeconds } =
        estimateSpokenSeconds(cleanLine, speakerNameKo);

      const nextDialogue = motionCut.dialogues[idx + 1];
      const maxEndWithinCut = nextDialogue
        ? timelineCursorSec + Math.max(dlg.startOffsetSeconds + 0.35, nextDialogue.startOffsetSeconds - 0.08)
        : cutEndSec - 0.05;

      const startSeconds = Number(
        (timelineCursorSec + Math.max(0, dlg.startOffsetSeconds)).toFixed(3),
      );
      const endSeconds = Number(
        Math.max(
          startSeconds + 0.35,
          Math.min(maxEndWithinCut, startSeconds + spokenDurationSeconds),
        ).toFixed(3),
      );
      const singleBreathPassed =
        spokenDurationSeconds <= MAX_SINGLE_BREATH_SECONDS;
      if (!singleBreathPassed) {
        overBreathCueIds.push(dlg.id);
      }
      speakerLineCounts[speakerNameKo] =
        (speakerLineCounts[speakerNameKo] ?? 0) + 1;

      const defaultSafeZoneBox: BalloonSafeZoneNormBox = {
        xNorm: 0.1,
        yNorm: 0.76,
        widthNorm: 0.8,
        heightNorm: 0.18,
        roleKo: "하단 표준 자막 안전영역",
      };
      const safeZoneBox =
        placement.boxes.length > 0
          ? (placement.boxes[idx % placement.boxes.length] ?? defaultSafeZoneBox)
          : defaultSafeZoneBox;

      cues.push(
        Object.freeze({
          cueIndex: cues.length + 1,
          cueId: dlg.id,
          sceneNumber: meta.sceneNumber,
          cutId: meta.cutId,
          speakerNameKo,
          characterId: dlg.characterId,
          voicePresetId,
          toneId,
          lineTextKo: cleanLine,
          syllableCount,
          startSeconds,
          endSeconds,
          spokenDurationSeconds,
          startTimecodeSrt: formatSubRipTimestamp(startSeconds),
          endTimecodeSrt: formatSubRipTimestamp(endSeconds),
          singleBreathPassed,
          safeZoneLayout: meta.safeZoneLayout,
          safeZoneBox,
        }),
      );
    });

    timelineCursorSec = cutEndSec;
  }

  const srtBlocks = cues.map((cue) =>
    [
      String(cue.cueIndex),
      `${cue.startTimecodeSrt} --> ${cue.endTimecodeSrt}`,
      `[${cue.speakerNameKo}] ${cue.lineTextKo}`,
    ].join("\n"),
  );
  const srtText = srtBlocks.length > 0 ? `${srtBlocks.join("\n\n")}\n` : "";

  const cueSheetLines = [
    `# ${episode.titleKo} — 모션 더빙·자막 큐시트 (총 ${timelineCursorSec.toFixed(1)}초 · 대사 ${cues.length}큐)`,
    ...cues.map(
      (cue) =>
        `- ${String(cue.cueIndex).padStart(2, "0")} [${cue.startTimecodeSrt} → ${cue.endTimecodeSrt}] 씬 #${cue.sceneNumber} · ${cue.speakerNameKo}(${cue.voicePresetId}): "${cue.lineTextKo}" (${cue.spokenDurationSeconds}초 · 여백 ${cue.safeZoneLayout})`,
    ),
  ];

  return Object.freeze({
    projectId: params.graph.projectId,
    episodeTitleKo: episode.titleKo,
    episode,
    totalDurationSeconds: Number(timelineCursorSec.toFixed(3)),
    cues: Object.freeze(cues),
    overBreathCueIds: Object.freeze(overBreathCueIds),
    speakerLineCounts: Object.freeze(speakerLineCounts),
    srtText,
    cueSheetMarkdownKo: cueSheetLines.join("\n"),
  });
}

/** 모션 더빙 큐시트 팩에서 표준 SubRip(`.srt`) 문자열만 즉시 반환한다. */
export function exportScenarioMotionDubbingSrt(
  packOrGraph:
    | ScenarioMotionDubbingPack
    | {
        readonly graph: ScenarioNodeGraphDocument;
        readonly renderedImages?: Readonly<Record<string, string>>;
        readonly cutWorkflowRouting?: Readonly<Record<string, RecommendedCutComfyRouting>>;
      },
): string {
  if ("srtText" in packOrGraph) {
    return packOrGraph.srtText;
  }
  return buildScenarioMotionDubbingPack(packOrGraph).srtText;
}

/** 브라우저에서 UTF-8 텍스트 파일을 다운로드한다. */
export function downloadScenarioTextBlob(
  filename: string,
  content: string,
  mime = "application/json",
): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 시나리오 노드 그래프를 `.srt` 더빙 자막 파일로 즉시 내려받고 한국어 요약 상태 문구를 반환한다. */
export function downloadScenarioMotionDubbingSrt(params: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly renderedImages?: Readonly<Record<string, string>>;
}): string {
  const pack = buildScenarioMotionDubbingPack(params);
  downloadScenarioTextBlob(
    `${params.graph.projectId}-motion-dubbing.srt`,
    exportScenarioMotionDubbingSrt(pack),
    "application/x-subrip",
  );
  return `모션 더빙 SubRip(.srt) 자막(${pack.cues.length}큐 · 총 ${pack.totalDurationSeconds.toFixed(1)}초 · 4.5초 단호흡 초과 ${pack.overBreathCueIds.length}건)을 내보냈어요.`;
}
