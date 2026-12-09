// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { createStudioAiComicDirectorSession } from "../studio-ai-comic-director-session";
import { readDirectorDeviceDraft } from "../studio-director-device-draft";
import { StudioCharacterCanonGallery } from "./StudioCharacterCanonGallery";
import { buildCharacterCanonSheet, type CanonPanelUsage } from "./studio-character-canon";

vi.mock("../studio-director-device-draft", () => ({ readDirectorDeviceDraft: vi.fn() }));

const sheet = buildCharacterCanonSheet({
  name: "하린", appearance: "은발", outfit: "남색 교복", tags: [],
  referenceImage: null, referenceSource: null, referenceLabel: null,
}, { id: "sheet-a", now: "2026-12-09T00:00:00.000Z" });
const usage: CanonPanelUsage = {
  id: "usage-a", characterId: sheet.id, sessionId: "session-a", sessionLabel: "첫 회차",
  panelIndex: 0, panelSummary: "문을 여는 장면", injectedAt: "2026-12-09T00:00:00.000Z",
};
const original = useApp.getState();

function stored(image: string | null) {
  const session = createStudioAiComicDirectorSession({ id: usage.sessionId, scenes: [{
    frame: { x: 0, y: 0, width: 640, height: 480 }, bubbles: [],
    beatType: "setup", summary: "문을 연다", imagePrompt: "문을 연다", dialogue: "", aspect: "landscape",
    ...(image ? { imageDataUrl: image } : {}),
  }] });
  return { raw: JSON.stringify(session), session };
}

function pendingRead() {
  let complete: (value: Awaited<ReturnType<typeof readDirectorDeviceDraft>>) => void = () => undefined;
  const promise = new Promise<Awaited<ReturnType<typeof readDirectorDeviceDraft>>>((resolve) => { complete = resolve; });
  return { promise, complete };
}

function gallery(record = usage) {
  return <StudioCharacterCanonGallery sheets={[sheet]} usageForCharacter={() => [record]}
    activeId={sheet.id} onActiveChange={() => undefined} locale="ko" />;
}

beforeEach(() => {
  vi.resetAllMocks();
  useApp.setState({ userId: "actor-a", sessionToken: "session-a", authGeneration: 1 });
});
afterEach(() => {
  cleanup();
  useApp.setState({ userId: original.userId, sessionToken: original.sessionToken, authGeneration: original.authGeneration });
  localStorage.clear();
});

describe("계정별 캐릭터 생성 갤러리", () => {
  it("현재 계정의 기기 초안을 읽고 전역 localStorage 사본은 사용하지 않는다", async () => {
    localStorage.setItem("toonspectrum:studio-ai-comic-director:session-a", JSON.stringify(stored("data:image/png;base64,legacy").session));
    vi.mocked(readDirectorDeviceDraft).mockResolvedValue(stored("data:image/png;base64,owned"));
    render(gallery());
    expect((await screen.findByRole("img", { name: /생성된 패널 이미지|Generated panel image/u })).getAttribute("src"))
      .toBe("data:image/png;base64,owned");
    expect(readDirectorDeviceDraft).toHaveBeenCalledWith("session-a", "actor-a");
  });

  it("계정을 바꾸면 이전 이미지가 즉시 숨겨지고 늦은 응답도 새 계정에 나타나지 않는다", async () => {
    const oldRead = pendingRead();
    const newRead = pendingRead();
    vi.mocked(readDirectorDeviceDraft).mockReturnValueOnce(oldRead.promise).mockReturnValueOnce(newRead.promise);
    render(gallery());
    act(() => useApp.setState({ userId: "actor-b", sessionToken: "session-b", authGeneration: 2 }));
    await act(async () => { oldRead.complete(stored("data:image/png;base64,old-owner")); });
    expect(screen.queryByRole("img", { name: /생성된 패널 이미지|Generated panel image/u })).toBeNull();
    await act(async () => { newRead.complete(stored("data:image/png;base64,new-owner")); });
    expect(screen.getByRole("img", { name: /생성된 패널 이미지|Generated panel image/u }).getAttribute("src"))
      .toBe("data:image/png;base64,new-owner");
    expect(readDirectorDeviceDraft).toHaveBeenLastCalledWith("session-a", "actor-b");
  });

  it("같은 계정으로 다시 로그인해도 이전 세대의 응답을 표시하지 않는다", async () => {
    const oldRead = pendingRead();
    const newRead = pendingRead();
    vi.mocked(readDirectorDeviceDraft).mockReturnValueOnce(oldRead.promise).mockReturnValueOnce(newRead.promise);
    render(gallery());
    act(() => useApp.setState({ sessionToken: "session-a-renewed", authGeneration: 3 }));
    await act(async () => { newRead.complete(stored("data:image/png;base64,current-login")); });
    await act(async () => { oldRead.complete(stored("data:image/png;base64,previous-login")); });
    expect(screen.getByRole("img", { name: /생성된 패널 이미지|Generated panel image/u }).getAttribute("src"))
      .toBe("data:image/png;base64,current-login");
  });

  it("이미지가 표시된 상태에서 계정을 바꾸면 새 읽기가 끝나기 전에도 이전 이미지를 지운다", async () => {
    vi.mocked(readDirectorDeviceDraft).mockResolvedValueOnce(stored("data:image/png;base64,previous"))
      .mockReturnValueOnce(pendingRead().promise);
    render(gallery());
    await screen.findByRole("img", { name: /생성된 패널 이미지|Generated panel image/u });
    act(() => useApp.setState({ userId: "actor-b", authGeneration: 2 }));
    expect(screen.queryByRole("img", { name: /생성된 패널 이미지|Generated panel image/u })).toBeNull();
  });

  it.each(["missing", "unavailable"] as const)("기기 이미지가 %s여도 캐릭터 사용 기록을 유지한다", async (kind) => {
    if (kind === "missing") vi.mocked(readDirectorDeviceDraft).mockResolvedValue({ raw: null, session: null });
    else vi.mocked(readDirectorDeviceDraft).mockRejectedValue(new Error("device storage unavailable"));
    render(gallery());
    await screen.findByText(/이 기기에 저장된 이미지가 없어요|This image is not saved on this device/u);
    expect(screen.getByText("문을 여는 장면")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /생성된 패널 이미지|Generated panel image/u })).toBeNull();
  });

  it("다른 컷으로 전환하면 이전 컷의 지연 결과를 표시하지 않는다", async () => {
    const previous = pendingRead();
    vi.mocked(readDirectorDeviceDraft).mockReturnValueOnce(previous.promise).mockResolvedValueOnce(stored(null));
    const view = render(gallery());
    view.rerender(gallery({ ...usage, panelIndex: 1 }));
    await screen.findByText(/이 기기에 저장된 이미지가 없어요|This image is not saved on this device/u);
    await act(async () => { previous.complete(stored("data:image/png;base64,wrong-panel")); });
    expect(screen.queryByRole("img", { name: /생성된 패널 이미지|Generated panel image/u })).toBeNull();
  });
});
