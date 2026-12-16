import type { EngineeringStatus, LocalizedText } from "./engineering-story-content";
import { readTechnologyDatasetSync } from "./engineering-technology-loader";

export interface EngineeringPlaybookPrinciple {
  readonly id: string;
  readonly title: LocalizedText;
  readonly body: LocalizedText;
}

export interface EngineeringPlaybookDossier {
  readonly id: string;
  readonly status: EngineeringStatus;
  readonly eyebrow: string;
  readonly title: LocalizedText;
  readonly question: LocalizedText;
  readonly background: LocalizedText;
  readonly architecture: readonly LocalizedText[];
  readonly achievements: readonly LocalizedText[];
  readonly portability: readonly LocalizedText[];
  readonly limits: readonly LocalizedText[];
  readonly evidence: readonly string[];
}

export interface EngineeringBenchmarkGroup {
  readonly id: string;
  readonly title: LocalizedText;
  readonly products: readonly string[];
  readonly marketSignal: LocalizedText;
  readonly observedPatterns?: readonly LocalizedText[];
  readonly learned: readonly LocalizedText[];
  readonly applied: readonly LocalizedText[];
  readonly doNotClaim: readonly LocalizedText[];
  readonly evidenceNote?: LocalizedText;
}

export interface EngineeringAiWorkbench {
  readonly id: string;
  readonly layer: LocalizedText;
  readonly tools: readonly string[];
  readonly use: LocalizedText;
  readonly artifact: LocalizedText;
  readonly guardrail: LocalizedText;
}

export interface EngineeringFilmCut {
  readonly id: string;
  readonly duration: string;
  readonly audience: LocalizedText;
  readonly promise: LocalizedText;
  readonly beats: readonly LocalizedText[];
  readonly proof: readonly LocalizedText[];
  readonly avoid: readonly LocalizedText[];
}

export interface EngineeringSeminarModule {
  readonly id: string;
  readonly minutes: number;
  readonly title: LocalizedText;
  readonly learning: readonly LocalizedText[];
  readonly demo: LocalizedText;
  readonly discussion: LocalizedText;
}

export interface EngineeringReuseBlueprint {
  readonly id: string;
  readonly title: LocalizedText;
  readonly useWhen: LocalizedText;
  readonly firstBoundary: LocalizedText;
  readonly firstMilestone: LocalizedText;
  readonly failureDrill: LocalizedText;
  readonly doneEvidence: LocalizedText;
}

const PLAYBOOK_DATA = readTechnologyDatasetSync("playbook");

export const ENGINEERING_PLAYBOOK_PRINCIPLES: readonly EngineeringPlaybookPrinciple[] =
  PLAYBOOK_DATA?.principles ?? [];

export const ENGINEERING_PLAYBOOK_DOSSIERS: readonly EngineeringPlaybookDossier[] =
  PLAYBOOK_DATA?.dossiers ?? [];

export const ENGINEERING_BENCHMARK_GROUPS: readonly EngineeringBenchmarkGroup[] =
  PLAYBOOK_DATA?.benchmarkGroups ?? [];

export const ENGINEERING_AI_WORKBENCH: readonly EngineeringAiWorkbench[] =
  PLAYBOOK_DATA?.aiWorkbench ?? [];

export const ENGINEERING_FILM_CUTS: readonly EngineeringFilmCut[] =
  PLAYBOOK_DATA?.filmCuts ?? [];

export const ENGINEERING_SEMINAR_MODULES: readonly EngineeringSeminarModule[] =
  PLAYBOOK_DATA?.seminarModules ?? [];

export const ENGINEERING_REUSE_BLUEPRINTS: readonly EngineeringReuseBlueprint[] =
  PLAYBOOK_DATA?.reuseBlueprints ?? [];
