// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseScenarioToNodeGraph, type ScenarioNodeGraphDocument } from "@toonstudio/contracts/scenario-node-pipeline";

import { convertScenarioGraphToMotionEpisode, renderSceneStoryboardSvgDataUrl } from "./scenario-node-to-motion-bridge";

const graphFixture = () => parseScenarioToNodeGraph({ title: "원고 보존", rawScenarioText: "S#1. 작업실 (낮)\n가람이 문을 연다.\n가람: 안녕.\n나래: 반가워.\n가람: 같이 시작하자." });
function firstScene(graph: ScenarioNodeGraphDocument) {
  const scene = graph.scenes[0];
  if (!scene) throw new Error("검증용 씬이 없어요.");
  return scene;
}
function parsedSvg(dataUrl: string): Document {
  expect(dataUrl).toMatch(/^data:image\/svg\+xml;utf8,/u);
  const source = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const svg = new DOMParser().parseFromString(source, "image/svg+xml");
  expect(svg.querySelector("parsererror")).toBeNull();
  expect(svg.documentElement.localName).toBe("svg");
  return svg;
}

function withMultipleCuts(): ScenarioNodeGraphDocument {
  const graph = graphFixture(); const scene = firstScene(graph);
  const cut = scene.cuts[0]; const shot = scene.shots[0];
  if (!cut || !shot) throw new Error("검증용 컷과 샷이 없어요.");
  const secondCut = { ...cut, id: "scene-1-cut-2", order: 2, cameraRule: "extreme-closeup" as const };
  const secondShot = { ...shot, id: "scene-1-shot-2", cutId: secondCut.id, order: 2,
    retakes: shot.retakes.map((take) => ({ ...take, cameraMotion: "pan-left" as const, durationSec: 3 })) };
  return { ...graph, scenes: [{ ...scene, cuts: [cut, secondCut], shots: [shot, secondShot] }], edges: [
    ...graph.edges, { fromId: scene.id, toId: secondCut.id, relation: "renders-cut" },
    { fromId: secondCut.id, toId: secondShot.id, relation: "directs-shot" },
  ] };
}

describe("시나리오 콘티 SVG 경계", () => {
  it("XML 특수 문자를 그대로 표시하고 원고의 태그를 실행 요소로 만들지 않는다", () => {
    const graph = graphFixture(); const scene = firstScene(graph);
    const action = '<script>alert("x")</script> & \'창문\'';
    const svg = parsedSvg(renderSceneStoryboardSvgDataUrl(graph, { ...scene, actionLines: [action],
      dialogues: [{ speaker: "가람", line: '문 & 창 <열기> "좋아"' }] }));
    expect(svg.querySelector("script")).toBeNull();
    expect(svg.documentElement.textContent).toContain(action);
    expect(svg.documentElement.textContent).toContain('문 & 창 <열기> "좋아"');
  });

  it("글자수 경계의 emoji와 XML entity를 중간에서 자르지 않는다", () => {
    const graph = graphFixture(); const scene = firstScene(graph);
    const action = "가".repeat(55) + "😀" + "뒤쪽";
    const locationName = "나".repeat(35) + "😀" + "뒤쪽";
    const svg = parsedSvg(renderSceneStoryboardSvgDataUrl(graph, { ...scene, locationName, actionLines: [action],
      dialogues: [{ speaker: "가람", line: "&".repeat(60) }] }));
    expect(svg.documentElement.textContent).toContain("가".repeat(55) + "😀");
    expect(svg.documentElement.textContent).toContain(Array.from(`S#1 · ${locationName}`).slice(0, 42).join(""));
    expect(svg.documentElement.textContent).not.toContain("�");
  });

  it.each(["앞\u0000뒤", "앞\u0001뒤", "앞\ud800뒤"])("XML에 없는 코드포인트가 섞인 지문도 유효한 SVG로 처리한다: %j", (action) => {
    const graph = graphFixture();
    const svg = parsedSvg(renderSceneStoryboardSvgDataUrl(graph, { ...firstScene(graph), actionLines: [action] }));
    expect(svg.documentElement.textContent).toContain("앞");
    expect(svg.documentElement.textContent).toContain("뒤");
  });
});

describe("시나리오에서 모션 타임라인으로 전달", () => {
  it("여러 콘티 컷과 각 컷의 실제 이미지·샷 방향을 보존하고 대사를 중복하지 않는다", () => {
    const graph = withMultipleCuts();
    const images = { "scene-1-cut-1": "https://example.test/validated-first.png", "scene-1-cut-2": "https://example.test/validated-second.png" };
    const episode = convertScenarioGraphToMotionEpisode(graph, images);
    expect(episode.cuts.map((cut) => cut.id)).toEqual(["scene-1-cut-1-motion-cut", "scene-1-cut-2-motion-cut"]);
    expect(episode.cuts.map((cut) => cut.imageUrl)).toEqual(Object.values(images));
    expect(episode.cuts[1]?.direction.cameraMove).toBe("pan-left");
    expect(episode.cuts[1]?.direction.durationSeconds).toBe(3);
    const dialogue = episode.cuts.flatMap((cut) => cut.dialogues);
    expect(dialogue.map((line) => line.text)).toEqual(firstScene(graph).dialogues.map((line) => line.line));
    expect(new Set(dialogue.map((line) => line.id)).size).toBe(dialogue.length);
    expect(episode.cuts[1]?.dialogues).toEqual([]);
    for (const cut of episode.cuts) for (const line of cut.dialogues) {
      expect(episode.characters.some((character) => character.id === line.characterId)).toBe(true);
      expect(line.startOffsetSeconds).toBeGreaterThanOrEqual(0);
      expect(line.startOffsetSeconds).toBeLessThan(cut.direction.durationSeconds);
    }
  });

  it("대사가 많은 컷도 모든 시작 시각을 컷 길이 안에 배치한다", () => {
    const graph = graphFixture(); const scene = firstScene(graph);
    const dialogues = Array.from({ length: 300 }, (_, index) => ({ speaker: "가람", line: `대사 ${index + 1}` }));
    const episode = convertScenarioGraphToMotionEpisode({ ...graph, scenes: [{ ...scene, dialogues }] });
    const cut = episode.cuts[0];
    if (!cut) throw new Error("변환된 컷이 없어요.");
    expect(cut.dialogues).toHaveLength(300);
    expect(cut.dialogues.every((line) => Number.isFinite(line.startOffsetSeconds) && line.startOffsetSeconds >= 0 && line.startOffsetSeconds < cut.direction.durationSeconds)).toBe(true);
    expect(cut.dialogues.map((line) => line.startOffsetSeconds)).toEqual(cut.dialogues.map((line) => line.startOffsetSeconds).sort((a, b) => a - b));
    parsedSvg(cut.imageUrl);
  });

  it("실제 이미지가 없는 컷만 규칙 콘티로 채우고 제공된 이미지 참조를 유지한다", () => {
    const graph = withMultipleCuts();
    const episode = convertScenarioGraphToMotionEpisode(graph, { "scene-1-cut-2": "https://example.test/validated-second.png" });
    parsedSvg(episode.cuts[0]?.imageUrl ?? "");
    expect(episode.cuts[1]?.imageUrl).toBe("https://example.test/validated-second.png");
  });

  it("참조가 끊겼거나 비어 있는 graph는 타임라인으로 넘기지 않는다", () => {
    const graph = withMultipleCuts();
    expect(() => convertScenarioGraphToMotionEpisode({ ...graph, edges: [] })).toThrow();
    expect(() => convertScenarioGraphToMotionEpisode({ ...graph, scenes: [] })).toThrow();
    expect(() => convertScenarioGraphToMotionEpisode({ ...graph, characters: graph.characters.map((character) => ({ ...character, consistencySeed: NaN })) })).toThrow();
  });
});
