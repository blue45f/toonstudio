/**
 * 팀 설정 화면용 초대 마법사와 등록 참여자·협업 안내. 등록 상태를 접속 상태로 해석하지 않는다.
 */
import { useMemo, useState } from "react";
import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { inviteStudioTeamMember, type StudioTeamAssignableRole } from "../workspace/team-client";
import type { ProductionProjectAccess } from "./production-dashboard-api";
import { assignmentStatusLabel, roleTypeLabel } from "./production-labels";
import { ProductionAvatar, ProductionPill } from "./production-ui";
import {
  InlineHelp,
  ProductionSpotlightTour,
} from "./ProductionUxKit";
import { TeamInviteWizard, type TeamInviteWizardInput } from "./TeamInviteWizard";

export interface ProductionTeamInviteAndGuideSectionProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly access: ProductionProjectAccess;
  readonly isDemo: boolean;
}

const ASSIGNABLE_ROLES: ReadonlySet<string> = new Set([
  "admin",
  "editor",
  "commenter",
  "viewer",
]);

export function ProductionTeamInviteAndGuideSection({
  aggregate,
  access,
  isDemo,
}: ProductionTeamInviteAndGuideSectionProps) {
  const bt = useBilingual("ProductionTeamSurface");
  const [tourOpen, setTourOpen] = useState(false);

  const members = useMemo(
    () =>
      aggregate.parties.map((party) => {
        const assignment = aggregate.assignments.find(
          (entry) => entry.partyId === party.id && entry.status === "active",
        );
        return {
          id: party.id,
          name: party.publicDisplayName,
          roleLabel: assignment
            ? assignment.publicCreditRole ?? roleTypeLabel(assignment.roleType, bt)
            : bt("참여자", "Member"),
          status: party.status,
        };
      }),
    [aggregate.assignments, aggregate.parties, bt],
  );

  const projects = useMemo(
    () =>
      aggregate.workId
        ? [{ workId: aggregate.workId, title: aggregate.title || aggregate.projectId }]
        : [],
    [aggregate.projectId, aggregate.title, aggregate.workId],
  );

  const handleInvite = async (input: TeamInviteWizardInput) => {
    if (isDemo || aggregate.projectId === "sample-project") {
      throw new Error(
        bt(
          "샘플 프로젝트에서는 실제 초대 링크를 발급하지 않아요. 내 작품 프로젝트에서 초대해 주세요.",
          "Sample projects don't issue real invite links. Open your own project to invite members.",
        ),
      );
    }
    if (!access.manage) {
      throw new Error(
        bt(
          "관리자 이상 권한이 있어야 팀원을 초대할 수 있어요.",
          "Admin or owner access is required to invite members.",
        ),
      );
    }
    const targetWorkId = input.projectWorkId || aggregate.workId;
    if (!targetWorkId) {
      throw new Error(
        bt("연결된 작품 ID가 없어 초대를 보낼 수 없어요.", "No linked work ID to send the invite."),
      );
    }
    // 작품을 고르지 않았으면 2단계에서 고른 역할(tierId)이 실제 초대 역할이다.
    // 기본값으로 편집자를 주면 뷰어·검수자로 초대하려던 의도가 권한 과다 부여가 된다.
    const requestedRole = input.projectWorkId ? input.projectRole : input.tierId;
    const role: StudioTeamAssignableRole = ASSIGNABLE_ROLES.has(requestedRole)
      ? (requestedRole as StudioTeamAssignableRole)
      : "viewer";
    await inviteStudioTeamMember(targetWorkId, {
      identity: input.email,
      role,
    });
  };

  return (
    <div className="space-y-4 [word-break:keep-all]">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-fg">{bt("등록된 참여자", "Registered members")}</p>
          <p className="mt-1 text-xs leading-5 text-fg-2">{bt("프로젝트에 등록된 역할과 참여 상태예요.", "Roles and membership status registered for this project.")}</p>
          {members.length > 0 ? <ul className="mt-3 flex flex-wrap gap-2" aria-label={bt("참여자 등록 상태", "Registered membership status")}>
            {members.map((member) => <li key={member.id} className="flex min-w-0 max-w-full flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-3 py-2">
              <ProductionAvatar name={member.name} size="sm" />
              <span className="min-w-0 break-words text-xs font-semibold text-fg">{member.name}</span>
              <span className="min-w-0 break-words text-xs text-fg-2">{member.roleLabel}</span>
              <ProductionPill tone="neutral">{assignmentStatusLabel(member.status, bt)}</ProductionPill>
            </li>)}
          </ul> : <p className="mt-2 text-xs text-fg-2">{bt("아직 등록된 참여자가 없어요.", "No members have been registered yet.")}</p>}
          <InlineHelp label={bt("권한 초대 안내", "Invite permission help")}>
            {bt(
              "초대 링크는 이메일로 자동 발송되지 않으며, 권한은 선택한 역할 범위 안에서만 적용돼요.",
              "Invite links are not emailed automatically, and access stays scoped to the selected role.",
            )}
          </InlineHelp>
        </div>
        <button
          type="button"
          onClick={() => setTourOpen((prev) => !prev)}
          className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3.5 text-xs font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {tourOpen
            ? bt("협업 둘러보기 닫기", "Close collaboration tour")
            : bt("협업 둘러보기 열기", "Open collaboration tour")}
        </button>
      </div>

      {tourOpen ? (
        <ProductionSpotlightTour onDone={() => setTourOpen(false)} />
      ) : null}

      <TeamInviteWizard projects={projects} onInvite={handleInvite} />
    </div>
  );
}
