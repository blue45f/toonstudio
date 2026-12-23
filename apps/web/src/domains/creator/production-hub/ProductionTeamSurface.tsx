import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { ArrowRight, Eye, FlaskConical, MessageSquare, PenLine, Settings2, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import { Link } from "react-router-dom";

import { ProductionIntegrationsPanel } from "./ProductionIntegrationsPanel";
import { ProductionQualityToolLinks } from "./ProductionQualityToolLinks";
import type { ProductionClientCommand } from "./production-api";
import { ProductionTeamPreviewLoader } from "./ProductionTeamPreviewLoader";
import { ProductionProjectCoverSettings } from "./ProductionProjectCoverSettings";
import { ProductionScopedWriteSection } from "./ProductionScopedWriteSection";
import { ProductionCollaborationRoleSection } from "./ProductionCollaborationRoleSection";
import { ProductionCrewCoverage } from "./ProductionRoleWorkspace";
import type { ProductionProjectAccess } from "./production-dashboard-api";
import type { ProductionCommandExecutor } from "./production-command-execution";
import { assignmentStatusLabel, projectAccessRoleLabel, roleTypeLabel, type BilingualLabel } from "./production-labels";
import { DESK_ART, roleArt } from "./production-desk-art";
import { TeamArt } from "./ProductionDeskArt";
import { ProductionDesk, type DeskPanel } from "./ProductionDesk";
import { ProductionAvatar, ProductionPill } from "./production-ui";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const LazyTeamInviteAndGuideSection = lazyRetry(
  () => import("./ProductionTeamInviteAndGuideSection").then((m) => ({ default: m.ProductionTeamInviteAndGuideSection })),
  "ProductionTeamInviteAndGuideSection",
);

const LazyTeamCollaborationFeedback = lazyRetry(
  () => import("@/domains/community/public/team-collaboration-feedback").then((module) => ({ default: module.TeamCollaborationFeedback })),
  "TeamCollaborationFeedback",
);

type AccessRole = NonNullable<ProductionProjectAccess["role"]>;

const ACCESS_GUIDE: readonly { readonly role: AccessRole; readonly icon: typeof Eye; readonly can: BilingualLabel }[] = [
  { role: "owner", icon: ShieldCheck, can: { ko: "모든 설정·권한과 프로젝트 연결을 책임져요.", en: "Owns every setting, permission and link." } },
  { role: "admin", icon: Settings2, can: { ko: "공정 설정, 팀 보기 저장, 참여자 배정을 관리해요.", en: "Manages workflow, shared views and assignments." } },
  { role: "editor", icon: PenLine, can: { ko: "작업을 만들고 상태를 옮기며 원고를 고쳐요.", en: "Creates tasks, moves status and edits pages." } },
  { role: "commenter", icon: MessageSquare, can: { ko: "코멘트와 질문을 남겨요. 별도 배정한 담당 범위는 원고를 편집할 수 있어요.", en: "Leaves comments and questions. Explicitly assigned manuscript ranges can be edited." } },
  { role: "viewer", icon: Eye, can: { ko: "진행 상황과 원고를 열람해요. 별도 배정한 담당 범위는 원고를 편집할 수 있어요.", en: "Views progress and manuscripts. Explicitly assigned manuscript ranges can be edited." } },
];

const SAFETY_RULES: readonly BilingualLabel[] = [
  { ko: "파일을 올린 사람을 저작권자로 자동 판정하지 않아요.", en: "Uploading a file never makes someone the rights holder." },
  { ko: "관리자 권한을 창작 최종 결정권으로 해석하지 않아요.", en: "Admin rights are not final creative authority." },
  { ko: "검수 기한이 지나도 자동으로 승인하지 않아요.", en: "Reviews are never auto-approved after a deadline." },
  { ko: "기여량으로 수익 배분율을 자동 변경하지 않아요.", en: "Contribution counts never change revenue shares." },
  { ko: "작업자 생산성 순위나 감시 지표를 만들지 않아요.", en: "No productivity rankings or surveillance metrics." },
  { ko: "AI 추천은 계약 선정, 게시 승인, 지급을 대신하지 않아요.", en: "AI suggestions never replace contracts, approvals or payment." },
];

export function ProductionTeamSurface({
  aggregate,
  access,
  execute,
  executeStrict,
  refresh,
  hasUnconfirmedCommand = false,
  isDemo = false,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly access: ProductionProjectAccess;
  readonly execute?: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly executeStrict?: ProductionCommandExecutor;
  readonly refresh?: () => Promise<void>;
  readonly hasUnconfirmedCommand?: boolean;
  readonly isDemo?: boolean;
}) {
  const bt = useBilingual("ProductionTeamSurface");
  const real = !isDemo && aggregate.projectId !== "sample-project";
  const seats = aggregate.parties.map((party) => {
    const assignment = aggregate.assignments.find((entry) => entry.partyId === party.id && entry.status === "active");
    return {
      id: party.id, name: party.publicDisplayName, active: party.status === "active", picture: roleArt(assignment?.roleType),
      role: assignment ? assignment.publicCreditRole ?? roleTypeLabel(assignment.roleType, bt) : bt("참여자", "Member"),
    };
  });

  const panels: readonly DeskPanel[] = [
    {
      id: "people", label: bt("참여자", "Members"), title: bt("참여자와 담당 역할", "Members and assigned roles"), picture: DESK_ART.talk, value: String(aggregate.parties.length),
      content: () => (
        <div className="space-y-4">
          <ul className="space-y-2">
            {aggregate.parties.map((party) => {
              const assignments = aggregate.assignments.filter((entry) => entry.partyId === party.id && entry.status === "active");
              const roles = assignments.map((entry) => entry.publicCreditRole ?? roleTypeLabel(entry.roleType, bt));
              return (
                <li key={party.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-3">
                  <ProductionAvatar name={party.publicDisplayName} size="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-fg">{party.publicDisplayName}</p>
                    <p className="truncate text-xs text-fg-2">{roles.join(" · ") || bt("참여자", "Member")}</p>
                  </div>
                  <ProductionPill tone={party.status === "active" ? "success" : "neutral"}>{assignmentStatusLabel(party.status, bt)}</ProductionPill>
                </li>
              );
            })}
          </ul>
          <Link className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5" })} to="/team/people">
            {bt("사람·권한 관리", "People & access")}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      ),
    },
    {
      id: "access", label: bt("할 수 있는 일", "Access"), title: bt("프로젝트 권한: 누가 무엇을 할 수 있나요", "Project access — who can do what"), picture: DESK_ART.key, value: projectAccessRoleLabel(access.role, bt),
      content: () => (
        <>
          <ul className="space-y-2">
            {ACCESS_GUIDE.map((entry) => {
              const Icon = entry.icon;
              const mine = access.role === entry.role;
              return (
                <li key={entry.role} className={cn("flex items-start gap-3 rounded-xl border p-3", mine ? "border-accent/45 bg-accent-soft" : "border-line bg-panel")}>
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-raised text-accent"><Icon className="size-4" aria-hidden="true" /></span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-fg">
                      {projectAccessRoleLabel(entry.role, bt)}
                      {mine ? <ProductionPill tone="accent">{bt("내 권한", "You")}</ProductionPill> : null}
                    </span>
                    <span className="mt-0.5 block text-xs leading-5 text-fg-2">{bt(entry.can.ko, entry.can.en)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      ),
    },
    {
      id: "crew", label: bt("직군 배치", "Crew coverage"), picture: DESK_ART.manage, wide: true,
      content: () => <ProductionCrewCoverage aggregate={aggregate} />,
    },
    {
      id: "cover", label: bt("작품 표지", "Project cover"), leading: aggregate.coverImageUrl ? <img className="production-desk__picture" src={aggregate.coverImageUrl} alt="" width={48} height={48} loading="lazy" decoding="async" /> : undefined, picture: DESK_ART.blank,
      content: () => <ProductionProjectCoverSettings aggregate={aggregate} execute={executeStrict ?? execute} canEdit={access.edit} isDemo={isDemo} />,
    },
    {
      id: "integrations", label: bt("다른 서비스 연결", "Connected services"), picture: DESK_ART.mail, wide: true,
      content: () => (
        <ProductionIntegrationsPanel
          key={`${aggregate.projectId}:${isDemo && aggregate.projectId === "sample-project" ? "sample" : "real"}`}
          aggregate={aggregate}
        />
      ),
    },
    ...(!isDemo && access.manage && executeStrict ? [{
      id: "roles", label: bt("협업 역할 바꾸기", "Edit collaboration roles"), icon: UsersRound, wide: true,
      content: () => <ProductionCollaborationRoleSection aggregate={aggregate} canManage={access.manage} execute={executeStrict} refresh={refresh} hasUnconfirmedCommand={hasUnconfirmedCommand} />,
    } satisfies DeskPanel] : []),
    ...(real && access.view ? [
      { id: "scoped", label: bt("담당 범위 편집", "Assigned range editing"), icon: PenLine, wide: true, content: () => <ProductionScopedWriteSection aggregate={aggregate} /> },
      {
        id: "feedback", label: bt("협업 경험 나누기", "Share your experience"), title: bt("우리 팀 협업 경험 나누기", "Share your team's collaboration experience"), icon: MessageSquare, anchor: "team-collaboration-feedback",
        content: () => (
          <div className="space-y-4">
            <p className="text-sm leading-6 text-fg-2">{bt("답변하지 않아도 모든 제작 기능을 계속 사용할 수 있어요.", "You can keep using every production feature without answering.")}</p>
            <LazyTeamCollaborationFeedback key={aggregate.projectId} />
          </div>
        ),
      },
    ] satisfies DeskPanel[] : []),
    { id: "invite", label: bt("초대·안내", "Invite & guide"), title: bt("팀원 초대 마법사 · 협업 안내 킷", "Team invite wizard · Collaboration guide kit"), icon: UserPlus, wide: true, content: () => <LazyTeamInviteAndGuideSection aggregate={aggregate} access={access} isDemo={isDemo} /> },
    {
      id: "safety", label: bt("자동화가 넘지 않는 선", "Automation limits"), title: bt("운영 안전 경계", "Safety boundaries"), icon: ShieldCheck,
      content: () => (
        <>
          <ul className="space-y-2 text-xs leading-6 text-fg-2">
            {SAFETY_RULES.map((rule) => <li key={rule.ko} className="rounded-xl border border-line bg-panel px-3 py-2">{bt(rule.ko, rule.en)}</li>)}
          </ul>
        </>
      ),
    },
    { id: "quality", label: bt("설정 도구", "Settings tools"), icon: Settings2, content: () => <ProductionQualityToolLinks tools={["settings"]} /> },
    ...(isDemo && aggregate.projectId === "sample-project" ? [{
      id: "preview", label: bt("팀 운영 기능 체험", "Team feature preview"), icon: FlaskConical, wide: true,
      content: () => (
        <div className="space-y-4">
          <p className="text-sm font-bold text-warn">{bt("기능 체험 · 서버에 적용되지 않음", "Feature preview · Changes are not applied to the server")}</p>
          <p className="text-xs leading-5 text-fg-2">{bt(
            "아래는 예시 데이터로 살펴보는 화면이에요. 배정, 계약, 권한, 공유 차단, 라이선스, 알림을 실제로 변경하지 않으며, 화면의 완료 표시는 체험 결과예요.",
            "These screens use example data. Assignments, contracts, access, share blocking, licenses and notifications do not change. Completion messages describe preview results.",
          )}</p>
          <ProductionTeamPreviewLoader />
        </div>
      ),
    } satisfies DeskPanel] : []),
  ];

  return (
    <ProductionDesk
      label={bt("팀 설정", "Team settings")}
      art={<TeamArt label={bt("함께하는 사람", "People on this project")} seats={seats} />}
      action={{ label: bt("팀원 초대하기", "Invite people"), icon: UserPlus, panel: "invite" }}
      panels={panels}
    />
  );
}
