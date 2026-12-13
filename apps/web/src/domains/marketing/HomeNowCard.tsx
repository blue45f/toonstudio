import { useEffect, useId, useMemo, useState } from "react";
import { ArrowRight, BookOpen, CalendarClock } from "lucide-react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import {
  listProductionProjects,
  type ProductionProjectSummary,
} from "@/domains/creator/public/production-projects";
import { useNextProductionRelease } from "@/domains/creator/public/production-calendar";
import { useTabManuscriptDetails } from "@/domains/creator/public/manuscript-return";
import { deriveNowCard } from "@/shared/components/layout/now-card-model";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import Link from "@/shared/navigation/router-link";

function episodesHref(project: ProductionProjectSummary): string {
  return `/production/projects/${encodeURIComponent(project.projectId)}/episodes`;
}

/**
 * 계정이 일치할 때만 연재 정보를 보여 준다. 빈 프로젝트가 작업 중인 회차를 가리지 않는다.
 * 같은 탭에서 연 원고와 공개 일정을 구분하고, 공개일 알림은 작품의 일정표로 연결한다.
 */
export function HomeNowCard() {
  const contextId = useId();
  const bi = useBilingualLocalizer("domains.marketing.ReferenceCreatorDashboard");
  const { data, ready, status } = useSession();
  const userId = useApp((state) => state.userId);
  const authenticatedUserId = ready && status === "authenticated" ? data.user.id : null;
  const ownerId = authenticatedUserId && authenticatedUserId === userId ? authenticatedUserId : null;
  const manuscript = useTabManuscriptDetails(
    userId,
    ready && (ownerId !== null || (status === "unauthenticated" && userId === null)),
  );
  const [projectList, setProjectList] = useState<{
    readonly ownerId: string;
    readonly projects: readonly ProductionProjectSummary[];
  } | null>(null);
  // 세션과 앱의 계정이 바뀐 렌더부터 이전 원고를 숨긴다.
  const projects = projectList?.ownerId === ownerId ? projectList.projects : null;

  useEffect(() => {
    setProjectList(null);
    if (!ownerId) return;
    let active = true;
    void listProductionProjects()
      .then((result) => {
        if (active) setProjectList({ ownerId, projects: result.projects });
      })
      .catch(() => {
        // 목록이 실패하면 게스트와 같은 시작 행동으로 남겨 둔다.
        if (active) setProjectList(null);
      });
    return () => {
      active = false;
    };
  }, [ownerId]);

  const nextRelease = useNextProductionRelease(projects, bi("ko-KR", "en-US"));
  const nowCard = useMemo(() => {
    if (!projects) return null;
    const active = projects.filter((project) => project.activeEpisodeCount > 0 || project.overdueTaskCount > 0);
    const top = active.sort((a, b) => {
      const priority = Number(b.overdueTaskCount > 0) - Number(a.overdueTaskCount > 0);
      if (priority) return priority;
      const byRelease = Number(b === nextRelease?.project) - Number(a === nextRelease?.project);
      if (byRelease) return byRelease;
      return a.title.localeCompare(b.title);
    })[0];
    if (!top) return null;
    return deriveNowCard({
      resume: {
        href: episodesHref(top),
        projectTitle: top.title,
        summary: [
          top.title,
          top.activeEpisodeCount ? bi(`제작 중 ${top.activeEpisodeCount}편`, `${top.activeEpisodeCount} in progress`) : null,
          top.readyBufferCount ? bi(`비축분 ${top.readyBufferCount}편`, `${top.readyBufferCount} in reserve`) : null,
          top.overdueTaskCount ? bi(`마감 지난 일 ${top.overdueTaskCount}건`, `${top.overdueTaskCount} overdue`) : null,
        ].filter(Boolean).join(" · "),
      },
      hasProject: true,
      startHref: "/create",
      allClearHref: episodesHref(top),
    }, bi);
  }, [projects, nextRelease, bi]);

  // 진행 중인 회차와 다른 작품의 공개일도 동시에 보일 수 있다.
  // 같은 우선순위 계산에서 '이어서 작업'이 '일정 확인하기'를 가리지 않도록 따로 구한다.
  const schedule = useMemo(() => {
    if (!nextRelease) return null;
    const selected = deriveNowCard({
      deadline: {
        href: `/production/projects/${encodeURIComponent(nextRelease.project.projectId)}/schedule`,
        label: nextRelease.project.title,
        daysUntil: nextRelease.daysUntil,
      },
      hasProject: true,
      startHref: "/create",
      allClearHref: "/home",
    }, bi);
    if (selected?.ruleId !== "deadline") return null;
    const { day, clock } = nextRelease.slot;
    const date = clock ? `${day} ${clock} KST` : day;
    return {
      ...selected,
      reason: bi(`${nextRelease.project.title} · ${date} 공개 예정`, `${nextRelease.project.title} · Releases ${date}`),
    };
  }, [nextRelease, bi]);

  const teamReady = ready && status === "authenticated" && ownerId !== null;
  const team = teamReady && nowCard?.ruleId === "resume" ? nowCard : null;
  const release = teamReady ? schedule : null;
  // 늦게 도착한 공개 일정 때문에 방금 누르려던 원고의 목적지가 바뀌지 않게 한다.
  const card = manuscript ? {
    ruleId: "document",
    tone: "primary",
    href: manuscript.href,
    actionLabel: bi("원고 이어하기", "Resume manuscript"),
    reason: manuscript.title,
  } : team ?? release;
  const reminder = card?.ruleId !== "deadline" ? release : null;
  if (!card) return null;
  const Icon = card.ruleId === "deadline" ? CalendarClock : BookOpen;
  return (
    <div className="home-reel__resume" data-now-card={card.ruleId} data-tone={card.tone}>
      <Link className="home-reel__resume-link" href={card.href} aria-labelledby={`${contextId}-action`} aria-describedby={contextId}>
        <span className="home-reel__resume-icon"><Icon size={21} aria-hidden="true" /></span>
        <span className="home-reel__resume-copy">
          <strong id={`${contextId}-action`}>{card.actionLabel}</strong>
          <span id={contextId}>{card.reason}</span>
        </span>
        <ArrowRight size={20} aria-hidden="true" />
      </Link>
      {reminder ? (
        <Link
          className="home-reel__release"
          href={reminder.href}
          aria-labelledby={`${contextId}-schedule`}
          aria-describedby={`${contextId}-release`}
        >
          <CalendarClock size={18} aria-hidden="true" />
          <span id={`${contextId}-release`}>{reminder.reason}</span>
          <strong id={`${contextId}-schedule`}>{reminder.actionLabel}</strong>
        </Link>
      ) : null}
    </div>
  );
}
