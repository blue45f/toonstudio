// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace, type StoryGenerationRequest } from "../StudioStoryWorkspace";
import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";
import { createStoryStorageFixture } from "../__fixtures__/story-workspace-storage-fixture";
import { STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { awaitClosingStoryWrite } from "../story-workspace-close";

function deferredStoryResult<T>() {
  return Promise.withResolvers<T>();
}

const { acquireDatabase } = vi.hoisted(() => ({ acquireDatabase: vi.fn() }));
vi.mock("../story-workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../story-workspace-storage")>();
  return { ...original, storyWorkspaceStorage: original.createStoryWorkspaceStorage({ openDatabase: () => acquireDatabase() }) };
});
vi.mock("../../studio-local-database-runtime", () => ({ acquireStudioLocalDatabase: acquireDatabase }));
let storage = createStoryStorageFixture();
beforeEach(() => {
  localStorage.clear(); storage = createStoryStorageFixture(); acquireDatabase.mockResolvedValue(storage.database);
});
afterEach(async () => {
  cleanup();
  await act(async () => {
    const keys = new Set(storage.database.kvGet.mock.calls
      .filter(([namespace]) => namespace === STORY_WORKSPACE_NAMESPACE).map(([, key]) => key));
    await Promise.all([...keys].map((key) => awaitClosingStoryWrite(key, () => true)));
  });
});
function openConversation() { fireEvent.click(screen.getByText("이야기 설정과 생성 요청")); }
function prompt(value: string) { fireEvent.change(screen.getByLabelText("생성 요청"), { target: { value } }); }
function expectBody(value: string) { expect(screen.getByLabelText("스토리 본문")).toHaveProperty("value", value); }

describe("스토리 이어 쓰기와 본문 버전", () => {
  it("계속 작성은 새 문단만 검토하고 직접 고친 문단을 끝에 붙이며 이전 버전과 편집한 컷을 유지한다", async () => {
    const original = "비가 그쳤다.\n";
    const generate = vi.fn<(request: StoryGenerationRequest) => Promise<string>>().mockResolvedValue("비가 그쳤다.\n\n기차가 왔다.");
    render(<StudioStoryWorkspace scriptInput={original} onGenerateStory={generate} onApplyScript={vi.fn()} />);
    const transfer = screen.getByTestId("tg-apply-split-cuts-to-storyboard-btn");
    fireEvent.change(screen.getByLabelText("C#1 컷 지문 편집"), { target: { value: "직접 편집한 컷" } });
    expect(transfer.hasAttribute("disabled")).toBe(false);
    openConversation();
    fireEvent.click(screen.getByRole("button", { name: "계속 작성" }));
    const review = await screen.findByLabelText("이어 쓸 문단 검토");
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({
      intent: "continue", canvasText: original, prompt: expect.stringContaining("다음 장면"),
    }));
    expect(review).toHaveProperty("value", "기차가 왔다.");
    expectBody(original);
    expect(screen.queryByRole("button", { name: "검토한 결과로 본문 바꾸기" })).toBeNull();
    fireEvent.change(review, { target: { value: "기차가 역으로 들어왔다." } });
    fireEvent.click(screen.getByRole("button", { name: "본문 끝에 추가" }));
    expectBody("비가 그쳤다.\n\n기차가 역으로 들어왔다.");
    expect(screen.getByLabelText("C#1 컷 지문 편집")).toHaveProperty("value", "직접 편집한 컷");
    expect(transfer.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByLabelText("이어 쓸 문단 검토")).toBeNull();
    fireEvent.click(screen.getByText("본문 버전과 복원"));
    fireEvent.click(screen.getByText(/^1번 본문 ·/u));
    fireEvent.click(screen.getByRole("button", { name: "1번 본문 버전 복원" }));
    expectBody(original);
    expect(transfer.hasAttribute("disabled")).toBe(false);
  });

  it("이어 쓰기 검토를 닫고 대화에서 다시 연 뒤 기록을 지워도 SQLite에서 추가 방식을 복원한다", async () => {
    const scope = "continuation-reopen";
    const key = storyWorkspaceStorageKey(scope); if (!key) throw new Error("저장 키가 없습니다.");
    const original = "[C#1] 역에 도착했다.";
    storage.seed(scope, createStoryWorkspaceDocument(original));
    const view = render(<StudioStoryWorkspace workspaceId={scope} onGenerateStory={async () => "문이 열렸다."} />);
    await waitFor(() => expectBody(original));
    openConversation(); prompt("기차 안쪽을 보여 주세요.");
    fireEvent.click(screen.getByRole("button", { name: "계속 작성" }));
    fireEvent.click(await screen.findByRole("button", { name: "이어 쓰기 검토 닫기" }));
    expect(screen.queryByLabelText("이어 쓸 문단 검토")).toBeNull();
    expectBody(original);
    fireEvent.click(screen.getByText("작성 대화 1개"));
    fireEvent.click(screen.getByRole("button", { name: "이어 쓸 문단 다시 열기" }));
    fireEvent.change(screen.getByLabelText("이어 쓸 문단 검토"), { target: { value: "출입문이 열렸다." } });
    fireEvent.click(screen.getByRole("button", { name: "대화 기록 지우기" }));
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await screen.findByText("이 브라우저에 저장됨");
    view.unmount();
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expectBody(original));
    openConversation();
    expect(screen.getByLabelText("이어 쓸 문단 검토")).toHaveProperty("value", "출입문이 열렸다.");
    fireEvent.click(screen.getByRole("button", { name: "본문 끝에 추가" }));
    expectBody(original + "\n-----\n출입문이 열렸다.");
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await screen.findByText("이 브라우저에 저장됨");
    expect((await storage.store.read(key)).document).toMatchObject({ conversation: [], bodyRevision: 1,
      generatedText: "", generatedBasisRevision: null, revisions: [{ reason: "ai", body: original }] });
  });

  it("계속 작성 응답을 기다리며 본문을 바꿨다가 되돌려도 이전 제안을 추가할 수 없다", async () => {
    const pending = deferredStoryResult<string>();
    render(<StudioStoryWorkspace scriptInput="원래 문장" onGenerateStory={() => pending.promise} />);
    openConversation(); prompt("다음 문단을 써 주세요.");
    fireEvent.click(screen.getByRole("button", { name: "계속 작성" }));
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "직접 편집" } });
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "원래 문장" } });
    await act(async () => { pending.resolve("늦은 문단"); });
    const add = screen.getByRole("button", { name: "본문 끝에 추가" });
    expect(add.hasAttribute("disabled")).toBe(true);
    fireEvent.click(add);
    expectBody("원래 문장");
  });

  it("빈 원고에서는 계속 작성을 막고 취소한 요청의 늦은 응답은 새 검토안을 덮지 않는다", async () => {
    const pending = deferredStoryResult<string>();
    const generate = vi.fn<(request: StoryGenerationRequest) => Promise<string>>()
      .mockReturnValueOnce(pending.promise).mockResolvedValueOnce("새 문단");
    render(<StudioStoryWorkspace onGenerateStory={generate} />);
    openConversation();
    const next = screen.getByRole("button", { name: "계속 작성" });
    expect(next.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "첫 문장" } });
    fireEvent.click(next);
    fireEvent.click(screen.getByRole("button", { name: "생성 취소" }));
    expect(generate.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    fireEvent.click(next);
    await screen.findByLabelText("이어 쓸 문단 검토");
    await act(async () => { pending.resolve("취소한 문단"); });
    expect(screen.getByLabelText("이어 쓸 문단 검토")).toHaveProperty("value", "새 문단");
    expect(screen.getByText("작성 대화 1개")).toBeTruthy();
    expectBody("첫 문장");
  });

});
