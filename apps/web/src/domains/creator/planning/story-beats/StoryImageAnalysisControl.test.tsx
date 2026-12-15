// @vitest-environment jsdom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoryImageAnalysisControl } from "./StoryImageAnalysisControl";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import { storyImageAnalysisFingerprint, type StoryImageAnalysisInput, type StoryImageAnalysisReceipt } from "./story-image-analysis";

const mocks = vi.hoisted(() => ({ analyze: vi.fn(), current: vi.fn(() => true) }));
// 초기 로케일 경계는 CreatorMediaLocaleBoundary.test.tsx에서 실제 컴포넌트로 검증한다.
vi.mock("../../localization/CreatorMediaLocaleBoundary", () => ({ CreatorMediaLocaleBoundary: ({ children }: { readonly children: import("react").ReactNode }) => children }));
vi.mock("@/shared/lib/i18n", async (importOriginal) => ({ ...await importOriginal<typeof import("@/shared/lib/i18n")>(), useT: () => (key: string) => key }));
vi.mock("./story-image-analysis", async (original) => ({ ...await original<typeof import("./story-image-analysis")>(), analyzeStoryImage: mocks.analyze }));
vi.mock("./story-vision-request", () => ({ isStoryVisionSelectionCurrent: mocks.current, requestStoryVisionJson: vi.fn() }));
const selection = { actorId: "owner", authRevision: 1, revision: 1, routeId: "selected" };
function fixture() {
  const cut = parseScriptToPlotrCuts({ script: "[컷 1] 원래 요약\n민지: 기존 대사", format: "webtoon", inputMode: "script" })[0]; if (!cut) throw Error("fixture");
  const input: StoryImageAnalysisInput = { cut, imageSrc: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jHfoAAAAASUVORK5CYII=", scopeKey: "owner/project/1", language: "ko" };
  const receipt: StoryImageAnalysisReceipt = { fingerprint: storyImageAnalysisFingerprint(input), selection: { ...selection, consentConfirmed: true }, result: {
    summary: "검토할 새 요약", characters: [{ id: "a", label: "왼쪽 인물", description: "어두운 옷" }],
    assignments: input.cut.dialogues.map((line) => ({ dialogueId: line.id, characterId: "a", confidence: 0.8 })), limitations: [],
  } };
  return { input, receipt };
}
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => { vi.clearAllMocks(); mocks.analyze.mockReset(); mocks.current.mockReturnValue(true); });
afterEach(cleanup);

describe("이미지 후보 검토와 선택 적용", () => {
  it("명시 동의 후 후보를 검토하며 승인한 요약만 적용하고 대사를 자동 선택하지 않는다", async () => {
    const { input, receipt } = fixture(); const onApply = vi.fn(); mocks.analyze.mockResolvedValue(receipt);
    render(createElement(StoryImageAnalysisControl, { input, selection, routeLabel: "선택 연결", onApply }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.imageAnalysis.analyze" })); expect(mocks.analyze).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "creatorMedia.imageAnalysis.consent" }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.imageAnalysis.analyze" }));
    await screen.findByText("검토할 새 요약"); expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /creatorMedia.imageAnalysis.applySummary/u }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.imageAnalysis.apply" }));
    expect(onApply).toHaveBeenCalledWith(receipt, { summary: true, dialogueIds: [] }, expect.any(Function));
    await screen.findByText("creatorMedia.imageAnalysis.applied");
  });
  it("소유자의 비동기 반영 거부는 성공으로 표시하지 않는다", async () => {
    const { input, receipt } = fixture(); const pending = deferred<boolean>(); const onApply = vi.fn(() => pending.promise); mocks.analyze.mockResolvedValue(receipt);
    render(createElement(StoryImageAnalysisControl, { input, selection, routeLabel: "선택 연결", onApply }));
    fireEvent.click(screen.getByRole("checkbox", { name: "creatorMedia.imageAnalysis.consent" })); fireEvent.click(screen.getByRole("button", { name: "creatorMedia.imageAnalysis.analyze" }));
    await screen.findByText("검토할 새 요약"); fireEvent.click(screen.getByRole("checkbox", { name: /creatorMedia.imageAnalysis.applySummary/u }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.imageAnalysis.apply" }));
    expect(screen.queryByText("creatorMedia.imageAnalysis.applied")).toBeNull();
    await act(async () => { pending.resolve(false); await pending.promise; });
    expect(screen.getByRole("alert").textContent).toBe("creatorMedia.imageAnalysis.changed"); expect(screen.getByText("검토할 새 요약")).toBeTruthy();
  });
  it.each(["cancel", "scope-aba", "unmount"] as const)("%s 뒤 늦게 받은 후보를 표시하거나 적용하지 않는다", async (change) => {
    const { input, receipt } = fixture(); const pending = deferred<StoryImageAnalysisReceipt>(); const onApply = vi.fn(); mocks.analyze.mockReturnValue(pending.promise);
    const props = { input, selection, routeLabel: "선택 연결", onApply };
    const view = render(createElement(StoryImageAnalysisControl, props));
    fireEvent.click(screen.getByRole("checkbox", { name: "creatorMedia.imageAnalysis.consent" }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.imageAnalysis.analyze" }));
    await waitFor(() => expect(mocks.analyze).toHaveBeenCalledTimes(1));
    const signal: AbortSignal | undefined = mocks.analyze.mock.calls[0]?.[2];
    if (change === "cancel") fireEvent.click(screen.getByRole("button", { name: "creatorMedia.imageAnalysis.cancel" }));
    else if (change === "unmount") view.unmount();
    else {
      view.rerender(createElement(StoryImageAnalysisControl, { ...props, input: { ...input, scopeKey: "owner/project/2" } }));
      view.rerender(createElement(StoryImageAnalysisControl, props));
    }
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(receipt); await pending.promise; });
    expect(screen.queryByText("검토할 새 요약")).toBeNull(); expect(onApply).not.toHaveBeenCalled();
  });
});
