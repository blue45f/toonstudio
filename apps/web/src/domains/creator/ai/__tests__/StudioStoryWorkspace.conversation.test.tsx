// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace, type StoryGenerationRequest } from "../StudioStoryWorkspace";
import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";
import { createStoryStorageFixture } from "../__fixtures__/story-workspace-storage-fixture";
import { STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { awaitClosingStoryWrite } from "../story-workspace-close";
import { deferredStoryResult } from "./story-workspace-test-fixtures";

const { acquireDatabase } = vi.hoisted(() => ({ acquireDatabase: vi.fn() }));
vi.mock("../story-workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../story-workspace-storage")>();
  return { ...original, storyWorkspaceStorage: original.createStoryWorkspaceStorage({ openDatabase: () => acquireDatabase() }) };
});
vi.mock("../../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: acquireDatabase }));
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

describe("스토리 추가 질문·수정 대화·버전", () => {
  it("캔버스별 편집 컷을 전달하고 이름과 휴지통을 SQLite에서 복원한다", async () => {
    const scope = "canvas-reopen";
    const apply = vi.fn();
    storage.seed(scope, createStoryWorkspaceDocument("첫 원고"));
    const view = render(<StudioStoryWorkspace workspaceId={scope} onApplyScript={apply} />);
    await waitFor(() => expectBody("첫 원고"));
    const cut = () => screen.getByLabelText("C#1 컷 지문 편집");
    const select = () => screen.getByLabelText("현재 캔버스");
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.change(cut(), { target: { value: "직접 고친 컷" } });
    expect(screen.queryByRole("button", { name: "캔버스 복제" })).toBeNull();
    click("캔버스 관리");
    click("캔버스 복제");
    const copy = select();
    if (!(copy instanceof HTMLSelectElement)) throw new Error("캔버스 선택기가 없습니다.");
    const copyId = copy.value;
    expect(copyId).not.toBe("main");
    expect(cut()).toHaveProperty("value", "직접 고친 컷");
    fireEvent.change(cut(), { target: { value: "복사본의 컷" } });
    fireEvent.change(select(), { target: { value: "main" } });
    fireEvent.click(screen.getByTestId("tg-apply-split-cuts-to-storyboard-btn"));
    expect(apply).toHaveBeenCalledWith("[C#1] 직접 고친 컷");
    fireEvent.click(screen.getByText(/^이름 변경 · 휴지통/u));
    fireEvent.change(screen.getByLabelText("캔버스 이름"), { target: { value: "초고" } });
    click("이름 변경"); click("휴지통으로 이동");
    expect(cut()).toHaveProperty("value", "복사본의 컷");
    click("지금 저장");
    await screen.findByText("이 브라우저에 저장됨");
    view.unmount();
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(select()).toHaveProperty("value", copyId));
    click("캔버스 관리");
    fireEvent.click(screen.getByText(/^이름 변경 · 휴지통/u));
    click("초고 복구");
    fireEvent.change(select(), { target: { value: "main" } });
    expect(cut()).toHaveProperty("value", "직접 고친 컷");
  });

  it("작성 도중 새 캔버스로 이동하면 이전 요청의 답변이 섞이지 않는다", async () => {
    const pending = deferredStoryResult<string>();
    render(<StudioStoryWorkspace scriptInput="원래 문장" onGenerateStory={() => pending.promise} />);
    openConversation();
    fireEvent.click(screen.getByRole("button", { name: "계속 작성" }));
    fireEvent.click(screen.getByRole("button", { name: "캔버스 관리" }));
    fireEvent.click(screen.getByRole("button", { name: "새 캔버스" }));
    await act(async () => { pending.resolve("늦은 문단"); });
    expectBody("");
    expect(screen.queryByLabelText("이어 쓸 문단 검토")).toBeNull();
    fireEvent.change(screen.getByLabelText("현재 캔버스"), { target: { value: "main" } });
    expectBody("원래 문장");
    expect(screen.queryByLabelText("이어 쓸 문단 검토")).toBeNull();
  });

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
    expect(screen.getByLabelText("제작 방식 공개")).toHaveProperty("value", "ai_assisted");
    expect(screen.getByLabelText("C#1 컷 지문 편집")).toHaveProperty("value", "직접 편집한 컷");
    expect(transfer.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByLabelText("이어 쓸 문단 검토")).toBeNull();
    fireEvent.click(screen.getByText("본문 버전과 복원"));
    fireEvent.click(screen.getByText(/^1번 본문 ·/u));
    fireEvent.click(screen.getByRole("button", { name: "1번 본문 버전 복원" }));
    expectBody(original);
    expect(transfer.hasAttribute("disabled")).toBe(false);
  });

  it("이어 쓰기 검토를 닫고 대화에서 다시 연 뒤 기록을 지워도 SQLite에서 추가 방식과 작품 연결을 복원한다", async () => {
    const scope = "continuation-reopen";
    const key = storyWorkspaceStorageKey(scope); if (!key) throw new Error("저장 키가 없습니다.");
    const cloudBinding = { actorId: "user-a", workId: "work-a", revision: 3 };
    const original = "[C#1] 역에 도착했다.";
    storage.seed(scope, { ...createStoryWorkspaceDocument(original), cloudBinding });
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
    expect((await storage.store.read(key)).document).toMatchObject({ cloudBinding, conversation: [], bodyRevision: 1,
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

  it("추가 질문은 본문을 바꾸지 않고 다음 요청에 실제 대화를 넘긴다", async () => {
    const generate = vi.fn<(request: StoryGenerationRequest) => Promise<string>>().mockResolvedValue("갈등을 먼저 보여 주세요.");
    render(<StudioStoryWorkspace scriptInput="작성자의 원문" onGenerateStory={generate} />);
    openConversation(); prompt("갈등을 어떻게 보여 줄까요?");
    fireEvent.click(screen.getByRole("button", { name: "추가 질문" }));
    await waitFor(() => expect(screen.getByText("갈등을 먼저 보여 주세요.")).toBeTruthy());
    expectBody("작성자의 원문"); expect(screen.queryByLabelText("생성 결과 검토")).toBeNull();
    prompt("그 답변을 반영해 고쳐 주세요.");
    fireEvent.click(screen.getByRole("button", { name: "수정 요청" }));
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    expect(generate.mock.calls[1]?.[0]).toMatchObject({ intent: "revise", canvasText: "작성자의 원문",
      conversation: [expect.objectContaining({ prompt: "갈등을 어떻게 보여 줄까요?", response: "갈등을 먼저 보여 주세요." })] });
  });

  it("수정안의 명시 적용 전에 원문을 보존하고 복원할 수 있으며 AI 제작 표시에 반영한다", async () => {
    render(<StudioStoryWorkspace scriptInput="원래 본문" onGenerateStory={async () => "고친 본문"} />);
    openConversation(); prompt("고쳐 주세요."); fireEvent.click(screen.getByRole("button", { name: "수정 요청" }));
    await waitFor(() => expect(screen.getByLabelText("생성 결과 검토")).toHaveProperty("value", "고친 본문"));
    expectBody("원래 본문");
    fireEvent.click(screen.getByRole("button", { name: "검토한 결과로 본문 바꾸기" }));
    expectBody("고친 본문"); expect(screen.getByLabelText("제작 방식 공개")).toHaveProperty("value", "ai_assisted");
    fireEvent.click(screen.getByText("본문 버전과 복원"));
    fireEvent.click(screen.getByText(/^1번 본문 ·/u));
    fireEvent.click(screen.getByRole("button", { name: "1번 본문 버전 복원" }));
    expectBody("원래 본문");
    expect(screen.getByText(/^2번 본문 ·/u)).toBeTruthy();
  });

  it("추가 질문과 보관한 본문 버전을 SQLite에 저장하고 다시 열어 복원한다", async () => {
    const scope = "user-a:conversation-reopen";
    const key = storyWorkspaceStorageKey(scope); if (!key) throw new Error("저장 키가 없습니다.");
    storage.seed(scope, createStoryWorkspaceDocument("보관할 첫 본문"));
    const view = render(<StudioStoryWorkspace workspaceId={scope} onGenerateStory={async () => "대화에만 보관할 답변"} />);
    await waitFor(() => expectBody("보관할 첫 본문"));
    openConversation(); prompt("본문을 바꾸지 않는 질문");
    fireEvent.click(screen.getByRole("button", { name: "추가 질문" }));
    await screen.findByText("대화에만 보관할 답변");
    fireEvent.click(screen.getByText("본문 버전과 복원"));
    fireEvent.click(screen.getByRole("button", { name: "현재 본문 버전 보관" }));
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "저장할 현재 본문" } });
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await screen.findByText("이 브라우저에 저장됨");
    const snapshot = await storage.store.read(key);
    expect(snapshot.document).toMatchObject({
      version: 2, canvasText: "저장할 현재 본문", bodyRevision: 1, prompt: "본문을 바꾸지 않는 질문",
      conversation: [{ intent: "question", prompt: "본문을 바꾸지 않는 질문", response: "대화에만 보관할 답변", basisRevision: 0 }],
      revisions: [{ body: "보관할 첫 본문", reason: "manual" }],
    });
    expect(localStorage.getItem(key)).toBeNull();
    view.unmount();
    render(<StudioStoryWorkspace workspaceId={scope} scriptInput="새 화면의 초기 대본" />);
    await waitFor(() => expectBody("저장할 현재 본문"));
    openConversation();
    expect(screen.getByLabelText("생성 요청")).toHaveProperty("value", "본문을 바꾸지 않는 질문");
    expect(screen.getByText("작성 대화 1개")).toBeTruthy();
    expect(screen.getByText("대화에만 보관할 답변")).toBeTruthy();
    fireEvent.click(screen.getByText("본문 버전과 복원"));
    fireEvent.click(screen.getByText(/^1번 본문 ·/u));
    fireEvent.click(screen.getByRole("button", { name: "1번 본문 버전 복원" }));
    expectBody("보관할 첫 본문");
    expect(screen.getByText(/^2번 본문 ·/u)).toBeTruthy();
  });

  it("AI 응답 대기 중 본문 ABA 편집이 있으면 수정안 적용을 막는다", async () => {
    const response = deferredStoryResult<string>();
    render(<StudioStoryWorkspace scriptInput="원문" onGenerateStory={() => response.promise} />);
    openConversation(); prompt("수정해 주세요."); fireEvent.click(screen.getByRole("button", { name: "수정 요청" }));
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "직접 편집" } });
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "원문" } });
    await act(async () => { response.resolve("늦게 도착한 수정안"); });
    expect(screen.getByRole("button", { name: "검토한 결과로 본문 바꾸기" }).hasAttribute("disabled")).toBe(true);
    expectBody("원문");
  });

  it("백업을 연 뒤 이전 AI 응답은 새 본문과 대화에 추가하지 않는다", async () => {
    const response = deferredStoryResult<string>();
    let signal: AbortSignal | undefined;
    render(<StudioStoryWorkspace scriptInput="원문" onGenerateStory={(request) => { signal = request.signal; return response.promise; }} />);
    openConversation(); prompt("수정해 주세요."); fireEvent.click(screen.getByRole("button", { name: "수정 요청" }));
    const file = new File(["{}"], "backup.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify(createStoryWorkspaceDocument("새 백업 본문")) });
    fireEvent.change(screen.getByLabelText("백업 열기"), { target: { files: [file] } });
    await waitFor(() => expectBody("새 백업 본문"));
    expect(signal?.aborted).toBe(true);
    await act(async () => { response.resolve("이전 문서의 응답"); });
    expect(screen.queryByText("이전 문서의 응답")).toBeNull(); expectBody("새 백업 본문");
  });

  it("실패한 AI 요청을 대화 성공으로 남기지 않는다", async () => {
    render(<StudioStoryWorkspace scriptInput="원문" onGenerateStory={async () => { throw new Error("AI 연결 실패"); }} />);
    openConversation(); prompt("질문"); fireEvent.click(screen.getByRole("button", { name: "추가 질문" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("AI 연결 실패"));
    expect(screen.getByText("작성 대화 0개")).toBeTruthy(); expectBody("원문");
  });
});
