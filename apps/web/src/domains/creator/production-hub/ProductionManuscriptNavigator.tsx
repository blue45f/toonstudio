/**
 * Production 원고 워크스페이스 — 공정 내비게이터·기능 목록·샘플 작업공간.
 *
 * `ProductionManuscriptWorkspace.tsx`에서 분리한 표시 계층이다.
 * 데이터 로딩과 명령 실행은 워크스페이스가 소유하고, 이 파일은 내비게이션 표시만 책임진다.
 * 뷰 카탈로그와 표시용 순수 함수는 `production-manuscript-navigator-catalog.ts`에 있다.
 */

import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  LayoutList,
} from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { cn } from "@/shared/lib/utils";

import {
  CAPABILITIES,
  attentionBadgeClass,
  type ManuscriptView,
} from "./production-manuscript-navigator-catalog";
import type { ProductionManuscriptProcess } from "./production-manuscript-model";
import { productionManuscriptAttention } from "./production-manuscript-ux";
import { ProductionEpisodeShelf } from "./ProductionEpisodeShelf";
import { ProductionFold } from "./ProductionFold";
import { deriveProductionOperationsOverview } from "./production-episode-operations";
import { productionEpisodeRoomPath } from "./production-project-surfaces";
import { hubText } from "./production-hub-text";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

export function Badge({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return <span className={cn("inline-flex min-h-7 items-center rounded-full border px-2.5 text-xs font-bold", className)}>{children}</span>;
}

export function ProcessNavigator({ processes, selected, view, onSelect }: {
  readonly processes: readonly ProductionManuscriptProcess[];
  readonly selected: ProductionManuscriptProcess | null;
  readonly view: "versions" | "feedback" | "delivery" | "assistant";
  readonly onSelect: (process: ProductionManuscriptProcess, view: ManuscriptView) => void;
}) {
  if (!selected) return null;
  const index = processes.findIndex((process) => process.artifact.id === selected.artifact.id);
  const previous = index > 0 ? processes[index - 1] : null;
  const next = index >= 0 && index < processes.length - 1 ? processes[index + 1] : null;
  const attention = productionManuscriptAttention(selected);
  return <section aria-label={hubText("선택한 원고 공정")}>
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-bold text-fg">{selected.artifact.title}</p>
          <Badge className={attentionBadgeClass(attention.level)}>{attention.label}</Badge>
        </div>
        <p className="mt-1 text-xs text-fg-2">
          {formatI18nTemplate(hubText("{v0} · {v1} · {v2}개 revision"), { v0: selected.artifact.scope.episodeId ?? hubText("프로젝트 공통"), v1: selected.label, v2: selected.revisions.length })}
        </p>
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          aria-label={hubText("이전 공정")}
          disabled={!previous}
          onClick={() => previous && onSelect(previous, view)}
          data-manuscript-touch-target=""
          className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-2 hover:bg-raised disabled:opacity-40"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
        <label className="min-w-0 flex-1 lg:flex-none">
          <span className="sr-only">{hubText("원고 공정 선택")}</span>
          <select
            value={selected.artifact.id}
            onChange={(event) => {
              const process = processes.find((candidate) => candidate.artifact.id === event.target.value);
              if (process) onSelect(process, view);
            }}
            data-manuscript-touch-target=""
            className="min-h-11 max-w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg outline-none focus:border-accent"
          >
            {processes.map((process) => <option key={process.artifact.id} value={process.artifact.id}>
              {process.artifact.title}
            </option>)}
          </select>
        </label>
        <button
          type="button"
          aria-label={hubText("다음 공정")}
          disabled={!next}
          onClick={() => next && onSelect(next, view)}
          data-manuscript-touch-target=""
          className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-2 hover:bg-raised disabled:opacity-40"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  </section>;
}

/** 원고 화면에서 할 수 있는 일. 한 줄씩 접어 두고, 누르면 설명과 갈 곳이 나온다. */
export function CapabilityList({ aggregate }: { readonly aggregate: ProductionProjectAggregate }) {
  const hrefFor = (destination: (typeof CAPABILITIES)[number]["destination"]): string | null => {
    if (destination === "workspace") return "/team/people";
    if (destination === "production") return `/studio/p/${encodeURIComponent(aggregate.workId)}/production?view=documents`;
    return null;
  };
  return <ProductionFold icon={LayoutList} label={hubText("원고 도구")} count={CAPABILITIES.length} testId="manuscript-capabilities" className="border-t">
    {CAPABILITIES.map((capability) => {
      const href = hrefFor(capability.destination);
      return <ProductionFold key={capability.title} icon={capability.icon} label={capability.title}>
        <p className="text-sm leading-6 text-fg-2">{capability.description}</p>
        {href ? <Link to={href} className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent">{hubText("열기")}<ArrowRight className="size-4" aria-hidden="true" /></Link> : null}
      </ProductionFold>;
    })}
  </ProductionFold>;
}

/** 샘플 원고 화면. 회차마다 원고가 어디까지 왔는지 그림으로 보이고, 누르면 그 회차 방으로 간다. */
export function DemoWorkspace({ aggregate }: { readonly aggregate: ProductionProjectAggregate }) {
  const navigate = useNavigate();
  const rows = useMemo(() => deriveProductionOperationsOverview(aggregate).rows, [aggregate]);
  return <div className="space-y-8">
    <ProductionEpisodeShelf rows={rows} onOpen={(episodeId) => void navigate(productionEpisodeRoomPath(aggregate.projectId, episodeId))} />
    <CapabilityList aggregate={aggregate} />
  </div>;
}
