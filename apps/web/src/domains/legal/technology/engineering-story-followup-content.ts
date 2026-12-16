import type { EngineeringChapter } from "./engineering-story-content";
import { readTechnologyDatasetSync } from "./engineering-technology-loader";

const STORY_DATA = readTechnologyDatasetSync("story");

export const ENGINEERING_FOLLOWUP_CHAPTERS: readonly EngineeringChapter[] =
  STORY_DATA?.followupChapters ?? [];
