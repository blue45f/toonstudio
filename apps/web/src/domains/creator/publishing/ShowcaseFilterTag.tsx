// 전시의 보기·정렬·조건을 이름표 하나에 모은다. 고른 값이 그대로 이름표의 이름이 된다.
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { GalleryToolbar } from "./GalleryControls";
import { CONTENT_GROUP_LABEL, GALLERY_TABS, PROVENANCE_FILTER_LABEL, SORTS } from "./gallery-query";
import type { Bilingual, GalleryView } from "./gallery-query";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 이름표에 그대로 적는 값의 수. 넘치면 +N으로 줄인다. */
const NAMED_VALUES = 2;

/** 기본값에서 벗어난 것만 이름으로 읽는다. */
function pickedNames({ tab, query }: GalleryView, bt: Bilingual): string[] {
  const names: string[] = [];
  const tabOption = GALLERY_TABS.find((option) => option.value === tab);
  if (tabOption && tab !== "works") names.push(bt(tabOption.ko, tabOption.en));
  const sortOption = SORTS.find((option) => option.value === query.sort);
  if (sortOption && query.sort !== "recent" && tab !== "following") names.push(bt(sortOption.ko, sortOption.en));
  if (tab !== "works") return names;
  if (query.tag) names.push(`#${query.tag}`);
  if (query.contentType !== "all") names.push(bt(...CONTENT_GROUP_LABEL[query.contentType]));
  if (query.provenance) names.push(bt(...PROVENANCE_FILTER_LABEL[query.provenance]));
  if (query.portfolio) names.push(bt("포트폴리오", "Portfolio"));
  return names;
}

export function ShowcaseFilterTag({ view, onPatch }: {
  readonly view: GalleryView;
  readonly onPatch: (patch: Readonly<Record<string, string | null>>) => void;
}) {
  const bt = useBilingual("CreateGalleryPage");
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      const mine = focused === triggerRef.current || panelRef.current?.contains(focused);
      if (event.key !== "Escape" || event.defaultPrevented || !mine) return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);
  const names = pickedNames(view, bt);
  const rest = names.length - NAMED_VALUES;
  const purpose = bt("거르기", "Filter");

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="more-menu__trigger max-w-[60%] shrink-0"
        data-named="true"
        data-state={open ? "open" : "closed"}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={names.length > 0 ? `${purpose}: ${names.join(", ")}` : purpose}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="truncate">{names.length > 0 ? names.slice(0, NAMED_VALUES).join(" · ") + (rest > 0 ? ` +${rest}` : "") : purpose}</span>
        <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" className="shrink-0" />
      </button>
      <div
        ref={panelRef}
        id={panelId}
        hidden={!open}
        className="w-full"
      >
        <GalleryToolbar view={view} onPatch={onPatch} className="mb-0" />
      </div>
    </>
  );
}
