import { Star } from "lucide-react";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { genreBorder, genreColor, genreTextColor, genreTint } from "@/shared/lib/genre-color";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const STARTER_GENRE_CHIPS = [
  { ko: "로맨스", en: "Romance" },
  { ko: "판타지", en: "Fantasy" },
  { ko: "액션", en: "Action" },
  { ko: "일상", en: "Slice of life" },
  { ko: "미스터리", en: "Mystery" },
] as const;

export function EmptyTeach({
  icon: Icon,
  title,
  desc,
  cta,
  domain = "character",
}: {
  icon: typeof Star;
  title: string;
  desc: string;
  cta?: { label: string; href: string; returnFocusKey?: string };
  domain?: "character" | "draw" | "3d" | "market" | "collab";
}) {
  const bt = useBilingual("LibraryEmptyStarter");
  const tilt = usePointerTilt<HTMLDivElement>({ maxTilt: 6, perspectivePx: 760, enableSpecularRim: true });

  return (
    <div
      data-spectrum-domain={domain}
      className="atelier-chromatic-card flex flex-col items-center gap-3 px-4 py-8 text-center sm:gap-4 sm:px-6 sm:py-12"
    >
      <div className="relative flex items-center justify-center">
        <div
          ref={tilt.ref}
          {...tilt.handlers}
          aria-hidden="true"
          className="atelier-emblem-stage size-20 p-2.5 sm:size-24"
        >
          <img
            src="/assets/studio/vibrant-sprites/emblem-library.webp"
            alt=""
            width={80}
            height={80}
            loading="lazy"
            decoding="async"
            className="size-full object-contain"
          />
        </div>
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 grid size-8 place-items-center rounded-xl border border-line bg-card text-accent shadow-sm"
        >
          <Icon size={16} />
        </span>
      </div>
      <div className="max-w-md">
        <p className="text-base font-semibold text-fg [word-break:keep-all]">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">{desc}</p>
      </div>
      <div
        aria-label={bt("장르별 둘러보기", "Browse by genre")}
        className="flex flex-wrap items-center justify-center gap-2"
      >
        {STARTER_GENRE_CHIPS.map((genre) => (
          <Link
            key={genre.ko}
            href={`/explore?genre=${encodeURIComponent(genre.ko)}`}
            style={{
              backgroundColor: genreTint(genre.ko, 0.14),
              borderColor: genreBorder(genre.ko, 0.42),
              color: genreTextColor(genre.ko),
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-[transform,border-color] duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
          >
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: genreColor(genre.ko, 0.72) }}
            />
            <span>{bt(genre.ko, genre.en)}</span>
          </Link>
        ))}
      </div>
      {cta && (
        <Link
          href={cta.href}
          data-route-return-focus={cta.returnFocusKey}
          className="mt-1 inline-flex min-h-11 items-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
        >
          {cta.label}
        </Link>
      )}
    </div>
  );
}
