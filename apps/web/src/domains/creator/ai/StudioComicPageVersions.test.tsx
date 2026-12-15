// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { layoutScenarioPanels, type ScenarioPreviewItem } from "../workspace/scenario-layout";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { appendScenarioImageCandidate, scenarioImageInputFingerprint, scenarioImageReferenceSignature } from "./studio-scenario-candidate-workflow";
import { StudioComicPageVersions, type StudioComicPageVersionsProps } from "./StudioComicPageVersions";

function seed() {
  const scenes = layoutScenarioPanels([], 800, 1_280, [
    { imagePrompt: "역", dialogue: "주인공: 기다렸어.", sourceScript: { version: 1, page: 1, panel: 1, text: "첫 컷 원문" } },
    { imagePrompt: "편지", dialogue: "(정적)", sourceScript: { version: 1, page: 1, panel: 2, text: "둘째 컷 원문" } },
    { imagePrompt: "낮", dialogue: "주인공: 가자.", sourceScript: { version: 1, page: 2, panel: 1, text: "다음 페이지 원문" } },
  ]).panels.map((scene, index) => {
    let next: ScenarioPreviewItem = scene;
    for (const [offset, generationBatchId] of ["old", "new"].entries()) next = appendScenarioImageCandidate(next, {
      id: `${generationBatchId}-${index}`, generationBatchId, imageDataUrl: `data:image/png;base64,${btoa(`${generationBatchId}-${index}`)}`,
      inputFingerprint: scenarioImageInputFingerprint(scene, scenarioImageReferenceSignature([])), createdAt: `2026-12-0${offset + 1}T10:00:00.000Z`,
    });
    return next;
  });
  return { ...createStudioAiComicDirectorSession({ id: "page-version-ui", storyText: "원문" }), scenes };
}
beforeEach(() => useApp.setState({ userId: "a", authGeneration: 1, sessionToken: "fixture-a" }));
afterEach(() => { cleanup(); useApp.setState({ userId: null, authGeneration: 0, sessionToken: null }); });

it("현재 페이지 전체를 기존 제작 검토로 전달하고 버전 미리보기 전에는 원고를 바꾸지 않는다", () => {
  const session = seed(); const onGenerate = vi.fn(); const onApply = vi.fn<StudioComicPageVersionsProps["onApply"]>().mockReturnValue(true);
  render(<StudioComicPageVersions session={session} onGenerate={onGenerate} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "페이지 1 다시 제작 검토" }));
  expect(onGenerate).toHaveBeenCalledExactlyOnceWith([0, 1]);
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "페이지 1 버전 2 검토" }));
  const preview = screen.getByRole("region", { name: "이전 페이지 버전 검토" });
  expect(within(preview).getAllByRole("img")).toHaveLength(2);
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "버전 검토 취소" }));
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "페이지 1 버전 2 검토" }));
  fireEvent.click(screen.getByRole("button", { name: "이 페이지 버전으로 복귀" }));
  expect(onApply).toHaveBeenCalledOnce();
  expect(onApply.mock.calls[0]?.[0]).toBe(session);
  const scenes = onApply.mock.calls[0]?.[1];
  if (!scenes) throw Error("복귀한 컷 누락");
  expect(scenes[0]?.selectedImageCandidateId).toBe("old-0");
  expect(scenes[1]?.selectedImageCandidateId).toBe("old-1");
  expect(scenes[2]).toBe(session.scenes[2]);
  expect(screen.getByRole("status").textContent).toContain("다시 검수");
});

it("미리보기 뒤 세션이 수정되면 복귀를 거절하고 현재 원고를 보존한다", () => {
  const session = seed(); const onApply = vi.fn<StudioComicPageVersionsProps["onApply"]>(); const onGenerate = vi.fn();
  const view = render(<StudioComicPageVersions session={session} onGenerate={onGenerate} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "페이지 1 버전 2 검토" }));
  view.rerender(<StudioComicPageVersions session={{ ...session, storyText: "작가가 새로 수정한 대사" }} onGenerate={onGenerate} onApply={onApply} />);
  const restore = screen.getByRole("button", { name: "이 페이지 버전으로 복귀" });
  expect(restore.hasAttribute("disabled")).toBe(true);
  fireEvent.click(restore);
  expect(onApply).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toContain("원고가 바뀌었어요");
});

it.each(["account", "generation", "token"])("인증 경계 %s가 바뀌면 기존 미리보기로 복귀하지 않는다", async field => {
  const onApply = vi.fn<StudioComicPageVersionsProps["onApply"]>();
  render(<StudioComicPageVersions session={seed()} onGenerate={() => {}} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "페이지 1 버전 2 검토" }));
  await act(async () => useApp.setState(field === "account" ? { userId: "b" } : field === "generation" ? { authGeneration: 2 } : { sessionToken: "fixture-renewed" }));
  expect(screen.queryByRole("region", { name: "이전 페이지 버전 검토" })).toBeNull();
  expect(onApply).not.toHaveBeenCalled();
});

it("부모 작업 중이면 제작·복귀를 막고 실패한 적용은 성공으로 표시하지 않는다", () => {
  const session = seed(); const onApply = vi.fn<StudioComicPageVersionsProps["onApply"]>().mockReturnValue(false); const onGenerate = vi.fn();
  const view = render(<StudioComicPageVersions session={session} onGenerate={onGenerate} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "페이지 1 버전 2 검토" }));
  view.rerender(<StudioComicPageVersions session={session} disabled onGenerate={onGenerate} onApply={onApply} />);
  expect(screen.getByRole("button", { name: "페이지 1 다시 제작 검토" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "이 페이지 버전으로 복귀" }));
  expect(onApply).not.toHaveBeenCalled();
  view.rerender(<StudioComicPageVersions session={session} onGenerate={onGenerate} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "이 페이지 버전으로 복귀" }));
  expect(screen.getByRole("alert").textContent).toContain("원고가 바뀌었어요");
  expect(screen.queryByText(/초안에 반영했어요/)).toBeNull();
  expect(screen.getByRole("region", { name: "이전 페이지 버전 검토" })).toBeTruthy();
});

it("묶음 기록이 없는 이전 후보는 컷별 검수 안내를 표시한다", () => {
  const source = seed();
  const legacy = { ...source, scenes: source.scenes.map(scene => ({ ...scene, imageCandidates: scene.imageCandidates?.map(candidate => ({ ...candidate, generationBatchId: undefined })) })) };
  render(<StudioComicPageVersions session={legacy} onGenerate={() => {}} onApply={() => true} />);
  expect(screen.queryByRole("button", { name: /버전 .* 검토/ })).toBeNull();
  expect(screen.getByText(/묶음 기록이 없는 이전 그림/)).toBeTruthy();
  expect(screen.getAllByText("현재 제작 기준과 맞는 완성된 페이지 버전이 아직 없어요.")).toHaveLength(2);
});
