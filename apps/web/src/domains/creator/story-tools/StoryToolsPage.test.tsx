// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";
import { records, writeDevice } from "../planning/__tests__/planning-device-database";
import { readDirectorDeviceDraft } from "../ai/studio-director-device-draft";
import { readLegacyStoryToolHistory, storyToolHistoryKey } from "./story-tool-history";
import { StoryToolsPage } from "./StoryToolsPage";

const fixture = vi.hoisted(() => ({ complete: vi.fn(), api: vi.fn() }));
vi.mock("../studio-server-ai-client", () => ({ completeAutomaticFreeText: fixture.complete }));
vi.mock("../ai/studio-ai-comic-director-api", () => ({ createStudioAiComicDirectorApiClient: fixture.api }));
vi.mock("@/shared/lib/store", async () => {
  const { create } = await import("zustand");
  return { useApp: create<{ userId: string | null }>(() => ({ userId: null })) };
});

function seedResult(content: string, actorId: string | null = null) {
  localStorage.setItem(storyToolHistoryKey(actorId), JSON.stringify({ schema: 1, entries: [{
    id: "saved-result", toolId: "scripts-comic", language: "ko", inputs: { premise: "달빛 서점" },
    content, createdAt: "2026-12-09T00:00:00.000Z",
  }] }));
}

function DraftArrival() {
  const { sessionId } = useParams();
  return <output data-testid="compose-session">{sessionId}</output>;
}

function renderPage() {
  return render(<MemoryRouter initialEntries={["/studio/story-tools"]}><Routes>
    <Route path="/studio/story-tools" element={<StoryToolsPage />} />
    <Route path="/studio/compose/:sessionId" element={<DraftArrival />} />
  </Routes></MemoryRouter>);
}

function holdNextWrite() {
  let finish: (() => void) | undefined;
  writeDevice.mockImplementationOnce((key: string, value: string) => new Promise<void>(resolve => {
    finish = () => { records.set(key, value); resolve(); };
  }));
  return () => {
    if (!finish) throw new Error("저장 요청이 시작되지 않았어요.");
    finish();
  };
}

async function arrivedDraft() {
  const id = (await screen.findByTestId("compose-session")).textContent;
  if (!id) throw new Error("만화 작업대 세션 주소가 없어요.");
  return readDirectorDeviceDraft(id);
}

beforeEach(() => {
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
  useApp.setState({ userId: null });
  fixture.complete.mockReset();
  fixture.api.mockReset();
  writeDevice.mockImplementation(async (key: string, value: string) => { records.set(key, value); });
});
afterEach(cleanup);

describe("집필 결과에서 새 만화 작업대 열기", () => {
  it("기기 저장이 끝나야 이동하고 중복 클릭·서버 승격 없이 원문과 기존 결과를 보존한다", async () => {
    const text = "Page 1\nPanel 1\n배경: 달빛 서점.\n다온: 이 책에는  우리 이야기가 적혀 있어.";
    seedResult(text);
    const finish = holdNextWrite();
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "대본에 사용" }));
    await waitFor(() => expect(writeDevice).toHaveBeenCalledOnce());
    const saving = screen.getByRole("button", { name: "대본 저장 중…" });
    expect((saving as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(saving);
    expect(writeDevice).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("compose-session")).toBeNull();
    await act(async () => finish());
    const saved = await arrivedDraft();
    expect(saved.session).toMatchObject({ storyText: text, stage: "brief", workId: null, remixSourceWorkId: null, scenes: [], approval: null });
    expect(JSON.parse(saved.raw ?? "{}").localCheckpoint).toEqual({ dirty: true, remoteRevision: null });
    expect(readLegacyStoryToolHistory().entries[0]?.content).toBe(text);
    expect(useApp.getState().userId).toBeNull();
    expect(fixture.api).not.toHaveBeenCalled();
    expect(fixture.complete).not.toHaveBeenCalled();
  });

  it("12,000자를 넘는 결과는 자르거나 저장하지 않고 원문을 유지하며 오류를 알린다", () => {
    const text = "가".repeat(12_001);
    seedResult(text);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "대본에 사용" }));
    expect(screen.getByRole("alert").textContent).toContain("12,000자");
    expect((screen.getByRole("textbox", { name: "생성된 초안" }) as HTMLTextAreaElement).value).toBe(text);
    expect(writeDevice).not.toHaveBeenCalled();
    expect(screen.queryByTestId("compose-session")).toBeNull();
    expect(readLegacyStoryToolHistory().entries[0]?.content).toBe(text);
  });

  it("저장 실패 후 결과를 유지하고 AI를 재호출하지 않고 저장을 다시 시도한다", async () => {
    seedResult("저장 실패에도 남아 있는 대본");
    writeDevice.mockRejectedValueOnce(new Error("기기 저장 공간 부족"));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "대본에 사용" }));
    expect((await screen.findByRole("alert")).textContent).toContain("기기에 저장하지 못했어요");
    expect(screen.getByDisplayValue("저장 실패에도 남아 있는 대본")).toBeTruthy();
    expect(screen.queryByTestId("compose-session")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "대본에 사용" }));
    expect((await arrivedDraft()).session?.storyText).toBe("저장 실패에도 남아 있는 대본");
    expect(writeDevice).toHaveBeenCalledTimes(2);
    expect(fixture.complete).not.toHaveBeenCalled();
  });

  it("계정 A의 늦은 저장 완료가 B를 이전 대본으로 이동시키지 않는다", async () => {
    useApp.setState({ userId: "writer-a" });
    seedResult("A의 비공개 초안", "writer-a");
    seedResult("B의 초안", "writer-b");
    const finish = holdNextWrite();
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "대본에 사용" }));
    await waitFor(() => expect(writeDevice).toHaveBeenCalledOnce());
    act(() => useApp.setState({ userId: "writer-b" }));
    expect(screen.queryByDisplayValue("A의 비공개 초안")).toBeNull();
    expect(screen.getByDisplayValue("B의 초안")).toBeTruthy();
    await act(async () => finish());
    expect(screen.queryByTestId("compose-session")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "대본에 사용" }));
    expect((await arrivedDraft()).session?.storyText).toBe("B의 초안");
    expect(readLegacyStoryToolHistory("writer-a").entries[0]?.content).toBe("A의 비공개 초안");
    expect(fixture.api).not.toHaveBeenCalled();
  });
});
