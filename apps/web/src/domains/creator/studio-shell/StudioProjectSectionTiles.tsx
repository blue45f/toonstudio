import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioProjectSection } from "../studio-project-views";
import { STUDIO_PROJECT_SECTION_SCENES } from "./studio-project-section-scenes";
import { SECTION_DEFINITIONS } from "./studio-project-shell-definitions";

/** 원고가 완성되는 순서대로. 소재와 설정은 아무 때나 들르는 곳이라 뒤에 둔다. */
const TILE_ORDER = ["story", "production", "review", "export", "assets", "settings"] as const satisfies readonly StudioProjectSection[];

/** 작품의 집에서 들어갈 여섯 방. */
export function StudioProjectSectionTiles({ sectionHref, pendingReviewCount }: {
  readonly sectionHref: (section: StudioProjectSection) => string;
  readonly pendingReviewCount: number;
}) {
  const bt = useBilingual("StudioProjectSectionTiles");
  return (
    <nav aria-label={bt("프로젝트 주요 단계", "Main project stages")} className="mt-6" data-studio-project-section-tiles="true">
      <PictureGrid min="10rem">
        {TILE_ORDER.map((id) => (
          <PictureTile
            key={id}
            label={bt(SECTION_DEFINITIONS[id].label.ko, SECTION_DEFINITIONS[id].label.en)}
            scene={STUDIO_PROJECT_SECTION_SCENES[id]}
            to={sectionHref(id)}
            {...(id === "review" && pendingReviewCount > 0 ? {
              note: pendingReviewCount,
              description: bt(`검토 대기 ${pendingReviewCount}건`, `${pendingReviewCount} awaiting review`),
            } : {})}
          />
        ))}
      </PictureGrid>
    </nav>
  );
}
