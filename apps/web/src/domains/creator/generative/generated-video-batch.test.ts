import { describe, expect, it } from "vitest";
import { createPlotrDocumentFromTemplate } from "../planning/story-beats/story-beat-device-store";
import { creativeVideoStorySources, generatedVideoBatchItems, generatedVideoStorySources } from "./generated-video-batch";
import { generatedVideoRequestFingerprint } from "./generated-video-provider";

const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const settings = { engine: "veo" as const, durationSec: 6, generateAudio: false, aspect: "16:9" as const, resolution: "720p" as const, costConfirmed: true, prompt: "느린 카메라 이동" };
function document() {
  const original = createPlotrDocumentFromTemplate("story-project", "rofan");
  return { ...original, cuts: original.cuts.map((cut, index) => index === 1 ? cut : { ...cut, generatedImage: {
    dataUrl: image, width: 1, height: 1, prompt: "원본 이미지", model: "fixture", createdAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: "original",
  } }) };
}
describe("실제 원고의 여러 생성 컷 입력", () => {
  it("생성 이미지가 있는 컷만 원래 순서로 쓰며 구도 샘플을 영상 원본으로 위장하지 않는다", () => {
    const source = document(); const before = JSON.stringify(source); const selected = generatedVideoStorySources(source);
    expect(selected.map((cut) => cut.cutId)).toEqual(source.cuts.filter((cut) => cut.generatedImage).map((cut) => cut.id));
    expect(selected.every((cut) => cut.image === image && !cut.unavailable)).toBe(true);
    const items = generatedVideoBatchItems(selected, settings);
    expect(items.map((item) => item.sourceCutId)).toEqual(selected.map((cut) => cut.cutId));
    expect(items[0]?.input.prompt).toContain(source.cuts[0]?.actionSummary);
    expect(items[0]?.input.prompt).toContain(settings.prompt);
    expect(JSON.stringify(source)).toBe(before);
  });
  it("빈 선택·중복·과다·한도를 넘는 프롬프트는 전체 제출 전에 거부한다", () => {
    const [source] = generatedVideoStorySources(document()); if (!source) throw new Error("fixture 누락");
    for (const selected of [[], [source, source], Array.from({ length: 9 }, (_, index) => ({ ...source, cutId: `cut-${index}` }))]) expect(() => generatedVideoBatchItems(selected, settings)).toThrow();
    expect(() => generatedVideoBatchItems([{ ...source, prompt: "a".repeat(2001) }], settings)).toThrow();
    expect(() => generatedVideoBatchItems([source], { ...settings, costConfirmed: false })).toThrow();
  });
  it("해상도 변경은 입력 지문을 바꾸고 기존720p 요청의 지문은 유지한다", () => {
    const [item] = generatedVideoBatchItems(generatedVideoStorySources(document()), settings); if (!item) throw new Error("fixture 누락");
    expect(generatedVideoRequestFingerprint({ ...item.input, resolution: undefined })).toBe(generatedVideoRequestFingerprint(item.input));
    expect(generatedVideoRequestFingerprint({ ...item.input, resolution: "1080p" })).not.toBe(generatedVideoRequestFingerprint(item.input));
  });
});

describe("이미지 보관함의 샷 구성", () => {
  const first = { id: "one", dataUrl: image, userPrompt: "뒤로 물러나기" };
  const second = { ...first, userPrompt: "고개 돌리기" };
  it("한 원본의 다른 동작을 순서대로 넘기고 같은 지시의 중복 결제를 거절한다", () => {
    const shots = creativeVideoStorySources([second, first]);
    expect(shots.map((item) => item.cutId)).toEqual(["shot-1-one", "shot-2-one"]);
    expect(generatedVideoBatchItems(shots, settings).map((item) => item.input.prompt))
      .toEqual([second, first].map((item) => item.userPrompt + "\n\n" + settings.prompt));
    expect(() => generatedVideoBatchItems(creativeVideoStorySources([first, first]), settings)).toThrow();
  });
  it("일괄 준비 전에 장면 수와 각 지시, 이미지 원본을 전부 검증한다", () => {
    for (const items of [[first], Array.from({ length: 9 }, () => first), [first, { ...second, dataUrl: "file" }],
      [first, { ...second, userPrompt: "  " }], [first, { ...second, userPrompt: "가".repeat(2001) }]]) {
      expect(() => creativeVideoStorySources(items)).toThrow();
    }
    expect(creativeVideoStorySources(Array.from({ length: 8 }, (_, index) => ({ ...first, userPrompt: String(index) })))).toHaveLength(8);
  });
});
