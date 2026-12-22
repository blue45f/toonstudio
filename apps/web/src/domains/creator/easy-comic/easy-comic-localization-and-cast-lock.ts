/**
 * 쉬운 웹툰 제작실 — 받은 번역문을 말풍선에 넣기, 의미론적 세로 컷 분할,
 * 회차 간 출연진 외형 고정(CharacterCanonSheet 연동) 엔진.
 */
import {
  buildCharacterCanonSheet,
  CHARACTER_CANON_DOCUMENT_VERSION,
  CHARACTER_CANON_STORAGE_KEY,
  upsertCharacterCanonSheet,
  type CharacterCanonDocument,
} from "../ai/canon/studio-character-canon";
import {
  getEasyComicFormat,
  type EasyComicCharacter,
  type EasyComicPanel,
  type EasyComicProject,
} from "./easy-comic-catalog";
import { buildEasyComicPromptBundle } from "./easy-comic-director";
import { auditComicPanelReadability, computeReadabilityAutoFixPatch } from "./easy-comic-readability-qa";

export type EasyComicBubbleLocale = "ko" | "en" | "ja" | "es";

export const EASY_COMIC_CAST_LOCK_STORAGE_KEY = "toonstudio.easy-comic.cast-lock.v1";

const SENTENCE_SPLIT_PATTERN = /(?<=[.!?…]|[다요죠네야지])\s+/u;

export interface EasyComicTranslatedLine {
  readonly panelId: string;
  /** 번역을 요청할 때의 대사. 지금 대사와 다르면 그 컷은 덮어쓰지 않는다. */
  readonly sourceText: string;
  readonly translatedText: string;
}

/** 실제로 바뀐 컷과, 번역문이 길어 그림에서 뒷부분이 잘리는 컷의 번호(1부터). */
export interface EasyComicTranslationReceipt {
  readonly replaced: readonly number[];
  readonly truncated: readonly number[];
}

/**
 * 받은 번역문으로 말풍선 글자만 바꾸고 얼굴·효과음과 겹치지 않는 자리로 옮긴다. 원화·표정·연출은 건드리지 않는다.
 * 번역문은 자르지 않는다. 말풍선에 다 들어가지 않으면 `truncated`로 알려 작가가 직접 줄이게 한다.
 */
export function applyTranslatedComicDialogue(
  project: EasyComicProject,
  lines: readonly EasyComicTranslatedLine[],
): EasyComicTranslationReceipt & { readonly project: EasyComicProject } {
  const lineByPanel = new Map(lines.map((line) => [line.panelId, line]));
  const replaced: number[] = [];
  const truncated: number[] = [];
  const panels = project.panels.map((panel, index) => {
    const line = lineByPanel.get(panel.id);
    const text = line?.translatedText.trim();
    if (!line || !text || text === panel.bubble.text || panel.bubble.text !== line.sourceText) return panel;
    const draft: EasyComicPanel = { ...panel, bubble: { ...panel.bubble, text } };
    const { offsetX, offsetY } = computeReadabilityAutoFixPatch(draft, project.formatId);
    const placed: EasyComicPanel = { ...draft, bubble: { ...draft.bubble, offsetX, offsetY } };
    replaced.push(index + 1);
    if (auditComicPanelReadability(placed, project.formatId).wrappedTruncated) truncated.push(index + 1);
    return placed;
  });
  if (replaced.length === 0) return { project, replaced, truncated };
  const updated: EasyComicProject = { ...project, panels };
  return { project: { ...updated, promptBundle: buildEasyComicPromptBundle(updated) }, replaced, truncated };
}

function splitDialogueInTwoBeats(rawText: string): readonly [string, string] {
  const clean = rawText.replace(/\s+/gu, " ").trim();
  if (!clean) {
    return ["잠시 시선이 멈춘 순간—", "예상치 못한 다음 장면이 이어진다!"];
  }
  const sentences = clean.split(SENTENCE_SPLIT_PATTERN).map((s) => s.trim()).filter(Boolean);
  if (sentences.length >= 2) {
    const mid = Math.ceil(sentences.length / 2);
    return [sentences.slice(0, mid).join(" "), sentences.slice(mid).join(" ")];
  }
  const commaParts = clean.split(/,\s+/u).map((s) => s.trim()).filter(Boolean);
  if (commaParts.length >= 2) {
    return [commaParts[0]!, commaParts.slice(1).join(", ")];
  }
  if (clean.length >= 14) {
    const pivot = clean.lastIndexOf(" ", Math.floor(clean.length / 2));
    const cutAt = pivot > 3 ? pivot : Math.floor(clean.length / 2);
    return [clean.slice(0, cutAt).trim(), clean.slice(cutAt).trim()];
  }
  return [clean, "그 말이 남긴 여운이 다음 컷으로 이어졌다."];
}

/**
 * 한 컷에 대사·동작 호흡이 몰려 있을 때 세로 스크롤 리듬에 맞춰 2개 컷으로 의미 분할한다.
 */
export function splitComicPanelVertically(
  project: EasyComicProject,
  panelIndex: number,
): EasyComicProject {
  const format = getEasyComicFormat(project.formatId);
  const source = project.panels[panelIndex];
  if (!source || project.panels.length >= format.maxPanels) return project;

  const [firstBeatText, secondBeatText] = splitDialogueInTwoBeats(source.bubble.text);
  const partnerSpeaker =
    source.cast.length >= 2
      ? source.bubble.speakerSlot === "left"
        ? "right"
        : "left"
      : source.bubble.speakerSlot;

  const firstBase: EasyComicPanel = {
    ...source,
    id: `${source.id}-split-a`,
    caption: `${source.caption} · 도입`,
    shotAngle: source.shotAngle === "closeup" ? "bust" : source.shotAngle,
    bubble: {
      ...source.bubble,
      id: `${source.bubble.id}-a`,
      text: firstBeatText,
      offsetX: 0,
      offsetY: 0,
    },
  };
  const secondBase: EasyComicPanel = {
    ...source,
    id: `${source.id}-split-b`,
    caption: `${source.caption} · 반응`,
    shotAngle: "closeup",
    bubble: {
      ...source.bubble,
      id: `${source.bubble.id}-b`,
      text: secondBeatText,
      speakerSlot: partnerSpeaker,
      offsetX: 0,
      offsetY: 0,
    },
  };

  const firstFix = computeReadabilityAutoFixPatch(firstBase, project.formatId);
  const secondFix = computeReadabilityAutoFixPatch(secondBase, project.formatId);
  const firstPanel: EasyComicPanel = {
    ...firstBase,
    bubble: { ...firstBase.bubble, offsetX: firstFix.offsetX, offsetY: firstFix.offsetY },
  };
  const secondPanel: EasyComicPanel = {
    ...secondBase,
    bubble: { ...secondBase.bubble, offsetX: secondFix.offsetX, offsetY: secondFix.offsetY },
  };

  const panels = [...project.panels];
  panels.splice(panelIndex, 1, firstPanel, secondPanel);
  const updated: EasyComicProject = { ...project, panels };
  return { ...updated, promptBundle: buildEasyComicPromptBundle(updated) };
}

/**
 * 출연진 외형 설정(머리 스타일·색상·의상·소품)을 로컬 캐스트 락과
 * AI 코믹 디렉터 `CharacterCanonSheet` 저장소에 동시 기록한다.
 */
export function saveEasyComicCastToCanon(
  characters: readonly EasyComicCharacter[],
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = globalThis.localStorage,
): number {
  if (!storage || characters.length === 0) return 0;
  try {
    storage.setItem(EASY_COMIC_CAST_LOCK_STORAGE_KEY, JSON.stringify(characters));
    let doc: CharacterCanonDocument = {
      version: CHARACTER_CANON_DOCUMENT_VERSION,
      sheets: [],
      usage: [],
    };
    const existingRaw = storage.getItem(CHARACTER_CANON_STORAGE_KEY);
    if (existingRaw) {
      const parsed = JSON.parse(existingRaw) as Partial<CharacterCanonDocument>;
      if (Array.isArray(parsed?.sheets)) {
        doc = {
          version: CHARACTER_CANON_DOCUMENT_VERSION,
          sheets: parsed.sheets,
          usage: Array.isArray(parsed?.usage) ? parsed.usage : [],
        };
      }
    }
    for (const character of characters) {
      const sheet = buildCharacterCanonSheet({
        name: character.name,
        appearance: `${character.hairStyle}, hair ${character.hairColor}, ${character.roleKo}`,
        outfit: `outfit ${character.outfitColor}, accessory ${character.accessory}`,
        tags: [character.accessory, "easy-comic-lock"].filter(Boolean),
        referenceImage: null,
        referenceSource: null,
        referenceLabel: "쉬운 웹툰 고정 출연진",
      });
      doc = upsertCharacterCanonSheet(doc, sheet);
    }
    storage.setItem(CHARACTER_CANON_STORAGE_KEY, JSON.stringify(doc));
    return characters.length;
  } catch {
    return 0;
  }
}

export function loadSavedEasyComicCast(
  storage: Pick<Storage, "getItem"> | null | undefined = globalThis.localStorage,
): readonly EasyComicCharacter[] | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(EASY_COMIC_CAST_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const valid = parsed.filter(
      (item): item is EasyComicCharacter =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as EasyComicCharacter).id === "string" &&
        typeof (item as EasyComicCharacter).name === "string",
    );
    return valid.length > 0 ? valid : null;
  } catch {
    return null;
  }
}
