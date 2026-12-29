import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";
import { ArrowRight, CalendarClock, PenLine } from "lucide-react";
import { Link } from "react-router-dom";

import {
  ATELIER_EDITORIAL_ASSETS,
  atelierEditorialAssetForStage,
  resolveAtelierStageFromProcessKey,
} from "./production-atelier-visuals";
import { AtelierStageThumb } from "./ProductionAtelierVisuals";
import type { NextTask } from "./production-day-tasks";
import { productionDaysUntil, productionReleaseSlot } from "./production-format";
import { productionProcessDisplayLabel } from "./production-labels";
import { reviewInboxItemHref } from "./review-request-model";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "./production-day-action.css";

const CANVAS_PROCESSES = new Set([
  "storyboard", "name-board", "sketch", "line-art", "ink", "background", "background-draft",
  "background-compose", "undercolor", "color", "tone", "lettering",
]);

/** 제목은 배정된 작업 상세로, 그릴 수 있는 원고만 별도 캔버스로 연결한다. */
export function ProductionDayAction({ item, today }: { readonly item: NextTask | null; readonly today: Date }) {
  const bt = useBilingual("ProductionDayAction");
  if (!item) return null;
  const review = item.bucket === "review";
  const stage = resolveAtelierStageFromProcessKey(item.processKey);
  const draw = !review && Boolean(item.workId) && CANVAS_PROCESSES.has(canonicalProductionProcessKey(item.processKey));
  const process = productionProcessDisplayLabel(item.processKey, bt);
  const asset = review ? ATELIER_EDITORIAL_ASSETS.teamReview : atelierEditorialAssetForStage(stage);
  const due = productionReleaseSlot(item.dueAt, getCurrentUiLocale());
  const days = productionDaysUntil(item.dueAt, today.getTime());
  const late = days !== null && days < 0;
  const href = reviewInboxItemHref(item);
  const label = draw ? bt("캔버스 열기", "Open canvas") : review ? bt("검수 열기", "Open review") : bt("작업 열기", "Open task");
  const summary = (
    <>
      <div aria-hidden="true">
        <AtelierStageThumb {...asset} eager alt="" fallbackLabel={process}
          className="production-day-action__art" />
      </div>
      <div className="production-day-action__copy">
        <p className="production-day-action__due" data-late={late || undefined}>
          <span>{bt("지금 할 일", "Up next")}</span>
          <span>
            <CalendarClock size={15} aria-hidden="true" />
            {due ? (
              <time dateTime={due.iso}>
                {late ? bt("마감 지남", "Overdue") : days === 0 ? bt("오늘 마감", "Due today") : bt("마감", "Due")}{" "}
                {days === 0 && due.clock ? null : due.day}
                {due.clock ? ` ${due.clock} KST` : null}
              </time>
            ) : bt("마감 미정", "No due date")}
          </span>
        </p>
        <strong>{item.taskTitle}</strong>
        <p>{item.projectTitle} · {process}</p>
      </div>
    </>
  );
  const primary = buttonClass({ className: "production-day-action__open min-h-11 whitespace-normal" });

  return (
    <section id="production-next-task" tabIndex={-1} data-production-next-action="landing" className="production-day-action scroll-mt-24"
      aria-label={bt("지금 할 일", "Up next")}>
      {draw ? (
        <div className="production-day-action__row">
          <Link className="production-day-action__task" to={href}>
            {summary}
            <span className="sr-only">{bt("작업 상세 보기", "View task details")}</span>
          </Link>
          <Link className={primary} aria-label={`${label} · ${item.projectTitle}`} to={`/studio/work/${encodeURIComponent(item.workId)}/canvas`}>
            <PenLine size={18} aria-hidden="true" />{label}
          </Link>
        </div>
      ) : (
        <Link className="production-day-action__row" to={href}>
          <div className="production-day-action__task">{summary}</div>
          <span className={primary}>{label}<ArrowRight size={18} aria-hidden="true" /></span>
        </Link>
      )}
    </section>
  );
}
