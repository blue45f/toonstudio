// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { StudioComicDraftWorkbench } from "./StudioComicDraftWorkbench";
import { createStudioAiComicDirectorSession, updateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { DEFAULT_STUDIO_COMIC_CREATION_SETTINGS } from "./studio-comic-creation-settings";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import type { StudioComicDraftPlan, planStudioComicDraft } from "./studio-comic-draft-planning";

const seed = () => createStudioAiComicDirectorSession({ id: "draft", title: "역의 편지", storyText: "Page 1\nPanel 1\nDialogue: 주인공: 기다렸어." });
const result: StudioComicDraftPlan = {
  kind: "authored-script", creationSettings: DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, characterDescription: "", provenance: null,
  scenes: layoutScenarioPanels([], 800, 1_280, [{ imagePrompt: "비 오는 역", dialogue: "주인공: 기다렸어.", sourceScript: { version: 1, page: 1, panel: 1, text: "원문" } }]).panels,
};
beforeEach(() => useApp.setState({ userId: "a", sessionToken: "fixture-session-a", authGeneration: 1 }));
afterEach(() => { cleanup(); useApp.setState({ userId: null, sessionToken: null }); vi.restoreAllMocks(); });

it("공용 23화풍·17언어와 원문 유지 선택을 실제 세션 수정에 전달한다", () => {
  const onChange = vi.fn();
  render(<StudioComicDraftWorkbench session={seed()} onChange={onChange} onApply={() => true} />);
  const styles = screen.getByLabelText("화풍 · 23종"); const languages = screen.getByLabelText("AI 대사 언어 · 17개 + 원문 유지");
  expect(styles.querySelectorAll("option")).toHaveLength(23); expect(languages.querySelectorAll("option")).toHaveLength(18);
  fireEvent.change(languages, { target: { value: "vi" } });
  expect(onChange).toHaveBeenLastCalledWith({ creationSettings: { version: 1, artStyleId: "webtoon-clean", dialogueLanguage: "vi" } });
  fireEvent.change(languages, { target: { value: "auto" } });
  expect(onChange).toHaveBeenLastCalledWith({ creationSettings: { version: 1, artStyleId: "webtoon-clean", dialogueLanguage: "auto" } });
});

it("다음 컷 화풍을 바꿔도 이미 검토한 컷의 그림·후보·승인을 유지한다", () => {
  const first = result.scenes[0];
  if (!first) throw Error("컷 fixture 없음");
  const imageDataUrl = "data:image/png;base64,YQ==";
  const image = { id: "approved", imageDataUrl, createdAt: "2026-12-09T10:00:00.000Z", inputFingerprint: "existing" };
  const artwork = { ...first, comicArtStyleId: DEFAULT_STUDIO_COMIC_CREATION_SETTINGS.artStyleId, imageDataUrl,
    imageCandidates: [image], selectedImageCandidateId: image.id, approvedImageCandidateId: image.id, approvalRevision: 3 };
  const session = { ...seed(), scenes: [artwork] };
  const onChange = vi.fn();
  render(<StudioComicDraftWorkbench session={session} onChange={onChange} onApply={() => true} />);
  const style = screen.getByRole<HTMLSelectElement>("combobox", { name: "화풍 · 23종" });
  const newStyle = Array.from(style.options).find(option => option.value !== style.value)?.value;
  if (!newStyle) throw Error("다른 화풍 옵션 없음");
  fireEvent.change(style, { target: { value: newStyle } });
  expect(onChange).toHaveBeenCalledWith({ creationSettings: { ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, artStyleId: newStyle } });
  const next = updateStudioAiComicDirectorSession(session, onChange.mock.calls[0]?.[0]);
  expect(next.scenes[0]).toBe(artwork);
  expect(next.storyText).toBe(session.storyText);
});

it("가져온 컷은 명시 적용 전 기존 세션을 바꾸지 않으며 저장 실패를 완료로 표시하지 않는다", async () => {
  const plan = vi.fn<typeof planStudioComicDraft>().mockResolvedValue(result); const onApply = vi.fn().mockReturnValue(false);
  const onChange = vi.fn(); render(<StudioComicDraftWorkbench session={seed()} plan={plan} onChange={onChange} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  expect(await screen.findByText("원문 가져오기 · AI 호출 없음")).toBeTruthy();
  expect(onApply).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "이 컷 구성 적용" }));
  expect(screen.getByRole("alert").textContent).toContain("원고가 바뀌었어요");
  expect(screen.getByRole("button", { name: "이 컷 구성 적용" })).toBeTruthy();
});

it("기다리는 동안 수정한 원고에 오래된 후보를 적용하지 않는다", async () => {
  let finish: ((value: StudioComicDraftPlan) => void) | undefined;
  const plan = vi.fn<typeof planStudioComicDraft>(() => new Promise(resolve => { finish = resolve; }));
  const session = seed(); const onApply = vi.fn();
  const view = render(<StudioComicDraftWorkbench session={session} plan={plan} onChange={() => {}} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  view.rerender(<StudioComicDraftWorkbench session={{ ...session, storyText: "다른 원고" }} plan={plan} onChange={() => {}} onApply={onApply} />);
  await act(async () => finish?.(result));
  const apply = await screen.findByRole("button", { name: "이 컷 구성 적용" });
  expect(apply.hasAttribute("disabled")).toBe(true); fireEvent.click(apply); expect(onApply).not.toHaveBeenCalled();
});

it.each(["account", "generation", "token"])("인증 경계 %s 변경 후 늦은 모델 응답은 노출되지 않는다", async field => {
  let finish: ((value: StudioComicDraftPlan) => void) | undefined;
  const plan = vi.fn<typeof planStudioComicDraft>(() => new Promise(resolve => { finish = resolve; }));
  render(<StudioComicDraftWorkbench session={seed()} plan={plan} onChange={() => {}} onApply={() => true} />);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  useApp.setState(field === "account" ? { userId: "b" } : field === "generation" ? { authGeneration: 2 } : { sessionToken: "fixture-session-renewed" });
  await act(async () => finish?.(result));
  expect(screen.queryByRole("button", { name: "이 컷 구성 적용" })).toBeNull();
});

it("실패 뒤 원문을 보존하고 사용자의 재시도만 실행한다", async () => {
  const plan = vi.fn<typeof planStudioComicDraft>().mockRejectedValueOnce(Error("연결 실패")).mockResolvedValueOnce(result);
  render(<StudioComicDraftWorkbench session={seed()} plan={plan} onChange={() => {}} onApply={() => true} />);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  expect((await screen.findByRole("alert")).textContent).toContain("연결 실패");
  expect(plan).toHaveBeenCalledTimes(1);
  expect((screen.getByLabelText("이야기 또는 회차 대본") as HTMLTextAreaElement).value).toBe(seed().storyText);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  await waitFor(() => expect(plan).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole("button", { name: "이 컷 구성 적용" })).toBeTruthy();
});

it("취소 뒤 늦은 성공 응답을 후보로 표시하지 않는다", async () => {
  let finish: ((value: StudioComicDraftPlan) => void) | undefined;
  const plan = vi.fn<typeof planStudioComicDraft>(() => new Promise(resolve => { finish = resolve; }));
  render(<StudioComicDraftWorkbench session={seed()} plan={plan} onChange={() => {}} onApply={() => true} />);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  await act(async () => finish?.(result));
  expect(plan.mock.calls[0]?.[1].aborted).toBe(true);
  expect(screen.queryByRole("button", { name: "이 컷 구성 적용" })).toBeNull();
});

it("기존 컷이 있으면 명시 교체와 추가를 분리하고 선택한 적용 모드만 전달한다", async () => {
  const session = { ...seed(), scenes: result.scenes }; const onApply = vi.fn().mockReturnValue(true);
  const plan = vi.fn<typeof planStudioComicDraft>().mockResolvedValue(result);
  render(<StudioComicDraftWorkbench session={session} plan={plan} onChange={() => {}} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  const append = await screen.findByRole("button", { name: "기존 컷 뒤에 추가" });
  expect(screen.getByRole("button", { name: "기존 컷 교체" })).toBeTruthy(); expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(append); expect(onApply).toHaveBeenCalledWith(session, result, "append");
  expect(plan).toHaveBeenCalledOnce();
});

it("합계 24컷을 넘는 추가는 막고 후보 취소는 현재 세션을 건드리지 않는다", async () => {
  const first = result.scenes[0]; if (!first) throw new Error("컷 fixture 없음");
  const session = { ...seed(), scenes: Array.from({ length: 24 }, () => first) }; const onApply = vi.fn();
  render(<StudioComicDraftWorkbench session={session} plan={vi.fn<typeof planStudioComicDraft>().mockResolvedValue(result)} onChange={() => {}} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  expect((await screen.findByRole("button", { name: "기존 컷 뒤에 추가" })).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: "기존 컷 교체" }).hasAttribute("disabled")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "후보 취소" }));
  expect(screen.queryByRole("region", { name: "컷 구성 후보" })).toBeNull(); expect(onApply).not.toHaveBeenCalled();
});

it("후보 표시 후 토큰이 바뀌면 이전 계정의 컷을 적용하지 않는다", async () => {
  const onApply = vi.fn();
  render(<StudioComicDraftWorkbench session={seed()} plan={vi.fn<typeof planStudioComicDraft>().mockResolvedValue(result)} onChange={() => {}} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "컷 구성 검토" }));
  const apply = await screen.findByRole("button", { name: "이 컷 구성 적용" });
  act(() => useApp.setState({ sessionToken: "fixture-renewed" })); fireEvent.click(apply);
  expect(onApply).not.toHaveBeenCalled();
});

it("전개 제안 카드를 선택해 다음 장면만 생성하고 비파괴 append 단독 버튼만 노출한다", async () => {
  const session = { ...seed(), scenes: result.scenes };
  const onApply = vi.fn().mockReturnValue(true);
  const nextPlan: StudioComicDraftPlan = { ...result, kind: "ai", defaultApplyMode: "append", provenance: { provider: "gemini", model: "fixture", transport: "server", promptVersion: 1, createdAt: "2026-12-27T00:00:00.000Z" } };
  const plan = vi.fn<typeof planStudioComicDraft>().mockResolvedValue(nextPlan);
  const proposeBranches = vi.fn().mockResolvedValue({
    branches: [
      { id: "b1", title: "추격전", summary: "골목으로 달린다", beatType: "escalation", directionPrompt: "골목 추격 2컷", tension: "rising" },
      { id: "b2", title: "정체 폭로", summary: "봉투가 열린다", beatType: "twist", directionPrompt: "봉투 공개 2컷", tension: "twist" },
    ],
    provenance: { provider: "gemini", model: "fixture", transport: "server", promptVersion: 1, createdAt: "2026-12-27T00:00:00.000Z" },
  });

  render(<StudioComicDraftWorkbench session={session} plan={plan} proposeBranches={proposeBranches} onChange={() => {}} onApply={onApply} />);
  fireEvent.click(screen.getByRole("button", { name: "전개 제안(2~3갈래)" }));
  await screen.findByText("추격전");
  fireEvent.click(screen.getAllByRole("button", { name: "이 전개로 다음 장면 생성" })[0]!);
  await screen.findByText(/다음 장면 후보예요/);

  expect(plan).toHaveBeenCalledWith(session, expect.any(AbortSignal), undefined, "", 2, undefined, { mode: "next-scene", branchDirection: "골목 추격 2컷" });
  expect(screen.queryByRole("button", { name: "기존 컷 교체" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "기존 컷 뒤에 추가" }));
  expect(onApply).toHaveBeenCalledWith(session, nextPlan, "append");
});
