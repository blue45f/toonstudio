// @vitest-environment jsdom
import "../../planning/__tests__/planning-device-database";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { createStudioAiComicDirectorSession } from "../../ai/studio-ai-comic-director-session";
import { readDirectorDeviceDraft, writeDirectorDeviceDraft } from "../../ai/studio-director-device-draft";
import { layoutScenarioPanels } from "../../workspace/scenario-layout";
import { resolveStudioRoute } from "../studio-route-manifest";
import { StudioAiComicDirectorRoute } from "./StudioAiComicDirectorRoute";

it("검토한 컷을 추가하면 연출 단계에서 저장된 페이지와 대사를 확인하고 같은 원고로 돌아간다", async () => {
  const id = "chapter-draft";
  const pathname = "/studio/compose/" + id;
  const resolution = resolveStudioRoute({ pathname });
  if (resolution.kind !== "composition") throw Error("대본 제작 경로가 없습니다.");
  const storyText = "Page 2\nPanel 1\nDialogue: 서하: 돌아왔어.\nPage 4\nPanel 1\nDialogue: 다온: 여기야.";
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=";
  const initial = layoutScenarioPanels([], 800, 1_280, [{ imagePrompt: "기존 그림", dialogue: "민수: 안녕." }]).panels[0];
  if (!initial) throw Error("기존 컷을 만들지 못했습니다.");
  const existing = { ...initial, imageDataUrl: png, approvedImageCandidateId: "approved-cut", approvalRevision: 2 };
  const seed = { ...createStudioAiComicDirectorSession({ id, storyText, scenes: [existing] }), stage: "brief" as const };
  const { userId, authGeneration, sessionToken } = useApp.getState();
  const requests = vi.spyOn(globalThis, "fetch");
  useApp.setState({ userId: null, authGeneration: authGeneration + 1, sessionToken: null });
  const open = () => render(<MemoryRouter initialEntries={[pathname]}><StudioAiComicDirectorRoute resolution={resolution} /></MemoryRouter>);
  try {
    await writeDirectorDeviceDraft(id, null, JSON.stringify(seed), null);
    const view = open();
    const prepare = await screen.findByRole("button", { name: "컷 구성 검토" });
    await waitFor(() => expect(prepare.hasAttribute("disabled")).toBe(false));
    fireEvent.click(prepare);
    expect(await screen.findByRole("region", { name: "컷 구성 후보" })).toBeTruthy();
    expect((await readDirectorDeviceDraft(id, null)).session?.scenes).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "기존 컷 뒤에 추가" }));
    expect(await screen.findByRole("heading", { name: "컷 연출 준비" })).toBeTruthy();
    await waitFor(async () => {
      const { session } = await readDirectorDeviceDraft(id, null);
      expect(session).toMatchObject({ stage: "direction", storyText });
      expect(session?.scenes).toHaveLength(3);
      expect(session?.scenes[0]).toMatchObject(existing);
    });
    view.unmount();

    open();
    const panels = await screen.findByRole("list", { name: "컷 구성 미리보기" });
    expect(within(panels).getAllByRole("listitem")).toHaveLength(3);
    expect(within(panels).getByText("원고 2페이지 · 1컷")).toBeTruthy();
    expect(within(panels).getByText("원고 4페이지 · 1컷")).toBeTruthy();
    expect(within(panels).getByRole("img", { name: "선택한 컷 그림" }).getAttribute("src")).toBe(png);
    const dialogue = within(panels).getByText("다온: 여기야.");
    const summary = dialogue.closest("details")?.querySelector("summary");
    if (!summary) throw Error("대사를 여는 동작이 없습니다.");
    fireEvent.click(summary);
    expect(dialogue.closest("details")?.open).toBe(true);
    const back = screen.getByRole("button", { name: "대본으로 돌아가기" });
    await waitFor(() => expect(back.hasAttribute("disabled")).toBe(false));
    fireEvent.click(back);
    expect((await screen.findByLabelText<HTMLTextAreaElement>("이야기 또는 회차 대본")).value).toBe(storyText);
    // 게스트의 기기 원고를 열거나 다시 불러올 때 인증 전용 세션을 조회·생성하면 안 된다.
    const sessionRequests = requests.mock.calls.filter(([input]) => {
      const url = typeof input === "string" ? input : "url" in input ? input.url : input.href;
      return new URL(url, "https://www.toonstudio.cloud").pathname.startsWith("/api/studio-ai/comic-director/sessions");
    });
    expect(sessionRequests).toHaveLength(0);
  } finally {
    requests.mockRestore();
    cleanup();
    useApp.setState({ userId, authGeneration, sessionToken });
  }
});
