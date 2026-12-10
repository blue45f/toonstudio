// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace, type StoryGenerationRequest } from "../StudioStoryWorkspace";
import { createStoryWorkspaceDocument } from "../story-workspace-document";
import { deferredStoryResult } from "./story-workspace-test-fixtures";

beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);
function openConversation() { fireEvent.click(screen.getByText("이야기 설정과 생성 요청")); }
function prompt(value: string) { fireEvent.change(screen.getByLabelText("생성 요청"), { target: { value } }); }
function expectBody(value: string) { expect(screen.getByLabelText("스토리 본문")).toHaveProperty("value", value); }

describe("스토리 추가 질문·수정 대화·버전", () => {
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
    expect(screen.getByText("질문·수정 대화 0개")).toBeTruthy(); expectBody("원문");
  });
});
