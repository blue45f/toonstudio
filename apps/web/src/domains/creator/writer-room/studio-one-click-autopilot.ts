/**
 * 1클릭 웹툰 자동완성 순수 엔진 — 한 줄 기획안에서 컷·대사·효과음·카메라·3D 배경·조명 DNA·스크롤 간격을
 * ₩0 오프라인 즉시 생성하고, 기존 Writer Room 문서와 캔버스 투영 파이프라인으로 변환한다.
 */
import type { StudioCharacterBibleEntry } from "../studio-character-bible";
import { SFX_LIBRARY } from "../studio-sfx-presets";
import {
  auditKoreanAiAndTranslationese,
  inspectKoreanOrthography,
  verifyLockTokensPreserved,
} from "../writing-polish/korean-editorial-humanizer-style-engine";
import {
  normalizeStudioWriterRoomDocument,
  type StudioWriterRoomBeat, type StudioWriterRoomDialogue, type StudioWriterRoomDocument,
  type StudioWriterRoomPanel, type StudioWriterRoomScene, type StudioWriterRoomSfx,
} from "../studio-writer-room";
import {
  AUTOPILOT_CAMERA_LABELS, AUTOPILOT_GENRE_BLUEPRINTS, AUTOPILOT_LIGHTING_LABELS,
  ONE_CLICK_AUTOPILOT_CUT_COUNTS, ONE_CLICK_AUTOPILOT_STARTERS,
  type AutopilotCameraPreset, type AutopilotCutCount, type AutopilotGenreId,
  type AutopilotLightingDna, type AutopilotStarterPreset,
} from "./studio-one-click-autopilot-presets";

export {
  AUTOPILOT_CAMERA_LABELS, AUTOPILOT_LIGHTING_LABELS,
  ONE_CLICK_AUTOPILOT_CUT_COUNTS, ONE_CLICK_AUTOPILOT_STARTERS,
  type AutopilotCameraPreset, type AutopilotCutCount, type AutopilotGenreId,
  type AutopilotLightingDna, type AutopilotStarterPreset,
};

export interface AutopilotDialogueBubble {
  readonly speaker: string;
  readonly characterId: string | null;
  readonly emotion: string;
  readonly line: string;
}

export interface AutopilotSfxCue {
  readonly presetId: string;
  readonly text: string;
  readonly emphasis: StudioWriterRoomSfx["style"]["emphasis"];
  readonly scale: StudioWriterRoomSfx["style"]["scale"];
}

export interface AutopilotCutPlan {
  readonly cutNumber: number;
  readonly beatLabel: string;
  readonly sceneBeat: string;
  readonly dialogueBubbles: readonly AutopilotDialogueBubble[];
  readonly sfxCue: AutopilotSfxCue;
  readonly cameraAngle: AutopilotCameraPreset;
  readonly cameraAngleLabel: string;
  readonly heroBgPresetId: string;
  readonly heroBgPresetLabel: string;
  readonly heroGlbAssetSlug: string;
  readonly lightingDna: AutopilotLightingDna;
  readonly lightingLabel: string;
  readonly scrollGapPx: number;
  readonly cliffhangerTensionScore: number;
}

export interface AutopilotEpisodePacket {
  readonly id: string;
  readonly sourceMode: "offline-deterministic" | "free-ai-enhanced";
  readonly providerLabel?: string;
  readonly koreanEditorialFixesApplied?: number;
  readonly genreId: AutopilotGenreId;
  readonly genreLabel: string;
  readonly episodeTitle: string;
  readonly premise: string;
  readonly cutCount: AutopilotCutCount;
  readonly heroBgPresetId: string;
  readonly heroBgPresetLabel: string;
  readonly heroGlbAssetSlug: string;
  readonly lightingDna: AutopilotLightingDna;
  readonly peakTensionScore: number;
  readonly totalScrollGapPx: number;
  readonly cuts: readonly AutopilotCutPlan[];
}

const CUT_INDEX_MAP: Record<AutopilotCutCount, readonly number[]> = {
  4: [0, 2, 4, 7],
  6: [0, 1, 3, 4, 6, 7],
  8: [0, 1, 2, 3, 4, 5, 6, 7],
};

const SFX_BY_ID = new Map(SFX_LIBRARY.map((preset) => [preset.id, preset]));

export function detectAutopilotGenre(
  premise: string,
  preferredGenreId?: AutopilotGenreId,
): AutopilotGenreId {
  if (preferredGenreId && preferredGenreId in AUTOPILOT_GENRE_BLUEPRINTS) return preferredGenreId;
  const text = premise.trim();
  if (/(?:로판|황궁|공작|대공|영애|회귀|황태자|연회|기사단|빙의)/u.test(text)) return "rofan";
  if (/(?:골목|추격|형사|느와르|네온|살인|범인|암살|도심|서울)/u.test(text)) return "urban-thriller";
  if (/(?:학원|학교|옥상|고백|교복|졸업|편지|첫사랑|선배|동아리)/u.test(text)) return "academy-romance";
  if (/(?:헌터|각성|던전|길드|마력|보스|스킬|청옥검|게이트|몬스터|무협)/u.test(text)) return "hunter-action";
  return "modern-drama";
}

function summarizePremiseHook(premise: string): string {
  const cleaned = premise.replace(/\s+/gu, " ").trim();
  return cleaned.length <= 44 ? cleaned : `${cleaned.slice(0, 43)}…`;
}

export function generateOneClickAutopilotPacket(input: {
  readonly premise: string;
  readonly cutCount: AutopilotCutCount;
  readonly genreId?: AutopilotGenreId;
  readonly characters?: readonly StudioCharacterBibleEntry[];
}): AutopilotEpisodePacket {
  const cutCount: AutopilotCutCount = ONE_CLICK_AUTOPILOT_CUT_COUNTS.includes(input.cutCount)
    ? input.cutCount
    : 6;
  const normalizedPremise = input.premise.trim() || ONE_CLICK_AUTOPILOT_STARTERS[0]!.premise;
  const genreId = detectAutopilotGenre(normalizedPremise, input.genreId);
  const blueprint = AUTOPILOT_GENRE_BLUEPRINTS[genreId];
  const characters = input.characters ?? [];
  const leadChar = characters[0];
  const counterChar = characters[1];
  const leadSpeaker = leadChar?.name.trim() || blueprint.defaultSpeakers[0];
  const counterSpeaker = counterChar?.name.trim() || blueprint.defaultSpeakers[1];
  const hook = summarizePremiseHook(normalizedPremise);

  const cuts: AutopilotCutPlan[] = CUT_INDEX_MAP[cutCount].map((beatIdx, index) => {
    const template = blueprint.beats[beatIdx]!;
    const lightingDna = template.lightingOverride ?? blueprint.lightingDna;
    const preset = SFX_BY_ID.get(template.sfxId) ?? SFX_LIBRARY[0]!;
    const bubbles: AutopilotDialogueBubble[] = [
      {
        speaker: template.speakerRole === "lead" ? leadSpeaker : counterSpeaker,
        characterId: template.speakerRole === "lead" ? (leadChar?.id ?? null) : (counterChar?.id ?? null),
        emotion: template.emotion,
        line: template.line,
      },
    ];
    if (template.secondaryLine) {
      const secRole = template.secondaryLine.role;
      bubbles.push({
        speaker: secRole === "lead" ? leadSpeaker : counterSpeaker,
        characterId: secRole === "lead" ? (leadChar?.id ?? null) : (counterChar?.id ?? null),
        emotion: template.secondaryLine.emotion,
        line: template.secondaryLine.line,
      });
    }
    return {
      cutNumber: index + 1,
      beatLabel: template.beatLabel,
      sceneBeat: index === 0 ? `${hook} — ${template.actionLead}.` : `${template.actionLead}.`,
      dialogueBubbles: bubbles,
      sfxCue: {
        presetId: preset.id,
        text: preset.text,
        emphasis: template.sfxEmphasis,
        scale: template.sfxScale,
      },
      cameraAngle: template.camera,
      cameraAngleLabel: AUTOPILOT_CAMERA_LABELS[template.camera],
      heroBgPresetId: blueprint.heroBgPresetId,
      heroBgPresetLabel: blueprint.heroBgPresetLabel,
      heroGlbAssetSlug: blueprint.heroGlbAssetSlug,
      lightingDna,
      lightingLabel: AUTOPILOT_LIGHTING_LABELS[lightingDna],
      scrollGapPx: template.scrollGapPx,
      cliffhangerTensionScore: template.tension,
    };
  });

  return {
    id: `autopilot-${genreId}-${cutCount}`,
    sourceMode: "offline-deterministic",
    genreId,
    genreLabel: blueprint.genreLabel,
    episodeTitle: `${blueprint.titlePrefix} (${cutCount}컷)`,
    premise: normalizedPremise,
    cutCount,
    heroBgPresetId: blueprint.heroBgPresetId,
    heroBgPresetLabel: blueprint.heroBgPresetLabel,
    heroGlbAssetSlug: blueprint.heroGlbAssetSlug,
    lightingDna: blueprint.lightingDna,
    peakTensionScore: cuts.reduce((max, cut) => Math.max(max, cut.cliffhangerTensionScore), 0),
    totalScrollGapPx: cuts.reduce((sum, cut) => sum + cut.scrollGapPx, 0),
    cuts,
  };
}

export function buildAutopilotAiPrompt(packet: AutopilotEpisodePacket): { system: string; user: string } {
  const system = [
    "당신은 한국 세로 스크롤 웹툰의 연출 감독입니다.",
    "번역투를 피하고 생생한 한국어 웹툰 대사와 장면 지문을 JSON 하나만 반환하세요.",
    '형식: {"episodeTitle":"제목","cuts":[{"cutNumber":1,"sceneBeat":"장면 설명","lines":["대사1"]}]}',
    `반드시 cuts 배열 길이를 정확히 ${packet.cutCount}개로 유지하세요.`,
  ].join("\n");
  const user = [
    `장르: ${packet.genreLabel}`,
    `한 줄 기획: ${packet.premise}`,
    `3D 배경/조명: ${packet.heroBgPresetLabel} / ${AUTOPILOT_LIGHTING_LABELS[packet.lightingDna]}`,
    `기본 컷 초안: ${JSON.stringify(packet.cuts.map((cut) => ({ cutNumber: cut.cutNumber, beat: cut.beatLabel, sceneBeat: cut.sceneBeat, lines: cut.dialogueBubbles.map((b) => b.line) })))}`,
  ].join("\n");
  return { system, user };
}

export function mergeAutopilotAiEnhancement(
  basePacket: AutopilotEpisodePacket,
  rawJson: string,
  providerLabel?: string,
): AutopilotEpisodePacket {
  const start = rawJson.indexOf("{");
  const end = rawJson.lastIndexOf("}");
  if (start < 0 || end <= start) return basePacket;
  try {
    const parsed = JSON.parse(rawJson.slice(start, end + 1)) as {
      episodeTitle?: unknown;
      cuts?: Array<{ sceneBeat?: unknown; lines?: unknown }>;
    };
    if (!Array.isArray(parsed.cuts) || parsed.cuts.length !== basePacket.cuts.length) return basePacket;
    let editorialFixes = 0;
    const cuts = basePacket.cuts.map((cut, index) => {
      const candidate = parsed.cuts?.[index];
      const rawBeat = typeof candidate?.sceneBeat === "string" && candidate.sceneBeat.trim().length >= 6
        ? candidate.sceneBeat.trim().slice(0, 260)
        : cut.sceneBeat;
      const beatDoc = { id: `ap-cut-${index + 1}`, label: cut.beatLabel, kind: "synopsis" as const, text: rawBeat };
      const r1 = auditKoreanAiAndTranslationese(beatDoc);
      const step1 = r1.lockTokensVerified && !r1.overEditBlocked ? r1.humanizedText : rawBeat;
      const r2 = inspectKoreanOrthography({ ...beatDoc, text: step1 });
      const nextBeat = verifyLockTokensPreserved(rawBeat, r2.correctedText).preserved ? r2.correctedText : step1;
      if (nextBeat !== rawBeat) editorialFixes += (r1.overEditBlocked ? 0 : r1.edits.length) + r2.issues.length;
      const candidateLines = Array.isArray(candidate?.lines)
        ? candidate.lines.filter((line): line is string => typeof line === "string" && line.trim().length > 0)
        : [];
      const dialogueBubbles = cut.dialogueBubbles.map((bubble, bIndex) => ({
        ...bubble,
        line: candidateLines[bIndex]?.trim().slice(0, 140) || bubble.line,
      }));
      return { ...cut, sceneBeat: nextBeat, dialogueBubbles };
    });
    const episodeTitle = typeof parsed.episodeTitle === "string" && parsed.episodeTitle.trim().length >= 2
      ? parsed.episodeTitle.trim().slice(0, 80)
      : basePacket.episodeTitle;
    return {
      ...basePacket,
      sourceMode: "free-ai-enhanced",
      ...(providerLabel ? { providerLabel } : {}),
      koreanEditorialFixesApplied: editorialFixes,
      episodeTitle,
      cuts,
    };
  } catch {
    return basePacket;
  }
}

/**
 * AutopilotEpisodePacket을 Writer Room 7단계 정규 문서로 변환한다.
 * 캐릭터 바이블에 존재하는 ID만 참조하므로 캔버스 투영 검증(applyReadiness.canApply)이 즉시 통과한다.
 */
export function buildWriterRoomDocumentFromAutopilotPacket(
  baseDocument: StudioWriterRoomDocument,
  packet: AutopilotEpisodePacket,
  characters: readonly StudioCharacterBibleEntry[],
): StudioWriterRoomDocument {
  const validCharacterIds = new Set(characters.map((character) => character.id));
  const episodeCharacterIds = characters.slice(0, 2).map((character) => character.id);
  const lightingLabel = AUTOPILOT_LIGHTING_LABELS[packet.lightingDna];

  const beats: StudioWriterRoomBeat[] = [];
  for (let i = 0; i < packet.cuts.length; i += 2) {
    const first = packet.cuts[i]!;
    const second = packet.cuts[i + 1];
    beats.push({
      id: `ap-beat-${beats.length + 1}`,
      order: beats.length,
      title: second ? `${first.beatLabel} → ${second.beatLabel}` : first.beatLabel,
      summary: second ? `${first.sceneBeat} ${second.sceneBeat}` : first.sceneBeat,
      characterIds: episodeCharacterIds,
    });
  }

  const sceneId = "ap-scene-1";
  const scenes: StudioWriterRoomScene[] = [
    {
      id: sceneId,
      order: 0,
      beatIds: beats.map((beat) => beat.id),
      heading: `${packet.genreLabel} · ${packet.heroBgPresetLabel}`,
      summary: `${packet.premise} (3D 세트: ${packet.heroBgPresetLabel} / 에셋: ${packet.heroGlbAssetSlug} / 조명: ${lightingLabel})`,
      location: `${packet.heroBgPresetLabel} (${packet.heroBgPresetId})`,
      time: `${lightingLabel} · 3D:${packet.heroGlbAssetSlug}`,
      characterIds: episodeCharacterIds,
    },
  ];

  const panels: StudioWriterRoomPanel[] = [];
  const dialogue: StudioWriterRoomDialogue[] = [];
  const sfx: StudioWriterRoomSfx[] = [];

  packet.cuts.forEach((cut, index) => {
    const panelId = `ap-panel-${cut.cutNumber}`;
    const panelCharIds = cut.dialogueBubbles
      .map((bubble) => bubble.characterId)
      .filter((id): id is string => Boolean(id && validCharacterIds.has(id)));
    panels.push({
      id: panelId,
      order: index,
      sceneId,
      shot: `${cut.cameraAngleLabel} · 3D:${cut.heroBgPresetLabel} · ${cut.lightingLabel}`,
      action: `[${cut.beatLabel}] ${cut.sceneBeat} (스크롤 간격 ${cut.scrollGapPx}px · 긴장도 ${cut.cliffhangerTensionScore}/100 · 에셋 ${cut.heroGlbAssetSlug})`,
      characterIds: [...new Set(panelCharIds)],
    });

    cut.dialogueBubbles.forEach((bubble) => {
      const validCharId = bubble.characterId && validCharacterIds.has(bubble.characterId)
        ? bubble.characterId
        : null;
      dialogue.push({
        id: `ap-dlg-${dialogue.length + 1}`,
        order: dialogue.length,
        panelId,
        characterId: validCharId,
        text: validCharId ? bubble.line : `${bubble.speaker} (${bubble.emotion}): ${bubble.line}`,
      });
    });

    sfx.push({
      id: `ap-sfx-${cut.cutNumber}`,
      order: index,
      panelId,
      presetId: cut.sfxCue.presetId,
      customText: "",
      style: { emphasis: cut.sfxCue.emphasis, scale: cut.sfxCue.scale },
    });
  });

  return normalizeStudioWriterRoomDocument({
    ...baseDocument,
    stages: {
      premise: { text: packet.premise, characterIds: episodeCharacterIds },
      synopsis: {
        text: `${packet.premise} ${packet.heroBgPresetLabel} 배경과 ${lightingLabel} 조명 아래 ${packet.cutCount}컷 구성으로 긴장도 ${packet.peakTensionScore}/100 클리프행어까지 몰입감을 끌어올린다.`,
        characterIds: episodeCharacterIds,
      },
      "episode-outline": {
        title: packet.episodeTitle,
        summary: `${packet.genreLabel} ${packet.cutCount}컷 1클릭 자동완성 콘티 · 총 스크롤 호흡 ${packet.totalScrollGapPx}px · 최종 클리프행어 긴장도 ${packet.peakTensionScore}/100`,
        characterIds: episodeCharacterIds,
      },
      beats: { items: beats },
      scenes: { items: scenes },
      "panel-plan": { items: panels },
      "dialogue-sfx": { dialogue, sfx },
    },
    completion: {
      premise: true, synopsis: true, "episode-outline": true,
      beats: true, scenes: true, "panel-plan": true, "dialogue-sfx": true,
    },
  });
}
