import { Brush } from "lucide-react";
import type { ReactNode } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtrasDock } from "@/shared/components/scene/PageExtras";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { usePageExtrasMenu } from "@/shared/components/scene/use-page-extras-menu";
import "@/shared/components/scene/scene.css";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import type { StudioProjectSection } from "../studio-project-views";
import { StudioProjectCardThumbnail } from "./StudioProjectCardThumbnail";
import { PROJECT_STATUS_LABELS, projectStatusChipClasses } from "./studio-project-shell-definitions";
import { STUDIO_PROJECT_SECTION_SCENES } from "./studio-project-section-scenes";

export interface StudioProjectSceneHeadProps {
  readonly section: StudioProjectSection;
  readonly title: string;
  readonly project: StudioProjectLibraryEntry | null;
  readonly authUserId: string | null;
  readonly locale: "ko" | "en";
  /** 작품의 집이면 표지와 마지막 원고를 크게 건다. */
  readonly showCover: boolean;
  readonly continueHref: string;
  readonly continueLabel: string;
  readonly continueHint?: string;
  readonly corner?: ReactNode;
  readonly more: readonly MoreItem[];
}

/** 작품 한 편의 머리. 표지나 마지막 원고가 그림이 되고, 할 일은 이어 그리기 하나다. */
export function StudioProjectSceneHead({
  section, title, project, authUserId, locale, showCover, continueHref, continueLabel, continueHint, corner, more,
}: StudioProjectSceneHeadProps) {
  const bt = useBilingual("StudioProjectSceneHead");
  const extras = usePageExtrasMenu();
  return (
    <header className="scene-head" data-layout="split" data-size={showCover ? "hero" : "strip"} data-studio-project-header-band="true">
      <div className="studio-project-cover scene-head__art">
        <ScenePanel scene={STUDIO_PROJECT_SECTION_SCENES[section]} ratio="banner" priority className="scene-head__scene" />
        {showCover && project ? (
          <div className="studio-project-cover__art">
            <StudioProjectCardThumbnail variant="cover" authUserId={authUserId} locale={locale} project={project} />
          </div>
        ) : null}
      </div>
      {corner ? <div className="scene-head__corner">{corner}</div> : null}
      <div className="scene-head__bar">
        <h1 className="scene-head__title" title={title}>{title}</h1>
        {project && project.status !== "active" ? (
          <span
            className={cn("inline-flex shrink-0 items-center rounded-md px-2 py-1 text-sm font-bold", projectStatusChipClasses(project.status))}
            data-studio-project-status-chip={project.status}
          >
            {bt(PROJECT_STATUS_LABELS[project.status].ko, PROJECT_STATUS_LABELS[project.status].en)}
          </span>
        ) : null}
        <Link
          href={continueHref}
          className="scene-action"
          // 배포 화면에서 채운 단추는 최종 출력 하나다.
          data-tone={section === "export" ? "line" : "fill"}
          data-studio-project-header-continue="true"
          title={continueHint}
        >
          <Brush size={20} aria-hidden="true" />
          <span>{continueLabel}</span>
        </Link>
        <MoreMenu label={bt("더보기", "More")} items={extras.append(more)} className="scene-head__more" />
      </div>
      <PageExtrasDock control={extras.control} inMenu={more.length > 0} />
    </header>
  );
}
