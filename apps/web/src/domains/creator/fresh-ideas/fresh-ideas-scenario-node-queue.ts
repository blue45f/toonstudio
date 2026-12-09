import {
  scenarioNodeGraphDocumentSchema,
  type ComfyWorkflowTemplateId,
  type ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";

import type { BalloonSafeZoneMaskLayout } from "../ai/studio-comfy-balloon-safezone-mask";
import type { StoryboardCameraShotCode } from "./fresh-ideas-storyboard-seed-packet";

export const STUDIO_PENDING_SCENARIO_GRAPH_SEED_KEY =
  "toonstudio:pending-scenario-node-graph-seed";
export const STUDIO_PENDING_SCENARIO_GRAPH_SEED_EVENT =
  "toonstudio:pending-scenario-node-graph-seed-updated";

export type ScenarioGraphSeedOriginKind =
  | "fresh-ideas-storyboard"
  | "fresh-ideas-season-arc";

export interface RecommendedCutComfyRouting {
  readonly cutId: string;
  readonly sceneNumber: number;
  readonly shotCode: StoryboardCameraShotCode;
  readonly templateId: ComfyWorkflowTemplateId;
  readonly balloonSafeZoneLayout: BalloonSafeZoneMaskLayout;
  readonly rationaleKo: string;
}

export interface BuildScenarioGraphSeedOptions {
  readonly autoSharpenCliffhanger?: boolean;
  readonly actorId?: string | null;
  readonly stagedAtIso?: string;
}

export interface BuiltScenarioGraphFromFreshIdeas {
  readonly originKind: ScenarioGraphSeedOriginKind;
  readonly sourcePacketId: string;
  readonly sourceTitleKo: string;
  readonly lensSummaryKo: string;
  readonly recommendedToneId: string;
  readonly sceneCount: number;
  readonly totalCutCount: number;
  readonly totalDurationSeconds: number;
  readonly averagePullScore: number;
  readonly sharpenedCount: number;
  readonly cutWorkflowRouting?: Readonly<Record<string, RecommendedCutComfyRouting>>;
  readonly graph: ScenarioNodeGraphDocument;
}

export interface PendingScenarioGraphSeedPayload {
  readonly seedId: string;
  readonly actorScope: string;
  readonly originKind: ScenarioGraphSeedOriginKind;
  readonly sourcePacketId: string;
  readonly sourceTitleKo: string;
  readonly lensSummaryKo: string;
  readonly recommendedToneId: string;
  readonly sceneCount: number;
  readonly totalCutCount: number;
  readonly totalDurationSeconds: number;
  readonly averagePullScore: number;
  readonly sharpenedCount: number;
  readonly cutWorkflowRouting?: Readonly<Record<string, RecommendedCutComfyRouting>>;
  readonly graph: ScenarioNodeGraphDocument;
  readonly stagedAtIso: string;
}

let memoryScenarioSeedFallback: PendingScenarioGraphSeedPayload | null = null;

function normalizeActorScope(actorId?: string | null): string {
  const trimmed = actorId?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "guest";
}

export function sanitizeScenarioSafeIdToken(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[^A-Za-z0-9_-]+/gu, "-")
    .replace(/-+/gu, "-")
    .replace(/^-|-$/gu, "")
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : fallback;
}

function isValidPendingScenarioGraphSeed(
  value: unknown,
): value is PendingScenarioGraphSeedPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (
    typeof rec.seedId !== "string" ||
    typeof rec.actorScope !== "string" ||
    (rec.originKind !== "fresh-ideas-storyboard" &&
      rec.originKind !== "fresh-ideas-season-arc") ||
    typeof rec.sourcePacketId !== "string" ||
    typeof rec.sourceTitleKo !== "string" ||
    typeof rec.lensSummaryKo !== "string" ||
    typeof rec.recommendedToneId !== "string" ||
    typeof rec.sceneCount !== "number" ||
    typeof rec.totalCutCount !== "number" ||
    typeof rec.totalDurationSeconds !== "number" ||
    typeof rec.averagePullScore !== "number" ||
    typeof rec.stagedAtIso !== "string"
  ) {
    return false;
  }
  return scenarioNodeGraphDocumentSchema.safeParse(rec.graph).success;
}

export function writePendingScenarioGraphSeed(
  built: BuiltScenarioGraphFromFreshIdeas,
  options: BuildScenarioGraphSeedOptions = {},
): PendingScenarioGraphSeedPayload {
  const stagedAtIso = options.stagedAtIso ?? new Date().toISOString();
  const payload: PendingScenarioGraphSeedPayload = Object.freeze({
    seedId: `scenario-seed-${sanitizeScenarioSafeIdToken(built.sourcePacketId, "seed")}`,
    actorScope: normalizeActorScope(options.actorId),
    originKind: built.originKind,
    sourcePacketId: built.sourcePacketId,
    sourceTitleKo: built.sourceTitleKo,
    lensSummaryKo: built.lensSummaryKo,
    recommendedToneId: built.recommendedToneId,
    sceneCount: built.sceneCount,
    totalCutCount: built.totalCutCount,
    totalDurationSeconds: built.totalDurationSeconds,
    averagePullScore: built.averagePullScore,
    sharpenedCount: built.sharpenedCount,
    ...(built.cutWorkflowRouting ? { cutWorkflowRouting: built.cutWorkflowRouting } : {}),
    graph: built.graph,
    stagedAtIso,
  });

  memoryScenarioSeedFallback = payload;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(
        STUDIO_PENDING_SCENARIO_GRAPH_SEED_KEY,
        JSON.stringify(payload),
      );
    } catch {
      // sessionStorage 한도 초과 시 메모리 폴백 유지
    }
    if (typeof window.dispatchEvent === "function") {
      window.dispatchEvent(
        new CustomEvent(STUDIO_PENDING_SCENARIO_GRAPH_SEED_EVENT, { detail: payload }),
      );
    }
  }
  return payload;
}

export function peekPendingScenarioGraphSeed(
  actorId?: string | null,
): PendingScenarioGraphSeedPayload | null {
  const expectedScope = normalizeActorScope(actorId);
  let candidate: PendingScenarioGraphSeedPayload | null = null;

  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(STUDIO_PENDING_SCENARIO_GRAPH_SEED_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isValidPendingScenarioGraphSeed(parsed)) {
          candidate = parsed;
        }
      }
    } catch {
      // 손상된 세션 항목은 무시하고 메모리 폴백 검사
    }
  }
  const resolved = candidate ?? memoryScenarioSeedFallback;
  if (!resolved) return null;
  if (resolved.actorScope !== "guest" && resolved.actorScope !== expectedScope) {
    return null;
  }
  return resolved;
}

export function clearPendingScenarioGraphSeed(): void {
  memoryScenarioSeedFallback = null;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(STUDIO_PENDING_SCENARIO_GRAPH_SEED_KEY);
    } catch {
      // 무시
    }
    if (typeof window.dispatchEvent === "function") {
      window.dispatchEvent(
        new CustomEvent(STUDIO_PENDING_SCENARIO_GRAPH_SEED_EVENT, { detail: null }),
      );
    }
  }
}

export function consumePendingScenarioGraphSeed(
  actorId?: string | null,
): PendingScenarioGraphSeedPayload | null {
  const current = peekPendingScenarioGraphSeed(actorId);
  if (current) {
    clearPendingScenarioGraphSeed();
  }
  return current;
}

export function subscribePendingScenarioGraphSeed(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onSync = () => listener();
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STUDIO_PENDING_SCENARIO_GRAPH_SEED_KEY) {
      listener();
    }
  };
  window.addEventListener(STUDIO_PENDING_SCENARIO_GRAPH_SEED_EVENT, onSync);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(STUDIO_PENDING_SCENARIO_GRAPH_SEED_EVENT, onSync);
    window.removeEventListener("storage", onStorage);
  };
}
