import { describe, expect, it } from "vitest";

import {
  applyScopedSceneChatEdit, parseScenarioToNodeGraph, scenarioNodeChatEditRequestSchema,
  scenarioNodeParseRequestSchema, scenarioNodeWriterRequestSchema, type ToneStyleProfile,
} from "./scenario-node-pipeline";

const customTone: ToneStyleProfile = {
  id: "custom-restored-tone", fileName: "restored.ton", labelKo: "복원한 사용자 문체",
  sentenceCadence: "concise-hardboiled", endingRegister: "classical-epic", sensoryDensity: 0.9,
  signatureDirectivesKo: "희미한 창문 빛과 문을 여는 손을 중심으로 묘사한다.",
};
const source = "S#1. Park (day)\nBora opens the door.\n\nS#2. Hall (night)\nMinsu: Hello.\nBora: Hi.";
const parse = () => parseScenarioToNodeGraph({ title: "참조 경계", rawScenarioText: source });

describe("시나리오 원문 참조와 사용자 문체 경계", () => {
  it("뒤 씬에서 처음 발화한 인물을 앞 씬의 지문에도 정확히 연결한다", () => {
    const graph = parse();
    const bora = graph.characters.find((character) => character.name === "Bora");
    const first = graph.scenes[0];
    if (!bora || !first) throw new Error("참조 검증용 인물과 씬이 없어요.");
    expect(graph.sourceText).toBe(source);
    expect(graph.scenes.map((scene) => scene.sceneNumber)).toEqual([1, 2]);
    expect(first.characterIds).toEqual([bora.id]);
    expect(first.cuts[0]?.t2iPrompt).toContain(`Bora[seed:${bora.consistencySeed}]`);
    expect(first.cuts[0]?.t2iPrompt).not.toContain("Minsu[seed:");
    expect(graph.edges.filter((edge) => edge.toId === first.id && edge.relation === "features-character"))
      .toEqual([{ fromId: bora.id, toId: first.id, relation: "features-character" }]);
  });

  it("사용자 .ton을 선택한 재파싱은 해당 문체의 ID·어미·지침을 실제 초안에 반영한다", () => {
    const graph = parseScenarioToNodeGraph({ title: "사용자 문체", rawScenarioText: source,
      toneProfileId: customTone.id, customToneProfile: customTone });
    for (const scene of graph.scenes) {
      expect(scene.beats[0]?.toneProfileId).toBe(customTone.id);
      expect(scene.beats[0]?.generatedProse).toContain("감도는도다");
      expect(scene.beats[0]?.generatedProse).toContain(customTone.signatureDirectivesKo);
    }
  });

  it("새 문체는 적용하되 같은 문체의 연출 채팅은 사용자 prose와 다른 씬을 보존한다", () => {
    const graph = parse();
    const firstEdit = applyScopedSceneChatEdit({ graph, explicitSceneNumber: 1, chatInstruction: "밤으로 바꾸고 클로즈업",
      toneProfileId: customTone.id, customToneProfile: customTone });
    expect(firstEdit.graph.scenes[0]?.beats[0]?.toneProfileId).toBe(customTone.id);
    expect(firstEdit.graph.scenes[0]?.beats[0]?.generatedProse).toContain(customTone.signatureDirectivesKo);
    const authored = { ...firstEdit.graph, scenes: firstEdit.graph.scenes.map((scene, index) => index === 0
      ? { ...scene, beats: scene.beats.map((beat) => ({ ...beat, generatedProse: "사용자가 직접 다듬은 문장 — 그대로 보존." })) }
      : scene) };
    const edited = applyScopedSceneChatEdit({ graph: authored, explicitSceneNumber: 1, chatInstruction: "새벽의 와이드 구도",
      toneProfileId: customTone.id, customToneProfile: customTone });
    expect(edited.graph.scenes[0]?.beats).toEqual(authored.scenes[0]?.beats);
    expect(edited.graph.scenes[0]?.beats[0]?.generatedProse).toBe("사용자가 직접 다듬은 문장 — 그대로 보존.");
    expect(edited.graph.scenes[0]?.timeOfDay).toBe("dawn");
    expect(edited.graph.scenes[0]?.cuts[0]?.cameraRule).toBe("wide-landscape-establishing");
    expect(edited.graph.scenes[1]).toBe(authored.scenes[1]);
    expect(edited.graph.sourceText).toBe(source);
    expect(edited.graph.scenes[0]?.shots[0]?.retakes).toHaveLength(3);
  });

  it.each([
    ["parse", scenarioNodeParseRequestSchema, { title: "원고", rawScenarioText: source }],
    ["chat", scenarioNodeChatEditRequestSchema, { projectId: "project-1", expectedRevision: 1, chatInstruction: "밤으로" }],
    ["writer", scenarioNodeWriterRequestSchema, { projectId: "project-1", expectedRevision: 1 }],
  ])("%s 요청은 문체 ID 불일치와 없는 프로필을 거절한다", (_name, schema, request) => {
    expect(schema.safeParse({ ...request, toneProfileId: customTone.id }).success).toBe(false);
    expect(schema.safeParse({ ...request, toneProfileId: "wrong-tone", customToneProfile: customTone }).success).toBe(false);
    expect(schema.safeParse({ ...request, toneProfileId: customTone.id, customToneProfile: customTone }).success).toBe(true);
    expect(schema.safeParse({ ...request, customToneProfile: customTone }).success).toBe(true);
  });

  it("순수 parser와 chat 호출도 없는 문체를 기본값으로 조용히 대체하지 않는다", () => {
    expect(() => parseScenarioToNodeGraph({ title: "원고", rawScenarioText: source, toneProfileId: "unknown-tone" })).toThrow(/문체/u);
    expect(() => applyScopedSceneChatEdit({ graph: parse(), chatInstruction: "밤으로", toneProfileId: "unknown-tone" })).toThrow(/문체/u);
    expect(() => applyScopedSceneChatEdit({ graph: parse(), chatInstruction: "밤으로", toneProfileId: "other-tone", customToneProfile: customTone })).toThrow(/일치/u);
  });
});
