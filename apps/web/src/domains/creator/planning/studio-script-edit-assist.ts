/**
 * 대본 전용 편집 보조 — 페이지·컷 자동 번호, 대사 추적, 캐릭터 등장 기록.
 *
 * 기존 자산과의 경계:
 * - 컷 표기·화자 읽기·대사 추출은 story-beats/story-script-parser.ts가
 *   정본이다. 여기는 그 결과를 번호·화자·등장 축으로 다시 묶기만 한다.
 * - 장면 제목 판정은 studio-story-scene-source.ts를 재사용한다.
 * - 등장 기록 산출물은 studio-character-appearance-lookup.ts의 입력
 *   계약(CharacterSceneAppearanceRecord·AppearanceSceneRef) 모양이다.
 *   역조회 자체는 그 모듈이 맡는다.
 *
 * 번호 규칙:
 * - 컷 번호는 문서 순서대로 1부터 다시 매긴다. 원문에 적힌 번호는
 *   sourceCutNumber로 따로 남겨 어긋남을 숨기지 않는다.
 * - 페이지 번호는 cutsPerPage 묶음 기준이다. 세로 스크롤 원고에서는
 *   "묶음"으로 읽으면 된다. 기본값은 호출자가 정한다.
 * - 컷 표기가 없는 원고는 장면 안 문단(빈 줄 구분)을 컷으로 본다.
 *   장면 제목도 없으면 문서 전체가 장면 1이다.
 */
import { matchNamedStudioScene } from "./studio-story-scene-source";
import type {
  AppearanceSceneRef,
  CharacterSceneAppearanceRecord,
} from "./studio-character-appearance-lookup";
import {
  STORY_CUT_MARKER,
  parseStoryScriptCutBody,
} from "./story-beats/story-script-parser";

export interface ScriptCharacterRef {
  readonly id: string;
  readonly name: string;
  readonly aliases?: readonly string[];
}

export interface ScriptDialogueLine {
  readonly speaker: string;
  /** 등록 캐릭터와 이름·별칭이 맞으면 그 id, 아니면 null. */
  readonly characterId: string | null;
  readonly text: string;
  readonly kind: "speech" | "narration";
  readonly cutNumber: number;
  readonly pageNumber: number;
  readonly sceneNumber: number;
}

export interface NumberedScriptCut {
  /** 자동 번호. 1부터 연속. */
  readonly cutNumber: number;
  readonly pageNumber: number;
  /** 페이지 안 순서. 1부터. */
  readonly cutInPage: number;
  readonly sceneNumber: number;
  readonly sceneHeading: string | null;
  /** 원문에 적혀 있던 컷 번호. 없으면 null. */
  readonly sourceCutNumber: number | null;
  /** 원문 번호와 자동 번호가 다르면 true. */
  readonly renumbered: boolean;
  readonly actionText: string;
  readonly dialogues: readonly ScriptDialogueLine[];
  /** 이 컷에 등장하는 등록 캐릭터 id (대사·지문 언급 모두). */
  readonly characterIds: readonly string[];
}

export interface ScriptSpeakerSummary {
  readonly speaker: string;
  readonly characterId: string | null;
  readonly dialogueCount: number;
  readonly firstCutNumber: number;
  readonly lastCutNumber: number;
  readonly sceneNumbers: readonly number[];
}

export interface ScriptCharacterAppearance {
  readonly characterId: string;
  readonly name: string;
  readonly sceneNumbers: readonly number[];
  readonly cutNumbers: readonly number[];
  readonly dialogueCount: number;
  /** 대사 없이 지문에만 언급된 컷 수. */
  readonly mentionedOnlyCutCount: number;
}

export interface ScriptEditAssistReport {
  readonly cuts: readonly NumberedScriptCut[];
  readonly dialogues: readonly ScriptDialogueLine[];
  readonly speakers: readonly ScriptSpeakerSummary[];
  readonly appearances: readonly ScriptCharacterAppearance[];
  /** 등록 캐릭터와 맞지 않는 화자 이름 목록. 지어내서 붙이지 않는다. */
  readonly unknownSpeakers: readonly string[];
  readonly pageCount: number;
  readonly sceneCount: number;
  /** 원문 번호가 자동 번호와 어긋난 컷 수. */
  readonly renumberedCutCount: number;
}

interface RawBlock {
  sceneNumber: number;
  sceneHeading: string | null;
  sourceCutNumber: number | null;
  lines: string[];
}

function splitBlocks(script: string): RawBlock[] {
  const lines = script.replace(/\r\n?/gu, "\n").split("\n");
  const hasCutMarker = lines.some((line) => STORY_CUT_MARKER.test(line.trim()));
  const blocks: RawBlock[] = [];
  let sceneNumber = 1;
  let sceneHeading: string | null = null;
  let seenSceneHeading = false;
  let current: RawBlock | null = null;

  const pushCurrent = () => {
    if (current && current.lines.some((line) => line.trim())) blocks.push(current);
    current = null;
  };
  const startBlock = (
    sourceCutNumber: number | null,
    firstLine?: string,
  ): RawBlock => {
    pushCurrent();
    const block: RawBlock = {
      sceneNumber,
      sceneHeading,
      sourceCutNumber,
      lines: firstLine !== undefined && firstLine.trim() ? [firstLine] : [],
    };
    current = block;
    return block;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const scene = line ? matchNamedStudioScene(line) : null;
    if (scene) {
      pushCurrent();
      sceneNumber = seenSceneHeading ? sceneNumber + 1 : 1;
      seenSceneHeading = true;
      sceneHeading = scene.heading;
      continue;
    }
    const marker = hasCutMarker && line ? STORY_CUT_MARKER.exec(line) : null;
    if (marker) {
      const number = Number(marker[1] ?? marker[2] ?? marker[3] ?? marker[4]);
      startBlock(Number.isSafeInteger(number) ? number : null, marker[5] ?? "");
      continue;
    }
    if (!hasCutMarker && !line) {
      // 컷 표기가 없으면 빈 줄이 문단(컷) 경계다.
      pushCurrent();
      continue;
    }
    const block = current ?? startBlock(null);
    block.lines.push(rawLine);
  }
  pushCurrent();
  return blocks;
}

function characterIdForSpeaker(
  speaker: string,
  characters: readonly ScriptCharacterRef[],
): string | null {
  const name = speaker.trim();
  if (!name) return null;
  const match = characters.find(
    (character) =>
      character.name === name || (character.aliases ?? []).includes(name),
  );
  return match?.id ?? null;
}

function mentionedCharacterIds(
  actionText: string,
  characters: readonly ScriptCharacterRef[],
): readonly string[] {
  if (!actionText) return [];
  return characters
    .filter(
      (character) =>
        actionText.includes(character.name) ||
        (character.aliases ?? []).some(
          (alias) => alias.length > 0 && actionText.includes(alias),
        ),
    )
    .map((character) => character.id);
}

export interface AnalyzeScriptInput {
  readonly script: string;
  readonly characters?: readonly ScriptCharacterRef[];
  /** 페이지(묶음)당 컷 수. 1 이상으로 보정한다. */
  readonly cutsPerPage?: number;
}

/** 대본 한 편을 번호·대사·등장 축으로 분석한다. 순수 함수, 저장 없음. */
export function analyzeScriptForEditing(
  input: AnalyzeScriptInput,
): ScriptEditAssistReport {
  const characters = input.characters ?? [];
  const cutsPerPage = Math.max(1, Math.floor(input.cutsPerPage ?? 6));
  const blocks = splitBlocks(input.script);

  const cuts: NumberedScriptCut[] = blocks.map((block, index) => {
    const cutNumber = index + 1;
    const pageNumber = Math.floor(index / cutsPerPage) + 1;
    const parsed = parseStoryScriptCutBody(block.lines.join("\n"));
    const actionText = parsed.actionParts.join("\n").trim();
    const dialogues: ScriptDialogueLine[] = parsed.dialogues.map((dialogue) => ({
      speaker: dialogue.speaker,
      characterId:
        dialogue.kind === "narration"
          ? null
          : characterIdForSpeaker(dialogue.speaker, characters),
      text: dialogue.text,
      kind: dialogue.kind,
      cutNumber,
      pageNumber,
      sceneNumber: block.sceneNumber,
    }));
    const speakingIds = dialogues
      .map((dialogue) => dialogue.characterId)
      .filter((id): id is string => id !== null);
    const characterIds = [
      ...new Set([...speakingIds, ...mentionedCharacterIds(actionText, characters)]),
    ];
    return Object.freeze({
      cutNumber,
      pageNumber,
      cutInPage: (index % cutsPerPage) + 1,
      sceneNumber: block.sceneNumber,
      sceneHeading: block.sceneHeading,
      sourceCutNumber: block.sourceCutNumber,
      renumbered:
        block.sourceCutNumber !== null && block.sourceCutNumber !== cutNumber,
      actionText,
      dialogues: Object.freeze(dialogues),
      characterIds: Object.freeze(characterIds),
    });
  });

  const dialogues = cuts.flatMap((cut) => cut.dialogues);

  const speakerMap = new Map<string, ScriptDialogueLine[]>();
  for (const dialogue of dialogues) {
    if (dialogue.kind === "narration") continue;
    const list = speakerMap.get(dialogue.speaker) ?? [];
    list.push(dialogue);
    speakerMap.set(dialogue.speaker, list);
  }
  const speakers: ScriptSpeakerSummary[] = [...speakerMap.entries()]
    .map(([speaker, lines]) =>
      Object.freeze({
        speaker,
        characterId: lines[0]?.characterId ?? null,
        dialogueCount: lines.length,
        firstCutNumber: lines[0]?.cutNumber ?? 0,
        lastCutNumber: lines[lines.length - 1]?.cutNumber ?? 0,
        sceneNumbers: Object.freeze([
          ...new Set(lines.map((line) => line.sceneNumber)),
        ]),
      }),
    )
    .sort((a, b) => b.dialogueCount - a.dialogueCount || a.speaker.localeCompare(b.speaker));

  const appearances: ScriptCharacterAppearance[] = characters.map((character) => {
    const appearingCuts = cuts.filter((cut) =>
      cut.characterIds.includes(character.id),
    );
    const speakingCuts = new Set(
      dialogues
        .filter((dialogue) => dialogue.characterId === character.id)
        .map((dialogue) => dialogue.cutNumber),
    );
    return Object.freeze({
      characterId: character.id,
      name: character.name,
      sceneNumbers: Object.freeze([
        ...new Set(appearingCuts.map((cut) => cut.sceneNumber)),
      ]),
      cutNumbers: Object.freeze(appearingCuts.map((cut) => cut.cutNumber)),
      dialogueCount: dialogues.filter(
        (dialogue) => dialogue.characterId === character.id,
      ).length,
      mentionedOnlyCutCount: appearingCuts.filter(
        (cut) => !speakingCuts.has(cut.cutNumber),
      ).length,
    });
  });

  return Object.freeze({
    cuts: Object.freeze(cuts),
    dialogues: Object.freeze(dialogues),
    speakers: Object.freeze(speakers),
    appearances: Object.freeze(appearances),
    unknownSpeakers: Object.freeze(
      speakers
        .filter((summary) => summary.characterId === null)
        .map((summary) => summary.speaker),
    ),
    pageCount: cuts.length === 0 ? 0 : Math.ceil(cuts.length / cutsPerPage),
    sceneCount:
      cuts.length === 0
        ? 0
        : Math.max(...cuts.map((cut) => cut.sceneNumber)),
    renumberedCutCount: cuts.filter((cut) => cut.renumbered).length,
  });
}

/** 화자 한 명의 대사만 순서대로. 대사 추적 표면이 그대로 쓴다. */
export function dialoguesBySpeaker(
  report: ScriptEditAssistReport,
  speaker: string,
): readonly ScriptDialogueLine[] {
  return Object.freeze(
    report.dialogues.filter((dialogue) => dialogue.speaker === speaker),
  );
}

/**
 * 번호를 다시 매긴 대본 텍스트. 장면 제목과 컷 표기를 표준 모양으로
 * 쓰고 지문·대사 본문은 분석 결과 그대로 되돌린다.
 */
export function renderNumberedScript(report: ScriptEditAssistReport): string {
  const lines: string[] = [];
  let lastScene = 0;
  for (const cut of report.cuts) {
    if (cut.sceneNumber !== lastScene) {
      lastScene = cut.sceneNumber;
      if (lines.length > 0) lines.push("");
      lines.push(cut.sceneHeading ?? `장면 ${cut.sceneNumber}`);
    }
    lines.push(`[컷 ${cut.cutNumber}]`);
    if (cut.actionText) lines.push(cut.actionText);
    for (const dialogue of cut.dialogues) {
      lines.push(
        dialogue.kind === "narration"
          ? `[나레이션] ${dialogue.text}`
          : `${dialogue.speaker}: ${dialogue.text}`,
      );
    }
  }
  return lines.join("\n");
}

/**
 * 등장 기록을 캐릭터 등장 역조회 입력 계약으로 바꾼다.
 * 의상·외형·표정은 대본에서 알 수 없어 null로 둔다 — 지어내지 않는다.
 */
export function toAppearanceRecords(
  report: ScriptEditAssistReport,
  episodeId: string,
): {
  readonly sceneRecords: readonly CharacterSceneAppearanceRecord[];
  readonly sceneRefs: readonly AppearanceSceneRef[];
} {
  const sceneRecords: CharacterSceneAppearanceRecord[] = [];
  const sceneRefs = new Map<number, AppearanceSceneRef>();
  for (const cut of report.cuts) {
    if (!sceneRefs.has(cut.sceneNumber)) {
      sceneRefs.set(cut.sceneNumber, {
        sceneId: `${episodeId}-scene-${cut.sceneNumber}`,
        episodeId,
        title: cut.sceneHeading,
        sequence: cut.sceneNumber,
      });
    }
    for (const characterId of cut.characterIds) {
      const existing = sceneRecords.find(
        (record) =>
          record.characterId === characterId &&
          record.sceneId === `${episodeId}-scene-${cut.sceneNumber}`,
      );
      if (existing) {
        const index = sceneRecords.indexOf(existing);
        sceneRecords[index] = { ...existing, cutCount: existing.cutCount + 1 };
      } else {
        sceneRecords.push({
          episodeId,
          characterId,
          sceneId: `${episodeId}-scene-${cut.sceneNumber}`,
          costumeId: null,
          appearanceId: null,
          expression: null,
          cutCount: 1,
        });
      }
    }
  }
  return Object.freeze({
    sceneRecords: Object.freeze(sceneRecords),
    sceneRefs: Object.freeze([...sceneRefs.values()]),
  });
}
