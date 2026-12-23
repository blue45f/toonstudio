import { ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { ProductionPickerSheet } from "./ProductionPickerSheet";
import {
  PRODUCTION_NAV_MODEL,
  productionSurfaceDefinition,
  productionSurfacePath,
  type EpisodeStageDefinition,
  type EpisodeStageId,
  type ProductionProjectSurface,
  type ProductionSurfaceDefinition,
  type ProductionSurfaceTarget,
} from "./production-project-surfaces";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function SurfaceLink({ projectId, definition, active }: {
  readonly projectId: string;
  readonly definition: ProductionSurfaceDefinition;
  readonly active: boolean;
}) {
  const bt = useBilingual("ProductionProjectNav");
  const Icon = definition.icon;
  return (
    <Link
      to={productionSurfacePath(projectId, definition.id)}
      aria-current={active ? "page" : undefined}
      title={bt(definition.description.ko, definition.description.en)}
      className="production-route__link"
    >
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      {bt(definition.label.ko, definition.label.en)}
    </Link>
  );
}

/** 단계 첫 행동의 주소. 회차 번호를 모르는 여기서는 회차 방 대신 회차 목록으로 간다. */
function stageActionHref(projectId: string, target: ProductionSurfaceTarget): string {
  switch (target.kind) {
    case "surface":
      return productionSurfacePath(projectId, target.surface, target.query);
    case "path":
      return target.path;
    case "episode-room":
      return productionSurfacePath(projectId, "episodes");
  }
}

/** 전용 화면이 없는 단계(식자·연출, 게시)는 그 단계의 첫 행동으로 이어진다. */
function StagePrimaryActionLink({ projectId, stage }: { readonly projectId: string; readonly stage: EpisodeStageDefinition }) {
  const bt = useBilingual("ProductionProjectNav");
  const { label, target } = stage.primaryAction;
  const Icon = target.kind === "path" ? ArrowUpRight : ArrowRight;
  return (
    <Link to={stageActionHref(projectId, target)} className="production-route__link">
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      {bt(label.ko, label.en)}
    </Link>
  );
}

function RouteStage({ label, current = false, linked = false, children }: {
  readonly label: string;
  readonly current?: boolean;
  readonly linked?: boolean;
  readonly children: ReactNode;
}) {
  const bt = useBilingual("ProductionProjectNav");
  return (
    <div role="group" aria-label={label} data-current={current} data-linked={linked} className="production-route__stage">
      <span className="production-route__name">
        <span className="production-route__dot" aria-hidden="true" />
        {label}
        {current ? <span className="sr-only">{bt("지금 단계", "Current")}</span> : null}
      </span>
      <div className="production-route__links">{children}</div>
    </div>
  );
}

/**
 * 지금 화면의 이름표 하나. 누르면 제작 흐름(기획→운영)을 따라 놓인 화면들이 한 판에 열린다.
 * 묶음과 순서는 `PRODUCTION_NAV_MODEL`이 정본이다.
 */
export function ProductionProjectNav({ projectId, surface, currentStageId }: {
  readonly projectId: string;
  readonly surface: ProductionProjectSurface | null;
  /** 이 프로젝트가 지금 만들고 있는 회차의 단계. 모르면 생략한다. */
  readonly currentStageId?: EpisodeStageId | null;
}) {
  const bt = useBilingual("ProductionProjectNav");
  const { overview, stageGroups, managementLabel, managementSurfaces } = PRODUCTION_NAV_MODEL;
  const here = productionSurfaceDefinition(surface ?? "episodes");
  const hereLabel = bt(here.label.ko, here.label.en);
  return (
    <nav aria-label={bt("프로젝트 메뉴", "Project menu")} className="shrink-0">
      <ProductionPickerSheet
        title={bt("화면 고르기", "Choose a screen")}
        triggerLabel={formatI18nTemplate(bt("{v0}, 화면 고르기", "{v0}, choose a screen"), { v0: hereLabel })}
        triggerClassName="more-menu__trigger"
        named
        trigger={<><span>{hereLabel}</span><ChevronDown className="size-4" aria-hidden="true" /></>}
      >
        <div className="production-route">
          <RouteStage label={bt("한눈에", "At a glance")}>
            <SurfaceLink projectId={projectId} definition={overview} active={surface === overview.id} />
          </RouteStage>
          {stageGroups.map((group) => (
            <RouteStage key={group.id} label={bt(group.stage.label.ko, group.stage.label.en)} current={currentStageId === group.id} linked={group.id !== "operate"}>
              {group.surfaces.length > 0
                ? group.surfaces.map((definition) => <SurfaceLink key={definition.id} projectId={projectId} definition={definition} active={surface === definition.id} />)
                : <StagePrimaryActionLink projectId={projectId} stage={group.stage} />}
            </RouteStage>
          ))}
          <RouteStage label={bt(managementLabel.ko, managementLabel.en)}>
            {managementSurfaces.map((definition) => <SurfaceLink key={definition.id} projectId={projectId} definition={definition} active={surface === definition.id} />)}
          </RouteStage>
        </div>
      </ProductionPickerSheet>
    </nav>
  );
}
