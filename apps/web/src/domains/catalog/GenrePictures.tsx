import { useId, useState } from "react";
import type { ReactNode } from "react";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { genreEn } from "@/shared/lib/catalog-names-en";
import { genreArt } from "@/shared/lib/genre-art";
import { genreTint } from "@/shared/lib/genre-color";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 처음에 보여 주는 한 줄. */
const LEAD_COUNT = 6;

export interface GenrePicturesProps {
  readonly genres: readonly string[];
  readonly label: string;
  /** 고른 장르. 첫 줄 밖에 있어도 접힌 채로 보인다. */
  readonly selected?: readonly string[];
  readonly onToggle?: (genre: string) => void;
  /** 고르는 대신 바로 이동할 때의 주소. */
  readonly to?: (genre: string) => string;
  /** 처음부터 모두 펼친다. */
  readonly all?: boolean;
  /** 접힌 줄에 먼저 둘 그림 수. */
  readonly lead?: number;
  /** 더보기 곁의 링크 하나. */
  readonly tail?: ReactNode;
  readonly className?: string;
}

function GenreArt({ genre }: { readonly genre: string }) {
  const src = genreArt(genre);
  return src
    ? <img src={src} alt="" width={480} height={480} loading="lazy" decoding="async" />
    : <span aria-hidden="true" className="block size-full" style={{ backgroundColor: genreTint(genre, 0.4) }} />;
}

/** 장르를 그림으로 고른다. 한 줄만 두고 나머지는 더보기로 편다. */
export function GenrePictures({ genres, label, selected, onToggle, to, all = false, lead: leadCount = LEAD_COUNT, tail, className }: GenrePicturesProps) {
  const bt = useBilingual("GenrePictures");
  const [expanded, setExpanded] = useState(all);
  const gridId = useId();
  const lead = genres.slice(0, leadCount);
  const shown = expanded ? genres : [...(selected ?? []).filter((genre) => !lead.includes(genre)), ...lead];

  return (
    <div className={className} data-slot="genre-pictures">
      <div id={gridId}>
        <PictureGrid label={label} min="6.5rem" flow={expanded ? "grid" : "row"}>
          {shown.map((genre) => (
            <PictureTile
              key={genre}
              label={bt(genre, genreEn(genre))}
              ratio="square"
              art={<GenreArt genre={genre} />}
              {...(to ? { to: to(genre) } : { selected: selected?.includes(genre) ?? false, onSelect: () => onToggle?.(genre) })}
            />
          ))}
        </PictureGrid>
      </div>
      <div className="flex flex-wrap items-center gap-5">
      {!all && genres.length > leadCount ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={gridId}
          aria-label={expanded ? bt("장르 접기", "Less genres") : bt("장르 더보기", "More genres")}
          onClick={() => setExpanded((value) => !value)}
          className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 min-w-11 px-0 text-sm font-bold" })}
        >
          {expanded ? bt("접기", "Less") : bt("더보기", "More")}
        </button>
      ) : null}
      {tail}
      </div>
    </div>
  );
}
