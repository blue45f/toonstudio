import type { LocalizedText } from "./engineering-story-content";
import { readTechnologyDatasetSync } from "./engineering-technology-loader";

export interface SeminarLesson {
  readonly id: string;
  readonly chapterId: string;
  readonly section: LocalizedText;
  readonly title: LocalizedText;
  readonly takeaway: LocalizedText;
  readonly points: readonly LocalizedText[];
  readonly flow: readonly LocalizedText[];
  readonly script: LocalizedText;
  readonly question: LocalizedText;
  readonly technologies: readonly string[];
  readonly atlasIds?: readonly string[];
  readonly demo?: {
    readonly href: string;
    readonly action: LocalizedText;
    readonly expected: LocalizedText;
    readonly fallback: LocalizedText;
  };
}

export const SEMINAR_LESSONS: readonly SeminarLesson[] =
  readTechnologyDatasetSync("seminar-curriculum")?.lessons ?? [];
