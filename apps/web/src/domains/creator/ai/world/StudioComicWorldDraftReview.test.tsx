// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { StudioComicWorldDocumentSchema } from "@toonstudio/contracts/studio-comic-world";
import { useApp } from "@/shared/lib/store";
import { createStudioAiComicDirectorSession } from "../studio-ai-comic-director-session";
import { layoutScenarioPanels } from "../../workspace/scenario-layout";
import { createStoryToolRunner, type StoryToolRunnerDependencies } from "../../story-tools/story-tool-runner";
import { StudioStoryToolResult } from "../../story-tools/StudioStoryToolResult";
import { StudioComicWorldDraftButton } from "./StudioComicWorldDraftButton";
import { StudioComicWorldSceneImport } from "./StudioComicWorldSceneImport";
import { StudioComicWorldLibraryContext } from "./studio-comic-world-library-context";
import { initialStudioComicWorldState } from "./studio-comic-world-sync";
import type { StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";
import { worldDeferred, worldDocument } from "./studio-comic-world-test-support";
import { studioComicWorldDraftFromScene } from "./studio-comic-world-draft";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const source = { id: "result-a", description: "왼쪽에 창문 두 개, 오른쪽에 작은 문", originalText: "  원문\n누리: 기다렸어.  ", referenceImage: png };
beforeEach(() => useApp.setState({ userId: null, authGeneration: 1, sessionToken: null }));
afterEach(() => { cleanup(); useApp.setState({ userId: null, authGeneration: 1, sessionToken: null }); });

function fixture(ownerId: string | null = null) {
  const save = vi.fn<StudioComicWorldLibraryController["saveDocument"]>(async document => {
    if (!StudioComicWorldDocumentSchema.safeParse(document).success) throw new Error("이름·설명·참조 이미지의 형식과 길이를 확인해 주세요. 입력을 잘라내지 않았어요.");
  });
  const sync = vi.fn(async () => {});
  const controller: StudioComicWorldLibraryController = { state: { ...initialStudioComicWorldState(ownerId), document: worldDocument, ready: true, status: "local" },
    saveDocument: save, sync, retry: vi.fn(async () => {}), resolveConflict: vi.fn(async () => {}), resolveDeviceConflict: vi.fn(async () => {}) };
  const view = (children: ReactNode) => <StudioComicWorldLibraryContext.Provider value={controller}>{children}</StudioComicWorldLibraryContext.Provider>;
  return { controller, save, sync, view };
}
async function open() {
  fireEvent.click(screen.getByRole("button", { name: "장소 초안으로 검토" }));
  await screen.findByLabelText("장소 이름 · 80자");
}
function namePlace() { fireEvent.change(screen.getByLabelText("장소 이름 · 80자"), { target: { value: "작가가 검토한 항구" } }); }

it("명시 검토와 저장을 거쳐 새 사본을 만들며 원문·이미지·기존 장소를 보존한다", async () => {
  const { save, view } = fixture();
  const original = JSON.stringify(source);
  render(view(<StudioComicWorldDraftButton source={source} />));
  expect(save).not.toHaveBeenCalled(); await open();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "장소 초안으로 검토" }).disabled).toBe(true);
  expect(screen.getByLabelText<HTMLTextAreaElement>("장소 묘사 · 4,000자").value).toBe(source.description);
  expect(screen.getByText((_text, element) => element?.tagName === "PRE" && element.textContent === source.originalText).textContent).toBe(source.originalText);
  expect(screen.getByAltText("장소 참조 미리보기").getAttribute("src")).toBe(png);
  expect(screen.getByLabelText<HTMLInputElement>("이 장소와 참조를 이미지 AI에 보내도 됨").checked).toBe(false);
  namePlace(); fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0]?.[0].places).toHaveLength(2);
  expect(save.mock.calls[0]?.[0].places[0]).toEqual(worldDocument.places[0]);
  expect(save.mock.calls[0]?.[0].places[1]).toMatchObject({ name: "작가가 검토한 항구", description: source.description, referenceImage: png, rightsStatus: "review_required", canSendToExternalProvider: false });
  expect(JSON.stringify(source)).toBe(original);
});

it("계정 저장 실패는 입력과 같은 초안 식별자를 유지하고 저장만 다시 실행한다", async () => {
  useApp.setState({ userId: "actor-a", authGeneration: 1, sessionToken: "fixture-a" });
  const { view, save, sync } = fixture("actor-a"); sync.mockRejectedValueOnce(new Error("계정 저장 실패"));
  render(view(<StudioComicWorldDraftButton source={source} />)); await open(); namePlace();
  fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
  await screen.findByText("계정 저장 실패");
  expect(screen.getByLabelText<HTMLInputElement>("장소 이름 · 80자").value).toBe("작가가 검토한 항구");
  fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
  await waitFor(() => expect(sync).toHaveBeenCalledTimes(2));
  expect(save.mock.calls[0]?.[0].places[1]?.id).toBe(save.mock.calls[1]?.[0].places[1]?.id);
});

it("검토 뒤 원문·그림이 바뀌면 낡은 초안 저장을 막고 검토 입력을 보존한다", async () => {
  const { view, save } = fixture();
  const page = render(view(<StudioComicWorldDraftButton source={source} />)); await open(); namePlace();
  page.rerender(view(<StudioComicWorldDraftButton source={{ ...source, description: "다른 배경" }} />));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "장소 저장" }).disabled).toBe(true);
  expect(screen.getByLabelText<HTMLInputElement>("장소 이름 · 80자").value).toBe("작가가 검토한 항구");
  expect(screen.getByRole("alert").textContent).toContain("원문이나 그림이 바뀌었어요");
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "장소 초안으로 검토" }));
  expect(screen.getByLabelText<HTMLTextAreaElement>("장소 묘사 · 4,000자").value).toBe("다른 배경");
});

it("A→B→A 전환 뒤 옛 결과를 새 인증 세대로 저장하지 않는다", async () => {
  useApp.setState({ userId: "actor-a", authGeneration: 1 });
  const { view, save } = fixture("actor-a");
  render(view(<StudioComicWorldDraftButton source={source} />)); await open(); namePlace();
  act(() => useApp.setState({ userId: "actor-b", authGeneration: 2 }));
  act(() => useApp.setState({ userId: "actor-a", authGeneration: 3 }));
  expect(screen.queryByLabelText("장소 이름 · 80자")).toBeNull();
  expect(screen.queryByRole("button", { name: "장소 초안으로 검토" })).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it("늦은 저장 응답이 다른 계정 화면에 완료를 표시하지 않는다", async () => {
  const { view, save } = fixture(); const pending = worldDeferred<void>(); save.mockReturnValueOnce(pending.promise);
  render(view(<StudioComicWorldDraftButton source={source} />)); await open(); namePlace();
  fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
  act(() => useApp.setState({ userId: "actor-b", authGeneration: 2 }));
  await act(async () => pending.resolve());
  expect(screen.queryByText(/사본을 저장했어요/)).toBeNull();
});

it("긴 생성 결과를 자동 절삭하지 않고 편집해 저장하도록 남긴다", async () => {
  const { view } = fixture(); const description = "긴 묘사".repeat(1_200);
  render(view(<StudioComicWorldDraftButton source={{ ...source, description }} />)); await open(); namePlace();
  fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
  await screen.findByText(/입력을 잘라내지 않았어요/);
  expect(screen.getByLabelText<HTMLTextAreaElement>("장소 묘사 · 4,000자").value).toBe(description);
});

it("실제 집필 결과의 장소 시트를 추가 AI 호출 없이 장소 초안으로 연다", async () => {
  const { view, save } = fixture();
  const complete = vi.fn<StoryToolRunnerDependencies["complete"]>().mockResolvedValue({ ok: true, data: { content: source.description, provider: "user", model: "fixture" } });
  const runner = createStoryToolRunner({ complete, isCurrent: () => true, readHistory: async () => [], readLegacyHistory: async () => [], appendHistory: async entry => [entry],
    createComposeHandoff: () => async () => "unused", createId: () => "place-result", now: () => "2026-12-09T00:00:00.000Z" });
  await runner.run("fantasy-location", { values: { place: "새벽의 항구", genre: "fantasy" }, language: "ko" });
  render(view(<StudioStoryToolResult runner={runner} state={runner.getSnapshot()} onOpenComposer={vi.fn()} />));
  fireEvent.click(screen.getByRole("button", { name: "이 장소를 자료실에 저장" }));
  await screen.findByLabelText("장소 이름 · 80자");
  expect(screen.getByLabelText<HTMLTextAreaElement>("장소 묘사 · 4,000자").value).toBe(source.description);
  expect(complete).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled();
});

it("완성 컷의 현재 선택 그림·원문을 가져오고 후보·승인·원고는 바꾸지 않는다", async () => {
  const { view } = fixture(); const scene = layoutScenarioPanels([], 800, 1200, [{ imagePrompt: source.description, dialogue: "누리: 기다렸어." }]).panels[0];
  if (!scene) throw new Error("컷 없음");
  const panel = { ...scene, imageDataUrl: png, sourceScript: { version: 1 as const, page: 1, panel: 1, text: source.originalText }, approvedImageCandidateId: "original-approval", approvalRevision: 3 };
  const session = createStudioAiComicDirectorSession({ id: "completed", scenes: [panel] });
  const before = JSON.stringify(session);
  render(view(<StudioComicWorldSceneImport session={session} />));
  fireEvent.click(screen.getByRole("button", { name: "1번 컷을 장소 초안으로 검토" }));
  await screen.findByLabelText("장소 이름 · 80자");
  expect(screen.getByAltText("장소 참조 미리보기").getAttribute("src")).toBe(png);
  expect(studioComicWorldDraftFromScene(panel, 0)?.originalText).toBe(source.originalText);
  expect(studioComicWorldDraftFromScene({ ...panel, selectedImageCandidateId: "missing", imageCandidates: [] }, 0)).toBeNull();
  expect(JSON.stringify(session)).toBe(before);
});
