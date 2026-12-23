// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { ProductionHandoffSurface } from "./ProductionHandoffSurface";
import { createProductionDemoProject } from "./production-demo";

import { useApp } from "@/shared/lib/store";

const originalUser = useApp.getState().userId;
afterEach(() => {
  cleanup();
  useApp.setState({ userId: originalUser });
});

it("같은 계정의 다른 역할이 먼저여도 현재 인계의 활성 답변 담당 역할로 결정할 수 있다", async () => {
  const project = createProductionDemoProject();
  const thread = project.clarifications.find((entry) => entry.blocking && entry.status === "open");
  const owner = project.assignments.find((entry) => entry.id === thread?.answerOwnerAssignmentId);
  const party = project.parties.find((entry) => entry.id === owner?.partyId);
  const handoff = project.handoffs.find((entry) => entry.id === thread?.handoffId);
  if (!thread || !owner || !party || !handoff) throw new Error("답변 담당 fixture가 없습니다.");
  const actorUserId = "assigned-story-account";
  useApp.setState({ userId: actorUserId });
  const aggregate = {
    ...project,
    parties: project.parties.map((entry) => entry.id === party.id ? { ...entry, accountUserId: actorUserId } : entry),
    assignments: [{ ...owner, id: "another-active-role" }, ...project.assignments],
  };
  const execute = vi.fn(async () => undefined);
  render(<MemoryRouter initialEntries={[`/handoff?episode=${handoff.episodeId}`]}>
    <ProductionHandoffSurface aggregate={aggregate} execute={execute} roleLens="story" canEdit isDemo={false} />
  </MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /^질문·결정/u }));
  const decision = screen.getByRole("textbox", { name: "결정 내용" });
  expect(decision).toHaveProperty("disabled", false);
  fireEvent.change(decision, { target: { value: "같은 의상으로 진행해요." } });
  fireEvent.click(screen.getByRole("button", { name: "결정 기록" }));
  await waitFor(() => expect(execute).toHaveBeenCalledExactlyOnceWith({
    type: "upsert-clarification",
    clarification: { ...thread, status: "decision-recorded", answer: "같은 의상으로 진행해요.",
      decisionRecordId: `decision-${thread.id}`, updatedAt: expect.any(String) },
  }, "질문 답변과 결정을 기록했어요."));
});
