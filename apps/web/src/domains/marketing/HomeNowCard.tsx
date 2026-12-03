import { useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import {
  listProductionProjects,
  type ProductionProjectSummary,
} from "@/domains/creator/public/production-projects";
import { deriveNowCard } from "@/shared/components/layout/now-card-model";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import Link from "@/shared/navigation/router-link";

/** 오늘 자정 기준 D-day — 마감 규칙(③)의 daysUntil은 표면이 오늘 기준으로 계산해 넘긴다(now-card-model 계약). */
function daysUntil(iso: string): number {
  const target = new Date(iso);
  const now = new Date();
  const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((dayStart(target) - dayStart(now)) / 86_400_000);
}

function episodesHref(project: ProductionProjectSummary): string {
  return `/production/projects/${encodeURIComponent(project.projectId)}/episodes`;
}

/**
 * 사이트 홈(/)의 "이어서 하기" 한 줄 (BLUEPRINT §3.2 확산, S3-5).
 *
 * 로그인했고 실제로 이어 할 회차나 3일 안의 마감이 있을 때만 시작 밴드 위에 한 줄로 보인다.
 * 게스트·작품 없음·모두 끝남·목록 실패에서는 아무것도 그리지 않는다(홈은 누구에게나 같은 무대다).
 * 작품 목록은 연재 센터 현황과 같은 권위(listProductionProjects)로 읽고, 우선순위는 공용
 * 순수 함수(deriveNowCard)가 정한다. 정렬은 연재 센터 현황과 같은 기준(밀린 작품 먼저,
 * 다음 발행이 가까운 순)이라 두 표면이 같은 작품을 "다음"으로 지목한다.
 */
export function HomeNowCard() {
  const bi = useBilingualLocalizer("domains.marketing.ReferenceCreatorDashboard");
  const { data, ready, status } = useSession();
  const userId = useApp((state) => state.userId);
  const authenticatedUserId = ready && status === "authenticated" ? data.user.id : null;
  const ownerId = authenticatedUserId && authenticatedUserId === userId ? authenticatedUserId : null;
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
        // 실패한 목록은 기존 개인 스트립으로 이어진다.
        if (active) setProjectList(null);
      });
    return () => {
      active = false;
    };
  }, [ownerId]);

  const nowCard = useMemo(() => {
    if (!projects) return null;
    const sorted = [...projects].sort((a, b) => {
      const overdueOrder = Number(b.overdueTaskCount > 0) - Number(a.overdueTaskCount > 0);
      if (overdueOrder !== 0) return overdueOrder;
      const aNext = a.nextReleaseAt ? new Date(a.nextReleaseAt).getTime() : Number.POSITIVE_INFINITY;
      const bNext = b.nextReleaseAt ? new Date(b.nextReleaseAt).getTime() : Number.POSITIVE_INFINITY;
      if (aNext !== bNext) return aNext - bNext;
      return a.title.localeCompare(b.title);
    });
    const top = sorted[0];
    const nearestRelease = sorted
      .filter((project) => project.nextReleaseAt)
      .sort((a, b) => new Date(a.nextReleaseAt ?? "").getTime() - new Date(b.nextReleaseAt ?? "").getTime())[0];
    const nearestReleaseAt = nearestRelease?.nextReleaseAt ?? null;
    return deriveNowCard({
      // ② 진행 중 회차 — 진행 중이거나 밀린 작업이 있는 작품이 있을 때만.
      resume: top && (top.activeEpisodeCount > 0 || top.overdueTaskCount > 0)
        ? {
            href: episodesHref(top),
            projectTitle: top.title,
            summary: bi(
              `${top.title}: 진행 중 회차 ${top.activeEpisodeCount}개, 준비된 회차 ${top.readyBufferCount}개${top.overdueTaskCount > 0 ? `, 밀린 작업 ${top.overdueTaskCount}개` : ""}`,
              `${top.title} · ${top.activeEpisodeCount} episode(s) in progress · ${top.readyBufferCount} ready${top.overdueTaskCount > 0 ? ` · ${top.overdueTaskCount} overdue task(s)` : ""}`,
            ),
          }
        : null,
      // ③ 가장 가까운 다음 발행 — 창(3일) 판정은 모델이 한다.
      deadline: nearestRelease && nearestReleaseAt
        ? {
            href: episodesHref(nearestRelease),
            label: bi(`${nearestRelease.title} 다음 발행`, `Next release of ${nearestRelease.title}`),
            daysUntil: daysUntil(nearestReleaseAt),
          }
        : null,
      hasProject: projects.length > 0,
      startHref: "/create",
      allClearHref: top ? episodesHref(top) : "/home",
    }, bi);
  }, [projects, bi]);

  if (!ready || status !== "authenticated" || ownerId === null) return null;
  if (!nowCard || (nowCard.ruleId !== "resume" && nowCard.ruleId !== "deadline")) return null;
  return (
    <div className="hb-resume" data-now-card={nowCard.ruleId} data-tone={nowCard.tone}>
      <p className="hb-resume__copy">
        <strong>{nowCard.title}</strong>
        <span>{nowCard.reason}</span>
      </p>
      <Link className="hb-resume__action min-h-11" href={nowCard.href}>
        {nowCard.actionLabel}
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </div>
  );
}
