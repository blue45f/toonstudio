import { ArrowRight, CalendarDays, CheckCheck, Layers } from "lucide-react";
import { useId } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { ProductionProjectSummary } from "./production-dashboard-api";
import { formatProductionDay } from "./production-format";
import { productionSurfacePath } from "./production-project-surfaces";

/** 작품 제목과 같은 줄에서 해당 팀의 회차·검수·일정을 연다. 개인 작업실의 작품 번호를 사용하지 않는다. */
export function SeriesWorkRow({ project }: { readonly project: ProductionProjectSummary }) {
  const bt = useBilingual("SeriesWorkRow");
  const title = useId();
  const date = formatProductionDay(project.nextReleaseAt, bt("미정", "TBD"), bt("ko-KR", "en-US"));
  const needsAttention = project.healthScore < 64;
  return (
    <article className="series-work" aria-labelledby={title} data-attention={needsAttention}>
      <div className="series-work__title">
        <h3 id={title}>{project.title}</h3>
        <Link to={productionSurfacePath(project.projectId, "overview")} aria-label={bt(`${project.title} 개요 열기`, `Open ${project.title} overview`)}>
          {bt("개요 열기", "Open")}<ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <p className="series-work__details">
        <span>{bt(`진행 점수 ${project.healthScore}`, `Health score ${project.healthScore}`)}</span>
        <span>{bt(`막힌 작업 ${project.blockedTaskCount}건`, `${project.blockedTaskCount} blocked`)}</span>
        <span>{bt(`기한 초과 ${project.overdueTaskCount}건`, `${project.overdueTaskCount} overdue`)}</span>
        <span>{bt(`비축분 ${project.readyBufferCount}개`, `${project.readyBufferCount} in reserve`)}</span>
      </p>
      <div className="series-work__links">
        <Link to={productionSurfacePath(project.projectId, "episodes")} aria-describedby={title}>
          <Layers size={18} aria-hidden="true" />
          <span>{bt("진행 회차", "Episodes")}</span>
          <strong>{bt(`${project.activeEpisodeCount}개`, String(project.activeEpisodeCount))}</strong>
        </Link>
        <Link to={productionSurfacePath(project.projectId, "review")} aria-describedby={title}>
          <CheckCheck size={18} aria-hidden="true" />
          <span>{bt("검수 대기", "In review")}</span>
          <strong>{bt(`${project.reviewTaskCount}건`, String(project.reviewTaskCount))}</strong>
        </Link>
        <Link to={productionSurfacePath(project.projectId, "schedule")} aria-describedby={title}>
          <CalendarDays size={18} aria-hidden="true" />
          <span>{bt("다음 공개", "Release")}</span>
          <strong>{date}</strong>
        </Link>
      </div>
    </article>
  );
}
