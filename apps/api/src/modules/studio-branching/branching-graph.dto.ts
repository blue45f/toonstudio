import {
  BRANCHING_NARRATIVE_LIMITS,
  BranchingGraphIdSchema,
  BranchingGraphVisibilitySchema,
  BranchingNarrativeGraphSchema,
  type BranchingGraphVisibility,
  type BranchingNarrativeGraph,
} from "@toonstudio/contracts";
import { z } from "zod";

export { BranchingGraphIdSchema };

export const SaveBranchingGraphBodySchema = z
  .object({
    workId: z
      .string()
      .trim()
      .min(1)
      .max(BRANCHING_NARRATIVE_LIMITS.workIdLength)
      .nullable()
      .optional(),
    title: z
      .string()
      .trim()
      .min(1)
      .max(BRANCHING_NARRATIVE_LIMITS.graphTitleLength),
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    visibility: BranchingGraphVisibilitySchema.default("private"),
    graph: BranchingNarrativeGraphSchema,
  })
  .strict();

export type SaveBranchingGraphBody = z.infer<typeof SaveBranchingGraphBodySchema>;

export interface BranchingGraphSummary {
  readonly graphId: string;
  readonly workId: string | null;
  readonly title: string;
  readonly revision: number;
  readonly graphVersion: string;
  readonly graphBytes: number;
  readonly visibility: BranchingGraphVisibility;
  readonly updatedAt: string;
  readonly createdAt: string;
}

export interface BranchingGraphSnapshot extends BranchingGraphSummary {
  readonly graph: BranchingNarrativeGraph;
}

export interface PublicBranchingGraphSnapshot {
  readonly graphId: string;
  readonly title: string;
  readonly revision: number;
  readonly graphVersion: string;
  readonly visibility: "public";
  readonly updatedAt: string;
  readonly graph: BranchingNarrativeGraph;
}
