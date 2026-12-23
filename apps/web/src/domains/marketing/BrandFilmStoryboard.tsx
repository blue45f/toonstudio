import { PictureTile } from "@/shared/components/scene/PictureTile";
import { useT } from "@/shared/lib/i18n";
import { translateBilingualText } from "@/shared/lib/i18n-bilingual-copy";

import { BRAND_FILM_SCENE_TILES } from "./brand-film-scene-tiles";
import { CREATOR_FILM } from "./creator-home-content";

import "./brand-film-storyboard.css";

export interface BrandFilmStoryboardProps {
  /** 목록 이름. */
  readonly label: string;
  /** 필름 속 장면 제목. 그림 이름표보다 자세해서 화면 낭독기에 함께 읽힌다. */
  readonly titles: readonly string[];
  /** 지금 재생하는 장면. 멈춰 있으면 null. */
  readonly activeChapter: number | null;
  readonly onPlay: (seconds: number) => void;
}

function formatStart(seconds: number): string {
  return `0:${String(seconds).padStart(2, "0")}`;
}

/** 필름의 네 장면. 그림을 누르면 그 장면부터 재생한다. */
export function BrandFilmStoryboard({ label, titles, activeChapter, onPlay }: BrandFilmStoryboardProps) {
  const t = useT();
  return (
    <ol className="mk-film__chapters" aria-label={label}>
      {BRAND_FILM_SCENE_TILES.map((tile, index) => {
        const seconds = CREATOR_FILM.chapters[index] ?? 0;
        const active = activeChapter === index;
        const body = translateBilingualText(t, `brandFilmStoryboard.scene.${tile.id}.body`, tile.body);
        return (
          <li key={tile.id} data-active={active || undefined}>
            <PictureTile
              label={translateBilingualText(t, `brandFilmStoryboard.scene.${tile.id}.label`, tile.label)}
              scene={tile.scene}
              note={formatStart(seconds)}
              description={`${titles[index] ?? ""}. ${body}`}
              {...(activeChapter === null ? {} : { selected: active })}
              onSelect={() => onPlay(seconds)}
            />
            <i className="mk-film__progress" aria-hidden="true" />
          </li>
        );
      })}
    </ol>
  );
}
