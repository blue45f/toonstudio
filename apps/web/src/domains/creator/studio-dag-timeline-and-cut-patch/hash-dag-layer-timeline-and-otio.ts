/**
 * 5단계 제작 공정 해시 의존성 그래프(DAG) 레이어 타임라인 및
 * ASWF OpenTimelineIO(24fps RationalTime) 듀얼 변환 엔진.
 *
 * - Kahn 위상정렬 기반 순환 그래프 탐지 및 수정 컷 하위 영향 노드 국소 무효화(dirty propagation).
 * - 세로 웹툰 컷 타임라인 ↔ ASWF OpenTimelineIO(Timeline.1, 24fps) 양방향 변환 및 스키마 검증.
 */

import {
  canonicalSerialize,
  constantTimeEqualHex,
  hasUnsafePathOrTraversal,
  hmacSha256Hex,
  sha256Bytes,
  sha256Hex,
} from "./deterministic-crypto";

export { canonicalSerialize, constantTimeEqualHex, hmacSha256Hex, sha256Bytes, sha256Hex };

export type ProductionStageId =
  | "script-beat"
  | "rough-cut"
  | "bg3d-layout"
  | "line-color"
  | "lettering-export";

export interface ProductionStageSpec {
  readonly id: ProductionStageId;
  readonly order: number;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly estimatedMinutes: number;
}

export const PRODUCTION_STAGES: readonly ProductionStageSpec[] = [
  { id: "script-beat", order: 0, labelKo: "대본·비트", labelEn: "Script Beat", estimatedMinutes: 12 },
  { id: "rough-cut", order: 1, labelKo: "러프·콘티", labelEn: "Rough Cut", estimatedMinutes: 18 },
  { id: "bg3d-layout", order: 2, labelKo: "3D 무대 배치", labelEn: "3D Stage Layout", estimatedMinutes: 25 },
  { id: "line-color", order: 3, labelKo: "선화·채색", labelEn: "Line & Color", estimatedMinutes: 35 },
  { id: "lettering-export", order: 4, labelKo: "식자·출고", labelEn: "Lettering & Export", estimatedMinutes: 10 },
];

const STAGE_ORDER_MAP: Readonly<Record<ProductionStageId, number>> = {
  "script-beat": 0, "rough-cut": 1, "bg3d-layout": 2, "line-color": 3, "lettering-export": 4,
};
const STAGE_MINUTES_MAP: Readonly<Record<ProductionStageId, number>> = {
  "script-beat": 12, "rough-cut": 18, "bg3d-layout": 25, "line-color": 35, "lettering-export": 10,
};
const VALID_STAGE_SET: ReadonlySet<string> = new Set(PRODUCTION_STAGES.map((s) => s.id));

function isSafeIdentifier(value: string): boolean {
  return value.trim().length > 0 && value.length <= 128 && !value.includes("..") && !value.includes("\\") && !value.includes("\0");
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export interface ProductionDagNodeInput {
  readonly nodeId: string;
  readonly cutId: string;
  readonly stage: ProductionStageId;
  readonly label: string;
  readonly dependsOn: readonly string[];
  readonly payload: Readonly<Record<string, unknown>>;
  readonly noTrainRequired?: boolean;
}

export interface ProductionDagNode extends ProductionDagNodeInput {
  readonly ownHash: string;
  readonly effectiveHash: string;
  readonly depth: number;
  readonly dependents: readonly string[];
  readonly noTrainRequired: boolean;
}

export type DagValidationErrorCode =
  | "EMPTY_GRAPH"
  | "INVALID_NODE_ID"
  | "DUPLICATE_NODE_ID"
  | "INVALID_STAGE"
  | "MISSING_DEPENDENCY"
  | "SELF_CYCLE"
  | "CYCLE_DETECTED"
  | "STAGE_ORDER_REGRESSION"
  | "NO_TRAIN_POLICY_REQUIRED";

export interface DagValidationError {
  readonly code: DagValidationErrorCode;
  readonly message: string;
  readonly nodeIds: readonly string[];
}

export interface ProductionHashDag {
  readonly ok: boolean;
  readonly topologicalOrder: readonly string[];
  readonly nodesById: Readonly<Record<string, ProductionDagNode>>;
  readonly orderedNodes: readonly ProductionDagNode[];
  readonly rootGraphHash: string;
  readonly cycleNodeIds: readonly string[];
  readonly errors: readonly DagValidationError[];
}

export interface IncrementalRebuildPlan {
  readonly ok: boolean;
  readonly modifiedNodeIds: readonly string[];
  readonly dirtyNodeIds: readonly string[];
  readonly dirtyCutIds: readonly string[];
  readonly unaffectedNodeIds: readonly string[];
  readonly unaffectedCutIds: readonly string[];
  readonly rebuiltDag: ProductionHashDag | null;
  readonly savedWorkRatio: number;
  readonly estimatedMinutesSaved: number;
  readonly totalMinutesDirty: number;
  readonly errors: readonly string[];
}

/** 5단계 제작 공정 노드를 검증하고 Kahn 위상정렬 + Merkle 콘텐츠 해시 DAG를 구축한다. */
export function buildProductionHashDag(inputs: readonly ProductionDagNodeInput[]): ProductionHashDag {
  const errors: DagValidationError[] = [];
  if (inputs.length === 0) {
    errors.push({ code: "EMPTY_GRAPH", message: "DAG에 최소 1개 이상의 공정 노드가 필요합니다.", nodeIds: [] });
    return { ok: false, topologicalOrder: [], nodesById: {}, orderedNodes: [], rootGraphHash: "", cycleNodeIds: [], errors };
  }

  const inputMap = new Map<string, ProductionDagNodeInput>();
  for (const node of inputs) {
    if (!isSafeIdentifier(node.nodeId) || !isSafeIdentifier(node.cutId)) {
      errors.push({ code: "INVALID_NODE_ID", message: `안전하지 않은 노드 또는 컷 식별자입니다: ${node.nodeId}`, nodeIds: [node.nodeId] });
      continue;
    }
    if (inputMap.has(node.nodeId)) {
      errors.push({ code: "DUPLICATE_NODE_ID", message: `중복된 DAG 노드 ID입니다: ${node.nodeId}`, nodeIds: [node.nodeId] });
      continue;
    }
    if (!VALID_STAGE_SET.has(node.stage)) {
      errors.push({ code: "INVALID_STAGE", message: `허용되지 않은 공정 단계입니다: ${String(node.stage)}`, nodeIds: [node.nodeId] });
      continue;
    }
    if (node.noTrainRequired === false) {
      errors.push({ code: "NO_TRAIN_POLICY_REQUIRED", message: `AI 비학습 정책이 해제된 노드는 차단됩니다: ${node.nodeId}`, nodeIds: [node.nodeId] });
      continue;
    }
    inputMap.set(node.nodeId, node);
  }

  const inDegree = new Map<string, number>();
  const dependentsMap = new Map<string, string[]>();
  for (const id of inputMap.keys()) {
    inDegree.set(id, 0);
    dependentsMap.set(id, []);
  }

  for (const node of inputMap.values()) {
    const seenDeps = new Set<string>();
    for (const depId of node.dependsOn) {
      if (depId === node.nodeId) {
        errors.push({ code: "SELF_CYCLE", message: `자기 자신을 참조하는 순환 의존성이 감지되었습니다: ${node.nodeId}`, nodeIds: [node.nodeId] });
        inDegree.set(node.nodeId, (inDegree.get(node.nodeId) ?? 0) + 1);
        continue;
      }
      const depNode = inputMap.get(depId);
      if (!depNode) {
        errors.push({ code: "MISSING_DEPENDENCY", message: `노드 ${node.nodeId}가 존재하지 않는 선행 노드 ${depId}에 의존합니다.`, nodeIds: [node.nodeId, depId] });
        continue;
      }
      if (depNode.cutId === node.cutId && STAGE_ORDER_MAP[depNode.stage] > STAGE_ORDER_MAP[node.stage]) {
        errors.push({
          code: "STAGE_ORDER_REGRESSION",
          message: `같은 컷(${node.cutId}) 내에서 하위 공정(${depNode.stage})이 상위 공정(${node.stage})보다 선행할 수 없습니다.`,
          nodeIds: [depId, node.nodeId],
        });
      }
      if (!seenDeps.has(depId)) {
        seenDeps.add(depId);
        inDegree.set(node.nodeId, (inDegree.get(node.nodeId) ?? 0) + 1);
        dependentsMap.get(depId)?.push(node.nodeId);
      }
    }
  }

  const queue = [...inDegree.entries()].filter(([, deg]) => deg === 0).map(([id]) => id).sort();
  const topologicalOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    topologicalOrder.push(current);
    for (const child of [...(dependentsMap.get(current) ?? [])].sort()) {
      const nextDeg = (inDegree.get(child) ?? 0) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg === 0) {
        queue.push(child);
        queue.sort();
      }
    }
  }

  const cycleNodeIds = [...inputMap.keys()].filter((id) => !topologicalOrder.includes(id)).sort();
  if (cycleNodeIds.length > 0) {
    errors.push({ code: "CYCLE_DETECTED", message: `순환 의존 그래프가 탐지되어 빌드를 차단했습니다: ${cycleNodeIds.join(" -> ")}`, nodeIds: cycleNodeIds });
  }
  if (errors.length > 0) {
    return { ok: false, topologicalOrder: [], nodesById: {}, orderedNodes: [], rootGraphHash: "", cycleNodeIds, errors };
  }

  const nodesById: Record<string, ProductionDagNode> = {};
  const orderedNodes: ProductionDagNode[] = [];
  for (const id of topologicalOrder) {
    const raw = inputMap.get(id);
    if (!raw) continue;
    const sortedDeps = [...new Set(raw.dependsOn)].sort();
    const ownHash = sha256Hex(canonicalSerialize({ nodeId: raw.nodeId, cutId: raw.cutId, stage: raw.stage, label: raw.label, payload: raw.payload, noTrainRequired: true }));
    const depHashes = sortedDeps.map((depId) => `${depId}:${nodesById[depId].effectiveHash}`);
    const effectiveHash = sha256Hex(canonicalSerialize({ ownHash, depHashes }));
    const depth = sortedDeps.length === 0 ? 0 : Math.max(...sortedDeps.map((depId) => nodesById[depId].depth)) + 1;
    const built: ProductionDagNode = {
      ...raw,
      dependsOn: sortedDeps,
      noTrainRequired: true,
      ownHash,
      effectiveHash,
      depth,
      dependents: [...(dependentsMap.get(id) ?? [])].sort(),
    };
    nodesById[id] = built;
    orderedNodes.push(built);
  }

  const rootGraphHash = sha256Hex(canonicalSerialize(orderedNodes.map((n) => [n.nodeId, n.effectiveHash])));
  return { ok: true, topologicalOrder, nodesById, orderedNodes, rootGraphHash, cycleNodeIds: [], errors: [] };
}

/** 특정 노드 수정 시 오직 하위 영향 노드·컷만 국소 무효화하는 증분 재빌드 계획을 계산한다. */
export function planIncrementalDagRebuild(
  dag: ProductionHashDag,
  modifiedNodeIds: readonly string[],
  updatedPayloads: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {},
): IncrementalRebuildPlan {
  if (!dag.ok) {
    return {
      ok: false, modifiedNodeIds: [], dirtyNodeIds: [], dirtyCutIds: [], unaffectedNodeIds: [], unaffectedCutIds: [],
      rebuiltDag: null, savedWorkRatio: 0, estimatedMinutesSaved: 0, totalMinutesDirty: 0,
      errors: ["유효하지 않은 DAG에서는 증분 재빌드를 계획할 수 없습니다."],
    };
  }
  const uniqueModified = [...new Set(modifiedNodeIds)];
  const errors: string[] = [];
  if (uniqueModified.length === 0) errors.push("수정 대상 노드를 1개 이상 지정해야 합니다.");
  for (const id of uniqueModified) {
    if (!dag.nodesById[id]) errors.push(`존재하지 않는 노드 ID입니다: ${id}`);
  }
  if (errors.length > 0) {
    return {
      ok: false, modifiedNodeIds: uniqueModified, dirtyNodeIds: [], dirtyCutIds: [], unaffectedNodeIds: [], unaffectedCutIds: [],
      rebuiltDag: null, savedWorkRatio: 0, estimatedMinutesSaved: 0, totalMinutesDirty: 0, errors,
    };
  }

  const dirtySet = new Set<string>(uniqueModified);
  const queue = [...uniqueModified];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    for (const depId of dag.nodesById[current]?.dependents ?? []) {
      if (!dirtySet.has(depId)) {
        dirtySet.add(depId);
        queue.push(depId);
      }
    }
  }

  const dirtyNodeIds = dag.topologicalOrder.filter((id) => dirtySet.has(id));
  const unaffectedNodeIds = dag.topologicalOrder.filter((id) => !dirtySet.has(id));
  const dirtyCutSet = new Set(dirtyNodeIds.map((id) => dag.nodesById[id].cutId));
  const allCutIds = [...new Set(dag.orderedNodes.map((n) => n.cutId))];
  const dirtyCutIds = allCutIds.filter((cutId) => dirtyCutSet.has(cutId));
  const unaffectedCutIds = allCutIds.filter((cutId) => !dirtyCutSet.has(cutId));

  const nextInputs: ProductionDagNodeInput[] = dag.orderedNodes.map((node) => {
    const patch = updatedPayloads[node.nodeId];
    return {
      nodeId: node.nodeId, cutId: node.cutId, stage: node.stage, label: node.label,
      dependsOn: node.dependsOn, payload: patch ? { ...node.payload, ...patch } : node.payload,
      noTrainRequired: node.noTrainRequired,
    };
  });
  const rebuiltDag = buildProductionHashDag(nextInputs);

  const totalMinutes = dag.orderedNodes.reduce((sum, n) => sum + STAGE_MINUTES_MAP[n.stage], 0);
  const totalMinutesDirty = dirtyNodeIds.reduce((sum, id) => sum + STAGE_MINUTES_MAP[dag.nodesById[id].stage], 0);
  return {
    ok: rebuiltDag.ok,
    modifiedNodeIds: uniqueModified,
    dirtyNodeIds,
    dirtyCutIds,
    unaffectedNodeIds,
    unaffectedCutIds,
    rebuiltDag: rebuiltDag.ok ? rebuiltDag : null,
    savedWorkRatio: dag.orderedNodes.length === 0 ? 0 : Number((unaffectedNodeIds.length / dag.orderedNodes.length).toFixed(4)),
    estimatedMinutesSaved: Math.max(0, totalMinutes - totalMinutesDirty),
    totalMinutesDirty,
    errors: rebuiltDag.ok ? [] : rebuiltDag.errors.map((e) => e.message),
  };
}

// ---------------------------------------------------------------------------
// 세로 웹툰 컷 타임라인 ↔ ASWF OpenTimelineIO (Timeline.1, 24fps RationalTime)
// ---------------------------------------------------------------------------

export interface VerticalCutDialogueCue {
  readonly lineId: string;
  readonly speaker: string;
  readonly text: string;
  readonly offsetSeconds: number;
  readonly durationSeconds: number;
}

export interface VerticalWebtoonCutInput {
  readonly cutId: string;
  readonly sequenceOrder: number;
  readonly title: string;
  readonly durationSeconds: number;
  readonly scrollHeightPx: number;
  readonly mediaUri?: string;
  readonly contentHash?: string;
  readonly dialogueCues?: readonly VerticalCutDialogueCue[];
}

export interface OtioRationalTime { readonly OTIO_SCHEMA: "RationalTime.1"; readonly value: number; readonly rate: number; }
export interface OtioTimeRange { readonly OTIO_SCHEMA: "TimeRange.1"; readonly start_time: OtioRationalTime; readonly duration: OtioRationalTime; }
export interface OtioExternalReference { readonly OTIO_SCHEMA: "ExternalReference.1"; readonly target_url: string; readonly available_range: OtioTimeRange; }
export interface OtioClipItem { readonly OTIO_SCHEMA: "Clip.1"; readonly name: string; readonly source_range: OtioTimeRange; readonly media_reference: OtioExternalReference; readonly metadata: Readonly<Record<string, unknown>>; }
export interface OtioGapItem { readonly OTIO_SCHEMA: "Gap.1"; readonly name: string; readonly source_range: OtioTimeRange; }
export type OtioLaneChild = OtioClipItem | OtioGapItem;
export interface OtioSequenceLane { readonly OTIO_SCHEMA: "Track.1"; readonly name: string; readonly kind: "Video" | "Audio"; readonly children: readonly OtioLaneChild[]; }
export interface OtioTimelineDocument {
  readonly OTIO_SCHEMA: "Timeline.1";
  readonly name: string;
  readonly global_start_time: OtioRationalTime;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly tracks: { readonly OTIO_SCHEMA: "Stack.1"; readonly name: "tracks"; readonly children: readonly OtioSequenceLane[] };
}
export interface OtioExportOptions { readonly episodeTitle: string; readonly fps?: number; readonly dagRootHash?: string; readonly cuts: readonly VerticalWebtoonCutInput[]; }
export interface OtioExportResult { readonly ok: boolean; readonly document: OtioTimelineDocument | null; readonly json: string; readonly fps: number; readonly totalFrames: number; readonly totalDurationSeconds: number; readonly clipCount: number; readonly errors: readonly string[]; }
export interface OtioValidationResult { readonly ok: boolean; readonly fps: number | null; readonly videoClipCount: number; readonly audioClipCount: number; readonly totalVideoFrames: number; readonly errors: readonly string[]; }
export interface OtioToVerticalCutsResult { readonly ok: boolean; readonly episodeTitle: string; readonly fps: number; readonly cuts: readonly VerticalWebtoonCutInput[]; readonly errors: readonly string[]; }

const makeRt = (frames: number, fps: number): OtioRationalTime => ({ OTIO_SCHEMA: "RationalTime.1", value: frames, rate: fps });
const makeRange = (startFrames: number, durationFrames: number, fps: number): OtioTimeRange => ({
  OTIO_SCHEMA: "TimeRange.1", start_time: makeRt(startFrames, fps), duration: makeRt(durationFrames, fps),
});

/** 세로 웹툰 컷 타임라인을 ASWF OpenTimelineIO(Timeline.1, 기본 24fps) JSON으로 변환한다. */
export function exportVerticalCutsToOtioJson(options: OtioExportOptions): OtioExportResult {
  const errors: string[] = [];
  const fps = options.fps ?? 24;
  if (!options.episodeTitle.trim()) errors.push("에피소드 제목이 비어 있습니다.");
  if (!isPositiveFinite(fps) || fps > 240) errors.push(`프레임율(fps)은 0보다 크고 240 이하인 유한수여야 합니다: ${String(fps)}`);
  if (options.cuts.length === 0) errors.push("변환할 세로 웹툰 컷이 1개 이상 필요합니다.");

  let prevOrder = -Infinity;
  const seen = new Set<string>();
  for (const cut of options.cuts) {
    if (!isSafeIdentifier(cut.cutId)) errors.push(`안전하지 않은 컷 ID입니다: ${cut.cutId}`);
    if (seen.has(cut.cutId)) errors.push(`중복된 컷 ID입니다: ${cut.cutId}`);
    seen.add(cut.cutId);
    if (!Number.isInteger(cut.sequenceOrder) || cut.sequenceOrder <= prevOrder) {
      errors.push(`컷 순서(sequenceOrder)는 엄격히 증가하는 정수여야 합니다: ${cut.cutId}`);
    }
    prevOrder = cut.sequenceOrder;
    if (!isPositiveFinite(cut.durationSeconds)) errors.push(`컷 지속 시간은 양의 유한수여야 합니다: ${cut.cutId}`);
    if (!isPositiveFinite(cut.scrollHeightPx)) errors.push(`컷 세로 높이는 양의 유한수여야 합니다: ${cut.cutId}`);
    if (cut.mediaUri !== undefined && hasUnsafePathOrTraversal(cut.mediaUri)) errors.push(`허용되지 않은 미디어 URI입니다: ${cut.cutId}`);
    for (const cue of cut.dialogueCues ?? []) {
      if (!isNonNegativeFinite(cue.offsetSeconds) || !isPositiveFinite(cue.durationSeconds)) errors.push(`대사 큐 시간이 올바르지 않습니다: ${cue.lineId}`);
    }
  }
  if (errors.length > 0) {
    return { ok: false, document: null, json: "", fps: Number.isFinite(fps) ? fps : 0, totalFrames: 0, totalDurationSeconds: 0, clipCount: 0, errors };
  }

  const videoChildren: OtioLaneChild[] = [];
  const audioChildren: OtioLaneChild[] = [];
  let videoCursor = 0;
  let audioCursor = 0;

  for (const cut of options.cuts) {
    const durFrames = Math.max(1, Math.round(cut.durationSeconds * fps));
    const range = makeRange(0, durFrames, fps);
    videoChildren.push({
      OTIO_SCHEMA: "Clip.1",
      name: `${cut.cutId}__${cut.title}`,
      source_range: range,
      media_reference: {
        OTIO_SCHEMA: "ExternalReference.1",
        target_url: cut.mediaUri ?? `toonstudio://storyboard/cuts/${encodeURIComponent(cut.cutId)}.png`,
        available_range: range,
      },
      metadata: {
        toonstudio: { cutId: cut.cutId, sequenceOrder: cut.sequenceOrder, title: cut.title, scrollHeightPx: cut.scrollHeightPx, contentHash: cut.contentHash ?? "", noTrain: true },
      },
    });
    for (const cue of cut.dialogueCues ?? []) {
      const absStart = videoCursor + Math.round(cue.offsetSeconds * fps);
      const cueDur = Math.max(1, Math.round(cue.durationSeconds * fps));
      if (absStart > audioCursor) {
        audioChildren.push({ OTIO_SCHEMA: "Gap.1", name: `gap_${cue.lineId}`, source_range: makeRange(0, absStart - audioCursor, fps) });
        audioCursor = absStart;
      }
      const cueRange = makeRange(0, cueDur, fps);
      audioChildren.push({
        OTIO_SCHEMA: "Clip.1",
        name: `${cue.lineId}_${cue.speaker}`,
        source_range: cueRange,
        media_reference: { OTIO_SCHEMA: "ExternalReference.1", target_url: `toonstudio://storyboard/dialogue/${encodeURIComponent(cue.lineId)}.wav`, available_range: cueRange },
        metadata: { toonstudio: { cutId: cut.cutId, lineId: cue.lineId, speaker: cue.speaker, text: cue.text } },
      });
      audioCursor += cueDur;
    }
    videoCursor += durFrames;
  }

  const lanes: OtioSequenceLane[] = [{ OTIO_SCHEMA: "Track.1", name: "V1_Vertical_Storyboard", kind: "Video", children: videoChildren }];
  if (audioChildren.length > 0) lanes.push({ OTIO_SCHEMA: "Track.1", name: "A1_Dialogue_Animatic", kind: "Audio", children: audioChildren });

  const document: OtioTimelineDocument = {
    OTIO_SCHEMA: "Timeline.1",
    name: options.episodeTitle.trim(),
    global_start_time: makeRt(0, fps),
    metadata: { toonstudio: { schemaFormat: "aswf-opentimelineio", dagRootHash: options.dagRootHash ?? "", noTrain: true, fps } },
    tracks: { OTIO_SCHEMA: "Stack.1", name: "tracks", children: lanes },
  };
  return {
    ok: true, document, json: JSON.stringify(document, null, 2), fps,
    totalFrames: videoCursor, totalDurationSeconds: Number((videoCursor / fps).toFixed(4)), clipCount: videoChildren.length, errors: [],
  };
}

function checkRationalTime(node: unknown, label: string, positiveValue: boolean, errors: string[]): { value: number; rate: number } | null {
  if (!node || typeof node !== "object") { errors.push(`${label}: RationalTime 객체가 아닙니다.`); return null; }
  const rt = node as Record<string, unknown>;
  if (rt.OTIO_SCHEMA !== "RationalTime.1") { errors.push(`${label}: OTIO_SCHEMA는 RationalTime.1이어야 합니다.`); return null; }
  if (!isPositiveFinite(rt.rate) || rt.rate > 240) { errors.push(`${label}: rate는 양의 유한 프레임율(<=240)이어야 합니다.`); return null; }
  if (positiveValue) {
    if (!isPositiveFinite(rt.value)) { errors.push(`${label}: value가 유효하지 않습니다.`); return null; }
    return { value: rt.value, rate: rt.rate };
  }
  if (!isNonNegativeFinite(rt.value)) { errors.push(`${label}: value가 유효하지 않습니다.`); return null; }
  return { value: rt.value, rate: rt.rate };
}

/** ASWF OpenTimelineIO(Timeline.1) 스키마·유한 프레임율·순서 무결성을 엄격 검증한다. */
export function validateOtioTimelineSchema(input: unknown): OtioValidationResult {
  const errors: string[] = [];
  let parsed: unknown = input;
  if (typeof input === "string") {
    try { parsed = JSON.parse(input); } catch {
      return { ok: false, fps: null, videoClipCount: 0, audioClipCount: 0, totalVideoFrames: 0, errors: ["OTIO JSON 파싱에 실패했습니다."] };
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, fps: null, videoClipCount: 0, audioClipCount: 0, totalVideoFrames: 0, errors: ["OTIO 루트 문서가 객체가 아닙니다."] };
  }
  const root = parsed as Record<string, unknown>;
  if (root.OTIO_SCHEMA !== "Timeline.1") errors.push(`루트 OTIO_SCHEMA는 Timeline.1이어야 합니다: ${String(root.OTIO_SCHEMA)}`);
  if (typeof root.name !== "string" || !root.name.trim()) errors.push("Timeline.1 문서에 name이 필요합니다.");
  const globalStart = checkRationalTime(root.global_start_time, "global_start_time", false, errors);
  const baseFps = globalStart?.rate ?? null;

  const stack = root.tracks as Record<string, unknown> | undefined;
  if (!stack || typeof stack !== "object" || stack.OTIO_SCHEMA !== "Stack.1" || !Array.isArray(stack.children) || stack.children.length === 0) {
    errors.push("tracks 필드는 1개 이상의 시퀀스 레이어를 가진 Stack.1이어야 합니다.");
    return { ok: false, fps: baseFps, videoClipCount: 0, audioClipCount: 0, totalVideoFrames: 0, errors };
  }

  let videoClipCount = 0;
  let audioClipCount = 0;
  let totalVideoFrames = 0;

  for (let i = 0; i < stack.children.length; i += 1) {
    const lane = stack.children[i] as Record<string, unknown>;
    if (!lane || lane.OTIO_SCHEMA !== "Track.1" || (lane.kind !== "Video" && lane.kind !== "Audio") || !Array.isArray(lane.children)) {
      errors.push(`시퀀스 레이어 #${i}: 유효한 Track.1 구조가 아닙니다.`);
      continue;
    }
    let prevOrder = -Infinity;
    for (let j = 0; j < lane.children.length; j += 1) {
      const item = lane.children[j] as Record<string, unknown>;
      if (item?.OTIO_SCHEMA !== "Clip.1" && item?.OTIO_SCHEMA !== "Gap.1") {
        errors.push(`레이어 #${i} 항목 #${j}: Clip.1 또는 Gap.1만 허용됩니다.`);
        continue;
      }
      const range = item.source_range as Record<string, unknown> | undefined;
      if (!range || range.OTIO_SCHEMA !== "TimeRange.1") { errors.push(`레이어 #${i} 항목 #${j}: TimeRange.1이 필요합니다.`); continue; }
      const st = checkRationalTime(range.start_time, `lane[${i}].item[${j}].start`, false, errors);
      const dur = checkRationalTime(range.duration, `lane[${i}].item[${j}].dur`, true, errors);
      if (st && dur && (st.rate !== dur.rate || (baseFps !== null && dur.rate !== baseFps))) {
        errors.push(`레이어 #${i} 항목 #${j}: 타임라인 기준 프레임율과 불일치합니다.`);
      }
      if (item.OTIO_SCHEMA === "Clip.1") {
        const ref = item.media_reference as Record<string, unknown> | undefined;
        if (!ref || ref.OTIO_SCHEMA !== "ExternalReference.1" || typeof ref.target_url !== "string" || hasUnsafePathOrTraversal(ref.target_url)) {
          errors.push(`레이어 #${i} 클립 #${j}: 안전한 ExternalReference.1 target_url이 필요합니다.`);
        }
        if (lane.kind === "Video") {
          videoClipCount += 1;
          if (dur) totalVideoFrames += dur.value;
          const meta = (item.metadata as Record<string, unknown> | undefined)?.toonstudio as Record<string, unknown> | undefined;
          if (meta && typeof meta.sequenceOrder === "number") {
            if (!Number.isInteger(meta.sequenceOrder) || meta.sequenceOrder <= prevOrder) errors.push(`영상 클립 #${j}: 컷 순서가 오름차순이 아닙니다.`);
            prevOrder = meta.sequenceOrder;
          }
        } else {
          audioClipCount += 1;
        }
      }
    }
  }
  return { ok: errors.length === 0, fps: baseFps, videoClipCount, audioClipCount, totalVideoFrames, errors };
}

/** 검증된 OTIO 타임라인 JSON을 다시 세로 웹툰 컷 타임라인으로 복원한다. */
export function importOtioJsonToVerticalCuts(input: string | unknown): OtioToVerticalCutsResult {
  const validation = validateOtioTimelineSchema(input);
  if (!validation.ok || validation.fps === null) return { ok: false, episodeTitle: "", fps: 0, cuts: [], errors: validation.errors };
  const doc = (typeof input === "string" ? JSON.parse(input) : input) as OtioTimelineDocument;
  const videoLane = doc.tracks.children.find((lane) => lane.kind === "Video");
  if (!videoLane) return { ok: false, episodeTitle: doc.name, fps: validation.fps, cuts: [], errors: ["영상 레이어를 찾을 수 없습니다."] };

  const cuts: VerticalWebtoonCutInput[] = [];
  let orderFallback = 1;
  for (const child of videoLane.children) {
    if (child.OTIO_SCHEMA !== "Clip.1") continue;
    const meta = (child.metadata.toonstudio as Record<string, unknown> | undefined) ?? {};
    cuts.push({
      cutId: typeof meta.cutId === "string" ? meta.cutId : child.name.split("__")[0] ?? `cut-${orderFallback}`,
      sequenceOrder: typeof meta.sequenceOrder === "number" ? meta.sequenceOrder : orderFallback,
      title: typeof meta.title === "string" ? meta.title : child.name,
      durationSeconds: Number((child.source_range.duration.value / child.source_range.duration.rate).toFixed(4)),
      scrollHeightPx: typeof meta.scrollHeightPx === "number" && meta.scrollHeightPx > 0 ? meta.scrollHeightPx : 1280,
      mediaUri: child.media_reference.target_url,
      contentHash: typeof meta.contentHash === "string" && meta.contentHash.length > 0 ? meta.contentHash : undefined,
    });
    orderFallback += 1;
  }
  return { ok: true, episodeTitle: doc.name, fps: validation.fps, cuts, errors: [] };
}

/** 스튜디오 패널 즉시 체험용 4컷 × 5단계 = 20노드 샘플 DAG 및 세로 컷 목록을 생성한다. */
export function createSampleProductionTimeline(): {
  readonly episodeTitle: string;
  readonly nodes: readonly ProductionDagNodeInput[];
  readonly cuts: readonly VerticalWebtoonCutInput[];
} {
  const specs = [
    { cutId: "cut-01", sequenceOrder: 1, title: "새벽 카페 창가 전경", durationSeconds: 2.5, scrollHeightPx: 1440, dialogue: "비 오는 날엔 늘 이 자리였지." },
    { cutId: "cut-02", sequenceOrder: 2, title: "서윤의 찻잔 클로즈업", durationSeconds: 2.0, scrollHeightPx: 1280, dialogue: "약속 시간이 다 됐는데." },
    { cutId: "cut-03", sequenceOrder: 3, title: "문 종소리와 시선 전환", durationSeconds: 1.5, scrollHeightPx: 1360, dialogue: "딸랑—" },
    { cutId: "cut-04", sequenceOrder: 4, title: "우산을 접는 의문의 방문객", durationSeconds: 3.0, scrollHeightPx: 1600, dialogue: "오래 기다렸지?" },
  ] as const;

  const nodes: ProductionDagNodeInput[] = [];
  for (const spec of specs) {
    let prev: string | null = null;
    for (const stage of PRODUCTION_STAGES) {
      const nodeId = `${spec.cutId}:${stage.id}`;
      nodes.push({
        nodeId, cutId: spec.cutId, stage: stage.id, label: `${spec.title} · ${stage.labelKo}`,
        dependsOn: prev ? [prev] : [],
        payload: { cutTitle: spec.title, stageOrder: stage.order, revision: 1, cameraRig: stage.id === "bg3d-layout" ? `cam-${spec.cutId}` : "inherited" },
        noTrainRequired: true,
      });
      prev = nodeId;
    }
  }
  const built = buildProductionHashDag(nodes);
  const cuts: VerticalWebtoonCutInput[] = specs.map((spec) => ({
    cutId: spec.cutId, sequenceOrder: spec.sequenceOrder, title: spec.title,
    durationSeconds: spec.durationSeconds, scrollHeightPx: spec.scrollHeightPx,
    contentHash: built.nodesById[`${spec.cutId}:lettering-export`]?.effectiveHash,
    dialogueCues: [{ lineId: `line-${spec.cutId}`, speaker: spec.sequenceOrder === 4 ? "방문객" : "서윤", text: spec.dialogue, offsetSeconds: 0.25, durationSeconds: Math.min(1.2, spec.durationSeconds - 0.3) }],
  }));
  return { episodeTitle: "제1화_비오는_아틀리에", nodes, cuts };
}
