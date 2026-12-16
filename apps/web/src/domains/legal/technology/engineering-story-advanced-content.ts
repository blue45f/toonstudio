import type { EngineeringChapter, EngineeringGuide } from "./engineering-story-content";
import { readTechnologyDatasetSync } from "./engineering-technology-loader";

const STORY_DATA = readTechnologyDatasetSync("story");

export const ENGINEERING_ADVANCED_CHAPTERS: readonly EngineeringChapter[] =
  STORY_DATA?.advancedChapters ?? [];

export const ENGINEERING_ADVANCED_GUIDES: readonly EngineeringGuide[] =
  STORY_DATA?.advancedGuides ?? [];
