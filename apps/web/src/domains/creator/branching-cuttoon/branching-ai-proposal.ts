import { redactCreatorSensitiveText } from "@toonstudio/contracts/studio-pii-redactor";
import { z } from "zod";

import {
  BRANCHING_CUTTOON_LIMITS,
  nextFreeId,
  type BranchingChoice,
  type BranchingCut,
  type BranchingCuttoonGraph,
  type BranchingNode,
} from "./model";

export const BRANCHING_AI_MAX_INPUT_CHARS = 4000;

export const BranchingProposalOptionSchema = z.object({
  choiceLabel: z.string().trim().min(1).max(BRANCHING_CUTTOON_LIMITS.choiceLabelLength),
  targetTitle: z.string().trim().min(1).max(BRANCHING_CUTTOON_LIMITS.nodeTitleLength),
  targetSummary: z.string().trim().min(1).max(BRANCHING_CUTTOON_LIMITS.captionLength),
  moodTag: z.enum(["battle", "tension", "romance", "daily", "sad", "mystery", "comedy", "horror"]).optional(),
}).strict();

export const BranchingProposalSchema = z.object({
  forkTitle: z.string().trim().min(1).max(BRANCHING_CUTTOON_LIMITS.nodeTitleLength),
  forkCaption: z.string().trim().min(1).max(BRANCHING_CUTTOON_LIMITS.captionLength),
  options: z.array(BranchingProposalOptionSchema).min(2).max(3),
}).strict();

export type BranchingProposal = z.infer<typeof BranchingProposalSchema>;

export type BranchingProposalInput =
  | { readonly kind: "script"; readonly text: string }
  | { readonly kind: "continuation-tail"; readonly tailContext: string };

export type BranchingProposalResult =
  | {
      readonly ok: true;
      readonly proposal: BranchingProposal;
      readonly redactedCount: number;
      readonly inputChars: number;
    }
  | {
      readonly ok: false;
      readonly code:
        | "consent-required"
        | "empty-input"
        | "provider-error"
        | "invalid-response";
      readonly detail?: string;
      readonly redactedCount: number;
    };

export type BranchingTextCompleter = (
  system: string,
  user: string,
  signal?: AbortSignal,
) => Promise<{ readonly ok: true; readonly data: { readonly content: string } } | { readonly ok: false; readonly error: string }>;

const SYSTEM_PROMPT = [
  "You are a narrative branching assistant for webtoon creators.",
  "Given a short scene script or continuation tail context, propose exactly one fork scene",
  "with 2 to 3 distinct reader choices and their immediate destination scenes.",
  "Match the language of the provided text (e.g., Korean if the input is Korean).",
  "Return strict JSON only with shape:",
  '{"forkTitle":"","forkCaption":"","options":[{"choiceLabel":"","targetTitle":"","targetSummary":"","moodTag":"mystery"}]}',
  "Allowed moodTag values: battle, tension, romance, daily, sad, mystery, comedy, horror.",
].join(" ");

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(trimmed);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return JSON.parse(candidate.slice(start, end + 1)) as unknown;
}

async function defaultCompleteText(
  system: string,
  user: string,
  signal?: AbortSignal,
): ReturnType<BranchingTextCompleter> {
  const { completeAutomaticFreeText } = await import("../workspace/server-ai-client");
  return completeAutomaticFreeText(system, user, signal);
}

/**
 * Generates a read-only branching proposal patch candidate from a short script
 * or Wave 1 continuation tail context. Never modifies any graph directly.
 */
export async function generateBranchingProposal(params: {
  readonly source: BranchingProposalInput;
  readonly consentGranted: boolean;
  readonly signal?: AbortSignal;
  readonly completeText?: BranchingTextCompleter;
}): Promise<BranchingProposalResult> {
  if (!params.consentGranted) {
    return { ok: false, code: "consent-required", redactedCount: 0 };
  }
  const rawText = (params.source.kind === "script" ? params.source.text : params.source.tailContext).trim();
  if (!rawText) {
    return { ok: false, code: "empty-input", redactedCount: 0 };
  }

  const bounded = rawText.slice(0, BRANCHING_AI_MAX_INPUT_CHARS);
  const redacted = redactCreatorSensitiveText(bounded);
  const userPrompt = [
    params.source.kind === "continuation-tail"
      ? "Source type: continuation tail context (do not assume unseen earlier manuscript)."
      : "Source type: linear cut script excerpt.",
    redacted.sanitizedText,
  ].join("\n\n");

  const completer = params.completeText ?? defaultCompleteText;
  let response: Awaited<ReturnType<BranchingTextCompleter>>;
  try {
    response = await completer(SYSTEM_PROMPT, userPrompt, params.signal);
  } catch (error) {
    return {
      ok: false,
      code: "provider-error",
      detail: error instanceof Error ? error.message : String(error),
      redactedCount: redacted.redactedCount,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      code: "provider-error",
      detail: response.error,
      redactedCount: redacted.redactedCount,
    };
  }

  try {
    const parsed = BranchingProposalSchema.safeParse(extractJsonObject(response.data.content));
    if (!parsed.success) {
      return {
        ok: false,
        code: "invalid-response",
        redactedCount: redacted.redactedCount,
      };
    }
    return {
      ok: true,
      proposal: parsed.data,
      redactedCount: redacted.redactedCount,
      inputChars: redacted.sanitizedText.length,
    };
  } catch {
    return {
      ok: false,
      code: "invalid-response",
      redactedCount: redacted.redactedCount,
    };
  }
}

/**
 * Pure immutable merge that applies an approved proposal onto an anchor node.
 * Returns null if capacity limits would be exceeded or anchor node is missing.
 */
export function applyBranchingProposal(
  graph: BranchingCuttoonGraph,
  proposal: BranchingProposal,
  anchorNodeId: string,
): BranchingCuttoonGraph | null {
  const anchor = graph.nodes.find((node) => node.id === anchorNodeId);
  if (!anchor) return null;
  if (anchor.choices.length >= BRANCHING_CUTTOON_LIMITS.choicesPerNode) return null;

  const neededNodes = 1 + proposal.options.length;
  const neededCuts = 1 + proposal.options.length;
  if (graph.nodes.length + neededNodes > BRANCHING_CUTTOON_LIMITS.nodes) return null;
  if (graph.cuts.length + neededCuts > BRANCHING_CUTTOON_LIMITS.cuts) return null;

  const usedNodeIds = new Set(graph.nodes.map((node) => node.id));
  const usedCutIds = new Set(graph.cuts.map((cut) => cut.id));
  const usedAnchorChoiceIds = new Set(anchor.choices.map((choice) => choice.id));

  const forkNodeId = nextFreeId("fork", usedNodeIds);
  const forkCutId = nextFreeId("kf", usedCutIds);
  const anchorChoiceId = nextFreeId("c", usedAnchorChoiceIds);
  if (!forkNodeId || !forkCutId || !anchorChoiceId) return null;
  usedNodeIds.add(forkNodeId);
  usedCutIds.add(forkCutId);

  const newCuts: BranchingCut[] = [{ id: forkCutId, caption: proposal.forkCaption }];
  const forkChoices: BranchingChoice[] = [];
  const optionNodes: BranchingNode[] = [];
  const forkChoiceIds = new Set<string>();

  for (const option of proposal.options) {
    const targetNodeId = nextFreeId("end", usedNodeIds);
    const targetCutId = nextFreeId("ke", usedCutIds);
    const choiceId = nextFreeId("ch", forkChoiceIds);
    if (!targetNodeId || !targetCutId || !choiceId) return null;
    usedNodeIds.add(targetNodeId);
    usedCutIds.add(targetCutId);
    forkChoiceIds.add(choiceId);

    newCuts.push({ id: targetCutId, caption: option.targetSummary });
    forkChoices.push({ id: choiceId, label: option.choiceLabel, targetNodeId });
    optionNodes.push({
      id: targetNodeId,
      kind: "ending",
      title: option.targetTitle,
      cutIds: [targetCutId],
      choices: [],
    });
  }

  const forkNode: BranchingNode = {
    id: forkNodeId,
    kind: "scene",
    title: proposal.forkTitle,
    cutIds: [forkCutId],
    choices: forkChoices,
  };

  return {
    ...graph,
    cuts: [...graph.cuts, ...newCuts],
    nodes: [
      ...graph.nodes.map((node) =>
        node.id === anchorNodeId
          ? {
              ...node,
              // A former ending becomes a traversable scene when extended.
              kind: node.kind === "ending" ? "scene" : node.kind,
              choices: [
                ...node.choices,
                { id: anchorChoiceId, label: proposal.forkTitle, targetNodeId: forkNodeId },
              ],
            }
          : node,
      ),
      forkNode,
      ...optionNodes,
    ],
  };
}
