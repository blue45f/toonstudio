import { useEffect, useState } from "react";

import type { EngineeringAtlasEntry } from "./engineering-atlas-types";
import type {
  EngineeringFieldCategory,
  EngineeringFieldNote,
  EngineeringImplementationInventory,
  EngineeringOpenApiNote,
  EngineeringReferenceProduct,
  EngineeringReferenceRole,
  EngineeringTroubleshootingCase as FieldTroubleshootingCase,
} from "./engineering-field-notes-content";
import type {
  EngineeringAiWorkbench,
  EngineeringBenchmarkGroup,
  EngineeringFilmCut,
  EngineeringPlaybookDossier,
  EngineeringPlaybookPrinciple,
  EngineeringReuseBlueprint,
  EngineeringSeminarModule,
} from "./engineering-playbook-content";
import type { SeminarLesson } from "./engineering-seminar-curriculum";
import type {
  EngineeringChapter,
  EngineeringGuide,
  EngineeringLicenseGroup,
  EngineeringVideoFormat,
  LocalizedText,
} from "./engineering-story-content";
import type {
  EngineeringReference,
  EngineeringReferenceRelation,
  EngineeringTroubleshootingCase as DeepDiveTroubleshootingCase,
} from "./engineering-story-deep-dive-content";

export interface AtlasDatasetPayload {
  readonly entries: readonly EngineeringAtlasEntry[];
}

export interface StoryDatasetPayload {
  readonly chapters: readonly EngineeringChapter[];
  readonly guides: readonly EngineeringGuide[];
  readonly licenseGroups: readonly EngineeringLicenseGroup[];
  readonly videoFormats: readonly EngineeringVideoFormat[];
  readonly deepDiveChapters: readonly EngineeringChapter[];
  readonly deepDiveGuides: readonly EngineeringGuide[];
  readonly troubleshootingCases: readonly DeepDiveTroubleshootingCase[];
  readonly references: readonly EngineeringReference[];
  readonly referenceRelationMeta: Record<
    EngineeringReferenceRelation,
    { readonly label: LocalizedText; readonly description: LocalizedText }
  >;
  readonly advancedChapters: readonly EngineeringChapter[];
  readonly advancedGuides: readonly EngineeringGuide[];
  readonly followupChapters: readonly EngineeringChapter[];
}

export interface SeminarCurriculumPayload {
  readonly lessons: readonly SeminarLesson[];
}

export interface FieldNotesPayload {
  readonly categoryMeta: Record<
    EngineeringFieldCategory,
    { readonly label: LocalizedText; readonly description: LocalizedText }
  >;
  readonly fieldNotes: readonly EngineeringFieldNote[];
  readonly openApis: readonly EngineeringOpenApiNote[];
  readonly troubleshootingCases: readonly FieldTroubleshootingCase[];
  readonly referenceProducts: readonly EngineeringReferenceProduct[];
  readonly implementationInventory: EngineeringImplementationInventory;
  readonly referenceRoleMeta: Record<
    EngineeringReferenceRole,
    { readonly label: LocalizedText; readonly description: LocalizedText }
  >;
}

export interface PlaybookDatasetPayload {
  readonly principles: readonly EngineeringPlaybookPrinciple[];
  readonly dossiers: readonly EngineeringPlaybookDossier[];
  readonly benchmarkGroups: readonly EngineeringBenchmarkGroup[];
  readonly aiWorkbench: readonly EngineeringAiWorkbench[];
  readonly filmCuts: readonly EngineeringFilmCut[];
  readonly seminarModules: readonly EngineeringSeminarModule[];
  readonly reuseBlueprints: readonly EngineeringReuseBlueprint[];
}

export type TechnologyDatasetMap = {
  atlas: AtlasDatasetPayload;
  story: StoryDatasetPayload;
  "seminar-curriculum": SeminarCurriculumPayload;
  "field-notes": FieldNotesPayload;
  playbook: PlaybookDatasetPayload;
};

export type TechnologyDatasetKey = keyof TechnologyDatasetMap;

const syncCache = new Map<string, unknown>();
const asyncValueCache = new Map<string, unknown>();
const asyncPromiseCache = new Map<string, Promise<unknown>>();

function resolvePublicDatasetPath(dataset: TechnologyDatasetKey): string {
  const decodedUrl = decodeURIComponent(import.meta.url.replace(/^file:\/\//u, ""));
  const marker = "/apps/web/src/";
  const markerIndex = decodedUrl.lastIndexOf(marker);
  if (markerIndex >= 0) {
    return `${decodedUrl.slice(0, markerIndex)}/apps/web/public/technology-data/${dataset}.json`;
  }
  return `apps/web/public/technology-data/${dataset}.json`;
}

function readPublicJsonFromDisk<T>(dataset: TechnologyDatasetKey): T | null {
  if (import.meta.env?.PROD) return null;
  if (typeof process === "undefined" || !process.versions?.node) return null;
  const cached = syncCache.get(dataset);
  if (cached !== undefined) return cached as T;

  const fs = process.getBuiltinModule?.("node:fs") as typeof import("node:fs") | undefined;
  const filePath = resolvePublicDatasetPath(dataset);
  if (!fs || !fs.existsSync(filePath)) return null;

  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  syncCache.set(dataset, parsed);
  asyncValueCache.set(dataset, parsed);
  return parsed;
}

export function readTechnologyDatasetSync<K extends TechnologyDatasetKey>(
  dataset: K,
): TechnologyDatasetMap[K] | null {
  return readPublicJsonFromDisk<TechnologyDatasetMap[K]>(dataset);
}

export function isTechnologyTestEnvironment(): boolean {
  return Boolean(!import.meta.env?.PROD && import.meta.env?.MODE === "test");
}

export function getCachedTechnologyDataset<K extends TechnologyDatasetKey>(
  dataset: K,
): TechnologyDatasetMap[K] | null {
  return (asyncValueCache.get(dataset) as TechnologyDatasetMap[K] | undefined) ?? null;
}

export async function loadTechnologyDataset<K extends TechnologyDatasetKey>(
  dataset: K,
  options: { readonly skipSync?: boolean } = {},
): Promise<TechnologyDatasetMap[K]> {
  const existing = asyncValueCache.get(dataset);
  if (existing !== undefined) return existing as TechnologyDatasetMap[K];

  if (!options.skipSync) {
    const sync = readPublicJsonFromDisk<TechnologyDatasetMap[K]>(dataset);
    if (sync !== null) return sync;
  }

  const inflight = asyncPromiseCache.get(dataset);
  if (inflight) return inflight as Promise<TechnologyDatasetMap[K]>;

  const pending = fetch(`/technology-data/${dataset}.json`, { credentials: "same-origin" })
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`기술 데이터를 불러오지 못했습니다(${dataset}: ${response.status}).`);
      }
      const data = (await response.json()) as TechnologyDatasetMap[K];
      asyncValueCache.set(dataset, data);
      return data;
    })
    .catch((error: unknown) => {
      asyncPromiseCache.delete(dataset);
      throw error;
    });

  asyncPromiseCache.set(dataset, pending);
  return pending;
}

export function resetTechnologyLoaderCache(): void {
  syncCache.clear();
  asyncValueCache.clear();
  asyncPromiseCache.clear();
}

export function useTechnologyDataset<K extends TechnologyDatasetKey>(
  dataset: K,
  syncFallback: TechnologyDatasetMap[K],
): TechnologyDatasetMap[K] {
  const [data, setData] = useState<TechnologyDatasetMap[K]>(
    () => getCachedTechnologyDataset(dataset) ?? syncFallback,
  );

  useEffect(() => {
    if (isTechnologyTestEnvironment()) return undefined;
    let cancelled = false;
    void loadTechnologyDataset(dataset)
      .then((loaded) => {
        if (!cancelled) setData(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [dataset]);

  return isTechnologyTestEnvironment() ? syncFallback : data;
}

export function mergePublishedStoryChapters(story: StoryDatasetPayload): readonly EngineeringChapter[] {
  return [
    ...story.chapters,
    ...story.deepDiveChapters,
    ...story.advancedChapters,
    ...story.followupChapters,
  ];
}

export function mergePublishedStoryGuides(story: StoryDatasetPayload): readonly EngineeringGuide[] {
  return [...story.guides, ...story.deepDiveGuides, ...story.advancedGuides];
}
