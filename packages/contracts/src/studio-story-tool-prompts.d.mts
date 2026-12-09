import type { NormalizedStoryToolInput, StoryToolLanguageId } from "./studio-story-tool-input.mjs";

export const STORY_TOOL_PROMPT_LIMITS: Readonly<{ system: 6000; user: 12000 }>;
export class StoryToolPromptLimitError extends RangeError {
  readonly part: "system" | "user";
  readonly actualLength: number;
  readonly maxLength: number;
  constructor(part: "system" | "user", actualLength: number, maxLength: number);
}

export interface StoryToolPrompt {
  readonly system: string;
  readonly user: string;
  readonly presetId: string;
  readonly language: StoryToolLanguageId;
}
export function buildStoryToolPrompt(input: NormalizedStoryToolInput): StoryToolPrompt;
