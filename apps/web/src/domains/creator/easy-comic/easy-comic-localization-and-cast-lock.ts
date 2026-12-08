/**
 * 쉬운 웹툰 제작실 — 다국어 말풍선 인플레이스 재생성, 의미론적 세로 컷 분할,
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
  type EasyComicBubble,
  type EasyComicCharacter,
  type EasyComicFormatId,
  type EasyComicPanel,
  type EasyComicProject,
} from "./easy-comic-catalog";
import { buildEasyComicPromptBundle } from "./easy-comic-director";
import { computeReadabilityAutoFixPatch } from "./easy-comic-readability-qa";

export type EasyComicBubbleLocale = "ko" | "en" | "ja" | "es";

export const EASY_COMIC_CAST_LOCK_STORAGE_KEY = "toonstudio.easy-comic.cast-lock.v1";

const SENTENCE_SPLIT_PATTERN = /(?<=[.!?…]|[다요죠네야지])\s+/u;

const LOCALE_SAMPLE_TRANSLATIONS: Readonly<Record<Exclude<EasyComicBubbleLocale, "ko">, (text: string) => string>> = {
  en: (text) => {
    const trimmed = text.trim();
    if (/뭐\?!|진짜|설마/u.test(trimmed)) return "Wait—are you serious right now?!";
    if (/고마|행복|좋아/u.test(trimmed)) return "Thank you… let's walk together again.";
    if (/마감|카페|아이디어/u.test(trimmed)) return "Ten minutes before deadline—got it!";
    return `"[EN] ${trimmed.slice(0, 44)}"`.replace(/^"|"$/gu, "");
  },
  ja: (text) => {
    const trimmed = text.trim();
    if (/뭐\?!|진짜|설마/u.test(trimmed)) return "えっ、本当なの？！";
    if (/고마|행복|좋아/u.test(trimmed)) return "ありがとう…また一緒に帰ろう。";
    if (/마감|카페|아이디어/u.test(trimmed)) return "締切10分前、ひらめいた！";
    return `${trimmed.slice(0, 26)} (JP)`;
  },
  es: (text) => {
    const trimmed = text.trim();
    if (/뭐\?!|진짜|설마/u.test(trimmed)) return "¿¡En serio dices eso ahora?!";
    if (/고마|행복|좋아/u.test(trimmed)) return "Gracias… volvamos a caminar juntos.";
    if (/마감|카페|아이디어/u.test(trimmed)) return "¡A diez minutos del cierre, lo tengo!";
    return `[ES] ${trimmed.slice(0, 40)}`;
  },
};

export interface LocalizedBubbleRegenResult {
  readonly nextBubble: EasyComicBubble;
  readonly locale: EasyComicBubbleLocale;
  readonly beforeOverlapAreaPx: number;
  readonly afterOverlapAreaPx: number;
  readonly resolvesCollision: boolean;
  readonly reasonKo: string;
}

/**
 * 컷 원화·배치·표정은 건드리지 않고 선택한 로케일에 맞게 말풍선 텍스트만 재작성하고
 * 얼굴/효과음 겹침을 자동 회피(`computeReadabilityAutoFixPatch`)한다.
 */
export function regenerateLocalizedComicBubble(input: {
  readonly panel: EasyComicPanel;
  readonly targetLocale: EasyComicBubbleLocale;
  readonly formatId: EasyComicFormatId;
  readonly overrideText?: string;
}): LocalizedBubbleRegenResult {
  const { panel, targetLocale, formatId, overrideText } = input;
  const localizedText = overrideText?.trim()
    ? overrideText.trim().slice(0, 90)
    : targetLocale === "ko"
      ? panel.bubble.text.trim()
      : LOCALE_SAMPLE_TRANSLATIONS[targetLocale](panel.bubble.text);

  const draftPanel: EasyComicPanel = {
    ...panel,
    bubble: {
      ...panel.bubble,
      text: localizedText,
    },
  };
  const patch = computeReadabilityAutoFixPatch(draftPanel, formatId);
  return {
    nextBubble: {
      ...draftPanel.bubble,
      offsetX: patch.offsetX,
      offsetY: patch.offsetY,
    },
    locale: targetLocale,
    beforeOverlapAreaPx: patch.beforeOverlapAreaPx,
    afterOverlapAreaPx: patch.afterOverlapAreaPx,
    resolvesCollision: patch.resolvesCollision,
    reasonKo: patch.reasonKo,
  };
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
