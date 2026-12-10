import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canPrepareMotionWorkflowNode, changedMotionWorkflowNodes, createMotionWorkflow, createMotionWorkflowNode,
  loadMotionWorkflowDefinition, motionWorkflowStorageKey, prepareMotionWorkflowNode,
  type MotionWorkflowDefinitionStorage,
} from "./motion-workflow-editor";
import { serializeMotionWorkflow, validateMotionWorkflow } from "./motion-workflow";

function memoryStorage() {
  const values = new Map<string, string>();
  const storage: MotionWorkflowDefinitionStorage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
  };
  return { values, storage };
}
afterEach(() => vi.unstubAllGlobals());

describe("제작 흐름의 워크벤치 준비", () => {
  it("선택 단계의 방식과 연결된 지시만 반환하고 원본이나 외부 요청을 전달하지 않는다", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const graph = createMotionWorkflow();
    graph.nodes.push({ id: "unused-prompt", kind: "prompt", label: "다른 지시", text: "다른 경로의 내용" });
    const before = JSON.stringify(graph);
    const result = prepareMotionWorkflowNode(graph, "motion");
    expect(result).toEqual({ operation: "text-to-video", prompt: "인물이 창밖의 비를 바라보고 카메라가 천천히 다가간다." });
    expect(Object.keys(result).sort()).toEqual(["operation", "prompt"]);
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify(graph)).toBe(before);
  });

  it("편집 단계에 지시가 연결되지 않았으면 앞선 생성 단계의 지시를 복제하지 않는다", () => {
    const graph = createMotionWorkflow();
    graph.nodes.push({ id: "edit", kind: "edit", label: "확대", media: "video", operation: "upscale" });
    graph.edges.push({ id: "motion-to-edit", from: "motion", to: "edit", input: "source" });
    expect(prepareMotionWorkflowNode(graph, "edit")).toEqual({ operation: "upscale", prompt: "" });
  });

  it("실제로 지원되는 미디어와 방식이 맞을 때만 준비할 수 있다", () => {
    expect(canPrepareMotionWorkflowNode({ id: "edit", kind: "edit", label: "늘리기", media: "video", operation: "extend" })).toBe(true);
    const unsupported = { id: "audio", kind: "generate" as const, label: "음성 생성", media: "audio" as const, operation: "text-to-video" };
    expect(canPrepareMotionWorkflowNode(unsupported)).toBe(false);
    const graph = createMotionWorkflow();
    graph.nodes.push(unsupported);
    graph.edges.push({ id: "scene-to-audio", from: "scene", to: "audio", input: "prompt" });
    expect(() => prepareMotionWorkflowNode(graph, "audio")).toThrow("아직 워크벤치에서 준비할 수 없어요");
    graph.nodes = graph.nodes.map((node) => node.id === "audio" ? { ...unsupported, operation: "verify-audio" } : node);
    expect(() => prepareMotionWorkflowNode(graph, "audio")).toThrow("아직 워크벤치에서 준비할 수 없어요");
  });

  it("원본·내보내기·미완성 생성 경로를 제작 요청으로 바꾸지 않는다", () => {
    const graph = createMotionWorkflow();
    expect(() => prepareMotionWorkflowNode(graph, "scene")).toThrow("생성 또는 편집");
    expect(() => prepareMotionWorkflowNode(graph, "output")).toThrow("생성 또는 편집");
    graph.edges = graph.edges.filter((edge) => edge.input !== "prompt");
    expect(() => prepareMotionWorkflowNode(graph, "motion")).toThrow("필요한 입력");
  });

  it("수정된 노드의 하위 경로만 검토 대상으로 표시하고 무관한 분기를 보존한다", () => {
    const graph = createMotionWorkflow();
    graph.nodes.push({ id: "voice", kind: "audio", label: "대사", assetId: "asset:voice" });
    expect(changedMotionWorkflowNodes(graph, ["scene"])).toEqual(["scene", "motion", "output"]);
    expect(changedMotionWorkflowNodes(graph, ["voice"])).toEqual(["voice"]);
    expect(changedMotionWorkflowNodes(graph, ["removed"])).toEqual([]);
    expect(changedMotionWorkflowNodes({ ...graph, title: "" }, ["scene"])).toEqual(graph.nodes.map((node) => node.id));
  });

  it("새 원본에는 가짜 ID를 부여하지 않고 빈 필드는 저장 전에 검증한다", () => {
    const graph = createMotionWorkflow();
    const node = createMotionWorkflowNode("image");
    expect(node.kind === "image" && node.assetId).toBe("");
    expect(validateMotionWorkflow({ ...graph, nodes: [...graph.nodes, node] }).ok).toBe(false);
    expect(validateMotionWorkflow(graph).ok).toBe(true);
  });
});

describe("이전 기기 흐름 정의의 명시적 읽기", () => {
  it("계정과 작품이 일치하는 이전 정의만 읽고 원문을 보존한다", () => {
    const { values, storage } = memoryStorage();
    const first = createMotionWorkflow(); const second = { ...createMotionWorkflow(), title: "두 번째 작품" };
    values.set(motionWorkflowStorageKey("owner-a", "project-a"), serializeMotionWorkflow(first));
    values.set(motionWorkflowStorageKey("owner-a", "project-b"), serializeMotionWorkflow(second));
    const before = [...values];
    expect(loadMotionWorkflowDefinition(storage, "owner-a", "project-a")).toEqual(first);
    expect(loadMotionWorkflowDefinition(storage, "owner-a", "project-b")).toEqual(second);
    expect(loadMotionWorkflowDefinition(storage, "owner-b", "project-a")).toBeNull();
    expect(motionWorkflowStorageKey("a:b", "c")).not.toBe(motionWorkflowStorageKey("a", "b:c"));
    expect([...values]).toEqual(before);
  });

  it("깨진 저장 문서를 읽다가 실패해도 자동으로 지우거나 덮어쓰지 않는다", () => {
    const { values, storage } = memoryStorage(); const key = motionWorkflowStorageKey("owner", "project");
    values.set(key, "{damaged");
    expect(() => loadMotionWorkflowDefinition(storage, "owner", "project")).toThrow("JSON");
    expect(values.get(key)).toBe("{damaged");
  });

  it("이전 저장본에 섞인 자격증명 필드와 잘못된 그래프를 거절하고 원문을 남긴다", () => {
    const { values, storage } = memoryStorage(); const key = motionWorkflowStorageKey("owner", "project");
    const unsupported = JSON.stringify({ ...createMotionWorkflow(), credentials: {} }); values.set(key, unsupported);
    expect(() => loadMotionWorkflowDefinition(storage, "owner", "project")).toThrow();
    expect(values.get(key)).toBe(unsupported);
    const graph = createMotionWorkflow();
    graph.edges.push({ id: "cycle", from: "motion", to: "motion", input: "video" });
    const invalid = JSON.stringify(graph); values.set(key, invalid);
    expect(() => loadMotionWorkflowDefinition(storage, "owner", "project")).toThrow("순환");
    expect(values.get(key)).toBe(invalid);
  });

  it("이전 저장 공간의 읽기 실패를 빈 문서로 숨기지 않는다", () => {
    const unreadable: MotionWorkflowDefinitionStorage = { getItem: () => { throw new Error("blocked"); } };
    expect(() => loadMotionWorkflowDefinition(unreadable, "owner", "project")).toThrow("읽지 못했어요");
  });

  it("비어 있거나 과도하게 긴 계정·작품 범위로 이전 저장본을 읽지 않는다", () => {
    const { storage } = memoryStorage();
    expect(() => loadMotionWorkflowDefinition(storage, "", "project")).toThrow("계정과 작품");
    expect(() => loadMotionWorkflowDefinition(storage, "owner", "x".repeat(201))).toThrow("계정과 작품");
    expect(storage.getItem).not.toHaveBeenCalled();
  });
});
