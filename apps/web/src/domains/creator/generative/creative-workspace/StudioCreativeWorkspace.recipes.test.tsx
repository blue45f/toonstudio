// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import type { CreativeGenerationCandidate, CreativeGenerationOutcome, CreativeGenerationRequest } from "./creative-generation";
import { creativeRecipeResults } from "./creative-recipe-results";
import type { CreativeScope } from "./creative-workspace-model";
import type { CreativeWorkspaceRepository } from "./creative-workspace-storage";
import { StudioCreativeWorkspace } from "./StudioCreativeWorkspace";

const state = vi.hoisted(() => ({
  generate: vi.fn(), ownerId: "owner-a", generation: 1, sessionToken: "fixture-session-a",
  listeners: new Set<() => void>(), settings: new Set<() => void>(),
  routes: [] as UserAiResolvedConnection[], downloads: [] as { href: string; filename: string }[],
  ko: (ko: string, _en: string) => ko,
  snapshot: { revision: 1, configuration: { version: 1 as const, connections: [], assignments: { text: null, image: null, inference: null, "three-d": null } } },
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => state.ko,
  translateBilingualPair: (_scope: string, ko: string) => ko,
}));
vi.mock("@/shared/ai/user-ai-store", () => ({
  useUserAi: () => state.snapshot,
  getUserAiSnapshot: () => state.snapshot,
  subscribeUserAi: (listener: () => void) => { state.settings.add(listener); return () => state.settings.delete(listener); },
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: { subscribe: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); } },
}));
vi.mock("../../ai/studio-comic-auth-scope", () => ({
  captureStudioComicAuthScope: () => ({ userId: state.ownerId, authGeneration: state.generation, sessionToken: state.sessionToken }),
  studioComicAuthScopeIsCurrent: (owner: AuthScope) => owner.userId === state.ownerId
    && owner.authGeneration === state.generation && owner.sessionToken === state.sessionToken,
  abortOnStudioComicAuthScopeChange: (owner: AuthScope, controller: AbortController) => {
    const check = () => {
      if (owner.userId !== state.ownerId || owner.authGeneration !== state.generation || owner.sessionToken !== state.sessionToken) controller.abort();
    };
    state.listeners.add(check); check();
    return () => state.listeners.delete(check);
  },
}));
vi.mock("../../ai/studio-ai-personal-image-route", () => ({ studioPersonalImageRoutes: () => state.routes }));
vi.mock("./creative-generation", async (importOriginal) => ({
  ...await importOriginal<typeof import("./creative-generation")>(),
  generateCreativeCandidates: state.generate,
}));
vi.mock("./creative-workspace-storage", () => ({
  creativeWorkspaceRepository: { load: vi.fn(), save: vi.fn() },
}));
// 그래프 화면·실행기·생성 어댑터는 실제 제품이다. 관계없는 무거운 형제 화면만 제외한다.
vi.mock("./CreativeGenerationForm", () => ({ CreativeGenerationForm: () => null }));
vi.mock("./CreativeImageEditor", () => ({ CreativeImageEditor: () => null }));
vi.mock("./CreativeBoard", () => ({ CreativeBoard: () => null }));

type AuthScope = { readonly userId: string | null; readonly authGeneration: number; readonly sessionToken: string | null };
type GenerationOptions = { readonly signal?: AbortSignal; readonly onCandidate?: (candidate: CreativeGenerationCandidate) => void };
type PendingGeneration = ReturnType<typeof Promise.withResolvers<CreativeGenerationOutcome>>;
const pendingGenerations: PendingGeneration[] = [];
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";
const DATE = "2026-12-10T00:00:00.000Z";
const PROMPT = "원본 구도를 참고해 수채화로 그려 주세요";
const A1: CreativeScope = { ownerId: "owner-a", projectId: "project-one" };
const A2: CreativeScope = { ownerId: "owner-a", projectId: "project-two" };
const B1: CreativeScope = { ownerId: "owner-b", projectId: "project-one" };
const route: UserAiResolvedConnection = {
  id: "connection", routeId: "image-route", label: "검증용 이미지 연결", apiKeyProfileId: "fixture-key", modelProfileId: "fixture-model",
  baseUrl: "https://images.example.test/v1", apiKey: "fixture-only", imageModel: "gpt-image-1", textModel: "",
  imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
  costPolicy: "user-funded-byok", enabled: true, paidAutoUse: true,
};
function candidate(name = "paid-original.png"): CreativeGenerationCandidate {
  return { id: name, ordinal: 1, dataUrl: PNG, width: 1, height: 1, name, prompt: PROMPT,
    provider: "images.example.test", model: "observed-image-model" };
}
function repository() {
  return {
    // 모든 scope에 같은 입력 ID·바이트를 돌려주므로 입력 차이로 결과 격리를 대신할 수 없다.
    load: vi.fn<CreativeWorkspaceRepository["load"]>().mockImplementation(async () => ({
      revision: "11111111-1111-4111-8111-111111111111", savedAt: DATE,
      value: { schemaVersion: 1, title: "원고 전환 fixture", items: [],
        assets: [{ id: "source", dataUrl: PNG, name: "source.png", width: 1, height: 1, favorite: false, createdAt: DATE }] },
    })),
    save: vi.fn<CreativeWorkspaceRepository["save"]>().mockResolvedValue({
      revision: "22222222-2222-4222-8222-222222222222", savedAt: DATE,
    }),
  };
}
async function ready() {
  await waitFor(() => expect(screen.getByRole("button", { name: "보드 내보내기" })).toHaveProperty("disabled", false));
}
function openRecipes() { fireEvent.click(screen.getByRole("tab", { name: "일괄 작업" })); }
function graph() { return screen.getByRole("region", { name: "이미지 작업 그래프" }); }
function originals() { return within(graph()).getByRole("region", { name: "받은 AI 원본" }); }
function assertNoOriginals() {
  expect(within(graph()).queryByRole("region", { name: "받은 AI 원본" })).toBeNull();
  expect(within(graph()).queryByRole("button", { name: "내려받기" })).toBeNull();
}
async function mountWorkspace(repo: CreativeWorkspaceRepository, scope = A1) {
  const tree = (current: CreativeScope) => <MemoryRouter initialEntries={["/studio/generate?view=creative"]}>
    <StudioCreativeWorkspace repository={repo} scope={current} />
  </MemoryRouter>;
  const view = render(tree(scope));
  await ready(); openRecipes();
  return {
    ...view,
    async changeScope(next: CreativeScope, token = state.sessionToken) {
      const previous = graph();
      await act(async () => {
        if (state.ownerId !== next.ownerId || state.sessionToken !== token) {
          state.ownerId = next.ownerId; state.sessionToken = token; state.generation += 1;
          for (const listener of [...state.listeners]) listener();
        }
        view.rerender(tree(next));
      });
      await ready(); openRecipes();
      expect(previous.isConnected).toBe(false);
      expect(graph()).not.toBe(previous);
    },
  };
}
function startAi() {
  fireEvent.change(within(graph()).getByRole("combobox", { name: "추가할 단계" }), { target: { value: "ai-image" } });
  fireEvent.click(within(graph()).getByRole("button", { name: "단계 추가" }));
  fireEvent.change(within(graph()).getByRole("textbox", { name: "AI 지시문 2" }), { target: { value: PROMPT } });
  const run = within(graph()).getByRole("button", { name: "AI 포함 실행 · 최대 1회 요청" });
  expect(run).toHaveProperty("disabled", false); fireEvent.click(run);
}
async function completeAi() {
  startAi();
  await within(graph()).findByText("모든 이미지 작업을 마쳤어요.");
}
function expectOriginal(name = "paid-original.png") {
  const region = originals();
  expect(within(region).getAllByRole("img")).toHaveLength(1);
  expect(within(region).getByRole("img").getAttribute("src")).toBe(PNG);
  expect(within(region).getByRole("img").getAttribute("alt")).toContain(name);
  expect(region.textContent).toContain("observed-image-model");
  return region;
}

beforeEach(() => {
  creativeRecipeResults.clearInactive();
  pendingGenerations.length = 0;
  state.ownerId = "owner-a"; state.generation = 1; state.sessionToken = "fixture-session-a";
  state.listeners.clear(); state.settings.clear(); state.routes = [{ ...route }]; state.downloads = [];
  state.snapshot = { ...state.snapshot, revision: 1 };
  state.generate.mockReset().mockImplementation(async (_request: CreativeGenerationRequest, options: GenerationOptions): Promise<CreativeGenerationOutcome> => {
    const result = candidate(); options.onCandidate?.(result); return { status: "completed", candidates: [result] };
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    state.downloads.push({ href: this.href, filename: this.download });
  });
});
afterEach(async () => {
  cleanup();
  // 중간 assertion 실패도 다음 검사에 미해결 전역 실행 lease를 남기지 않는다.
  await act(async () => {
    for (const pending of pendingGenerations) pending.resolve({ status: "cancelled", candidates: [] });
    await Promise.all(pendingGenerations.map((pending) => pending.promise));
  });
  creativeRecipeResults.clearInactive();
  vi.restoreAllMocks();
});

describe("실제 Workspace remount를 넘는 그래프 결과 보존", () => {
  it("A의 유료 원본을 B에게 숨기고 A의 새 토큰 remount 뒤 다운로드·정리를 복원한다", async () => {
    const repo = repository(); const view = await mountWorkspace(repo);
    await completeAi(); expectOriginal(); expect(state.generate).toHaveBeenCalledOnce();
    await view.changeScope(B1, "fixture-session-b");
    assertNoOriginals(); expect(state.downloads).toEqual([]);
    await view.changeScope(A1, "fixture-session-a-refreshed");
    const restored = expectOriginal();
    fireEvent.click(within(restored).getByRole("button", { name: "내려받기" }));
    expect(state.downloads).toEqual([{ href: PNG, filename: "paid-original-step-1.png" }]);
    fireEvent.click(within(graph()).getByRole("button", { name: "이 화면 결과 비우기" }));
    assertNoOriginals();
    await view.changeScope(B1, "fixture-session-b-next");
    await view.changeScope(A1, "fixture-session-a-again");
    assertNoOriginals(); expect(state.generate).toHaveBeenCalledOnce(); expect(repo.save).not.toHaveBeenCalled();
  });

  it("같은 계정의 두 프로젝트가 같은 입력을 사용해도 각 원본을 따로 복원한다", async () => {
    const repo = repository(); const view = await mountWorkspace(repo);
    await completeAi(); expectOriginal();
    await view.changeScope(A2); assertNoOriginals();
    state.generate.mockImplementationOnce(async (_request: CreativeGenerationRequest, options: GenerationOptions): Promise<CreativeGenerationOutcome> => {
      const result = candidate("project-two-original.png"); options.onCandidate?.(result); return { status: "completed", candidates: [result] };
    });
    await completeAi(); expectOriginal("project-two-original.png");
    await view.changeScope(A1);
    const first = expectOriginal(); expect(first.textContent).not.toContain("project-two-original.png");
    await view.changeScope(A2); expectOriginal("project-two-original.png");
    expect(state.generate).toHaveBeenCalledTimes(2); expect(repo.save).not.toHaveBeenCalled();
  });

  it("A가 실제 unmount된 뒤 늦게 받은 원본을 보존하고 B의 추가 실행을 기존 요청이 끝날 때까지 막는다", async () => {
    const pending = Promise.withResolvers<CreativeGenerationOutcome>(); pendingGenerations.push(pending);
    const captured: { options?: GenerationOptions } = {};
    state.generate.mockImplementationOnce((_request: CreativeGenerationRequest, options: GenerationOptions) => {
      captured.options = options; return pending.promise;
    });
    const repo = repository(); const view = await mountWorkspace(repo); startAi();
    await waitFor(() => expect(state.generate).toHaveBeenCalledOnce());
    const options = captured.options; if (!options) throw new Error("진행 중 생성의 취소 신호가 없습니다.");
    await view.changeScope(B1, "fixture-session-b");
    expect(options.signal?.aborted).toBe(true); assertNoOriginals();
    const blockedRun = within(graph()).getByRole("button", { name: "선택 이미지 실행" });
    expect(blockedRun).toHaveProperty("disabled", true);
    expect(within(graph()).getByText("다른 작업공간에서 진행 중인 이미지 작업이 끝난 뒤 실행해 주세요.")).toBeTruthy();
    fireEvent.click(blockedRun); expect(state.generate).toHaveBeenCalledOnce();
    await act(async () => {
      const result = candidate("late-original.png");
      options.onCandidate?.(result); pending.resolve({ status: "completed", candidates: [result] }); await pending.promise;
    });
    await waitFor(() => expect(within(graph()).getByRole("button", { name: "선택 이미지 실행" })).toHaveProperty("disabled", false));
    assertNoOriginals(); expect(state.downloads).toEqual([]);
    await view.changeScope(A1, "fixture-session-a-refreshed");
    const restored = expectOriginal("late-original.png");
    expect(within(graph()).queryByRole("region", { name: "완료한 결과" })).toBeNull();
    fireEvent.click(within(restored).getByRole("button", { name: "내려받기" }));
    expect(state.downloads).toEqual([{ href: PNG, filename: "late-original-step-1.png" }]);
    expect(state.generate).toHaveBeenCalledOnce(); expect(repo.save).not.toHaveBeenCalled();
  });
});
