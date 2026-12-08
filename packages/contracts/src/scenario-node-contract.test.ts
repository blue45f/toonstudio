import { describe, expect, it } from "vitest";

import {
  appendDirectorShotRetake, applyScopedSceneChatEdit, batchGenerateAllContiCuts, batchGenerateAllWriterBeats,
  computeDirectorShotYieldMetrics, exportComfyUiContiWorkflowJson, parseScenarioToNodeGraph,
  scenarioNodeGraphDocumentSchema, scenarioNodeRetakeRequestSchema, scenarioNodeSaveProjectRequestSchema,
  selectDirectorShotRetakeIndex, DEFAULT_TONE_STYLE_PROFILES,
} from "./scenario-node-pipeline";

const source = "S#1. 교실 (낮)\r\n주은: 원문을 보존해.\r\n\r\nS#2. 카페 (낮)\r\n도윤: 함께 만들자.";
const make = () => parseScenarioToNodeGraph({ title: "같은 제목", rawScenarioText: source });

describe("시나리오 외부 저장 계약과 원고 보존", () => {
  it("같은 제목도 새 프로젝트 ID를 만들고 정규화한 원문을 저장한다", () => {
    const a = make(); const b = make();
    expect(a.projectId).not.toBe(b.projectId);
    expect(a.sourceText).toBe(source.replaceAll("\r\n", "\n"));
    expect(scenarioNodeGraphDocumentSchema.parse(a)).toEqual(a);
    expect(a.ipCertificate).toMatchObject({ ipOwnerRole: "unknown", imageOwnership: "unknown", videoOwnership: "unknown" });
    expect(computeDirectorShotYieldMetrics(a)).toMatchObject({ totalPlannedTakes: 2, adoptedPlans: 2 });
    expect(computeDirectorShotYieldMetrics(a)).not.toHaveProperty("totalGeneratedClips");
  });
  it("씬 연출 변경은 원문·사용자 문체·다른 씬·기존 리테이크를 보존한다", () => {
    const initial = batchGenerateAllWriterBeats(appendDirectorShotRetake(make(), "scene-1-shot-1", "고유 지시"), { ...DEFAULT_TONE_STYLE_PROFILES[1]!, id: "custom-profile" });
    const original = initial.scenes[0]!; const before = original.shots[0]!.retakes;
    const updated = applyScopedSceneChatEdit({ graph: initial, chatInstruction: "1씬 배경을 밤으로 바꿔줘" }).graph;
    expect(updated.sourceText).toBe(initial.sourceText);
    expect(updated.scenes[1]).toBe(initial.scenes[1]);
    expect(updated.scenes[0]?.beats).toBe(original.beats);
    expect(updated.scenes[0]?.shots[0]?.retakes.slice(0, 2)).toEqual(before.map((take) => ({ ...take, adopted: false })));
    expect(updated.scenes[0]?.shots[0]?.retakes).toHaveLength(3);
    expect(updated.scenes[0]?.shots[0]?.activeRetakeIndex).toBe(2);
    expect(scenarioNodeGraphDocumentSchema.safeParse(updated).success).toBe(true);
  });
  it.each([NaN, Infinity, -1, 0.5, 12])("범위를 벗어난 리테이크 %s는 원고 변경 없이 거절한다", (index) => {
    const graph = make(); const original = structuredClone(graph);
    expect(() => selectDirectorShotRetakeIndex(graph, "scene-1-shot-1", index)).toThrow();
    expect(graph).toEqual(original);
  });
  it("존재하지 않는 씬·샷·컷과 지원하지 않는 workflow를 묵시 대체하지 않는다", () => {
    const graph = make();
    expect(() => applyScopedSceneChatEdit({ graph, chatInstruction: "밤으로", explicitSceneNumber: 3 })).toThrow();
    expect(() => applyScopedSceneChatEdit({ graph, chatInstruction: "999씬을 밤으로" })).toThrow();
    expect(() => appendDirectorShotRetake(graph, "missing")).toThrow();
    expect(() => exportComfyUiContiWorkflowJson(graph, "missing")).toThrow();
    expect(() => exportComfyUiContiWorkflowJson(graph, "")).toThrow();
    expect(() => exportComfyUiContiWorkflowJson(batchGenerateAllContiCuts(graph, { comfyWorkflowTarget: "managed-t2i-backbone" }))).toThrow();
  });
  it("문체의 어미·감각 밀도·집필 지침을 규칙 초안에 반영하되 원 대사는 바꾸지 않는다", () => {
    const graph = make(); const base = DEFAULT_TONE_STYLE_PROFILES[0]!;
    const warm = batchGenerateAllWriterBeats(graph, { ...base, endingRegister: "polite-warm", sensoryDensity: 0.9, signatureDirectivesKo: "바람의 소리를 강조" });
    const epic = batchGenerateAllWriterBeats(graph, { ...base, endingRegister: "classical-epic", sensoryDensity: 0, signatureDirectivesKo: "고전 어조 유지" });
    expect(warm.scenes[0]?.beats[0]?.generatedProse).toContain("감돌고 있어요");
    expect(warm.scenes[0]?.beats[0]?.generatedProse).toContain("빛과 그림자의 경계");
    expect(warm.scenes[0]?.beats[0]?.generatedProse).toContain("[집필 지침: 바람의 소리를 강조]");
    expect(epic.scenes[0]?.beats[0]?.generatedProse).toContain("감도는도다");
    expect(epic.scenes[0]?.beats[0]?.generatedProse).not.toContain("빛과 그림자의 경계");
    expect(warm.scenes[0]?.dialogues).toEqual(graph.scenes[0]?.dialogues);
  });
  it("32개 계획 보관 상한을 지키며 기존 기록은 삭제하지 않는다", () => {
    let graph = make(); for (let index = 1; index < 32; index += 1) graph = appendDirectorShotRetake(graph, "scene-1-shot-1");
    expect(() => appendDirectorShotRetake(graph, "scene-1-shot-1")).toThrow();
    expect(() => applyScopedSceneChatEdit({ graph, chatInstruction: "1씬 밤으로" })).toThrow();
    expect(graph.scenes[0]?.shots[0]?.retakes).toHaveLength(32);
  });
  it.each([
    (graph: ReturnType<typeof make>) => ({ ...graph, projectId: "../cross-tenant" }),
    (graph: ReturnType<typeof make>) => ({ ...graph, ipCertificate: { ...graph.ipCertificate, imageOwnership: "creator" } }),
    (graph: ReturnType<typeof make>) => ({ ...graph, characters: [...graph.characters, graph.characters[0]] }),
    (graph: ReturnType<typeof make>) => ({ ...graph, edges: graph.edges.slice(1) }),
    (graph: ReturnType<typeof make>) => ({ ...graph, scenes: [{ ...graph.scenes[0], locationId: "missing" }] }),
    (graph: ReturnType<typeof make>) => ({ ...graph, ownerUserId: "another-account" }),
  ])("중복 노드·잘못된 참조·확정 권리·임의 계정 필드를 거절한다", (change) => {
    expect(scenarioNodeGraphDocumentSchema.safeParse(change(make())).success).toBe(false);
  });
  it("리비전·리테이크 숫자의 문자열 변환과 비유한 값을 허용하지 않는다", () => {
    expect(scenarioNodeSaveProjectRequestSchema.safeParse({ graph: make(), expectedRevision: "0" }).success).toBe(false);
    expect(scenarioNodeRetakeRequestSchema.safeParse({ projectId: "project", expectedRevision: 1, shotId: "shot", action: "select", versionIndex: "not-a-number" }).success).toBe(false);
  });
  it("문자 수가 아닌 전체 UTF-8 바이트로 2MiB를 제한한다", () => {
    const graph = make();
    const scenes = graph.scenes.map((scene) => ({ ...scene, actionLines: Array.from({ length: 250 }, () => "가".repeat(4_000)) }));
    expect(scenarioNodeGraphDocumentSchema.safeParse({ ...graph, scenes }).success).toBe(false);
  });
  it("입력 원고와 씬 수 상한을 파싱 전에 적용한다", () => {
    expect(() => parseScenarioToNodeGraph({ title: "큰 원고", rawScenarioText: "가".repeat(250_001) })).toThrow();
    expect(() => parseScenarioToNodeGraph({ title: "너무 많은 씬", rawScenarioText: Array.from({ length: 201 }, (_, index) => `S#${index + 1}. 역\n대사 없이 기다린다.`).join("\n\n") })).toThrow();
  });
});
