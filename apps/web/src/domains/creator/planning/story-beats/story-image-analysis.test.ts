// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeStoryImage, applyStoryImageAnalysis, parseStoryImageAnalysis, storyImageAnalysisFingerprint,
  type StoryImageAnalysisInput, type StoryImageAnalysisReceipt } from "./story-image-analysis";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import type { StoryVisionSelection } from "./story-vision-request";

const mocks = vi.hoisted(() => ({ current: vi.fn(() => true), request: vi.fn(), prepare: vi.fn() }));
vi.mock("./story-vision-request", () => ({ isStoryVisionSelectionCurrent: mocks.current, requestStoryVisionJson: mocks.request }));
vi.mock("./story-style-analysis", () => ({ prepareStoryStyleAnalysisImage: mocks.prepare }));
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jHfoAAAAASUVORK5CYII=";
const selection: StoryVisionSelection = { actorId: "owner", authRevision: 4, revision: 7, routeId: "chosen", consentConfirmed: true };
function input(): StoryImageAnalysisInput {
  const cut = parseScriptToPlotrCuts({ script: "[컷 1] 원래 요약\n민지: 직접 쓴 대사\n내레이션: 밤이 온다", format: "webtoon", inputMode: "script" })[0];
  if (!cut) throw Error("fixture");
  return { cut: { ...cut, generatedImage: { dataUrl: PNG, width: 1, height: 1, model: "fixture", prompt: "원본", createdAtIso: "2026-12-10T00:00:00.000Z", inputFingerprint: "source" } },
    imageSrc: PNG, scopeKey: "owner/project/epoch-1", language: "ko" };
}
function result(source: StoryImageAnalysisInput) {
  return { summary: "두 인물이 서로 바라본다.", characters: [{ id: "visual-1", label: "왼쪽 인물", description: "어두운 옷을 입은 인물" }],
    assignments: source.cut.dialogues.map((line) => ({ dialogueId: line.id, characterId: line.kind === "speech" ? "visual-1" : null, confidence: 0.8 })),
    limitations: ["이름은 이미지로 확인되지 않는다."] };
}
function receipt(source: StoryImageAnalysisInput): StoryImageAnalysisReceipt {
  return { fingerprint: storyImageAnalysisFingerprint(source), selection, result: result(source) };
}
beforeEach(() => { vi.clearAllMocks(); mocks.current.mockReturnValue(true); mocks.prepare.mockResolvedValue(PNG); });

describe("기존 대사 ID를 보존하는 실제 이미지 분석 계약", () => {
  it("거대한 PNG 헤더는 이미지 준비나 외부 요청 전에 거부한다", async () => {
    const source = input(); const binary = atob(PNG.slice(PNG.indexOf(",") + 1));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const view = new DataView(bytes.buffer); view.setUint32(16, 100_000); view.setUint32(20, 100_000);
    const imageSrc = `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
    await expect(analyzeStoryImage({ ...source, imageSrc }, selection, new AbortController().signal)).rejects.toThrow("input");
    expect(mocks.prepare).not.toHaveBeenCalled(); expect(mocks.request).not.toHaveBeenCalled();
  });

  it("실제 이미지 사본과 기존 대사를 선택한 연결에 보내고 적용 전 후보로만 반환한다", async () => {
    const source = input(); const before = JSON.stringify(source); mocks.request.mockResolvedValue(result(source));
    const controller = new AbortController(); const output = await analyzeStoryImage(source, selection, controller.signal);
    expect(mocks.prepare).toHaveBeenCalledWith(PNG, controller.signal);
    const request = mocks.request.mock.calls[0]?.[0];
    expect(request.images).toEqual([PNG]); expect(request.selection).toEqual(selection);
    expect(JSON.parse(request.prompt).existingDialogues).toEqual(source.cut.dialogues.map(({ id, kind, text, speaker }) => ({ id, kind, text, speaker })));
    expect(request.system).toContain("Do not OCR"); expect(output.result.characters).toHaveLength(1);
    expect(JSON.stringify(source)).toBe(before);
  });

  it("새 대사·중복 ID·누락 ID·알 수 없는 인물·내레이션 화자는 거절한다", () => {
    const source = input(); const valid = result(source); const first = valid.assignments[0]; if (!first) throw Error("fixture");
    const invalids: unknown[] = [
      { ...valid, dialogueText: "OCR로 만든 문장" },
      { ...valid, assignments: [{ ...first, text: "새 대사" }, ...valid.assignments.slice(1)] },
      { ...valid, assignments: [{ ...first, dialogueId: "invented" }, ...valid.assignments.slice(1)] },
      { ...valid, assignments: [first, first] },
      { ...valid, assignments: [first] },
      { ...valid, assignments: valid.assignments.map((line) => ({ ...line, characterId: "missing-character" })) },
      { ...valid, assignments: valid.assignments.map((line) => ({ ...line, characterId: "visual-1" })) },
      { ...valid, characters: [...valid.characters, ...valid.characters] },
    ];
    for (const value of invalids) expect(() => parseStoryImageAnalysis(value, source.cut.dialogues)).toThrow("creatorMedia.imageAnalysis.response");
  });

  it("승인한 화자만 바꾸고 ID·순서·대사·내레이션·원본 이미지·다른 편집을 그대로 둔다", () => {
    const source = input(); const proposal = receipt(source); const speech = source.cut.dialogues.find((line) => line.kind === "speech"); if (!speech) throw Error("fixture");
    const output = applyStoryImageAnalysis(source, proposal, { summary: false, dialogueIds: [speech.id] });
    expect(output.actionSummary).toBe(source.cut.actionSummary); expect(output.generatedImage).toBe(source.cut.generatedImage);
    expect(output.dialogues.map(({ id, text, kind }) => ({ id, text, kind }))).toEqual(source.cut.dialogues.map(({ id, text, kind }) => ({ id, text, kind })));
    expect(output.dialogues.find((line) => line.id === speech.id)?.speaker).toBe("왼쪽 인물"); expect(speech.speaker).toBe("민지");
    expect(output.dialogues.find((line) => line.kind === "narration")).toBe(source.cut.dialogues.find((line) => line.kind === "narration"));
    expect(applyStoryImageAnalysis(source, proposal, { summary: true, dialogueIds: [] }).actionSummary).toBe(proposal.result.summary);
  });

  it("원고·이미지·scope·계정/연결 변경 뒤의 후보는 원자적으로 거절한다", () => {
    const source = input(); const proposal = receipt(source); const before = JSON.stringify(source);
    const changed = [
      { ...source, scopeKey: "owner/project/epoch-3" },
      { ...source, language: "en" as const },
      { ...source, cut: { ...source.cut, actionSummary: "수동 수정" } },
      { ...source, cut: { ...source.cut, dialogues: source.cut.dialogues.map((line) => ({ ...line, text: "수동 대사" })) } },
    ];
    for (const value of changed) expect(() => applyStoryImageAnalysis(value, proposal, { summary: true, dialogueIds: [] })).toThrow("changed");
    mocks.current.mockReturnValue(false);
    expect(() => applyStoryImageAnalysis(source, proposal, { summary: true, dialogueIds: [] })).toThrow("changed");
    expect(JSON.stringify(source)).toBe(before);
  });

  it("동의 누락·선행 취소·준비 중 계정 변경이면 외부 분석 요청을 보내지 않는다", async () => {
    const source = input(); const controller = new AbortController();
    await expect(analyzeStoryImage(source, { ...selection, consentConfirmed: false }, controller.signal)).rejects.toThrow("selection");
    controller.abort(); await expect(analyzeStoryImage(source, selection, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    mocks.prepare.mockImplementationOnce(async () => { mocks.current.mockReturnValue(false); return PNG; });
    await expect(analyzeStoryImage(source, selection, new AbortController().signal)).rejects.toThrow("changed"); expect(mocks.request).not.toHaveBeenCalled();
  });
});
