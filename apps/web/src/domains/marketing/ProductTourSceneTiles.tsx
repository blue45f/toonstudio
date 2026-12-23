import type { MouseEvent } from "react";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import {
  PRODUCT_TOUR,
  PRODUCT_TOUR_COPY,
  formatProductTourTime,
  productTourChapterHref,
} from "./product-tour-content";
import { PRODUCT_TOUR_SCENE_TILES } from "./product-tour-scene-tiles";

export interface ProductTourSceneTilesProps {
  /** 재생은 누른 입력 자체를 재생기에 넘겨야 소리가 막히지 않는다. */
  readonly onWatch: (seconds: number) => (event: MouseEvent<HTMLAnchorElement>) => void;
}

/** 투어 장면 그림. 누르면 그 장면부터 재생하고, 새 탭으로 열면 같은 장면의 주소가 열린다. */
export function ProductTourSceneTiles({ onWatch }: ProductTourSceneTilesProps) {
  const bi = useBilingualLocalizer("domains.marketing.ProductTourSceneTiles");
  const copy = bi(PRODUCT_TOUR_COPY.ko, PRODUCT_TOUR_COPY.en);
  return (
    <ol className="product-tour__scenes" aria-label={copy.chaptersLabel}>
      {PRODUCT_TOUR.chapters.map((chapter) => {
        const tile = PRODUCT_TOUR_SCENE_TILES[chapter.id];
        const label = bi(tile.ko, tile.en);
        const time = formatProductTourTime(chapter.start);
        return (
          <li key={chapter.id}>
            <a
              className="picture-tile"
              href={productTourChapterHref(chapter.start)}
              onClick={onWatch(chapter.start)}
              aria-label={`${label} ${time}. ${bi(chapter.ko, chapter.en)}`}
            >
              <span className="picture-tile__art" data-ratio="wide">
                <ScenePanel scene={tile.scene} ratio="wide" playback="hover" decorative />
              </span>
              <span className="picture-tile__label">
                <span>{label}</span>{" "}
                <span className="picture-tile__note">{time}</span>
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
