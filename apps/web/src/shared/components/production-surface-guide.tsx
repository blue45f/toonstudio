import { ArrowRight, Info } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { PRODUCTION_SURFACE_ROLES, type ProductionSurfaceId } from "./production-surface-roles";

export type { ProductionSurfaceId, ProductionSurfaceRole } from "./production-surface-roles";

/**
 * 협업 제작 표면 상단에 자기 역할 한 줄과 상대 표면 링크를 보여 준다.
 * 역할·정본 여부·상호 링크의 단일 출처는 production-surface-roles.ts 다.
 */
export function ProductionSurfaceGuide({ surface }: { surface: ProductionSurfaceId }) {
  const bt = useBilingual("ProductionSurfaceGuide");
  const isHub = surface === "hub";
  const counterpartHref = PRODUCTION_SURFACE_ROLES[PRODUCTION_SURFACE_ROLES[surface].counterpart].href;
  return (
    <div className="mb-5 grid min-w-0 grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1 border-y border-line px-1 py-3 text-sm text-fg-2 [word-break:keep-all] lg:grid-cols-[auto_auto_1fr_auto] lg:gap-x-3">
      <Info size={15} className="shrink-0 text-accent" aria-hidden="true" />
      <span className="font-semibold text-fg">
        {isHub
          ? bt("연재 관리", "Manage series")
          : bt("원고 협업", "Draft collaboration")}
      </span>
      <p className="col-span-2 min-w-0 leading-relaxed lg:col-span-1">
        {isHub
          ? bt(
              "이번 화에 남은 일을 나누고 다음 화 마감을 정하세요.",
              "Divide the remaining work and set the next episode’s deadline.",
            )
          : bt(
              "수정 의견을 확인하고 팀에 보낼 원고를 고르세요.",
              "Check the feedback and choose a version to share with your team.",
            )}
      </p>
      <Link
        href={counterpartHref}
        className="col-span-2 inline-flex min-h-11 items-center justify-self-start gap-1 font-semibold text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 lg:col-span-1"
      >
        {isHub
          ? bt("원고 협업 열기", "Work on a draft")
          : bt("연재 관리 열기", "Manage series")}
        <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}
