import { MOTION_OPERATIONS, type MotionJob, type MotionOperation } from "./motion-production-contract";
import {
  importMotionWorkflow, invalidateMotionWorkflowFrom, planMotionWorkflowExecution,
  serializeMotionWorkflow, validateMotionWorkflow,
  type MotionWorkflowDocument, type MotionWorkflowNode,
} from "./motion-workflow";

export interface MotionWorkflowPreparation {
  readonly operation: MotionOperation;
  readonly prompt: string;
}
export interface MotionWorkflowRequest extends MotionWorkflowPreparation {
  readonly id: string;
  readonly execution?: {
    readonly label: string;
    readonly fields: Readonly<Record<string, string>>;
    readonly lockedFields: readonly string[];
    readonly beforeSubmit: (job: MotionJob) => Promise<void>;
  };
}
export type MotionWorkflowDefinitionStorage = Pick<Storage, "getItem" | "setItem">;
export const MOTION_WORKFLOW_NODE_KINDS = ["prompt", "image", "video", "audio", "generate", "edit", "export"] as const;

export function createMotionWorkflow(): MotionWorkflowDocument {
  return {
    version: 1, id: "workflow-" + crypto.randomUUID(), title: "새 영상 제작 흐름",
    nodes: [
      { id: "scene", kind: "prompt", label: "장면 설명", text: "인물이 창밖의 비를 바라보고 카메라가 천천히 다가간다." },
      { id: "motion", kind: "generate", label: "영상 생성", media: "video", operation: "text-to-video" },
      { id: "output", kind: "export", label: "완성 영상", media: "video", format: "mp4" },
    ],
    edges: [
      { id: "scene-to-motion", from: "scene", to: "motion", input: "prompt" },
      { id: "motion-to-output", from: "motion", to: "output", input: "source" },
    ],
  };
}

/** 새 원본에는 가짜 자산 식별자를 채우지 않는다. 실제 식별자를 입력한 뒤 저장한다. */
export function createMotionWorkflowNode(kind: MotionWorkflowNode["kind"]): MotionWorkflowNode {
  const id = "node-" + crypto.randomUUID();
  switch (kind) {
    case "prompt": return { id, kind, label: "새 장면 설명", text: "" };
    case "image": return { id, kind, label: "이미지 원본", assetId: "" };
    case "video": return { id, kind, label: "영상 원본", assetId: "" };
    case "audio": return { id, kind, label: "음성 원본", assetId: "" };
    case "generate": return { id, kind, label: "새 영상 생성", media: "video", operation: "text-to-video" };
    case "edit": return { id, kind, label: "영상 이어 만들기", media: "video", operation: "extend" };
    case "export": return { id, kind, label: "내보내기", media: "video", format: "mp4" };
  }
}

/** 입력이 잘못된 편집 중 초안은 전체 검토 대상으로 남긴다. 유효한 문서는 영향 경로만 반환한다. */
export function changedMotionWorkflowNodes(graph: MotionWorkflowDocument, ids: readonly string[]): readonly string[] {
  const validation = validateMotionWorkflow(graph);
  if (!validation.ok) return graph.nodes.map((node) => node.id);
  const known = ids.filter((id) => graph.nodes.some((node) => node.id === id));
  return known.length ? invalidateMotionWorkflowFrom(validation.graph, known) : [];
}

export function canPrepareMotionWorkflowNode(node: MotionWorkflowNode): boolean {
  return (node.kind === "generate" || node.kind === "edit")
    && MOTION_OPERATIONS.some((entry) => entry.id === node.operation && entry.result === node.media);
}

/** 계획과 폼 준비만 수행한다. 자산 ID·API 키·비용 승인은 전달하거나 추정하지 않는다. */
export function prepareMotionWorkflowNode(graph: unknown, nodeId: string): MotionWorkflowPreparation {
  const plan = planMotionWorkflowExecution({ graph, targetNodeIds: [nodeId], userInitiated: true });
  const selected = plan.steps.find((step) => step.node.id === nodeId);
  if (!selected || (selected.node.kind !== "generate" && selected.node.kind !== "edit")) {
    throw new Error("생성 또는 편집 단계를 골라 주세요.");
  }
  const node = selected.node;
  const operation = MOTION_OPERATIONS.find((entry) => entry.id === node.operation && entry.result === node.media);
  if (!operation) throw new Error("이 제작 방식은 아직 워크벤치에서 준비할 수 없어요. 흐름 설계만 보관할 수 있어요.");
  const promptId = selected.inputs.prompt?.[0]?.nodeId;
  const promptNode = plan.steps.find((step) => step.node.id === promptId)?.node;
  return { operation: operation.id, prompt: promptNode?.kind === "prompt" ? promptNode.text : "" };
}

export function motionWorkflowStorageKey(ownerId: string, projectId: string): string {
  if ([ownerId, projectId].some((value) => !value.trim() || value.length > 200 || /[\r\n]/u.test(value))) {
    throw new Error("제작 흐름을 보관할 계정과 작품을 확인해 주세요.");
  }
  return "toonstudio.motion-workflow:" + JSON.stringify([ownerId, projectId]);
}

/** 읽기 실패 시 호출자가 새 초안을 보여 주더라도 기존 저장값을 덮어쓰지 않는다. */
export function loadMotionWorkflowDefinition(storage: MotionWorkflowDefinitionStorage, ownerId: string, projectId: string): MotionWorkflowDocument | null {
  const key = motionWorkflowStorageKey(ownerId, projectId);
  let raw: string | null;
  try { raw = storage.getItem(key); }
  catch { throw new Error("이 브라우저의 제작 흐름 저장 공간을 읽지 못했어요."); }
  return raw === null ? null : importMotionWorkflow(raw);
}

export function saveMotionWorkflowDefinition(storage: MotionWorkflowDefinitionStorage, ownerId: string, projectId: string, graph: unknown): void {
  const key = motionWorkflowStorageKey(ownerId, projectId);
  const raw = serializeMotionWorkflow(graph);
  try { storage.setItem(key, raw); if (storage.getItem(key) !== raw) throw new Error("저장한 흐름이 달라요."); }
  catch { throw new Error("제작 흐름을 저장하지 못했어요. 저장 공간을 확인하거나 JSON 파일로 내보내 주세요."); }
}
