import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MOTION_WORKFLOW_LIMITS,
  MotionWorkflowValidationError,
  importMotionWorkflow,
  invalidateMotionWorkflowFrom,
  motionWorkflowInputPorts,
  motionWorkflowOutputType,
  motionWorkflowTopologicalOrder,
  parseMotionWorkflow,
  planMotionWorkflowExecution,
  serializeMotionWorkflow,
  validateMotionWorkflow,
  type MotionWorkflowDocument,
  type MotionWorkflowIssue,
} from "./motion-workflow";

function graph(): MotionWorkflowDocument {
  return {
    version: 1, id: "story-film", title: "장면 영상 제작",
    nodes: [
      { id: "prompt", kind: "prompt", label: "장면 설명", text: "인물이 창밖을 바라본다." },
      { id: "image", kind: "image", label: "원본 컷", assetId: "sha256:original-cut" },
      { id: "generate", kind: "generate", label: "움직임 생성", media: "video", operation: "image-to-video" },
      { id: "edit", kind: "edit", label: "길이 편집", media: "video", operation: "trim" },
      { id: "export", kind: "export", label: "영상 저장", media: "video", format: "mp4" },
    ],
    edges: [
      { id: "prompt-generate", from: "prompt", to: "generate", input: "prompt" },
      { id: "image-generate", from: "image", to: "generate", input: "image" },
      { id: "generate-edit", from: "generate", to: "edit", input: "source" },
      { id: "edit-export", from: "edit", to: "export", input: "source" },
    ],
  };
}
function errorCodes(input: unknown): readonly MotionWorkflowIssue["code"][] {
  const result = validateMotionWorkflow(input);
  if (result.ok) throw new Error("검증 실패가 예상되는 입력이에요.");
  return result.issues.map((issue) => issue.code);
}
function expectErrorCode(run: () => unknown, code: MotionWorkflowIssue["code"]): void {
  let caught: unknown;
  try { run(); } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(MotionWorkflowValidationError);
  if (caught instanceof MotionWorkflowValidationError) expect(caught.issues.map((issue) => issue.code)).toContain(code);
}
afterEach(() => vi.unstubAllGlobals());

describe("미디어 워크플로 연결과 실행 순서", () => {
  it("프롬프트·이미지·생성·편집·내보내기를 실제 의존 순서로 계획한다", () => {
    const value = graph();
    value.nodes.reverse();
    expect(motionWorkflowTopologicalOrder(value)).toEqual(["image", "prompt", "generate", "edit", "export"]);
    const plan = planMotionWorkflowExecution({ graph: value, targetNodeIds: ["export"], userInitiated: true });
    expect(plan.workflowId).toBe("story-film");
    expect(plan.steps.map((step) => step.node.id)).toEqual(["image", "prompt", "generate", "edit", "export"]);
    expect(plan.steps.find((step) => step.node.id === "generate")?.inputs).toEqual({
      prompt: [{ nodeId: "prompt", type: "text" }],
      image: [{ nodeId: "image", type: "image" }],
    });
    expect(plan.steps.at(-1)?.output).toBeNull();
    expect(plan.submissionNodeIds).toEqual(["generate", "edit"]);
  });

  it("기존 노드나 연결을 수정하지 않고 계획·무효화 결과를 만든다", () => {
    const value = graph();
    const original = JSON.stringify(value);
    planMotionWorkflowExecution({ graph: value, targetNodeIds: ["edit"], userInitiated: true });
    invalidateMotionWorkflowFrom(value, ["image"]);
    expect(JSON.stringify(value)).toBe(original);
  });

  it("같은 식별자의 노드와 연결을 거절한다", () => {
    const nodeDuplicate = graph();
    nodeDuplicate.nodes.push({ id: "image", kind: "audio", label: "음성", assetId: "voice-source" });
    expect(errorCodes(nodeDuplicate)).toContain("duplicate-node");
    const edgeDuplicate = graph();
    edgeDuplicate.edges.push({ id: "prompt-generate", from: "image", to: "generate", input: "image" });
    expect(errorCodes(edgeDuplicate)).toContain("duplicate-edge");
  });

  it("없는 노드와 잘못된 입력 포트로 연결할 수 없다", () => {
    const dangling = graph();
    dangling.edges.push({ id: "missing", from: "removed-image", to: "generate", input: "image" });
    expect(errorCodes(dangling)).toContain("dangling-edge");
    const wrongPort = graph();
    wrongPort.edges.push({ id: "input-to-source", from: "prompt", to: "image", input: "prompt" });
    expect(errorCodes(wrongPort)).toContain("invalid-port");
  });

  it("영상·이미지·음성·텍스트 입력 형식과 내보내기 종단을 구분한다", () => {
    const wrongType = graph();
    wrongType.edges = wrongType.edges.filter((edge) => edge.id !== "prompt-generate");
    wrongType.edges.push({ id: "wrong-type", from: "image", to: "generate", input: "prompt" });
    expect(errorCodes(wrongType)).toContain("type-mismatch");
    const terminal = graph();
    terminal.edges.push({ id: "terminal-as-source", from: "export", to: "generate", input: "video" });
    expect(errorCodes(terminal)).toContain("type-mismatch");
  });

  it("순환 경로와 자기 참조는 실행 순서를 만들지 못한다", () => {
    const cycle = graph();
    cycle.edges.push({ id: "back-to-generation", from: "edit", to: "generate", input: "video" });
    expect(errorCodes(cycle)).toContain("cycle");
    expectErrorCode(() => planMotionWorkflowExecution({ graph: cycle, targetNodeIds: ["export"], userInitiated: true }), "cycle");
    const self = graph();
    self.edges.push({ id: "self", from: "generate", to: "generate", input: "video" });
    expect(errorCodes(self)).toContain("cycle");
  });

  it("하나만 받는 입력의 다중 연결과 동일 출력의 중복 연결을 막는다", () => {
    const value = graph();
    value.nodes.push({ id: "second-prompt", kind: "prompt", label: "추가 지시", text: "카메라가 멀어진다." });
    value.edges.push({ id: "second-prompt-link", from: "second-prompt", to: "generate", input: "prompt" });
    expect(errorCodes(value)).toContain("input-capacity");
    const duplicated = graph();
    duplicated.edges.push({ id: "duplicate-image-link", from: "image", to: "generate", input: "image" });
    expect(errorCodes(duplicated)).toContain("duplicate-edge");
  });

  it("이미지 참조 입력에는 여러 원본을 연결하되 한도를 넘지 않는다", () => {
    const value = graph();
    for (let index = 1; index < MOTION_WORKFLOW_LIMITS.imageInputs; index += 1) {
      value.nodes.push({ id: "image-" + index, kind: "image", label: "추가 원본", assetId: "original-" + index });
      value.edges.push({ id: "image-link-" + index, from: "image-" + index, to: "generate", input: "image" });
    }
    const plan = planMotionWorkflowExecution({ graph: value, targetNodeIds: ["generate"], userInitiated: true });
    expect(plan.steps.at(-1)?.inputs.image).toHaveLength(8);
    value.nodes.push({ id: "extra-image", kind: "image", label: "한도 밖 원본", assetId: "extra-original" });
    value.edges.push({ id: "extra-image-link", from: "extra-image", to: "generate", input: "image" });
    expect(errorCodes(value)).toContain("input-capacity");
  });

  it("미디어 종류에 맞지 않는 내보내기 형식을 거절한다", () => {
    const value = graph();
    value.nodes = value.nodes.map((node) => node.kind === "export" ? { ...node, format: "png" as const } : node);
    expect(errorCodes(value)).toContain("invalid-format");
  });

  it("노드의 입력과 출력 유형을 UI에 제공한다", () => {
    expect(motionWorkflowOutputType({ id: "voice", kind: "audio", label: "대사", assetId: "voice-original" })).toBe("audio");
    expect(motionWorkflowInputPorts({ id: "audio-edit", kind: "edit", label: "음성 편집", media: "audio", operation: "trim" })).toEqual([
      { name: "source", type: "audio", minimum: 1, maximum: 1 },
      { name: "prompt", type: "text", minimum: 0, maximum: 1 },
    ]);
    expect(motionWorkflowInputPorts({ id: "image", kind: "image", label: "원본", assetId: "original" })).toEqual([]);
  });
});

describe("선택 경로와 변경 영향 범위", () => {
  function branched(): MotionWorkflowDocument {
    const value = graph();
    value.nodes.push(
      { id: "voice", kind: "audio", label: "대사 원본", assetId: "voice-original" },
      { id: "voice-export", kind: "export", label: "대사 저장", media: "audio", format: "wav" },
    );
    value.edges.push({ id: "voice-output", from: "voice", to: "voice-export", input: "source" });
    return value;
  }

  it("선택한 출력의 선행 노드만 계획하고 다른 분기는 실행하지 않는다", () => {
    const value = branched();
    const plan = planMotionWorkflowExecution({ graph: value, targetNodeIds: ["voice-export"], userInitiated: true });
    expect(plan.steps.map((step) => step.node.id)).toEqual(["voice", "voice-export"]);
    expect(plan.submissionNodeIds).toEqual([]);
  });

  it("변경 원본과 하위 노드만 무효화하고 공통되지 않은 선행 노드·분기를 보존한다", () => {
    expect(invalidateMotionWorkflowFrom(branched(), ["image"])).toEqual(["image", "generate", "edit", "export"]);
    expect(invalidateMotionWorkflowFrom(branched(), ["edit"])).toEqual(["edit", "export"]);
    expect(invalidateMotionWorkflowFrom(branched(), ["voice"])).toEqual(["voice", "voice-export"]);
    expect(invalidateMotionWorkflowFrom(branched(), ["image", "image", "voice"])).toEqual(["image", "generate", "edit", "export", "voice", "voice-export"]);
  });

  it("미완성 초안을 가져오거나 저장할 수 있지만 선택한 실행 경로의 필수 입력은 검사한다", () => {
    const value = branched();
    value.edges = value.edges.filter((edge) => edge.id !== "prompt-generate");
    expect(validateMotionWorkflow(value).ok).toBe(true);
    expect(importMotionWorkflow(serializeMotionWorkflow(value))).toEqual(value);
    expectErrorCode(() => planMotionWorkflowExecution({ graph: value, targetNodeIds: ["export"], userInitiated: true }), "missing-input");
    expect(planMotionWorkflowExecution({ graph: value, targetNodeIds: ["voice-export"], userInitiated: true }).steps).toHaveLength(2);
  });

  it("존재하지 않는 실행·변경 대상과 비어 있는 선택을 거절한다", () => {
    expectErrorCode(() => invalidateMotionWorkflowFrom(graph(), ["deleted-node"]), "unknown-node");
    expectErrorCode(() => planMotionWorkflowExecution({ graph: graph(), targetNodeIds: [], userInitiated: true }), "unknown-node");
    expectErrorCode(() => planMotionWorkflowExecution({ graph: graph(), targetNodeIds: ["deleted-node"], userInitiated: true }), "unknown-node");
  });

  it("명시적 실행 요청 없이 계획하지 않고 외부 요청은 계획 뒤에도 전송하지 않는다", () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    expectErrorCode(() => planMotionWorkflowExecution({ graph: graph(), targetNodeIds: ["export"], userInitiated: false }), "explicit-execution-required");
    const plan = planMotionWorkflowExecution({ graph: graph(), targetNodeIds: ["generate", "export", "generate"], userInitiated: true });
    expect(plan.targetNodeIds).toEqual(["generate", "export"]);
    expect(plan.steps.filter((step) => step.node.id === "generate")).toHaveLength(1);
    expect(request).not.toHaveBeenCalled();
  });
});

describe("워크플로 파일 입출력", () => {
  it("문서와 노드 위치를 검증한 뒤 손실 없이 내보내고 가져온다", () => {
    const value = graph();
    value.nodes = value.nodes.map((node, index) => ({ ...node, position: { x: index * 240, y: -40 } }));
    expect(importMotionWorkflow(serializeMotionWorkflow(value))).toEqual(value);
  });

  it("다른 문서 버전·알 수 없는 필드·외부 URL 자산 식별자를 거절한다", () => {
    expect(errorCodes({ ...graph(), version: 2 })).toContain("schema");
    expect(errorCodes({ ...graph(), apiKey: "unexpected-field" })).toContain("schema");
    const value = graph();
    value.nodes = value.nodes.map((node) => node.kind === "image" ? { ...node, assetId: "https://untrusted.invalid/image.png" } : node);
    expect(errorCodes(value)).toContain("schema");
    expectErrorCode(() => importMotionWorkflow(JSON.stringify({ ...graph(), auth: {} })), "schema");
  });

  it("노드·연결 수와 UTF-8 파일 용량 한도를 적용한다", () => {
    const value = graph();
    value.nodes = Array.from({ length: MOTION_WORKFLOW_LIMITS.nodes + 1 }, (_, index) => ({ id: "node-" + index, kind: "image" as const, label: "원본", assetId: "asset-" + index }));
    value.edges = [];
    expect(errorCodes(value)).toContain("schema");
    const tooManyEdges = { ...graph(), edges: Array.from({ length: MOTION_WORKFLOW_LIMITS.edges + 1 }, (_, index) => ({ id: "edge-" + index, from: "image", to: "generate", input: "image" })) };
    expect(errorCodes(tooManyEdges)).toContain("schema");
    expectErrorCode(() => importMotionWorkflow(JSON.stringify({ title: "가".repeat(MOTION_WORKFLOW_LIMITS.documentBytes / 2) })), "document-too-large");
  });

  it("깨진 JSON과 가져온 파일의 순환 연결도 거절한다", () => {
    expectErrorCode(() => importMotionWorkflow("{invalid"), "invalid-json");
    const value = graph();
    value.edges.push({ id: "cycle", from: "edit", to: "generate", input: "video" });
    expectErrorCode(() => importMotionWorkflow(JSON.stringify(value)), "cycle");
    expectErrorCode(() => serializeMotionWorkflow(value), "cycle");
  });

  it("검증 결과는 원본 객체를 참조하지 않는 문서 사본이다", () => {
    const value = graph();
    const parsed = parseMotionWorkflow(value);
    expect(parsed).toEqual(value);
    expect(parsed).not.toBe(value);
    expect(parsed.nodes).not.toBe(value.nodes);
  });
});
