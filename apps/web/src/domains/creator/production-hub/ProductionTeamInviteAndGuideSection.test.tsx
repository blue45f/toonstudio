// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { createProductionDemoProject } from "./production-demo";
import type { ProductionProjectAccess } from "./production-dashboard-api";
import { ProductionTeamInviteAndGuideSection } from "./ProductionTeamInviteAndGuideSection";

vi.mock("./ProductionUxKit", () => ({
  InlineHelp: ({ children }: { readonly children: ReactNode }) => <span>{children}</span>,
  ProductionSpotlightTour: () => <div>협업 안내</div>,
}));
vi.mock("./TeamInviteWizard", () => ({ TeamInviteWizard: () => <div>팀원 초대</div> }));
vi.mock("../workspace/team-client", () => ({ inviteStudioTeamMember: vi.fn() }));

const owner: ProductionProjectAccess = { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" };
afterEach(() => cleanup());

function team(): ProductionProjectAggregate {
  const sample = createProductionDemoProject();
  const first = sample.parties[0];
  if (!first) throw new Error("샘플 참여자가 필요합니다.");
  return { ...sample, assignments: [], parties: [
    ...Array.from({ length: 4 }, (_, index) => ({
      ...first, id: `member-${index}`, publicDisplayName: `참여자 ${index + 1}`, status: "active" as const,
    })),
    { ...first, id: "invited", publicDisplayName: "초대 대기자", status: "invited" },
    { ...first, id: "paused", publicDisplayName: "휴식 참여자", status: "paused" },
  ] };
}

describe("팀 안내의 실제 참여 상태", () => {
  it("첫 세 명에게 접속 상태를 만들지 않고 모든 사람의 등록 상태를 보여 준다", () => {
    const aggregate = team();
    const view = render(<ProductionTeamInviteAndGuideSection aggregate={aggregate} access={owner} isDemo={false} />);
    const list = screen.getByRole("list", { name: "참여자 등록 상태" });
    expect(within(list).getAllByText("참여 중")).toHaveLength(4);
    expect(within(list).getByText("초대됨")).toBeTruthy();
    expect(within(list).getByText("잠시 쉼")).toBeTruthy();
    expect(screen.queryByText(/온라인|오프라인|접속 중/u)).toBeNull();

    view.rerender(<ProductionTeamInviteAndGuideSection aggregate={{ ...aggregate, parties: [...aggregate.parties].reverse() }} access={owner} isDemo={false} />);
    expect(within(screen.getByRole("list", { name: "참여자 등록 상태" })).getAllByText("참여 중")).toHaveLength(4);
    expect(screen.getByText("참여자 4").closest("li")?.textContent).toContain("참여 중");
  });

  it("참여자가 없으면 가상의 접속자를 만들지 않고 빈 상태를 보여 준다", () => {
    render(<ProductionTeamInviteAndGuideSection aggregate={{ ...team(), parties: [] }} access={owner} isDemo={false} />);
    expect(screen.getByText("아직 등록된 참여자가 없어요.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "참여자 등록 상태" })).toBeNull();
    expect(screen.getByText("팀원 초대")).toBeTruthy();
  });
});
