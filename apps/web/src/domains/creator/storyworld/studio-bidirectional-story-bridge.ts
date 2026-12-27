import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT,
  STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY,
  type MotionSeedCutMeta,
  type PendingMotionTimelineSeedPayload,
} from "../editorial-remix/storyboard/motion-timeline-bridge";
import type { SpeakerAnchorPreset } from "../lettering/studio-bubble-viewport-tail-snap";
import {
  stagePendingStudioScriptSeed,
  type PendingStudioScriptSeedPayload,
} from "../lettering/studio-pending-script-seed";
import {
  analyzeDialogueEmotion,
  emotionToSceneMood,
  emotionToVoicePreset,
} from "../motion-webtoon/motion-webtoon-ai-director";
import { buildCaptionTrack, serializeCaptionsSrt } from "../motion-webtoon/motion-webtoon-captions";
import {
  clampCutDuration,
  type CameraMove,
  type CutTransition,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
} from "../motion-webtoon/motion-webtoon-model";
import { sampleCutImageUri } from "../motion-webtoon/motion-webtoon-sample-art";
import { buildCutSfxCues } from "../motion-webtoon/motion-webtoon-sfx-auto";
import type { StudioWriterRoomDocument } from "../studio-writer-room";
import {
  buildWriterRoomFromStoryPanels,
  normalizeStoryPanel,
  parseStoryOrMarkupToBidirectionalPanels,
  safeStorySlugId,
  writerRoomToBidirectionalPanels,
  type BidirectionalStoryPanel,
} from "./studio-bidirectional-story-parsers";

export {
  parseStoryOrMarkupToBidirectionalPanels,
  writerRoomToBidirectionalPanels,
  type BidirectionalStoryPanel,
};

export interface CompileWebtoonToWebNovelInput {
  readonly title: string;
  readonly genre?: string;
  readonly episodeNumber?: number;
  readonly panels?: readonly BidirectionalStoryPanel[];
  readonly writerRoom?: StudioWriterRoomDocument;
}

export interface WebNovelBeatPacingStats {
  readonly cutCount: number;
  readonly sceneCount: number;
  readonly dialogueCount: number;
  readonly sfxCount: number;
  readonly dialogueRatioPct: number;
  readonly estimatedReadMinutes: number;
  readonly characterCount: number;
  readonly beatPacingSummaryKo: string;
}

export interface CompiledWebNovelOutput {
  readonly title: string;
  readonly genre: string;
  readonly episodeNumber: number;
  readonly chapterHeading: string;
  readonly proseTxt: string;
  readonly markdownText: string;
  readonly writerRoomDocument: StudioWriterRoomDocument;
  readonly writerRoomJson: string;
  readonly stats: WebNovelBeatPacingStats;
}

export interface DirectorShotlistRow {
  readonly cutNumber: number;
  readonly sceneHeading: string;
  readonly shot: string;
  readonly cameraAngle: string;
  readonly cameraMove: CameraMove;
  readonly transitionIn: CutTransition;
  readonly speaker: string;
  readonly dialogue: string;
  readonly action: string;
  readonly sfx: string;
  readonly durationSec: number;
  readonly startAtSec: number;
  readonly endAtSec: number;
}

export interface CompileStoryToProductionInput {
  readonly title: string;
  readonly genre?: string;
  readonly author?: string;
  readonly panels?: readonly BidirectionalStoryPanel[];
  readonly storyText?: string;
  readonly writerRoom?: StudioWriterRoomDocument;
  readonly stagedAtIso?: string;
}

export interface CompiledProductionFormatsOutput {
  readonly title: string;
  readonly panels: readonly BidirectionalStoryPanel[];
  readonly fountainScript: string;
  readonly shotlist: readonly DirectorShotlistRow[];
  readonly shotlistCsv: string;
  readonly shotlistJson: string;
  readonly motionSeed: PendingMotionTimelineSeedPayload;
}

function resolvePanelsInput(input: {
  readonly panels?: readonly BidirectionalStoryPanel[];
  readonly writerRoom?: StudioWriterRoomDocument;
  readonly storyText?: string;
}): BidirectionalStoryPanel[] {
  if (input.panels && input.panels.length > 0) return input.panels.map(normalizeStoryPanel);
  if (input.writerRoom) return writerRoomToBidirectionalPanels(input.writerRoom);
  return parseStoryOrMarkupToBidirectionalPanels(input.storyText ?? "");
}

export function compileWebtoonToWebNovelProse(input: CompileWebtoonToWebNovelInput): CompiledWebNovelOutput {
  const title = input.title.trim() || "제목 미정 에피소드";
  const genre = input.genre?.trim() || "현대 판타지 · 드라마";
  const episodeNumber = Math.max(1, Math.floor(input.episodeNumber ?? 1));
  const rawPanels = resolvePanelsInput(input);

  const chapterHeading = `${episodeNumber}화. ${title}`;
  const txtParagraphs: string[] = [`[제${episodeNumber}화] ${title}`, ""];
  const mdSections: string[] = [`# ${chapterHeading}`, `> 장르: ${genre}`, ""];

  let previousScene = "";
  let dialogueCount = 0;
  let sfxCount = 0;

  for (const panel of rawPanels) {
    if (panel.sceneTag !== previousScene) {
      if (previousScene) {
        txtParagraphs.push("***", "");
        mdSections.push("---", "");
      }
      mdSections.push(`## 장면 · ${panel.sceneTag}`, "");
      previousScene = panel.sceneTag;
    }

    const sfxLead = panel.sfx ? `${panel.sfx} 소리가 공기를 갈랐다. ` : "";
    if (panel.sfx) sfxCount += 1;
    const narrativeLine = `${sfxLead}${panel.caption}`;
    txtParagraphs.push(narrativeLine);
    mdSections.push(narrativeLine);

    if (panel.dialogue) {
      dialogueCount += 1;
      const attributed =
        panel.speaker && panel.speaker !== "내레이션"
          ? resolveJosa`${panel.speaker}이(가) 입을 열었다.\n"${panel.dialogue}"`
          : `"${panel.dialogue}"`;
      txtParagraphs.push(attributed, "");
      mdSections.push("", `> **${panel.speaker}**: "${panel.dialogue}"`, "");
    } else {
      txtParagraphs.push("");
      mdSections.push("");
    }
  }

  const proseTxt = txtParagraphs.join("\n").replace(/\n{3,}/gu, "\n\n").trim();
  const sceneCount = new Set(rawPanels.map((p) => p.sceneTag)).size;
  const dialogueRatioPct = Math.round((dialogueCount / Math.max(1, rawPanels.length)) * 100);
  const charLength = proseTxt.replace(/\s+/gu, "").length;
  const estimatedReadMinutes = Math.max(1, Math.ceil(charLength / 500));
  const beatPacingSummaryKo = `${rawPanels.length}컷 · ${sceneCount}개 장면 · 대사 비중 ${dialogueRatioPct}% · 예상 독서 ${estimatedReadMinutes}분`;

  mdSections.push("---", `_${beatPacingSummaryKo}_`);

  const writerRoomDocument = buildWriterRoomFromStoryPanels(title, genre, rawPanels);

  return {
    title,
    genre,
    episodeNumber,
    chapterHeading,
    proseTxt,
    markdownText: mdSections.join("\n").replace(/\n{3,}/gu, "\n\n").trim(),
    writerRoomDocument,
    writerRoomJson: JSON.stringify(writerRoomDocument, null, 2),
    stats: {
      cutCount: rawPanels.length,
      sceneCount,
      dialogueCount,
      sfxCount,
      dialogueRatioPct,
      estimatedReadMinutes,
      characterCount: charLength,
      beatPacingSummaryKo,
    },
  };
}

function toFountainHeading(sceneTag: string): string {
  const isExt = /외부|옥상|골목|거리|숲|바다|하늘|광장|역|길|밖|ext\./iu.test(sceneTag);
  const timeToken = /밤|야간|자정|심야|night/iu.test(sceneTag)
    ? "NIGHT"
    : /새벽|아침|동틀|dawn|morning/iu.test(sceneTag)
      ? "DAWN"
      : /저녁|노을|황혼|석양|dusk|evening/iu.test(sceneTag)
        ? "DUSK"
        : "DAY";
  const cleanLocation =
    sceneTag
      .replace(/^(?:INT\.|EXT\.)\s*/iu, "")
      .replace(/·\s*(낮|밤|야간|심야|자정|새벽|저녁|오전|오후|현재)$/u, "")
      .trim() || sceneTag;
  return `${isExt ? "EXT." : "INT."} ${cleanLocation.toUpperCase()} - ${timeToken}`;
}

function escapeCsvCell(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;
}

function shotToCameraMove(shot: string): CameraMove {
  const upper = shot.toUpperCase();
  if (upper.includes("MCU")) return "pan-left";
  if (upper.includes("ECU") || upper.includes("CU")) return "zoom-in";
  if (upper.includes("EWS") || upper.includes("WS")) return "zoom-out";
  if (upper.includes("LOW")) return "pan-up";
  if (upper.includes("HIGH")) return "pan-down";
  if (upper.includes("OTS")) return "pan-right";
  return "pan-left";
}

export function compileStoryToProductionFormats(
  input: CompileStoryToProductionInput,
): CompiledProductionFormatsOutput {
  const title = input.title.trim() || "제목 미정 작품";
  const author = input.author?.trim() || "ToonStudio Story Engine";
  const genre = input.genre?.trim() || "드라마 · 애니메이션";
  const stagedAtIso = input.stagedAtIso ?? new Date().toISOString();
  const panels = resolvePanelsInput(input);

  const fountainLines: string[] = [
    `Title: ${title}`,
    `Credit: Screenplay from Webtoon / Story`,
    `Author: ${author}`,
    `Notes: Genre - ${genre}`,
    `Draft date: ${stagedAtIso.slice(0, 10)}`,
    "",
  ];

  const shotlist: DirectorShotlistRow[] = [];
  const charactersMap = new Map<string, MotionCharacter>();
  const motionCuts: MotionCut[] = [];
  const cutMetas: MotionSeedCutMeta[] = [];
  let elapsedSec = 0;
  let lastHeading = "";
  let sfxCueCount = 0;

  panels.forEach((panel, idx) => {
    const heading = toFountainHeading(panel.sceneTag);
    if (heading !== lastHeading) {
      if (lastHeading) fountainLines.push("CUT TO:", "");
      fountainLines.push(heading, "");
      lastHeading = heading;
    }

    const durationSec = clampCutDuration(panel.dwellSeconds ?? 4);
    const shot = panel.shot || "MS";
    const angle = panel.cameraAngle || "아이레벨 35mm";
    const cameraMove = shotToCameraMove(shot);
    const transitionIn: CutTransition = idx === 0 ? "fade" : idx % 3 === 0 ? "wipe-left" : "cut";

    fountainLines.push(`[[CAMERA: CUT #${panel.cutNumber} | ${shot} | ${angle} | ${cameraMove} | ${durationSec}s]]`);
    fountainLines.push(panel.caption);
    if (panel.sfx) fountainLines.push(`(SFX: ${panel.sfx})`);
    if (panel.dialogue) fountainLines.push("", panel.speaker.toUpperCase(), panel.dialogue);
    fountainLines.push("");

    shotlist.push({
      cutNumber: panel.cutNumber,
      sceneHeading: heading,
      shot,
      cameraAngle: angle,
      cameraMove,
      transitionIn,
      speaker: panel.speaker,
      dialogue: panel.dialogue,
      action: panel.caption,
      sfx: panel.sfx ?? "",
      durationSec,
      startAtSec: Math.round(elapsedSec * 10) / 10,
      endAtSec: Math.round((elapsedSec + durationSec) * 10) / 10,
    });
    elapsedSec += durationSec;

    const charKey = panel.speaker || "내레이션";
    let character = charactersMap.get(charKey);
    const emotion = analyzeDialogueEmotion(panel.dialogue || panel.caption);
    if (!character) {
      character = {
        id: safeStorySlugId("char", charactersMap.size, charKey),
        nameKo: charKey,
        nameEn: charKey,
        presetId: emotionToVoicePreset(emotion),
      };
      charactersMap.set(charKey, character);
    }

    const sceneMood = emotionToSceneMood(emotion);
    const sfxCues = buildCutSfxCues({
      dialogues: panel.dialogue ? [panel.dialogue] : [],
      moodHint: `${panel.sfx ?? ""} ${panel.caption}`.trim(),
    });
    sfxCueCount += sfxCues.length;

    motionCuts.push({
      id: `bridge-cut-${idx + 1}`,
      imageUrl: sampleCutImageUri(idx),
      altKo: `${panel.cutNumber}컷 · ${panel.caption.slice(0, 48)}`,
      altEn: `Cut ${panel.cutNumber} · ${shot}`,
      direction: { cameraMove, durationSeconds: durationSec, intensity: 0.55 },
      transitionIn,
      bgm: { sceneMood, crossfadeSeconds: 1.5, duckingDb: -6 },
      dialogues: panel.dialogue
        ? [{ id: `bridge-dlg-${idx + 1}`, text: panel.dialogue, characterId: character.id, startOffsetSeconds: 0.4 }]
        : [],
      ...(sfxCues.length > 0 ? { sfxCues } : {}),
    });

    const shotCode =
      shot === "ECU" || shot === "CU" || shot === "EWS" || shot === "WS" || shot === "MCU" || shot === "MS"
        ? shot
        : "MS";
    cutMetas.push({
      cutNumber: panel.cutNumber,
      beatRoleKo: `${panel.sceneTag} (${shot})`,
      cameraShotCode: shotCode,
      dwellSeconds: durationSec,
    });
  });

  const episode: MotionEpisode = {
    id: safeStorySlugId("episode", 0, title),
    titleKo: title,
    titleEn: title,
    characters: Array.from(charactersMap.values()),
    cuts: motionCuts,
  };
  const srtCaptionsKo = serializeCaptionsSrt(buildCaptionTrack(episode), "ko");
  const motionSeed: PendingMotionTimelineSeedPayload = Object.freeze({
    seedId: `motion-bridge-${safeStorySlugId("seed", 0, title)}`,
    packetId: safeStorySlugId("bridge", 0, title),
    sourceTitleKo: title,
    lensIndexTag: "STORY-BRIDGE",
    lensAngleKo: "멀티모달 양방향 브리지",
    cutCountOption: panels.length >= 4 ? 4 : 3,
    episode,
    srtCaptionsKo,
    totalDurationSeconds: Math.round(elapsedSec * 10) / 10,
    transitionBridgeCount: Math.max(0, panels.length - 1),
    sfxCueCount,
    cutMetas,
    stagedAtIso,
  });

  const csvHeader = "Cut,Scene,Shot,CameraAngle,CameraMove,Transition,Speaker,Dialogue,Action,SFX,DurationSec,StartAtSec,EndAtSec";
  const csvRows = shotlist.map((row) =>
    [
      row.cutNumber,
      row.sceneHeading,
      row.shot,
      row.cameraAngle,
      row.cameraMove,
      row.transitionIn,
      row.speaker,
      row.dialogue,
      row.action,
      row.sfx,
      row.durationSec,
      row.startAtSec,
      row.endAtSec,
    ].map(escapeCsvCell).join(","),
  );

  return {
    title,
    panels,
    fountainScript: fountainLines.join("\n").trim(),
    shotlist,
    shotlistCsv: [csvHeader, ...csvRows].join("\n"),
    shotlistJson: JSON.stringify(shotlist, null, 2),
    motionSeed,
  };
}

export function stageStoryToCanvasScriptSeed(input: {
  readonly title: string;
  readonly panels: readonly BidirectionalStoryPanel[];
  readonly autoLightingAtmosphere?: boolean;
  readonly autoPanelSlantGutter?: boolean;
}): PendingStudioScriptSeedPayload {
  const panels = input.panels.map(normalizeStoryPanel);
  const speakerAnchorPresetByCut: Record<number, SpeakerAnchorPreset> = {};
  const scriptLines = panels.map((panel, idx) => {
    speakerAnchorPresetByCut[panel.cutNumber] = idx % 2 === 0 ? "left" : "right";
    const dlg = panel.dialogue ? `${panel.speaker}: ${panel.dialogue}` : panel.caption;
    const sfxLine = panel.sfx ? `\n효과음: ${panel.sfx}` : "";
    return `[컷 ${panel.cutNumber} · ${panel.shot ?? "MS"}]\n${panel.caption}\n${dlg}${sfxLine}`;
  });
  return stagePendingStudioScriptSeed({
    publicTemplate: true,
    packetId: safeStorySlugId("story-canvas", 0, input.title),
    sourceLabelKo: input.title.trim() || "멀티모달 스토리 시드",
    scriptText: scriptLines.join("\n\n"),
    cutCount: panels.length,
    dialogueCount: panels.filter((p) => p.dialogue.length > 0).length,
    speakerAnchorPresetByCut,
    locale: "ko",
    cutCountOption: panels.length >= 4 ? 4 : 3,
    ...(typeof input.autoLightingAtmosphere === "boolean"
      ? { autoLightingAtmosphere: input.autoLightingAtmosphere }
      : {}),
    ...(typeof input.autoPanelSlantGutter === "boolean"
      ? { autoPanelSlantGutter: input.autoPanelSlantGutter }
      : {}),
  });
}

export function stageStoryToMotionSeed(
  motionSeed: PendingMotionTimelineSeedPayload,
): PendingMotionTimelineSeedPayload {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY, JSON.stringify(motionSeed));
    }
  } catch {
    // Storage quota errors fall back silently.
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, { detail: motionSeed }));
  }
  return motionSeed;
}
