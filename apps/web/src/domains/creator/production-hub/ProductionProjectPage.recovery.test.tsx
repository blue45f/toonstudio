// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ProductionProjectPage } from "./ProductionHubPage";
import { createProductionDemoProject } from "./production-demo";
import type { ScopeRef } from "@toonstudio/contracts/production";
import { useApp } from "@/shared/lib/store";
import { AppApiError } from "@/platform/api-error";
import { AUTH_MODAL_REQUEST_EVENT } from "@/shared/lib/auth-modal-intent";
import { SessionContext, persistSession, type Session } from "@/domains/auth/public/session/auth-session-store";

const verifiedSession: NonNullable<Session> = {
  user: { id: "local-test-owner", name: "검수 담당", email: "review@example.test", image: null, role: "creator" }, token: null,
};

const mocks = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn() }));
vi.mock("./production-api", async (load) => ({ ...await load<typeof import("./production-api")>(),
  getProductionProject: (...args: unknown[]) => mocks.load(...args), executeProductionCommand: (...args: unknown[]) => mocks.save(...args) }));
vi.mock("@/platform/me-client", () => ({ getMyProfile: async () => { throw new Error("profile unavailable"); } }));
const original = createProductionDemoProject();
const actualProjectId = "actual-route-project";
const ownerPartyId = original.assignments.find((assignment) => assignment.roleType === "producer")?.partyId;
const scopeForProject = (scope: ScopeRef): ScopeRef => ({ ...scope,
  id: scope.kind === "project" ? actualProjectId : scope.id,
  ancestors: scope.ancestors.map((ancestor) => ancestor.kind === "project" ? { ...ancestor, id: actualProjectId } : ancestor),
});
const project = { aggregate: { ...original, projectId: actualProjectId,
  parties: original.parties.map((party) => party.id === ownerPartyId ? { ...party, accountUserId: "local-test-owner" } : party),
  assignments: original.assignments.map((assignment) => ({ ...assignment, projectId: actualProjectId, scope: scopeForProject(assignment.scope) })),
  tasks: original.tasks.map((task) => ({ ...task, projectId: actualProjectId, scope: scopeForProject(task.scope) })),
  episodes: original.episodes.map((episode) => ({ ...episode, projectId: actualProjectId })),
  handoffs: original.handoffs.map((handoff) => ({ ...handoff, projectId: actualProjectId })),
  clarifications: original.clarifications.map((thread) => ({ ...thread, scope: scopeForProject(thread.scope) })),
  deliverables: original.deliverables.map((deliverable) => ({ ...deliverable, projectId: actualProjectId, scope: scopeForProject(deliverable.scope) })),
  submissions: original.submissions.map((submission) => ({ ...submission, projectId: actualProjectId })),
  reviewPolicies: original.reviewPolicies.map((policy) => ({ ...policy, projectId: actualProjectId, scope: scopeForProject(policy.scope) })),
}, access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" } };

// 실제 지연 모듈의 최초 변환을 기다려 저장 계약 검증을 컴파일 시간과 분리한다.
beforeAll(async () => { await import("./ProductionReviewSurface"); });
beforeEach(() => { vi.clearAllMocks(); persistSession(verifiedSession); useApp.setState({ userId: "local-test-owner" }); mocks.load.mockResolvedValue(project); });
afterEach(() => { cleanup(); persistSession(null); useApp.setState({ userId: null }); });
function mount() {
  return render(<SessionContext value={{ data: verifiedSession, ready: true, status: "authenticated", update: async () => verifiedSession }}><MemoryRouter initialEntries={["/production/projects/actual-route-project/review"]}><Routes>
    <Route path="/production/projects/:projectId/review" element={<ProductionProjectPage surface="review" />} />
  </Routes></MemoryRouter></SessionContext>);
}
/** 원고 작업대는 목록의 한 줄을 눌러 연다. */
async function openQuestion() {
  fireEvent.click(await screen.findByRole("button", { name: /^원고 비교·주석/u }));
  return screen.findByRole("textbox", { name: "검수 질문" });
}

it("실제 검수 페이지 연결에서 저장 실패는 초안을 삭제하지 않는다", async () => {
  mocks.save.mockRejectedValue(new Error("검수 저장 서버 오류"));
  mount();
  await act(() => vi.dynamicImportSettled());
  // 실제 라우트는 비동기 조회를 거친다. 질문 입력과 추가 버튼은 인계·배정·답변자까지
  // 준비된 뒤에만 열리므로, 비활성 상태로 클릭하면 저장이 아예 호출되지 않는다.
  const input = await openQuestion();
  await waitFor(() => expect((input as HTMLTextAreaElement).disabled).toBe(false));
  fireEvent.change(input, { target: { value: "서버 오류에도 남아야 하는 질문" } });
  const addQuestion = screen.getByRole("button", { name: "질문 추가" }) as HTMLButtonElement;
  await waitFor(() => expect(addQuestion.disabled).toBe(false));
  fireEvent.click(addQuestion);
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("검수 저장 서버 오류"));
  expect((input as HTMLTextAreaElement).value).toBe("서버 오류에도 남아야 하는 질문");
  // 판을 닫으면 틀의 '제작 도구'에서 다시 확인할 수 있고, 다시 열어도 적던 질문이 남아 있다.
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" }));
  fireEvent.click(screen.getByText("제작 도구"));
  const tools = await screen.findByTestId("production-tools");
  expect(await within(tools).findByRole("button", { name: "최신 상태 확인" })).toBeTruthy();
  expect(((await openQuestion()) as HTMLTextAreaElement).value).toBe("서버 오류에도 남아야 하는 질문");
});
it("저장이 실패했을 때만 접힌 도구를 열지 않고 화면 위에서 최신 상태를 확인한다", async () => {
  mocks.save.mockRejectedValue(new AppApiError("검수 저장 서버 오류", { status: 422, kind: "validation" }));
  mount();
  await act(() => vi.dynamicImportSettled());
  const input = await openQuestion();
  await waitFor(() => expect((input as HTMLTextAreaElement).disabled).toBe(false));
  expect(screen.queryByRole("button", { name: "최신 상태 확인", hidden: true })).toBeNull();
  fireEvent.change(input, { target: { value: "다시 확인할 질문" } });
  const addQuestion = screen.getByRole("button", { name: "질문 추가" }) as HTMLButtonElement;
  await waitFor(() => expect(addQuestion.disabled).toBe(false));
  fireEvent.click(addQuestion);
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("검수 저장 서버 오류"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" }));
  const refresh = await screen.findByRole("button", { name: "최신 상태 확인" });
  expect(refresh.closest('[role="status"]')?.textContent).toContain("검수 저장 서버 오류");
  expect(refresh.closest('[data-testid="production-tools"]')).toBeNull();
  const loads = mocks.load.mock.calls.length;
  fireEvent.click(refresh);
  await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(loads + 1));
  await waitFor(() => expect(screen.queryByRole("button", { name: "최신 상태 확인" })).toBeNull());
});
it("계정 해제 시 실제 라우트의 비공개 원고·질문 화면을 제거한다", async () => {
  mount(); await openQuestion();
  act(() => { persistSession(null); useApp.setState({ userId: null }); });
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "검수 질문" })).toBeNull());
  const login = screen.getByRole("button", { name: "로그인" });
  expect(login.closest('[data-route-blocked="sign-in"]')).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  const open = vi.fn();
  window.addEventListener(AUTH_MODAL_REQUEST_EVENT, open, { once: true });
  fireEvent.click(login);
  expect(open).toHaveBeenCalledTimes(1);
});
it.each([[403, "forbidden"], [404, "not_found"], [503, "server"]] as const)(
  "로그인한 사용자의 HTTP %i를 게스트 화면으로 숨기지 않고 다시 조회한다", async (status, kind) => {
    mocks.load.mockRejectedValueOnce(new AppApiError(`프로젝트 조회 실패 ${status}`, { status, kind }));
    mount();
    const alert = await screen.findByRole("alert");
    expect(alert.closest('[data-route-error="production-project"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "로그인" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    await openQuestion();
  },
);
it("첫 조회 실패 뒤 페이지를 떠나지 않고 다시 불러와 복구한다", async () => {
  mocks.load.mockRejectedValueOnce(new Error("일시적인 프로젝트 조회 실패"));
  mount();
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
  await openQuestion();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(mocks.load).toHaveBeenCalledTimes(2);
});

it("인증 준비 전에는 실제 프로젝트를 조회하지 않고 준비 뒤 한 번 조회한다", async () => {
  const route = (ready: boolean) => <SessionContext value={{ data: verifiedSession, ready, status: "authenticated", update: async () => verifiedSession }}>
    <MemoryRouter initialEntries={["/production/projects/actual-route-project/review"]}><Routes>
      <Route path="/production/projects/:projectId/review" element={<ProductionProjectPage surface="review" />} />
    </Routes></MemoryRouter>
  </SessionContext>;
  const view = render(route(false));
  await act(async () => {});
  expect(screen.getByRole("status").getAttribute("data-route-pending")).toBe("production-project");
  expect(screen.queryByRole("textbox", { name: "검수 질문" })).toBeNull();
  expect(mocks.load).not.toHaveBeenCalled();
  view.rerender(route(true));
  await openQuestion();
  expect(mocks.load).toHaveBeenCalledTimes(1);
});
