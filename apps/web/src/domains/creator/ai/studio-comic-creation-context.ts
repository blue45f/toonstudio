import { STUDIO_COMIC_ART_STYLES, STUDIO_COMIC_DIALOGUE_LANGUAGES } from "@toonstudio/contracts/studio-comic-art-styles";
import type { ScenarioPreviewItem } from "../studio-scenario-layout";
import type { StudioAiVisualBibleDocument, StudioAiVisualBibleEntry } from "./studio-ai-comic-director-session";
import { readStudioWorldPlaces, createStudioWorldPlaceSnapshot } from "./studio-world-places";
import { applyStudioWorldPlaceToScene } from "./studio-world-places-prompt";

export { STUDIO_COMIC_ART_STYLES, STUDIO_COMIC_DIALOGUE_LANGUAGES };

export interface StudioComicCreationPreferences {
  readonly styleId: string | null;
  readonly dialogueLanguage: string;
}
export interface StudioComicGenerationContext {
  readonly visualBible: StudioAiVisualBibleDocument;
  readonly preserveStructuredScript?: boolean;
}
const PREFERENCES_ENTRY = "comic-creation-settings";
const STYLE_START = "[ToonStudio art direction]";
const STYLE_END = "[/ToonStudio art direction]";

export function readStudioComicCreationPreferences(bible: StudioAiVisualBibleDocument): StudioComicCreationPreferences {
  const entry = bible.entries.find(item => item.id === PREFERENCES_ENTRY && item.kind === "style");
  const style = entry?.constraints.find(item => item.field === "artStyle")?.description;
  const language = entry?.constraints.find(item => item.field === "dialogueLanguage")?.description;
  return {
    styleId: STUDIO_COMIC_ART_STYLES.some(item => item.id === style) ? style ?? null : null,
    dialogueLanguage: STUDIO_COMIC_DIALOGUE_LANGUAGES.some(item => item.id === language) ? language ?? "auto" : "auto",
  };
}

export function updateStudioComicCreationPreferences(
  bible: StudioAiVisualBibleDocument,
  preferences: StudioComicCreationPreferences,
): StudioAiVisualBibleDocument {
  const style = STUDIO_COMIC_ART_STYLES.find(item => item.id === preferences.styleId);
  const language = STUDIO_COMIC_DIALOGUE_LANGUAGES.find(item => item.id === preferences.dialogueLanguage)?.id ?? "auto";
  const entry: StudioAiVisualBibleEntry = {
    id: PREFERENCES_ENTRY, kind: "style", name: style?.ko ?? "원본 화풍", version: "1",
    referenceAssetIds: [], rightsStatus: "allowed", canSendToExternalProvider: true,
    constraints: [
      { id: "art-style", field: "artStyle", strength: "prefer_keep", description: style?.id ?? "", source: "user" },
      { id: "dialogue-language", field: "dialogueLanguage", strength: "must_keep", description: language, source: "user" },
    ],
  };
  return { ...bible, revision: bible.revision + 1, status: "draft", updatedAt: new Date().toISOString(),
    entries: [...bible.entries.filter(item => item.id !== PREFERENCES_ENTRY), entry] };
}

export function compileStudioComicStoryContext(context: StudioComicGenerationContext | undefined): string {
  if (!context) return "";
  const preferences = readStudioComicCreationPreferences(context.visualBible);
  const style = STUDIO_COMIC_ART_STYLES.find(item => item.id === preferences.styleId);
  const locations = readStudioWorldPlaces(context.visualBible).filter(place => place.active && place.rightsStatus === "allowed" && place.canSendToExternalProvider);
  const language = STUDIO_COMIC_DIALOGUE_LANGUAGES.find(item => item.id === preferences.dialogueLanguage);
  return [
    "[사용자가 선택한 제작 기준]",
    style ? `그림 연출: ${style.prompt}` : "기존 인물·화풍 참조를 유지하세요.",
    preferences.dialogueLanguage === "auto" ? "대사는 원문 언어와 말투를 유지하세요." : `새로 쓰는 대사의 언어: ${language?.label ?? "한국어"}. 원문 인물 이름은 유지하세요.`,
    "아래 장소 목록은 이야기에서 이름·별칭으로 등장하는 장소에만 사용하세요. 모든 장소를 억지로 등장시키지 마세요. 공간 배치는 장소 설명이 세계 규칙보다 우선합니다.",
    JSON.stringify({ rules: context.visualBible.worldRules ?? [], locations: locations.map(place => ({ name: place.name, aliases: place.aliases, description: place.description })) }),
  ].join("\n");
}

export function replaceStudioComicArtDirection(prompt: string, styleId: string | null): string {
  const start = prompt.indexOf(STYLE_START);
  const end = start < 0 ? -1 : prompt.indexOf(STYLE_END, start);
  const plain = start >= 0 && end >= start ? `${prompt.slice(0, start)}${prompt.slice(end + STYLE_END.length)}`.trim() : prompt.trim();
  const style = STUDIO_COMIC_ART_STYLES.find(item => item.id === styleId);
  return style ? `${plain}\n\n${STYLE_START}\n${style.prompt}\nPreserve character identity, location continuity and original dialogue.\n${STYLE_END}`.trim() : plain;
}

/** 원본 대사·이전 후보를 보존하고, 새 구성에만 선택한 화풍과 장소 스냅샷을 붙인다. */
export function applyStudioComicCreationContextToScene(scene: ScenarioPreviewItem, context?: StudioComicGenerationContext): ScenarioPreviewItem {
  if (!context) return scene;
  const preferences = readStudioComicCreationPreferences(context.visualBible);
  const snapshot = createStudioWorldPlaceSnapshot(context.visualBible, { locationText: [scene.continuity?.location, scene.summary, scene.imagePrompt].filter(Boolean).join("\n") });
  const styled = { ...scene, imagePrompt: replaceStudioComicArtDirection(scene.imagePrompt, preferences.styleId) };
  return snapshot ? applyStudioWorldPlaceToScene(styled, snapshot, context.visualBible) : styled;
}
