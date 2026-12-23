// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { openProductionFold } from "./production-fold-test-utils";
import { ProductionEpisodeRoomPage } from "./ProductionEpisodeRoomPage";
import { createProductionDemoProject } from "./production-demo";
import { useProductionProjectSession } from "./use-production-project-session";

import { useApp } from "@/shared/lib/store";

vi.mock("./use-production-project-session", () => ({
  useProductionProjectSession: vi.fn(),
}));

const previousUser = useApp.getState().userId;
afterEach(() => {
  cleanup();
  useApp.setState({ userId: previousUser });
  vi.resetAllMocks();
});

it.each([
  { order: "지정 역할이 두 번째", ownerFirst: false, active: true, matches: true, edit: true, allowed: true },
  { order: "지정 역할이 첫 번째", ownerFirst: true, active: true, matches: true, edit: true, allowed: true },
  { order: "지정 역할이 비활성", ownerFirst: true, active: false, matches: true, edit: true, allowed: false },
  { order: "다른 편집자", ownerFirst: true, active: true, matches: false, edit: true, allowed: false },
  { order: "읽기 전용", ownerFirst: false, active: true, matches: true, edit: false, allowed: false },
])("회차 룸의 인계 결정: $order", async ({ ownerFirst, active, matches, edit, allowed }) => {
  const project = createProductionDemoProject();
  const thread = project.clarifications.find((entry) => entry.blocking && entry.status === "open");
  const owner = project.assignments.find((entry) => entry.id === thread?.answerOwnerAssignmentId);
  const handoff = project.handoffs.find((entry) => entry.id === thread?.handoffId);
  if (!thread || !owner || !handoff) throw new Error("답변 담당 fixture가 없습니다.");

  const actorId = "local-episode-answer-account";
  const role = { ...owner, status: active ? "active" as const : "paused" as const };
  const otherRole = { ...owner, id: "another-active-role" };
  const otherParty = project.parties.find((entry) => entry.id !== owner.partyId);
  const partyId = matches ? owner.partyId : otherParty?.id;
  const aggregate = {
    ...project,
    handoffs: [{ ...handoff, id: "older-handoff", handoffRevision: handoff.handoffRevision - 1 }, ...project.handoffs],
    clarifications: [...project.clarifications, { ...thread, id: "older-clarification", handoffId: "older-handoff", question: "이전 인계의 질문" }],
    parties: project.parties.map((party) => party.id === partyId ? { ...party, accountUserId: actorId } : party),
    assignments: [...(ownerFirst ? [role, otherRole] : [otherRole, role]),
      ...project.assignments.filter((assignment) => assignment.id !== owner.id)],
  };
  const execute = vi.fn(async () => undefined);
  useApp.setState({ userId: actorId });
  vi.mocked(useProductionProjectSession).mockReturnValue({
    aggregate,
    access: { view: true, comment: edit, edit, manage: false, owner: false, role: edit ? "editor" : "viewer" },
    isDemo: false,
    loading: false,
    requiresSignIn: false,
    error: null,
    saveState: "idle",
    notice: null,
    confirmedTaskOutputReviewPath: undefined,
    roleTransition: null,
    dismissRoleTransition: vi.fn(),
    refreshing: false,
    refresh: vi.fn(),
    execute,
    executeStrict: vi.fn(),
    hasUnconfirmedCommand: false,
  });
  render(
    <MemoryRouter initialEntries={[`/production/projects/${project.projectId}/episodes/${handoff.episodeId}`]}>
      <Routes>
        <Route path="/production/projects/:projectId/episodes/:episodeId" element={<ProductionEpisodeRoomPage />} />
      </Routes>
    </MemoryRouter>,
  );

  expect(screen.queryByText("이전 인계의 질문")).toBeNull();
  await openProductionFold("episode-room-questions");
  const question = (await screen.findByText(thread.question, { selector: "p" })).closest("li");
  if (!question) throw new Error("회차 질문을 찾지 못했어요.");
  const form = within(question);
  const decision = form.getByRole("textbox", { name: "결정 내용" });
  expect(decision).toHaveProperty("disabled", !allowed);
  if (!allowed) {
    expect(form.getByRole("button", { name: "결정 기록" })).toHaveProperty("disabled", true);
    expect(execute).not.toHaveBeenCalled();
    return;
  }
  fireEvent.change(decision, { target: { value: "같은 의상으로 진행해요." } });
  fireEvent.click(form.getByRole("button", { name: "결정 기록" }));
  await waitFor(() => expect(execute).toHaveBeenCalledExactlyOnceWith({
    type: "upsert-clarification",
    clarification: { ...thread, status: "decision-recorded", answer: "같은 의상으로 진행해요.",
      decisionRecordId: `decision-${thread.id}`, updatedAt: expect.any(String) },
  }, "질문 답변과 결정을 기록했어요."));
});
