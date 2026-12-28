import {
  BRANCHING_NARRATIVE_FORMAT,
  BRANCHING_NARRATIVE_SCHEMA_VERSION,
  BranchingNarrativeGraphSchema,
  type BranchingNarrativeChoice,
  type BranchingNarrativeGraph,
  type BranchingNarrativeNode,
} from "@toonstudio/contracts/branching-narrative-graph";

import {
  MOTION_SCENE_MOODS,
  type MotionSceneMood,
} from "../motion-webtoon/motion-webtoon-model";
import type {
  BranchChoiceOption,
  BranchPlotNode,
  BranchingPlotGraph,
} from "../motion-webtoon/motion-branching-plot";
import {
  parseBranchingCuttoonJson,
  type BranchingCuttoonGraph,
} from "./model";

export const MOTION_PLOT_HANDOFF_STORAGE_KEY = "toonstudio.branching-cuttoon.handoff.v1";
const HANDOFF_TTL_MS = 10 * 60 * 1000;
const MOOD_SET = new Set<string>(MOTION_SCENE_MOODS);

function resolveMood(raw: string | undefined): MotionSceneMood {
  return raw && MOOD_SET.has(raw) ? (raw as MotionSceneMood) : "mystery";
}

/** Converts a cuttoon graph to the unified branching narrative contract. */
export function fromCuttoonGraph(graph: BranchingCuttoonGraph): BranchingNarrativeGraph {
  return {
    title: graph.title,
    startNodeId: graph.startNodeId,
    cuts: graph.cuts.map((cut) => ({ id: cut.id, caption: cut.caption })),
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      title: node.title,
      cutIds: [...node.cutIds],
      choices: node.choices.map((choice) => ({
        id: choice.id,
        label: choice.label,
        targetNodeId: choice.targetNodeId,
      })),
    })),
  };
}

/** Converts the unified branching narrative contract back to a cuttoon graph. */
export function toCuttoonGraph(unified: BranchingNarrativeGraph): BranchingCuttoonGraph {
  return {
    title: unified.title,
    startNodeId: unified.startNodeId,
    cuts: unified.cuts.map((cut) => ({ id: cut.id, caption: cut.caption })),
    nodes: unified.nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      title: node.title,
      cutIds: [...node.cutIds],
      choices: node.choices.map((choice) => ({
        id: choice.id,
        label: choice.label,
        targetNodeId: choice.targetNodeId,
      })),
    })),
  };
}

/** Converts a motion-webtoon branching plot graph into the unified contract losslessly. */
export function fromMotionPlot(plot: BranchingPlotGraph): BranchingNarrativeGraph {
  const rootNode = plot.nodes.find((node) => node.id === plot.rootNodeId);
  const title = (rootNode?.titleKo || rootNode?.titleEn || plot.episodeId || "Branching Plot").slice(0, 80);

  const nodes: BranchingNarrativeNode[] = plot.nodes.map((node) => {
    const kind = node.id === plot.rootNodeId
      ? "start"
      : node.kind === "ending"
        ? "ending"
        : "scene";
    const choices: BranchingNarrativeChoice[] = node.choices.map((choice) => ({
      id: choice.id,
      label: choice.labelKo || choice.labelEn,
      targetNodeId: choice.targetNodeId,
      moodTag: choice.moodTag,
      localeLabel: { ko: choice.labelKo, en: choice.labelEn },
    }));
    const hasEndingTags = node.endingTagKo !== undefined || node.endingTagEn !== undefined;
    const localeEndingTag = hasEndingTags
      ? {
          ...(node.endingTagKo !== undefined ? { ko: node.endingTagKo } : {}),
          ...(node.endingTagEn !== undefined ? { en: node.endingTagEn } : {}),
        }
      : undefined;

    return {
      id: node.id,
      kind,
      title: node.titleKo || node.titleEn,
      cutIds: [],
      choices,
      cutRefId: node.cutId,
      ...(node.kind === "cliffhanger" ? { role: "cliffhanger" as const } : {}),
      ...(node.endingTagKo !== undefined || node.endingTagEn !== undefined
        ? { endingTag: node.endingTagKo ?? node.endingTagEn }
        : {}),
      summary: node.summaryKo || node.summaryEn,
      localeTitle: { ko: node.titleKo, en: node.titleEn },
      localeSummary: { ko: node.summaryKo, en: node.summaryEn },
      ...(localeEndingTag ? { localeEndingTag } : {}),
    };
  });

  return {
    title,
    startNodeId: plot.rootNodeId,
    cuts: [],
    nodes,
    episodeId: plot.episodeId,
    cliffhangerNodeId: plot.cliffhangerNodeId,
  };
}

/** Converts the unified contract back into a motion-webtoon branching plot graph. */
export function toMotionPlot(unified: BranchingNarrativeGraph): BranchingPlotGraph {
  const cutCaptionById = new Map(unified.cuts.map((cut) => [cut.id, cut.caption]));
  const inferredCliffId =
    unified.cliffhangerNodeId
    ?? unified.nodes.find((node) => node.role === "cliffhanger")?.id
    ?? unified.startNodeId;

  const nodes: BranchPlotNode[] = unified.nodes.map((node) => {
    const firstCaption = node.cutIds.map((id) => cutCaptionById.get(id) ?? "").filter(Boolean).join("\n");
    const titleKo = node.localeTitle?.ko ?? node.title;
    const titleEn = node.localeTitle?.en ?? node.title;
    const summaryKo = node.localeSummary?.ko ?? node.summary ?? firstCaption;
    const summaryEn = node.localeSummary?.en ?? node.summary ?? firstCaption;
    const endingTagKo = node.localeEndingTag?.ko ?? node.endingTag;
    const endingTagEn = node.localeEndingTag?.en ?? node.endingTag;
    const choices: BranchChoiceOption[] = node.choices.map((choice) => ({
      id: choice.id,
      labelKo: choice.localeLabel?.ko ?? choice.label,
      labelEn: choice.localeLabel?.en ?? choice.label,
      targetNodeId: choice.targetNodeId,
      moodTag: resolveMood(choice.moodTag ?? node.moodTag),
    }));

    return {
      id: node.id,
      kind: node.role === "cliffhanger"
        ? "cliffhanger"
        : node.kind === "ending"
          ? "ending"
          : "scene",
      titleKo,
      titleEn,
      summaryKo,
      summaryEn,
      cutId: node.cutRefId !== undefined ? node.cutRefId : (node.cutIds[0] ?? null),
      choices,
      ...(endingTagKo !== undefined ? { endingTagKo } : {}),
      ...(endingTagEn !== undefined ? { endingTagEn } : {}),
    };
  });

  return {
    episodeId: unified.episodeId ?? (unified.title || "branching-episode"),
    rootNodeId: unified.startNodeId,
    cliffhangerNodeId: inferredCliffId,
    nodes,
  };
}

/** Parses either legacy cuttoon localStorage JSON or an extended unified JSON object. */
export function parseDraftOrUnifiedJson(raw: string): BranchingNarrativeGraph | null {
  const cuttoon = parseBranchingCuttoonJson(raw);
  if (cuttoon.ok) return fromCuttoonGraph(cuttoon.graph);
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && "format" in parsed && "schemaVersion" in parsed) {
      const record = parsed as Record<string, unknown>;
      if (record.format !== BRANCHING_NARRATIVE_FORMAT || record.schemaVersion !== BRANCHING_NARRATIVE_SCHEMA_VERSION) {
        return null;
      }
      const { format: _f, schemaVersion: _v, ...rest } = record;
      const result = BranchingNarrativeGraphSchema.safeParse(rest);
      return result.success ? result.data : null;
    }
    const direct = BranchingNarrativeGraphSchema.safeParse(parsed);
    return direct.success ? direct.data : null;
  } catch {
    return null;
  }
}

interface MotionHandoffEnvelope {
  readonly savedAtMs: number;
  readonly graph: BranchingCuttoonGraph;
}

/** Stores a short-lived cuttoon handoff draft without overwriting the user's primary draft. */
export function saveMotionPlotHandoff(
  plot: BranchingPlotGraph,
  storage: Pick<Storage, "setItem"> | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!storage) return false;
  try {
    const envelope: MotionHandoffEnvelope = {
      savedAtMs: nowMs,
      graph: toCuttoonGraph(fromMotionPlot(plot)),
    };
    storage.setItem(MOTION_PLOT_HANDOFF_STORAGE_KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

/** Consumes and clears a pending motion-plot handoff if still within the 10-minute TTL. */
export function consumeMotionPlotHandoff(
  storage: Pick<Storage, "getItem" | "removeItem"> | null | undefined,
  nowMs = Date.now(),
): BranchingCuttoonGraph | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(MOTION_PLOT_HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    storage.removeItem(MOTION_PLOT_HANDOFF_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Partial<MotionHandoffEnvelope>;
    if (
      typeof parsed.savedAtMs !== "number"
      || nowMs - parsed.savedAtMs > HANDOFF_TTL_MS
      || !parsed.graph
    ) return null;
    const validated = BranchingNarrativeGraphSchema.safeParse(parsed.graph);
    return validated.success ? toCuttoonGraph(validated.data) : null;
  } catch {
    return null;
  }
}
