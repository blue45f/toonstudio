/**
 * 팀 설정 화면용 3단계 팀원 초대 마법사 + 협업 UX 킷(접속자 아바타·안내 투어·도움말) 지연 래퍼.
 */
import { useMemo, useState } from "react";
import type { ProductionProjectAggregate } from "@toonstudio/core/production";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { inviteStudioTeamMember, type StudioTeamAssignableRole } from "../studio-team-client";
import type { ProductionProjectAccess } from "./production-dashboard-api";
import { roleTypeLabel } from "./production-labels";
import {
  InlineHelp,
  PresenceAvatarStack,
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

  const presenceMembers = useMemo(
    () =>
      aggregate.parties.map((party, index) => {
        const assignment = aggregate.assignments.find(
          (entry) => entry.partyId === party.id && entry.status === "active",
        );
        return {
          id: party.id,
          name: party.publicDisplayName,
          roleLabel: assignment
            ? assignment.publicCreditRole ?? roleTypeLabel(assignment.roleType, bt)
            : bt("참여자", "Member"),
          active: party.status === "active" && index < 3,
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
    const role: StudioTeamAssignableRole = ASSIGNABLE_ROLES.has(input.projectRole)
      ? (input.projectRole as StudioTeamAssignableRole)
      : "editor";
    await inviteStudioTeamMember(targetWorkId, {
      identity: input.email,
      role,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center gap-3">
          <PresenceAvatarStack
            members={presenceMembers}
            label={bt("함께 작업 중인 팀원", "Active team members")}
          />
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
