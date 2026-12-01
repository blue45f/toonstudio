/**
 * 5단계 제작 공정 해시 의존성 그래프(DAG) 레이어 타임라인 엔진.
 *
 * - 프로토타입 키 차단(`Object.create(null)` + `Object.hasOwn` + 엄격 식별자 정규식).
 * - O((V + E) log V) 이진 최소 힙 Kahn 위상정렬 + 전역 공정 순서 검증 + 노드 수 상한.
 * - P1-8: 미선언 `updatedPayloads` 키 Fail-Closed 거부 + 구/신 DAG `effectiveHash` 실제 diff 기반 dirty set 산출.
 * - ASWF OpenTimelineIO 24fps 듀얼 변환기는 `./otio-vertical-cut-bridge`에서 재수출한다.
 */

import {
  canonicalSerialize,
  constantTimeEqualHex,
  hmacSha256Hex,
  isStrictSafeIdentifier,
  sha256Bytes,
  sha256Hex,
} from "./deterministic-crypto";
import type { VerticalWebtoonCutInput } from "./otio-vertical-cut-bridge";

export { canonicalSerialize, constantTimeEqualHex, hmacSha256Hex, sha256Bytes, sha256Hex };
export {
  MAX_CUT_DURATION_SECONDS,
  MAX_CUT_SCROLL_HEIGHT_PX,
  MAX_OTIO_CUTS,
  MAX_OTIO_FPS,
  MAX_TOTAL_DURATION_SECONDS,
  exportVerticalCutsToOtioJson,
  importOtioJsonToVerticalCuts,
  validateOtioTimelineSchema,
  type OtioClipItem,
  type OtioExportOptions,
  type OtioExportResult,
  type OtioExternalReference,
  type OtioGapItem,
  type OtioLaneChild,
  type OtioRationalTime,
  type OtioSequenceLane,
  type OtioTimeRange,
  type OtioTimelineDocument,
  type OtioToVerticalCutsResult,
  type OtioValidationResult,
  type VerticalCutDialogueCue,
  type VerticalWebtoonCutInput,
} from "./otio-vertical-cut-bridge";

export const MAX_DAG_NODES = 2000;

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

class StringMinHeap {
  private readonly items: string[] = [];

  get size(): number {
    return this.items.length;
  }

  push(value: string): void {
    this.items.push(value);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.items[parent] <= this.items[idx]) break;
      const tmp = this.items[parent];
      this.items[parent] = this.items[idx];
      this.items[idx] = tmp;
      idx = parent;
    }
  }

  pop(): string | undefined {
    if (this.items.length === 0) return undefined;
    const min = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last !== undefined) {
      this.items[0] = last;
      let idx = 0;
      const len = this.items.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && this.items[left] < this.items[smallest]) smallest = left;
        if (right < len && this.items[right] < this.items[smallest]) smallest = right;
        if (smallest === idx) break;
        const tmp = this.items[idx];
        this.items[idx] = this.items[smallest];
        this.items[smallest] = tmp;
        idx = smallest;
      }
    }
    return min;
  }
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
  readonly noTrainRequired: true;
}

export type DagValidationErrorCode =
  | "EMPTY_GRAPH"
  | "GRAPH_TOO_LARGE"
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

function emptyInvalidDag(errors: readonly DagValidationError[], cycleNodeIds: readonly string[] = []): ProductionHashDag {
  return {
    ok: false,
    topologicalOrder: [],
    nodesById: Object.create(null) as Record<string, ProductionDagNode>,
    orderedNodes: [],
    rootGraphHash: "",
    cycleNodeIds,
    errors,
  };
}

/** 5단계 제작 공정 노드를 검증하고 이진 힙 Kahn 위상정렬 + Merkle 콘텐츠 해시 DAG를 구축한다. */
export function buildProductionHashDag(inputs: readonly ProductionDagNodeInput[]): ProductionHashDag {
  const errors: DagValidationError[] = [];
  if (!Array.isArray(inputs) || inputs.length === 0) {
    errors.push({ code: "EMPTY_GRAPH", message: "DAG에 최소 1개 이상의 공정 노드가 필요합니다.", nodeIds: [] });
    return emptyInvalidDag(errors);
  }
  if (inputs.length > MAX_DAG_NODES) {
    errors.push({ code: "GRAPH_TOO_LARGE", message: `DAG 노드 수는 최대 ${MAX_DAG_NODES}개까지 허용됩니다.`, nodeIds: [] });
    return emptyInvalidDag(errors);
  }

  const inputMap = new Map<string, ProductionDagNodeInput>();
  for (const node of inputs) {
    if (!isStrictSafeIdentifier(node.nodeId) || !isStrictSafeIdentifier(node.cutId)) {
      errors.push({ code: "INVALID_NODE_ID", message: `안전하지 않은 노드 또는 컷 식별자입니다: ${String(node.nodeId)}`, nodeIds: [String(node.nodeId)] });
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
    if (node.noTrainRequired !== undefined && node.noTrainRequired !== true) {
      errors.push({ code: "NO_TRAIN_POLICY_REQUIRED", message: `AI 비학습 정책(noTrainRequired)이 true가 아닌 노드는 차단됩니다: ${node.nodeId}`, nodeIds: [node.nodeId] });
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
      if (!isStrictSafeIdentifier(depId)) {
        errors.push({ code: "INVALID_NODE_ID", message: `안전하지 않은 선행 노드 식별자입니다: ${String(depId)}`, nodeIds: [node.nodeId, String(depId)] });
        continue;
      }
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
      const depOrder = STAGE_ORDER_MAP[depNode.stage];
      const curOrder = STAGE_ORDER_MAP[node.stage];
      if (depOrder > curOrder || (depNode.cutId === node.cutId && depOrder === curOrder)) {
        errors.push({
          code: "STAGE_ORDER_REGRESSION",
          message: `하위 공정(${depNode.nodeId}:${depNode.stage})이 상위 또는 동일 공정(${node.nodeId}:${node.stage})보다 선행할 수 없습니다.`,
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

  // O((V + E) log V) 이진 최소 힙 Kahn 위상정렬
  const heap = new StringMinHeap();
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) heap.push(id);
  }
  const topologicalOrder: string[] = [];
  const visitedSet = new Set<string>();
  while (heap.size > 0) {
    const current = heap.pop();
    if (!current) break;
    topologicalOrder.push(current);
    visitedSet.add(current);
    for (const child of dependentsMap.get(current) ?? []) {
      const nextDeg = (inDegree.get(child) ?? 0) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg === 0) heap.push(child);
    }
  }

  const cycleNodeIds = [...inputMap.keys()].filter((id) => !visitedSet.has(id)).sort();
  if (cycleNodeIds.length > 0) {
    errors.push({ code: "CYCLE_DETECTED", message: `순환 의존 그래프가 탐지되어 빌드를 차단했습니다: ${cycleNodeIds.join(" -> ")}`, nodeIds: cycleNodeIds });
  }
  if (errors.length > 0) return emptyInvalidDag(errors, cycleNodeIds);

  const nodesById: Record<string, ProductionDagNode> = Object.create(null) as Record<string, ProductionDagNode>;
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

function emptyRebuildError(modifiedNodeIds: readonly string[], errors: readonly string[]): IncrementalRebuildPlan {
  return {
    ok: false, modifiedNodeIds, dirtyNodeIds: [], dirtyCutIds: [], unaffectedNodeIds: [], unaffectedCutIds: [],
    rebuiltDag: null, savedWorkRatio: 0, estimatedMinutesSaved: 0, totalMinutesDirty: 0, errors,
  };
}

/**
 * 특정 노드 수정 시 미선언 페이로드 패치를 차단하고, 구/신 DAG의 실제 effectiveHash diff로
 * 하위 영향 노드·컷만 국소 무효화하는 증분 재빌드 계획을 계산한다.
 */
export function planIncrementalDagRebuild(
  dag: ProductionHashDag,
  modifiedNodeIds: readonly string[],
  updatedPayloads: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {},
): IncrementalRebuildPlan {
  if (!dag.ok) return emptyRebuildError([], ["유효하지 않은 DAG에서는 증분 재빌드를 계획할 수 없습니다."]);

  const errors: string[] = [];
  const uniqueModified = [...new Set(modifiedNodeIds)];
  const declaredSet = new Set(uniqueModified);
  if (uniqueModified.length === 0) errors.push("수정 대상 노드를 1개 이상 지정해야 합니다.");

  for (const id of uniqueModified) {
    if (!isStrictSafeIdentifier(id) || !Object.hasOwn(dag.nodesById, id)) {
      errors.push(`존재하지 않거나 안전하지 않은 노드 ID입니다: ${String(id)}`);
    }
  }

  // P1-8: modifiedNodeIds에 선언되지 않은 updatedPayloads 키는 Fail-Closed 차단
  const payloadKeys = Object.keys(updatedPayloads);
  for (const key of payloadKeys) {
    if (!isStrictSafeIdentifier(key) || !Object.hasOwn(dag.nodesById, key)) {
      errors.push(`updatedPayloads에 존재하지 않는 노드 키가 포함되었습니다: ${key}`);
    } else if (!declaredSet.has(key)) {
      errors.push(`modifiedNodeIds에 선언되지 않은 노드(${key})의 페이로드 변경이 차단되었습니다.`);
    }
  }

  if (errors.length > 0) return emptyRebuildError(uniqueModified, errors);

  const nextInputs: ProductionDagNodeInput[] = dag.orderedNodes.map((node) => {
    const patch = Object.hasOwn(updatedPayloads, node.nodeId) ? updatedPayloads[node.nodeId] : undefined;
    return {
      nodeId: node.nodeId, cutId: node.cutId, stage: node.stage, label: node.label,
      dependsOn: node.dependsOn, payload: patch ? { ...node.payload, ...patch } : node.payload,
      noTrainRequired: node.noTrainRequired,
    };
  });
  const rebuiltDag = buildProductionHashDag(nextInputs);
  if (!rebuiltDag.ok) return emptyRebuildError(uniqueModified, rebuiltDag.errors.map((e) => e.message));

  // P1-8: updatedPayloads가 존재하면 구/신 effectiveHash 실제 diff로 dirty set 확정;
  // dry-run 영향 시뮬레이션(payload 미변경) 시에는 선언 노드의 하위 의존성 전파 계산.
  const dirtySet = new Set<string>();
  if (payloadKeys.length > 0) {
    for (const id of rebuiltDag.topologicalOrder) {
      if (dag.nodesById[id]?.effectiveHash !== rebuiltDag.nodesById[id]?.effectiveHash) {
        dirtySet.add(id);
      }
    }
  } else {
    const bfs: string[] = [...uniqueModified];
    for (const id of uniqueModified) dirtySet.add(id);
    for (let cursor = 0; cursor < bfs.length; cursor += 1) {
      const current = bfs[cursor];
      for (const depId of dag.nodesById[current]?.dependents ?? []) {
        if (!dirtySet.has(depId)) {
          dirtySet.add(depId);
          bfs.push(depId);
        }
      }
    }
  }

  const dirtyNodeIds = rebuiltDag.topologicalOrder.filter((id) => dirtySet.has(id));
  const unaffectedNodeIds = rebuiltDag.topologicalOrder.filter((id) => !dirtySet.has(id));
  const dirtyCutSet = new Set(dirtyNodeIds.map((id) => rebuiltDag.nodesById[id].cutId));
  const allCutIds = [...new Set(rebuiltDag.orderedNodes.map((n) => n.cutId))];
  const dirtyCutIds = allCutIds.filter((cutId) => dirtyCutSet.has(cutId));
  const unaffectedCutIds = allCutIds.filter((cutId) => !dirtyCutSet.has(cutId));

  const totalMinutes = rebuiltDag.orderedNodes.reduce((sum, n) => sum + STAGE_MINUTES_MAP[n.stage], 0);
  const totalMinutesDirty = dirtyNodeIds.reduce((sum, id) => sum + STAGE_MINUTES_MAP[rebuiltDag.nodesById[id].stage], 0);
  return {
    ok: true,
    modifiedNodeIds: uniqueModified,
    dirtyNodeIds,
    dirtyCutIds,
    unaffectedNodeIds,
    unaffectedCutIds,
    rebuiltDag,
    savedWorkRatio: rebuiltDag.orderedNodes.length === 0 ? 0 : Number((unaffectedNodeIds.length / rebuiltDag.orderedNodes.length).toFixed(4)),
    estimatedMinutesSaved: Math.max(0, totalMinutes - totalMinutesDirty),
    totalMinutesDirty,
    errors: [],
  };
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
