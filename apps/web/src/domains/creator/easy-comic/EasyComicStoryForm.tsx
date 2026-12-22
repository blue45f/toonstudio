import { Wand2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { WorkbenchSheet } from "../studio-shell/WorkbenchSheet";
import { EasyComicFormatDiagramSvg } from "./EasyComicVisualGlyphs";
import { EASY_COMIC_FORMATS, EASY_COMIC_GENRES, getEasyComicFormat } from "./easy-comic-catalog";
import type { EasyComicFormatId, EasyComicGenreId } from "./easy-comic-catalog";

const GENRE_EN: Readonly<Record<EasyComicGenreId, string>> = {
  daily: "Slice of life", romance: "Romance", comedy: "Comedy", fantasy: "Fantasy", thriller: "Mystery",
};
const FORMAT_EN: Readonly<Record<EasyComicFormatId, string>> = {
  "four-cut-grid": "4 panels", "vertical-scroll": "Vertical", "insta-square": "Square", "two-cut-dialogue": "2 panels",
};

export interface EasyComicStoryFormProps {
  readonly premise: string;
  readonly genre: EasyComicGenreId;
  readonly formatId: EasyComicFormatId;
  readonly onPremise: (value: string) => void;
  readonly onGenre: (genre: EasyComicGenreId) => void;
  readonly onFormat: (formatId: EasyComicFormatId) => void;
  readonly onSubmit: (event: FormEvent) => void;
}

/** 이야기 한 줄과 만들기 하나. 장르와 칸 모양은 이름표 하나에 모아 둔다. */
export function EasyComicStoryForm({ premise, genre, formatId, onPremise, onGenre, onFormat, onSubmit }: EasyComicStoryFormProps) {
  const bt = useBilingual("EasyComicStoryForm");
  const [choosing, setChoosing] = useState(false);
  const genreItem = EASY_COMIC_GENRES.find((item) => item.id === genre) ?? EASY_COMIC_GENRES[0]!;
  const genreName = bt(genreItem.labelKo, GENRE_EN[genre]);
  const formatName = bt(getEasyComicFormat(formatId).labelKo, FORMAT_EN[formatId]);
  return (
    <>
      <form onSubmit={onSubmit} aria-label={bt("한 줄 이야기로 웹툰 콘티 자동 완성", "Build a comic from one line")}
        className="mx-auto mt-4 grid max-w-3xl grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <label className="col-span-2 min-w-0 sm:col-span-1">
          <span className="sr-only">{bt("한 줄 이야기 입력", "Story in one line")}</span>
          <input type="text" value={premise} maxLength={120} onChange={(event) => onPremise(event.target.value)}
            placeholder={bt("예: 우산을 나눠 쓴 첫사랑", "e.g. Sharing an umbrella")}
            className="min-h-12 w-full rounded-xl border border-line bg-panel px-4 text-base text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
        </label>
        <button type="button" onClick={() => setChoosing(true)} data-testid="easy-comic-style-btn" aria-haspopup="dialog"
          aria-label={bt(`장르와 칸 모양: ${genreName}, ${formatName}`, `Genre and layout: ${genreName}, ${formatName}`)}
          className="inline-flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <EasyComicFormatDiagramSvg formatId={formatId} active={false} />
          <span className="truncate">{genreName}</span>
        </button>
        <button type="submit" data-testid="easy-comic-assemble-btn"
          className="fx-press inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent px-6 text-base font-bold text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <Wand2 size={18} aria-hidden="true" />{bt("만들기", "Create")}
        </button>
      </form>
      <WorkbenchSheet title={bt("장르와 칸 모양", "Genre and layout")} open={choosing} onClose={() => setChoosing(false)}>
        <PictureGrid label={bt("장르", "Genre")} min="6.5rem">
          {EASY_COMIC_GENRES.map((item) => (
            <PictureTile key={item.id} label={bt(item.labelKo, GENRE_EN[item.id])} selected={genre === item.id} onSelect={() => onGenre(item.id)}
              art={<img src={`/brand/ink-tide/genres/${item.id}.webp`} alt="" loading="lazy" className="size-full object-cover" />} />
          ))}
        </PictureGrid>
        <div role="group" aria-label={bt("웹툰 포맷 선택", "Comic layout")} className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {EASY_COMIC_FORMATS.map((item) => {
            const active = formatId === item.id;
            return (
              <button key={item.id} type="button" aria-pressed={active} data-testid={`easy-comic-format-${item.id}`} onClick={() => onFormat(item.id)}
                className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&_svg]:size-9 ${active ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:text-fg"}`}>
                <EasyComicFormatDiagramSvg formatId={item.id} active={false} />
                <span>{bt(item.labelKo, FORMAT_EN[item.id])}</span>
                <span className="text-xs tabular-nums text-fg-3">{item.aspectLabel}</span>
              </button>
            );
          })}
        </div>
      </WorkbenchSheet>
    </>
  );
}
