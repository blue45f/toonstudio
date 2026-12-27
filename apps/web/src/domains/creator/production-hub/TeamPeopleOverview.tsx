import { ArrowRight, Building2, MailPlus, MousePointerClick, UsersRound } from "lucide-react";
import { Link } from "react-router-dom";
import { isWorkspaceManager, type TeamWorkspaceSummary } from "@toonstudio/contracts/production-workspace";

import { ATELIER_WARM_STYLES } from "./production-atelier-visuals";
import { AtelierProcessRibbon, AtelierTeamFlowStrip } from "./ProductionAtelierVisuals";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { buttonClass } from "@/shared/components/ui/button-utils";

/**
 * 사람·권한 목록(/team/people) 첫 화면의 개요: 따뜻한 종이 톤의 "지금 할 일" 1 CTA 카드 + 화실 협업 3컷 + 상태 카드 3개.
 * 중첩 테두리 카드 없이 평면 톤 카드로 구성하며, 워크스페이스 목록 요약(서버 계약)만 합산한다.
 */
export function TeamPeopleOverviewSkeleton() {
  return (
    <div aria-hidden="true" data-testid="team-people-overview-skeleton" className="space-y-4 motion-reduce:animate-none">
      <div className="space-y-4 overflow-hidden rounded-2xl" style={ATELIER_WARM_STYLES.heroPaper}>
        <div className="h-1 w-full bg-raised" />
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="h-4 w-20 rounded bg-raised" />
              <div className="mt-2 h-6 w-32 rounded bg-raised" />
              <div className="mt-2 h-4 w-2/3 rounded bg-raised" />
            </div>
            <div className="h-11 w-32 rounded-lg bg-raised" />
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[0, 1, 2].map((index) => (
              <div key={index} className="aspect-[16/9] rounded-xl bg-raised" />
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="rounded-2xl p-4" style={ATELIER_WARM_STYLES.cardPaper}>
            <div className="h-3 w-16 rounded bg-raised" />
            <div className="mt-2 h-6 w-12 rounded bg-raised" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TeamPeopleOverviewStrip({ items }: { items: readonly TeamWorkspaceSummary[] }) {
  const bt = useBilingual("TeamPeopleOverview");
  const memberTotal = items.reduce((sum, item) => sum + item.memberCount, 0);
  const pendingTotal = items.reduce((sum, item) => sum + item.pendingInvites, 0);
  const projectTotal = items.reduce((sum, item) => sum + item.projectCount, 0);
  const managed = items.find((item) => isWorkspaceManager(item.role));

  return (
    <section aria-labelledby="team-people-overview-title" data-production-team-overview="" className="space-y-4">
      <div
        data-production-next-action="team-people"
        className="overflow-hidden rounded-2xl"
        style={ATELIER_WARM_STYLES.heroPaper}
      >
        <div className="h-1 w-full" style={ATELIER_WARM_STYLES.hairlineRibbon} aria-hidden="true" />
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                <MousePointerClick className="size-4 text-accent" aria-hidden="true" />
                {bt("지금 할 일", "Do this next")}
              </span>
              <h2 id="team-people-overview-title" className="mt-1 text-lg font-bold text-fg [word-break:keep-all]">
                {bt("팀원 현황", "People at a glance")}
              </h2>
              <p className="mt-1 line-clamp-2 max-w-2xl text-sm leading-6 text-fg-2 [word-break:keep-all]">
                {bt("함께 그리는 사람과 초대를 한눈에 살펴봐요.", "See everyone on your teams and open invites at a glance.")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {managed ? (
                <Link className={buttonClass({ className: "min-h-11 gap-1.5 [word-break:keep-all]" })} to={`/team/people/${managed.id}#team-invite`}>
                  {bt("사람 초대하기", "Invite people")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              ) : (
                <a className={buttonClass({ className: "min-h-11 gap-1.5 [word-break:keep-all]" })} href="#team-create-workspace">
                  {bt("새 팀 만들기", "Create a team")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </a>
              )}
              <Link
                className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-accent hover:underline [word-break:keep-all]"
                to="/team/people/join"
              >
                {bt("초대 코드로 참여", "Join with an invite code")}
              </Link>
            </div>
          </div>

          <div className="space-y-3 border-t border-line/40 pt-3.5">
            <AtelierTeamFlowStrip />
            <AtelierProcessRibbon />
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div
          data-production-status-card="teams"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span className="absolute inset-x-0 top-0 h-1" style={ATELIER_WARM_STYLES.storyBand} aria-hidden="true" />
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <Building2 className="size-4 text-accent" aria-hidden="true" />
            {bt("참여 팀", "Teams")}
          </dt>
          <dd className="mt-1.5 text-lg font-bold tabular-nums text-fg">
            {formatI18nTemplate(bt("{v0}곳", "{v0}"), { v0: items.length })}
          </dd>
          <dd className="mt-0.5 truncate text-xs tabular-nums text-fg-2 [word-break:keep-all]">
            {formatI18nTemplate(bt("연결된 작품 {v0}개", "{v0} linked project(s)"), { v0: projectTotal })}
          </dd>
        </div>
        <div
          data-production-status-card="members"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span className="absolute inset-x-0 top-0 h-1" style={ATELIER_WARM_STYLES.colorBand} aria-hidden="true" />
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <UsersRound className="size-4 text-fg-2" aria-hidden="true" />
            {bt("전체 구성원", "Members")}
          </dt>
          <dd className="mt-1.5 text-lg font-bold tabular-nums text-fg">
            {formatI18nTemplate(bt("{v0}명", "{v0}"), { v0: memberTotal })}
          </dd>
          <dd className="mt-0.5 truncate text-xs text-fg-2 [word-break:keep-all]">
            {bt("참여 팀 합산 인원", "Across all teams")}
          </dd>
        </div>
        <div
          data-production-status-card="invites"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span
            className="absolute inset-x-0 top-0 h-1"
            style={pendingTotal > 0 ? ATELIER_WARM_STYLES.drawBand : ATELIER_WARM_STYLES.finishBand}
            aria-hidden="true"
          />
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <MailPlus className="size-4 text-fg-2" aria-hidden="true" />
            {bt("대기 중 초대", "Pending invites")}
          </dt>
          <dd className="mt-1.5 text-lg font-bold tabular-nums text-fg">
            {formatI18nTemplate(bt("{v0}건", "{v0}"), { v0: pendingTotal })}
          </dd>
          <dd className="mt-0.5 truncate text-xs text-fg-2 [word-break:keep-all]">
            {pendingTotal > 0 ? bt("수락 대기 중인 초대", "Waiting to be accepted") : bt("대기 중인 초대 없음", "No pending invites")}
          </dd>
        </div>
      </dl>
    </section>
  );
}
