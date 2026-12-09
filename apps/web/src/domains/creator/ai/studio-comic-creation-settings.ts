import { DEFAULT_STUDIO_COMIC_ART_STYLE_ID, findStudioComicArtStyle } from "@toonstudio/contracts/studio-comic-art-styles";
import { STORY_TOOL_LANGUAGES, type StoryToolLanguageId } from "@toonstudio/contracts/studio-story-tool-input";

export type StudioComicDialogueLanguage = StoryToolLanguageId | "auto";

export interface StudioComicCreationSettings {
  readonly version: 1;
  readonly artStyleId: string;
  readonly dialogueLanguage: StudioComicDialogueLanguage;
}

export const DEFAULT_STUDIO_COMIC_CREATION_SETTINGS: StudioComicCreationSettings = Object.freeze({
  version: 1, artStyleId: DEFAULT_STUDIO_COMIC_ART_STYLE_ID, dialogueLanguage: "ko",
});

export function hydrateStudioComicCreationSettings(value: unknown): StudioComicCreationSettings | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1 || !findStudioComicArtStyle(raw.artStyleId)) return undefined;
  const dialogueLanguage = raw.dialogueLanguage === "auto"
    ? "auto"
    : STORY_TOOL_LANGUAGES.find(entry => entry.id === raw.dialogueLanguage)?.id;
  return dialogueLanguage ? { version: 1, artStyleId: String(raw.artStyleId), dialogueLanguage } : undefined;
}

/** 선택값은 제공자에 전달되는 실제 지침이다. 이미지에 대사를 그리도록 요청하지 않는다. */
export function compileStudioComicArtDirection(artStyleId?: string): string {
  if (artStyleId === undefined) return "";
  const style = findStudioComicArtStyle(artStyleId);
  if (!style) throw new Error("저장된 화풍을 확인할 수 없어요. 초안에서 화풍을 다시 선택해 주세요.");
  return `[Comic art direction: ${style.nameEn}]\n${style.prompt}\nKeep readable words, speech balloons, logos and watermarks out of the illustration. Dialogue is added as editable text.`;
}

export function studioComicSettingsEqual(left?: StudioComicCreationSettings, right?: StudioComicCreationSettings): boolean {
  return left?.artStyleId === right?.artStyleId && left?.dialogueLanguage === right?.dialogueLanguage;
}
