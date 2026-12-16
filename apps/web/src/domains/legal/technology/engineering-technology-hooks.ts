import { useMemo } from "react";

import { ENGINEERING_ATLAS_ENTRIES } from "./engineering-atlas-content";
import type { EngineeringAtlasEntry } from "./engineering-atlas-types";
import {
  ENGINEERING_FIELD_CATEGORY_META,
  ENGINEERING_FIELD_NOTES,
  ENGINEERING_IMPLEMENTATION_INVENTORY,
  ENGINEERING_OPEN_APIS,
  ENGINEERING_REFERENCE_PRODUCTS,
  ENGINEERING_REFERENCE_ROLE_META,
  ENGINEERING_TROUBLESHOOTING_CASES as FIELD_TROUBLESHOOTING_CASES,
} from "./engineering-field-notes-content";
import {
  ENGINEERING_AI_WORKBENCH,
  ENGINEERING_BENCHMARK_GROUPS,
  ENGINEERING_FILM_CUTS,
  ENGINEERING_PLAYBOOK_DOSSIERS,
  ENGINEERING_PLAYBOOK_PRINCIPLES,
  ENGINEERING_REUSE_BLUEPRINTS,
  ENGINEERING_SEMINAR_MODULES,
} from "./engineering-playbook-content";
import { SEMINAR_LESSONS } from "./engineering-seminar-curriculum";
import {
  ENGINEERING_ADVANCED_CHAPTERS,
  ENGINEERING_ADVANCED_GUIDES,
} from "./engineering-story-advanced-content";
import {
  ENGINEERING_CHAPTERS,
  ENGINEERING_GUIDES,
  ENGINEERING_LICENSE_GROUPS,
  ENGINEERING_VIDEO_FORMATS,
  type EngineeringChapter,
  type EngineeringGuide,
  type EngineeringLicenseGroup,
  type EngineeringVideoFormat,
} from "./engineering-story-content";
import {
  ENGINEERING_DEEP_DIVE_CHAPTERS,
  ENGINEERING_DEEP_DIVE_GUIDES,
  ENGINEERING_REFERENCES,
  ENGINEERING_REFERENCE_RELATION_META,
  ENGINEERING_TROUBLESHOOTING_CASES as DEEP_DIVE_TROUBLESHOOTING_CASES,
} from "./engineering-story-deep-dive-content";
import { ENGINEERING_FOLLOWUP_CHAPTERS } from "./engineering-story-followup-content";
import {
  mergePublishedStoryChapters,
  mergePublishedStoryGuides,
  useTechnologyDataset,
  type FieldNotesPayload,
  type PlaybookDatasetPayload,
  type StoryDatasetPayload,
} from "./engineering-technology-loader";

const SYNC_STORY: StoryDatasetPayload = {
  chapters: ENGINEERING_CHAPTERS,
  guides: ENGINEERING_GUIDES,
  licenseGroups: ENGINEERING_LICENSE_GROUPS,
  videoFormats: ENGINEERING_VIDEO_FORMATS,
  deepDiveChapters: ENGINEERING_DEEP_DIVE_CHAPTERS,
  deepDiveGuides: ENGINEERING_DEEP_DIVE_GUIDES,
  troubleshootingCases: DEEP_DIVE_TROUBLESHOOTING_CASES,
  references: ENGINEERING_REFERENCES,
  referenceRelationMeta: ENGINEERING_REFERENCE_RELATION_META,
  advancedChapters: ENGINEERING_ADVANCED_CHAPTERS,
  advancedGuides: ENGINEERING_ADVANCED_GUIDES,
  followupChapters: ENGINEERING_FOLLOWUP_CHAPTERS,
};

const SYNC_FIELD_NOTES: FieldNotesPayload = {
  categoryMeta: ENGINEERING_FIELD_CATEGORY_META,
  fieldNotes: ENGINEERING_FIELD_NOTES,
  openApis: ENGINEERING_OPEN_APIS,
  troubleshootingCases: FIELD_TROUBLESHOOTING_CASES,
  referenceProducts: ENGINEERING_REFERENCE_PRODUCTS,
  implementationInventory: ENGINEERING_IMPLEMENTATION_INVENTORY,
  referenceRoleMeta: ENGINEERING_REFERENCE_ROLE_META,
};

const SYNC_PLAYBOOK: PlaybookDatasetPayload = {
  principles: ENGINEERING_PLAYBOOK_PRINCIPLES,
  dossiers: ENGINEERING_PLAYBOOK_DOSSIERS,
  benchmarkGroups: ENGINEERING_BENCHMARK_GROUPS,
  aiWorkbench: ENGINEERING_AI_WORKBENCH,
  filmCuts: ENGINEERING_FILM_CUTS,
  seminarModules: ENGINEERING_SEMINAR_MODULES,
  reuseBlueprints: ENGINEERING_REUSE_BLUEPRINTS,
};

const SYNC_SEMINAR = { lessons: SEMINAR_LESSONS } as const;

export function useEngineeringStoryData(): StoryDatasetPayload {
  return useTechnologyDataset("story", SYNC_STORY);
}

export function usePublishedEngineeringChapters(): readonly EngineeringChapter[] {
  const story = useEngineeringStoryData();
  return useMemo(() => mergePublishedStoryChapters(story), [story]);
}

export function usePublishedEngineeringGuides(): readonly EngineeringGuide[] {
  const story = useEngineeringStoryData();
  return useMemo(() => mergePublishedStoryGuides(story), [story]);
}

export function useEngineeringLicenseGroups(): readonly EngineeringLicenseGroup[] {
  return useEngineeringStoryData().licenseGroups;
}

export function useEngineeringVideoFormats(): readonly EngineeringVideoFormat[] {
  return useEngineeringStoryData().videoFormats;
}

export function useEngineeringFieldNotesData(): FieldNotesPayload {
  return useTechnologyDataset("field-notes", SYNC_FIELD_NOTES);
}

export function useEngineeringPlaybookData(): PlaybookDatasetPayload {
  return useTechnologyDataset("playbook", SYNC_PLAYBOOK);
}

export function useEngineeringSeminarLessons() {
  return useTechnologyDataset("seminar-curriculum", SYNC_SEMINAR).lessons;
}

export function useEngineeringAtlasEntries(): readonly EngineeringAtlasEntry[] {
  return useTechnologyDataset("atlas", { entries: ENGINEERING_ATLAS_ENTRIES }).entries;
}
