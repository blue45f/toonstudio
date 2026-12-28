import {
  BranchingGraphVisibilitySchema,
  BranchingNarrativeGraphSchema,
  type BranchingGraphVisibility,
  type BranchingNarrativeGraph,
} from "@toonstudio/contracts/branching-narrative-graph";
import { z } from "zod";

import { apiPath } from "@/platform/api";
import { withCsrfProtection } from "@/shared/lib/csrf";

export const BranchingCloudSummarySchema = z.object({
  graphId: z.string().min(1),
  workId: z.string().nullable(),
  title: z.string().min(1),
  revision: z.number().int().min(1),
  graphVersion: z.string().min(1),
  graphBytes: z.number().int().min(1),
  visibility: BranchingGraphVisibilitySchema,
  updatedAt: z.string().min(1),
  createdAt: z.string().min(1),
});
export type BranchingCloudSummary = z.infer<typeof BranchingCloudSummarySchema>;

export const BranchingCloudSnapshotSchema = BranchingCloudSummarySchema.extend({
  graph: BranchingNarrativeGraphSchema,
});
export type BranchingCloudSnapshot = z.infer<typeof BranchingCloudSnapshotSchema>;

export const PublicBranchingSnapshotSchema = z.object({
  graphId: z.string().min(1),
  title: z.string().min(1),
  revision: z.number().int().min(1),
  graphVersion: z.string().min(1),
  visibility: z.literal("public"),
  updatedAt: z.string().min(1),
  graph: BranchingNarrativeGraphSchema,
});
export type PublicBranchingSnapshot = z.infer<typeof PublicBranchingSnapshotSchema>;

export type BranchingCloudErrorCode =
  | "auth"
  | "not-found"
  | "conflict"
  | "public-id-taken"
  | "too-large"
  | "invalid"
  | "public-invalid"
  | "network";

export type BranchingCloudResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: BranchingCloudErrorCode;
      readonly latest?: BranchingCloudSnapshot;
      readonly errorCount?: number;
    };

export interface SaveBranchingCloudInput {
  readonly graphId: string;
  readonly workId?: string | null;
  readonly title: string;
  readonly expectedRevision: number;
  readonly visibility: BranchingGraphVisibility;
  readonly graph: BranchingNarrativeGraph;
}

const REQUEST_TIMEOUT_MS = 25_000;

async function jsonRequest<T>(params: {
  readonly path: string;
  readonly method: "GET" | "PUT" | "DELETE";
  readonly schema: z.ZodType<T>;
  readonly body?: unknown;
  readonly credentials?: RequestCredentials;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<BranchingCloudResult<T>> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (params.signal?.aborted) abort();
  params.signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);

  try {
    const response = await fetchImpl(
      apiPath(params.path),
      withCsrfProtection({
        method: params.method,
        credentials: params.credentials ?? "include",
        cache: "no-store",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        ...(params.body === undefined ? {} : { body: JSON.stringify(params.body) }),
      }),
    );

    if (response.status === 401 || response.status === 403) {
      return { ok: false, code: "auth" };
    }
    if (response.status === 404) {
      return { ok: false, code: "not-found" };
    }
    if (response.status === 413) {
      return { ok: false, code: "too-large" };
    }

    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (response.status === 409) {
      if (payload?.code === "public_graph_id_taken") {
        return { ok: false, code: "public-id-taken" };
      }
      const latestParsed = BranchingCloudSnapshotSchema.safeParse(payload?.latest);
      return {
        ok: false,
        code: "conflict",
        ...(latestParsed.success ? { latest: latestParsed.data } : {}),
      };
    }

    if (response.status === 400) {
      if (payload?.code === "public_graph_validation_failed") {
        return {
          ok: false,
          code: "public-invalid",
          errorCount: typeof payload.errorCount === "number" ? payload.errorCount : undefined,
        };
      }
      return { ok: false, code: "invalid" };
    }

    if (!response.ok) return { ok: false, code: "network" };

    const parsed = params.schema.safeParse(payload);
    if (!parsed.success) return { ok: false, code: "network" };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, code: "network" };
  } finally {
    clearTimeout(timeout);
    params.signal?.removeEventListener("abort", abort);
  }
}

export function createBranchingCloudClient(fetchImpl?: typeof fetch) {
  return {
    listGraphs: (signal?: AbortSignal) =>
      jsonRequest({
        path: "/api/studio-branching/graphs",
        method: "GET",
        schema: z.array(BranchingCloudSummarySchema),
        signal,
        fetchImpl,
      }),
    getGraph: (graphId: string, signal?: AbortSignal) =>
      jsonRequest({
        path: `/api/studio-branching/graphs/${encodeURIComponent(graphId)}`,
        method: "GET",
        schema: BranchingCloudSnapshotSchema,
        signal,
        fetchImpl,
      }),
    saveGraph: (input: SaveBranchingCloudInput, signal?: AbortSignal) =>
      jsonRequest({
        path: `/api/studio-branching/graphs/${encodeURIComponent(input.graphId)}`,
        method: "PUT",
        schema: BranchingCloudSnapshotSchema,
        body: {
          workId: input.workId ?? null,
          title: input.title,
          expectedRevision: input.expectedRevision,
          visibility: input.visibility,
          graph: input.graph,
        },
        signal,
        fetchImpl,
      }),
    deleteGraph: (graphId: string, signal?: AbortSignal) =>
      jsonRequest({
        path: `/api/studio-branching/graphs/${encodeURIComponent(graphId)}`,
        method: "DELETE",
        schema: z.object({ deleted: z.literal(true), graphId: z.string() }),
        signal,
        fetchImpl,
      }),
    getPublicGraph: (graphId: string, signal?: AbortSignal) =>
      jsonRequest({
        path: `/api/studio-branching/public/${encodeURIComponent(graphId)}`,
        method: "GET",
        schema: PublicBranchingSnapshotSchema,
        credentials: "omit",
        signal,
        fetchImpl,
      }),
  };
}
