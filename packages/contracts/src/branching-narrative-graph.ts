import { z } from "zod";

/**
 * Unified branching narrative graph contract shared by cuttoon, motion webtoon,
 * and interactive picture book surfaces.
 *
 * Pure deterministic data schema and validator with zero DOM, network, time,
 * or Node-only dependencies.
 */

export const BRANCHING_NARRATIVE_FORMAT = "toonstudio.branching-cuttoon";
export const BRANCHING_NARRATIVE_SCHEMA_VERSION = 1;
export const BRANCHING_NARRATIVE_MAX_BYTES = 1_048_576;

export const BRANCHING_NARRATIVE_LIMITS = Object.freeze({
  nodes: 200,
  choicesPerNode: 6,
  cutsPerNode: 30,
  cuts: 1000,
  graphTitleLength: 80,
  nodeTitleLength: 80,
  choiceLabelLength: 80,
  captionLength: 200,
  idLength: 48,
  graphIdLength: 96,
  workIdLength: 96,
  hotspotsPerNode: 24,
  captionKoLength: 240,
  maxLocaleEntries: 16,
  localeLabelLength: 120,
  moodTagLength: 40,
  endingTagLength: 60,
  summaryLength: 400,
  audioAssetIdLength: 96,
  maxCueMs: 3_600_000,
});

export const BRANCHING_GRAPH_VISIBILITIES = ["private", "unlisted", "public"] as const;
export type BranchingGraphVisibility = (typeof BRANCHING_GRAPH_VISIBILITIES)[number];

export const BRANCHING_NARRATIVE_NODE_KINDS = ["start", "scene", "ending"] as const;
export type BranchingNarrativeNodeKind = (typeof BRANCHING_NARRATIVE_NODE_KINDS)[number];

export const BRANCHING_NARRATIVE_NODE_ROLES = ["cliffhanger"] as const;
export type BranchingNarrativeNodeRole = (typeof BRANCHING_NARRATIVE_NODE_ROLES)[number];

export const BRANCHING_NARRATIVE_HOTSPOT_ACTIONS = [
  "play-sfx",
  "show-caption",
  "goto-node",
] as const;
export type BranchingNarrativeHotspotAction =
  (typeof BRANCHING_NARRATIVE_HOTSPOT_ACTIONS)[number];

export const BRANCHING_NARRATIVE_SPREAD_MODES = ["single", "spread"] as const;
export type BranchingNarrativeSpreadMode =
  (typeof BRANCHING_NARRATIVE_SPREAD_MODES)[number];

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;
const GRAPH_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/u;
const LOCALE_KEY_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u;

export const BranchingGraphIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(BRANCHING_NARRATIVE_LIMITS.graphIdLength)
  .regex(GRAPH_ID_PATTERN, "Invalid branching graph identifier");

export const BranchingGraphVisibilitySchema = z.enum(BRANCHING_GRAPH_VISIBILITIES);

const LocaleMapSchema = z
  .record(
    z.string().regex(LOCALE_KEY_PATTERN),
    z.string().max(BRANCHING_NARRATIVE_LIMITS.localeLabelLength),
  )
  .refine(
    (map) => Object.keys(map).length <= BRANCHING_NARRATIVE_LIMITS.maxLocaleEntries,
    "Too many locale entries",
  );

export const BranchingNarrativeAudioSchema = z
  .object({
    assetId: z.string().trim().min(1).max(BRANCHING_NARRATIVE_LIMITS.audioAssetIdLength).optional(),
    cueMs: z.number().int().min(0).max(BRANCHING_NARRATIVE_LIMITS.maxCueMs).optional(),
    bgmLoop: z.boolean().optional(),
  })
  .strict();
export type BranchingNarrativeAudio = z.infer<typeof BranchingNarrativeAudioSchema>;

export const BranchingNarrativeHotspotSchema = z
  .object({
    id: z.string().min(1).max(BRANCHING_NARRATIVE_LIMITS.idLength),
    xPct: z.number().finite().min(0).max(100),
    yPct: z.number().finite().min(0).max(100),
    wPct: z.number().finite().gt(0).max(100),
    hPct: z.number().finite().gt(0).max(100),
    action: z.enum(BRANCHING_NARRATIVE_HOTSPOT_ACTIONS),
    sfxAudioId: z.string().trim().min(1).max(BRANCHING_NARRATIVE_LIMITS.audioAssetIdLength).optional(),
    captionKo: z.string().max(BRANCHING_NARRATIVE_LIMITS.captionKoLength).optional(),
    targetNodeId: z.string().min(1).max(BRANCHING_NARRATIVE_LIMITS.idLength).optional(),
  })
  .strict();
export type BranchingNarrativeHotspot = z.infer<typeof BranchingNarrativeHotspotSchema>;

export const BranchingNarrativePictureBookSchema = z
  .object({
    spreadMode: z.enum(BRANCHING_NARRATIVE_SPREAD_MODES),
    narrationAudioId: z.string().trim().min(1).max(BRANCHING_NARRATIVE_LIMITS.audioAssetIdLength).optional(),
    bgmLoop: z.boolean().optional(),
    hotspots: z.array(BranchingNarrativeHotspotSchema).max(BRANCHING_NARRATIVE_LIMITS.hotspotsPerNode),
  })
  .strict();
export type BranchingNarrativePictureBook = z.infer<typeof BranchingNarrativePictureBookSchema>;

export const BranchingNarrativeCutSchema = z
  .object({
    id: z.string().max(BRANCHING_NARRATIVE_LIMITS.idLength * 4),
    caption: z.string().max(BRANCHING_NARRATIVE_LIMITS.captionLength * 4),
    localeCaption: LocaleMapSchema.optional(),
    moodTag: z.string().max(BRANCHING_NARRATIVE_LIMITS.moodTagLength).optional(),
    interactiveAudio: BranchingNarrativeAudioSchema.optional(),
  })
  .strict();
export type BranchingNarrativeCut = z.infer<typeof BranchingNarrativeCutSchema>;

export const BranchingNarrativeChoiceSchema = z
  .object({
    id: z.string().max(BRANCHING_NARRATIVE_LIMITS.idLength * 4),
    label: z.string().max(BRANCHING_NARRATIVE_LIMITS.choiceLabelLength * 4),
    targetNodeId: z.string().max(BRANCHING_NARRATIVE_LIMITS.idLength * 4),
    moodTag: z.string().max(BRANCHING_NARRATIVE_LIMITS.moodTagLength).optional(),
    localeLabel: LocaleMapSchema.optional(),
  })
  .strict();
export type BranchingNarrativeChoice = z.infer<typeof BranchingNarrativeChoiceSchema>;

export const BranchingNarrativeNodeSchema = z
  .object({
    id: z.string().max(BRANCHING_NARRATIVE_LIMITS.idLength * 4),
    kind: z.enum(BRANCHING_NARRATIVE_NODE_KINDS),
    title: z.string().max(BRANCHING_NARRATIVE_LIMITS.nodeTitleLength * 4),
    cutIds: z.array(z.string().max(BRANCHING_NARRATIVE_LIMITS.idLength * 4)).max(BRANCHING_NARRATIVE_LIMITS.cutsPerNode * 2),
    choices: z.array(BranchingNarrativeChoiceSchema).max(BRANCHING_NARRATIVE_LIMITS.choicesPerNode * 2),
    cutRefId: z.string().max(BRANCHING_NARRATIVE_LIMITS.idLength * 2).nullable().optional(),
    moodTag: z.string().max(BRANCHING_NARRATIVE_LIMITS.moodTagLength).optional(),
    endingTag: z.string().max(BRANCHING_NARRATIVE_LIMITS.endingTagLength).optional(),
    role: z.enum(BRANCHING_NARRATIVE_NODE_ROLES).optional(),
    summary: z.string().max(BRANCHING_NARRATIVE_LIMITS.summaryLength).optional(),
    localeTitle: LocaleMapSchema.optional(),
    localeSummary: z
      .record(z.string().regex(LOCALE_KEY_PATTERN), z.string().max(BRANCHING_NARRATIVE_LIMITS.summaryLength))
      .refine((map) => Object.keys(map).length <= BRANCHING_NARRATIVE_LIMITS.maxLocaleEntries, "Too many locale entries")
      .optional(),
    localeEndingTag: LocaleMapSchema.optional(),
    interactiveAudio: BranchingNarrativeAudioSchema.optional(),
    hotspots: z.array(BranchingNarrativeHotspotSchema).max(BRANCHING_NARRATIVE_LIMITS.hotspotsPerNode).optional(),
    pictureBook: BranchingNarrativePictureBookSchema.optional(),
  })
  .strict();
export type BranchingNarrativeNode = z.infer<typeof BranchingNarrativeNodeSchema>;

export const BranchingNarrativeGraphSchema = z
  .object({
    title: z.string().max(BRANCHING_NARRATIVE_LIMITS.graphTitleLength * 4),
    startNodeId: z.string().max(BRANCHING_NARRATIVE_LIMITS.idLength * 4),
    cuts: z.array(BranchingNarrativeCutSchema).max(BRANCHING_NARRATIVE_LIMITS.cuts),
    nodes: z.array(BranchingNarrativeNodeSchema).max(BRANCHING_NARRATIVE_LIMITS.nodes),
    episodeId: z.string().max(BRANCHING_NARRATIVE_LIMITS.workIdLength).optional(),
    cliffhangerNodeId: z.string().max(BRANCHING_NARRATIVE_LIMITS.idLength * 2).optional(),
  })
  .strict()
  .superRefine((graph, ctx) => {
    if (branchingNarrativeGraphBytes(graph) > BRANCHING_NARRATIVE_MAX_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: "Branching graph exceeds 1 MiB UTF-8 byte limit",
      });
    }
  });
export type BranchingNarrativeGraph = z.infer<typeof BranchingNarrativeGraphSchema>;

export const BRANCHING_NARRATIVE_ISSUE_CODES = [
  "start-missing",
  "start-dangling",
  "start-kind-mismatch",
  "start-duplicate",
  "node-id-invalid",
  "node-id-duplicate",
  "choice-id-invalid",
  "choice-id-duplicate",
  "cut-id-invalid",
  "cut-id-duplicate",
  "choice-target-empty",
  "choice-target-dangling",
  "cut-ref-dangling",
  "choice-label-empty",
  "choice-label-duplicate",
  "text-invalid-character",
  "limit-exceeded",
  "node-unreachable",
  "dead-end",
  "ending-missing",
  "ending-unreachable",
  "hotspot-id-invalid",
  "hotspot-id-duplicate",
  "hotspot-out-of-bounds",
  "hotspot-target-dangling",
  "hotspot-caption-missing",
  "hotspot-audio-missing",
  "loop-back",
  "ending-has-choices",
  "node-title-empty",
  "cut-ref-repeated",
] as const;
export type BranchingNarrativeIssueCode = (typeof BRANCHING_NARRATIVE_ISSUE_CODES)[number];
export type BranchingNarrativeIssueSeverity = "error" | "warning";

export const BRANCHING_NARRATIVE_ISSUE_SEVERITY: Readonly<
  Record<BranchingNarrativeIssueCode, BranchingNarrativeIssueSeverity>
> = Object.freeze({
  "start-missing": "error",
  "start-dangling": "error",
  "start-kind-mismatch": "error",
  "start-duplicate": "error",
  "node-id-invalid": "error",
  "node-id-duplicate": "error",
  "choice-id-invalid": "error",
  "choice-id-duplicate": "error",
  "cut-id-invalid": "error",
  "cut-id-duplicate": "error",
  "choice-target-empty": "error",
  "choice-target-dangling": "error",
  "cut-ref-dangling": "error",
  "choice-label-empty": "error",
  "choice-label-duplicate": "error",
  "text-invalid-character": "error",
  "limit-exceeded": "error",
  "node-unreachable": "error",
  "dead-end": "error",
  "ending-missing": "error",
  "ending-unreachable": "error",
  "hotspot-id-invalid": "error",
  "hotspot-id-duplicate": "error",
  "hotspot-out-of-bounds": "error",
  "hotspot-target-dangling": "error",
  "hotspot-caption-missing": "error",
  "hotspot-audio-missing": "error",
  "loop-back": "warning",
  "ending-has-choices": "warning",
  "node-title-empty": "warning",
  "cut-ref-repeated": "warning",
});

/** Error codes that always block persistence even for private drafts. */
export const BRANCHING_NARRATIVE_FATAL_SAVE_CODES: ReadonlySet<BranchingNarrativeIssueCode> =
  new Set<BranchingNarrativeIssueCode>([
    "node-id-invalid",
    "node-id-duplicate",
    "choice-id-invalid",
    "choice-id-duplicate",
    "cut-id-invalid",
    "cut-id-duplicate",
    "text-invalid-character",
    "limit-exceeded",
    "hotspot-id-invalid",
    "hotspot-id-duplicate",
    "hotspot-out-of-bounds",
  ]);

export interface BranchingNarrativeIssue {
  readonly code: BranchingNarrativeIssueCode;
  readonly severity: BranchingNarrativeIssueSeverity;
  readonly nodeId?: string;
  readonly choiceId?: string;
  readonly cutId?: string;
  readonly hotspotId?: string;
  readonly value?: string;
  readonly count?: number;
  readonly max?: number;
  readonly actual?: number;
}

export interface BranchingNarrativeStats {
  readonly nodeCount: number;
  readonly endingCount: number;
  readonly choiceCount: number;
  readonly cutCount: number;
  readonly hotspotCount: number;
  readonly reachableNodeCount: number;
  readonly loopBackCount: number;
  readonly shortestPathSteps: number | null;
}

export interface BranchingNarrativeValidationReport {
  readonly valid: boolean;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly issues: readonly BranchingNarrativeIssue[];
  readonly stats: BranchingNarrativeStats;
  readonly graphVersion: string;
  readonly byteLength: number;
}

const utf8Encoder = new TextEncoder();

export function branchingNarrativeGraphBytes(graph: unknown): number {
  return utf8Encoder.encode(JSON.stringify(graph)).byteLength;
}

function isValidId(value: string): boolean {
  return value.length >= 1 && value.length <= BRANCHING_NARRATIVE_LIMITS.idLength && ID_PATTERN.test(value);
}

function countCodePoints(value: string): number {
  let count = 0;
  for (let index = 0; index < value.length; index += 1) {
    count += 1;
    if ((value.codePointAt(index) ?? 0) > 0xffff) index += 1;
  }
  return count;
}

function hasUnsafeText(value: string, multiline: boolean): boolean {
  for (const ch of value) {
    const cp = ch.codePointAt(0) ?? 0;
    if (
      cp <= 0x08 || cp === 0x0b || cp === 0x0c || (cp >= 0x0e && cp <= 0x1f)
      || (cp >= 0x7f && cp <= 0x9f) || cp === 0x200b || cp === 0x200e || cp === 0x200f
      || cp === 0x2028 || cp === 0x2029 || cp === 0x2060 || (cp >= 0x202a && cp <= 0x202e)
      || (cp >= 0x2066 && cp <= 0x2069) || cp === 0xfeff || cp === 0x09 || cp === 0x0d
      || (cp === 0x0a && !multiline)
    ) return true;
  }
  return false;
}

function labelKey(label: string): string {
  return label.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

function hashText(text: string): string {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    high = Math.imul(high ^ unit, 2654435761);
    low = Math.imul(low ^ unit, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Deterministic topology fingerprint matching the cuttoon bt1-* reader format. */
export function computeBranchingNarrativeVersion(graph: BranchingNarrativeGraph): string {
  const nodes = [...graph.nodes]
    .sort((a, b) => compareText(a.id, b.id))
    .map((node) => {
      const choices = [...node.choices]
        .sort((a, b) => compareText(a.id, b.id))
        .map((choice) => `${choice.id}>${choice.targetNodeId}`)
        .join(",");
      return `${node.id}:${node.kind}[${choices}]`;
    });
  return `bt1-${hashText(`${graph.startNodeId}|${nodes.join(";")}`)}`;
}

function countBy(values: readonly string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
  return map;
}

/**
 * Deterministic fail-closed validator across cuttoon, motion webtoon, and
 * interactive picture-book hotspot constraints.
 */
export function validateBranchingNarrativeGraph(
  graph: BranchingNarrativeGraph,
): BranchingNarrativeValidationReport {
  const issues: BranchingNarrativeIssue[] = [];
  const push = (
    code: BranchingNarrativeIssueCode,
    fields: Omit<BranchingNarrativeIssue, "code" | "severity"> = {},
  ): void => {
    issues.push({ code, severity: BRANCHING_NARRATIVE_ISSUE_SEVERITY[code], ...fields });
  };

  const limits = BRANCHING_NARRATIVE_LIMITS;
  const byteLength = branchingNarrativeGraphBytes(graph);
  if (byteLength > BRANCHING_NARRATIVE_MAX_BYTES) {
    push("limit-exceeded", { value: "bytes", max: BRANCHING_NARRATIVE_MAX_BYTES, actual: byteLength });
  }
  if (graph.nodes.length > limits.nodes) push("limit-exceeded", { value: "nodes", max: limits.nodes, actual: graph.nodes.length });
  if (graph.cuts.length > limits.cuts) push("limit-exceeded", { value: "cuts", max: limits.cuts, actual: graph.cuts.length });
  if (countCodePoints(graph.title) > limits.graphTitleLength) {
    push("limit-exceeded", { value: "graphTitleLength", max: limits.graphTitleLength, actual: countCodePoints(graph.title) });
  }
  if (hasUnsafeText(graph.title, false)) push("text-invalid-character", { value: "graphTitle" });

  const nodeIndexById = new Map<string, number>();
  graph.nodes.forEach((node, idx) => {
    if (!nodeIndexById.has(node.id)) nodeIndexById.set(node.id, idx);
  });
  const startIndex = nodeIndexById.get(graph.startNodeId) ?? null;
  if (graph.nodes.length === 0 || graph.startNodeId === "") push("start-missing");
  else if (startIndex === null) push("start-dangling", { value: graph.startNodeId.slice(0, 60) });
  else if (graph.nodes[startIndex]?.kind !== "start") push("start-kind-mismatch", { nodeId: graph.nodes[startIndex]?.id });

  const startNodes = graph.nodes.map((node, idx) => ({ node, idx })).filter(({ node }) => node.kind === "start");
  const primaryStart = startNodes.find(({ idx }) => idx === startIndex) ?? startNodes[0];
  for (const { node, idx } of startNodes) {
    if (idx !== primaryStart?.idx) push("start-duplicate", { nodeId: node.id });
  }

  const nodeIdCounts = countBy(graph.nodes.map((n) => n.id));
  const cutIdCounts = countBy(graph.cuts.map((c) => c.id));
  const cutIds = new Set(graph.cuts.map((c) => c.id));
  const seenNodeDup = new Set<string>();
  const seenCutDup = new Set<string>();
  let hotspotCount = 0;

  for (const cut of graph.cuts) {
    if (!isValidId(cut.id)) push("cut-id-invalid", { cutId: cut.id.slice(0, 60), value: cut.id.slice(0, 60) });
    const dup = cutIdCounts.get(cut.id) ?? 0;
    if (dup > 1 && !seenCutDup.has(cut.id)) {
      seenCutDup.add(cut.id);
      push("cut-id-duplicate", { cutId: cut.id, count: dup });
    }
    const len = countCodePoints(cut.caption);
    if (len > limits.captionLength) push("limit-exceeded", { cutId: cut.id, value: "captionLength", max: limits.captionLength, actual: len });
    if (hasUnsafeText(cut.caption, true)) push("text-invalid-character", { cutId: cut.id, value: "caption" });
  }

  for (const node of graph.nodes) {
    if (!isValidId(node.id)) push("node-id-invalid", { nodeId: node.id.slice(0, 60), value: node.id.slice(0, 60) });
    const nDup = nodeIdCounts.get(node.id) ?? 0;
    if (nDup > 1 && !seenNodeDup.has(node.id)) {
      seenNodeDup.add(node.id);
      push("node-id-duplicate", { nodeId: node.id, count: nDup });
    }
    if (node.title.trim().length === 0) push("node-title-empty", { nodeId: node.id });
    else if (countCodePoints(node.title) > limits.nodeTitleLength) {
      push("limit-exceeded", { nodeId: node.id, value: "nodeTitleLength", max: limits.nodeTitleLength, actual: countCodePoints(node.title) });
    }
    if (hasUnsafeText(node.title, false)) push("text-invalid-character", { nodeId: node.id, value: "title" });
    if (node.kind === "ending" && node.choices.length > 0) push("ending-has-choices", { nodeId: node.id, count: node.choices.length });
    if (node.choices.length > limits.choicesPerNode) push("limit-exceeded", { nodeId: node.id, value: "choicesPerNode", max: limits.choicesPerNode, actual: node.choices.length });
    if (node.cutIds.length > limits.cutsPerNode) push("limit-exceeded", { nodeId: node.id, value: "cutsPerNode", max: limits.cutsPerNode, actual: node.cutIds.length });

    const cutRefCounts = countBy(node.cutIds);
    const seenRefs = new Set<string>();
    for (const cutId of node.cutIds) {
      if (!cutIds.has(cutId) && !seenRefs.has(`m:${cutId}`)) {
        seenRefs.add(`m:${cutId}`);
        push("cut-ref-dangling", { nodeId: node.id, cutId });
      } else if (cutIds.has(cutId) && (cutRefCounts.get(cutId) ?? 0) > 1 && !seenRefs.has(`r:${cutId}`)) {
        seenRefs.add(`r:${cutId}`);
        push("cut-ref-repeated", { nodeId: node.id, cutId, count: cutRefCounts.get(cutId) ?? 0 });
      }
    }

    const choiceIdCounts = countBy(node.choices.map((c) => c.id));
    const seenChoiceDup = new Set<string>();
    const labelKeys = new Set<string>();
    for (const choice of node.choices) {
      if (!isValidId(choice.id)) push("choice-id-invalid", { nodeId: node.id, choiceId: choice.id.slice(0, 60) });
      if ((choiceIdCounts.get(choice.id) ?? 0) > 1 && !seenChoiceDup.has(choice.id)) {
        seenChoiceDup.add(choice.id);
        push("choice-id-duplicate", { nodeId: node.id, choiceId: choice.id, count: choiceIdCounts.get(choice.id) ?? 0 });
      }
      if (choice.label.trim().length === 0) push("choice-label-empty", { nodeId: node.id, choiceId: choice.id });
      else {
        if (countCodePoints(choice.label) > limits.choiceLabelLength) {
          push("limit-exceeded", { nodeId: node.id, choiceId: choice.id, value: "choiceLabelLength", max: limits.choiceLabelLength, actual: countCodePoints(choice.label) });
        }
        const key = labelKey(choice.label);
        if (labelKeys.has(key)) push("choice-label-duplicate", { nodeId: node.id, choiceId: choice.id, value: choice.label.slice(0, 60) });
        labelKeys.add(key);
      }
      if (hasUnsafeText(choice.label, false)) push("text-invalid-character", { nodeId: node.id, choiceId: choice.id, value: "label" });
      if (choice.targetNodeId === "") push("choice-target-empty", { nodeId: node.id, choiceId: choice.id });
      else if (!nodeIndexById.has(choice.targetNodeId)) {
        push("choice-target-dangling", { nodeId: node.id, choiceId: choice.id, value: choice.targetNodeId.slice(0, 60) });
      }
    }

    const hotspots = [...(node.hotspots ?? []), ...(node.pictureBook?.hotspots ?? [])];
    hotspotCount += hotspots.length;
    if (hotspots.length > limits.hotspotsPerNode) {
      push("limit-exceeded", { nodeId: node.id, value: "hotspotsPerNode", max: limits.hotspotsPerNode, actual: hotspots.length });
    }
    const hsCounts = countBy(hotspots.map((h) => h.id));
    const seenHsDup = new Set<string>();
    for (const hs of hotspots) {
      if (!isValidId(hs.id)) push("hotspot-id-invalid", { nodeId: node.id, hotspotId: hs.id.slice(0, 60) });
      if ((hsCounts.get(hs.id) ?? 0) > 1 && !seenHsDup.has(hs.id)) {
        seenHsDup.add(hs.id);
        push("hotspot-id-duplicate", { nodeId: node.id, hotspotId: hs.id, count: hsCounts.get(hs.id) ?? 0 });
      }
      const inBounds = hs.xPct >= 0 && hs.yPct >= 0 && hs.wPct > 0 && hs.hPct > 0
        && hs.xPct + hs.wPct <= 100.001 && hs.yPct + hs.hPct <= 100.001;
      if (!inBounds) push("hotspot-out-of-bounds", { nodeId: node.id, hotspotId: hs.id });
      if (hs.action === "goto-node" && (!hs.targetNodeId || !nodeIndexById.has(hs.targetNodeId))) {
        push("hotspot-target-dangling", { nodeId: node.id, hotspotId: hs.id, value: hs.targetNodeId });
      }
      if (hs.action === "show-caption" && !(hs.captionKo ?? "").trim()) {
        push("hotspot-caption-missing", { nodeId: node.id, hotspotId: hs.id });
      }
      if (hs.action === "play-sfx" && !(hs.sfxAudioId ?? "").trim()) {
        push("hotspot-audio-missing", { nodeId: node.id, hotspotId: hs.id });
      }
      if (hs.captionKo && hasUnsafeText(hs.captionKo, true)) {
        push("text-invalid-character", { nodeId: node.id, hotspotId: hs.id, value: "captionKo" });
      }
    }
  }

  const outEdges: number[][] = graph.nodes.map((node) => {
    if (node.kind === "ending") return [];
    const edges: number[] = [];
    for (const c of node.choices) {
      const target = nodeIndexById.get(c.targetNodeId);
      if (target !== undefined) edges.push(target);
    }
    const hotspots = [...(node.hotspots ?? []), ...(node.pictureBook?.hotspots ?? [])];
    for (const hs of hotspots) {
      if (hs.action !== "goto-node" || !hs.targetNodeId) continue;
      const target = nodeIndexById.get(hs.targetNodeId);
      if (target !== undefined && !edges.includes(target)) edges.push(target);
    }
    return edges;
  });

  const endingCount = graph.nodes.filter((n) => n.kind === "ending").length;
  if (graph.nodes.length > 0 && endingCount === 0) push("ending-missing");
  graph.nodes.forEach((node, idx) => {
    if (node.kind !== "ending" && (outEdges[idx]?.length ?? 0) === 0) push("dead-end", { nodeId: node.id });
  });

  const distance = graph.nodes.map(() => -1);
  if (startIndex !== null) {
    distance[startIndex] = 0;
    const queue = [startIndex];
    for (let head = 0; head < queue.length; head += 1) {
      const curr = queue[head] ?? 0;
      for (const next of outEdges[curr] ?? []) {
        if (distance[next] !== -1) continue;
        distance[next] = (distance[curr] ?? 0) + 1;
        queue.push(next);
      }
    }
  }

  const reverse: number[][] = graph.nodes.map(() => []);
  outEdges.forEach((targets, from) => targets.forEach((to) => reverse[to]?.push(from)));
  const reachesEnding = graph.nodes.map((n) => n.kind === "ending");
  const endQueue: number[] = [];
  reachesEnding.forEach((yes, idx) => { if (yes) endQueue.push(idx); });
  for (let head = 0; head < endQueue.length; head += 1) {
    const curr = endQueue[head] ?? 0;
    for (const prev of reverse[curr] ?? []) {
      if (reachesEnding[prev]) continue;
      reachesEnding[prev] = true;
      endQueue.push(prev);
    }
  }

  if (startIndex !== null) {
    graph.nodes.forEach((node, idx) => {
      if ((distance[idx] ?? -1) < 0) push("node-unreachable", { nodeId: node.id });
      else if (endingCount > 0 && node.kind !== "ending" && (outEdges[idx]?.length ?? 0) > 0 && !reachesEnding[idx]) {
        push("ending-unreachable", { nodeId: node.id });
      }
    });
  }

  let loopBackCount = 0;
  if (startIndex !== null) {
    const state = graph.nodes.map(() => 0);
    const stack: { node: number; next: number }[] = [{ node: startIndex, next: 0 }];
    state[startIndex] = 1;
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (!frame) break;
      const node = graph.nodes[frame.node];
      const nextTarget = outEdges[frame.node]?.[frame.next];
      if (nextTarget === undefined) {
        state[frame.node] = 2;
        stack.pop();
        continue;
      }
      frame.next += 1;
      if (state[nextTarget] === 1) {
        loopBackCount += 1;
        push("loop-back", { nodeId: node?.id, value: graph.nodes[nextTarget]?.id ?? "" });
      } else if (state[nextTarget] === 0) {
        state[nextTarget] = 1;
        stack.push({ node: nextTarget, next: 0 });
      }
    }
  }

  const errorCount = issues.filter((issue) => issue.severity === "error").length;
  const endingDistances = graph.nodes
    .map((n, idx) => (n.kind === "ending" ? distance[idx] ?? -1 : -1))
    .filter((d) => d >= 0);

  return {
    valid: errorCount === 0,
    errorCount,
    warningCount: issues.length - errorCount,
    issues,
    stats: {
      nodeCount: graph.nodes.length,
      endingCount,
      choiceCount: graph.nodes.reduce((sum, n) => sum + n.choices.length, 0),
      cutCount: graph.cuts.length,
      hotspotCount,
      reachableNodeCount: distance.filter((d) => d >= 0).length,
      loopBackCount,
      shortestPathSteps: endingDistances.length > 0 ? Math.min(...endingDistances) : null,
    },
    graphVersion: computeBranchingNarrativeVersion(graph),
    byteLength,
  };
}
