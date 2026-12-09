import type { NormalizedStoryToolInput, StoryToolLanguageId } from "./studio-story-tool-input.mjs";

export interface StoryToolPrompt {
  readonly system: string;
  readonly user: string;
  readonly presetId: string;
  readonly language: StoryToolLanguageId;
}
export function buildStoryToolPrompt(input: NormalizedStoryToolInput): StoryToolPrompt;
