export interface StoryToolCategory {
  readonly id: "story-ideas" | "titles" | "character-names" | "original-characters" | "powers-abilities" | "places-locations" | "comic-scripts" | "dialogue" | "comic-planning";
  readonly nameKo: string;
  readonly nameEn: string;
}
export interface StoryToolField {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly kind: "text" | "textarea" | "select";
  readonly required: boolean;
  readonly maxLength: number;
  readonly defaultValue?: string;
  readonly options?: readonly { readonly value: string; readonly labelKo: string; readonly labelEn: string }[];
}
export interface StoryToolDefinition {
  readonly id: string;
  readonly categoryId: StoryToolCategory["id"];
  readonly nameKo: string;
  readonly nameEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly instruction: string;
  readonly outputInstructions: string;
  readonly fields: readonly StoryToolField[];
}
export const STORY_TOOL_CATEGORIES: readonly StoryToolCategory[];
export const STORY_TOOL_PRESETS: readonly StoryToolDefinition[];
export function getStoryToolDefinition(id: unknown): StoryToolDefinition | null;
