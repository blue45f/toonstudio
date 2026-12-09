import { describe, expect, it } from "vitest";

import {
  DEFAULT_TONE_STYLE_PROFILES,
  analyzeSynopsisIntoProjectBlueprint,
  appendDirectorShotRetake,
  applyScopedSceneChatEdit,
  batchGenerateAllContiCuts,
  batchGenerateAllWriterBeats,
  computeDirectorShotYieldMetrics,
  evaluatePromptConsistencyWithFeedback,
  exportComfyUiContiWorkflowJson,
  parseScenarioToNodeGraph,
  selectDirectorShotRetakeIndex,
  toneStyleProfileSchema,
} from "./scenario-node-pipeline";

const SAMPLE_SCENARIO = `S#1. 중앙역 승강장 (낮)
주은이 스케치북을 품에 안고 열차 진입음을 듣는다.
주은: "오늘 안에 마지막 콘티를 넘겨야 해."
도윤: "서두르지 마. 핵심 장면은 아직 뒤에 있어."

S#2. 열차 객실 내부 (노을)
창밖으로 붉은 석양이 스쳐 지나가고 두 사람이 마주 앉는다.
도윤: "이 원고의 3번 씬이 전체 분위기를 결정해."

S#3. 종착역 광장 (낮)
주은과 도윤이 광장 시계탑 아래 멈춰 선다.
주은: "여기서부터 진짜 이야기가 시작되네."`;

describe("scenario-node-pipeline (5-module narrative graph & scoped scene director)", () => {
  it("parses multi-scene screenplay into Location, Character, Scene, Beat, Conti Cut, and Director Shot nodes without inferring image/video ownership", () => {
    const graph = parseScenarioToNodeGraph({
      title: "마지막 열차의 기록",
      rawScenarioText: SAMPLE_SCENARIO,
      genre: "modern-thriller",
    });

    expect(graph.scenes).toHaveLength(3);
    expect(graph.characters.map((c) => c.name)).toEqual(["주은", "도윤"]);
    expect(graph.locations.length).toBeGreaterThanOrEqual(3);
    expect(graph.scenes[0]?.timeOfDay).toBe("day");
    expect(graph.scenes[1]?.timeOfDay).toBe("sunset");
    expect(graph.scenes[0]?.beats).toHaveLength(1);
    expect(graph.scenes[0]?.cuts).toHaveLength(1);
    expect(graph.scenes[0]?.shots).toHaveLength(1);
    expect(graph.edges.some((e) => e.relation === "located-in")).toBe(true);
    expect(graph.edges.some((e) => e.relation === "directs-shot")).toBe(true);
    expect(graph.ipCertificate.ipOwnerRole).toBe("unknown");
    expect(graph.ipCertificate.imageOwnership).toBe("unknown");
    expect(graph.ipCertificate.videoOwnership).toBe("unknown");
  });

  it("mutates ONLY the targeted scene node via natural-language chat while preserving other scenes and dialogue verbatim", () => {
    const initial = parseScenarioToNodeGraph({
      title: "격리 편집 검증",
      rawScenarioText: SAMPLE_SCENARIO,
    });
    const scene1Before = initial.scenes[0]!;
    const scene2Before = initial.scenes[1]!;
    const scene3DialoguesBefore = initial.scenes[2]!.dialogues;

    const edited = applyScopedSceneChatEdit({
      graph: initial,
      chatInstruction: "3씬 배경 밤으로 바꿔줘, 좀 더 어둡고 불안한 느낌으로, 클로즈업, 대사는 그대로",
    });

    expect(edited.mutatedSceneNumber).toBe(3);
    expect(edited.untouchedSceneNumbers).toEqual([1, 2]);
    expect(edited.preservedDialogue).toBe(true);
    // Scenes 1 and 2 retain strict object reference identity (zero collateral mutation)
    expect(edited.graph.scenes[0]).toBe(scene1Before);
    expect(edited.graph.scenes[1]).toBe(scene2Before);

    const scene3After = edited.graph.scenes[2]!;
    expect(scene3After.timeOfDay).toBe("night");
    expect(scene3After.mood).toBe("uneasy-dark");
    expect(scene3After.cuts[0]?.cameraRule).toBe("extreme-closeup");
    expect(scene3After.dialogues).toEqual(scene3DialoguesBefore);

    const englishSceneEdit = applyScopedSceneChatEdit({
      graph: initial,
      chatInstruction: "2번 대신 Scene 2 배경을 새벽으로 변경",
    });
    expect(englishSceneEdit.mutatedSceneNumber).toBe(2);
    expect(englishSceneEdit.graph.scenes[1]?.timeOfDay).toBe("dawn");

    const zeroFloodStart = performance.now();
    expect(() =>
      applyScopedSceneChatEdit({
        graph: initial,
        chatInstruction: "0".repeat(80_000),
      }),
    ).toThrow("씬 지시는 1~600자로 입력해 주세요.");
    expect(performance.now() - zeroFloodStart).toBeLessThan(250);
  });

  it("validates .ton style profiles and batch-generates prose across all beats", () => {
    const customTon = toneStyleProfileSchema.parse({
      id: "custom-noir-ton",
      fileName: "noir-director.ton",
      labelKo: "건조한 누아르 문체",
      sentenceCadence: "concise-hardboiled",
      endingRegister: "plain-narrative",
      sensoryDensity: 0.9,
      signatureDirectivesKo: "단문 위주의 빛과 그림자 대비 묘사",
    });

    const rejected = toneStyleProfileSchema.safeParse({
      ...customTon,
      fileName: "invalid-extension.txt",
    });
    expect(rejected.success).toBe(false);

    const initial = parseScenarioToNodeGraph({
      title: "문체 변환 테스트",
      rawScenarioText: SAMPLE_SCENARIO,
    });
    const updated = batchGenerateAllWriterBeats(initial, DEFAULT_TONE_STYLE_PROFILES[2]!);
    expect(updated.scenes.every((s) => s.beats[0]?.toneProfileId === "ton-romance-lyrical")).toBe(true);
    expect(updated.scenes[0]?.beats[0]?.generatedProse).toContain("감돌고 있어요");
  });

  it("runs 70/30 semantic-and-temporal consistency feedback up to 3 loops when prior scene drifted and exports ComfyUI workflow JSON", () => {
    const lockedRes = evaluatePromptConsistencyWithFeedback({
      rawActionText: "주은이 시계탑을 올려다본다",
      characterAnchors: ["주은[seed:312451]"],
      locationPrompt: "종착역 광장",
      mood: "uneasy-dark",
      timeOfDay: "night",
      cameraRule: "low-angle-dynamic",
      previousScenePrompts: ["이전 장면 프롬프트 주은[seed:312451]"],
      targetThreshold: 0.96,
    });
    expect(lockedRes.loopsRun).toBe(0);
    expect(lockedRes.consistencyScore).toBeGreaterThanOrEqual(0.96);

    const driftedRes = evaluatePromptConsistencyWithFeedback({
      rawActionText: "주은이 시계탑을 올려다본다",
      characterAnchors: ["주은[seed:312451]"],
      locationPrompt: "종착역 광장",
      mood: "uneasy-dark",
      timeOfDay: "night",
      cameraRule: "low-angle-dynamic",
      previousScenePrompts: ["앵커가 누락된 이전 장면 프롬프트"],
      targetThreshold: 0.96,
    });

    expect(driftedRes.loopsRun).toBeGreaterThanOrEqual(1);
    expect(driftedRes.loopsRun).toBeLessThanOrEqual(3);
    expect(driftedRes.consistencyScore).toBeGreaterThanOrEqual(0.96);
    expect(driftedRes.optimizedPrompt).toContain("일관성 보강 #1");

    const graph = batchGenerateAllContiCuts(
      parseScenarioToNodeGraph({ title: "콘티 일괄", rawScenarioText: SAMPLE_SCENARIO }),
      { cameraRule: "over-the-shoulder", directingRuleKo: "인물 감정선 밀착 연출" },
    );
    expect(graph.scenes.every((s) => s.cuts[0]?.cameraRule === "over-the-shoulder")).toBe(true);

    const comfyJson = JSON.parse(exportComfyUiContiWorkflowJson(graph, "scene-1-cut-1")) as {
      projectId: string;
      workflow: Record<string, { class_type: string }>;
    };
    expect(comfyJson.projectId).toBe(graph.projectId);
    expect(comfyJson.workflow["1"]?.class_type).toBe("CheckpointLoaderSimple");
    expect(comfyJson.workflow["13"]?.class_type).toBe("KSampler");
  });

  it("manages Director Shot Retake (◀/▶) versions, tracks shot adoption yield, and analyzes synopses", () => {
    let graph = parseScenarioToNodeGraph({
      title: "디렉터 리테이크",
      rawScenarioText: SAMPLE_SCENARIO,
    });

    const initialYield = computeDirectorShotYieldMetrics(graph);
    expect(initialYield.totalPlannedTakes).toBe(3);
    expect(initialYield.adoptedPlans).toBe(3);
    expect(initialYield.yieldPercent).toBe(100);

    graph = appendDirectorShotRetake(graph, "scene-1-shot-1", "카메라 패닝 속도 완화");
    expect(graph.scenes[0]?.shots[0]?.retakes).toHaveLength(2);
    expect(graph.scenes[0]?.shots[0]?.activeRetakeIndex).toBe(1);

    graph = selectDirectorShotRetakeIndex(graph, "scene-1-shot-1", 0);
    expect(graph.scenes[0]?.shots[0]?.activeRetakeIndex).toBe(0);
    expect(graph.scenes[0]?.shots[0]?.retakes[0]?.adopted).toBe(true);
    expect(graph.scenes[0]?.shots[0]?.retakes[1]?.adopted).toBe(false);

    const updatedYield = computeDirectorShotYieldMetrics(graph);
    expect(updatedYield.totalPlannedTakes).toBe(4);
    expect(updatedYield.adoptedPlans).toBe(3);
    expect(updatedYield.yieldPercent).toBe(75);

    const blueprint = analyzeSynopsisIntoProjectBlueprint({
      synopsisText: "주은은 중앙역 기록보관실에서 사라진 도윤의 마지막 필름을 발견한다.",
      genre: "sf-mystery",
    });
    expect(blueprint.suggestedCharacters.map((c) => c.name)).toContain("주은");
    expect(blueprint.suggestedLocations.some((l) => l.name.includes("중앙역") || l.name.includes("기록보관실"))).toBe(true);
  });
});
