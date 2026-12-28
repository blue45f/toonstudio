import { ArrowLeftRight, Check, ChevronDown, ChevronLeft, ChevronRight, RotateCcw, Search, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import {
  chooseWebtoonStageActor, WEBTOON_STAGE_CAST, webtoonStageModel, type WebtoonStageActor, type WebtoonStageCast,
} from "./studio-stage-webtoon-scenes";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly cast: WebtoonStageCast | null;
  readonly profile: StudioBg3dDeviceProfile;
  readonly busy: boolean;
  readonly onChange: (cast: WebtoonStageCast | null) => void;
}

type Seat = 0 | 1;
const iconButton = cn("grid size-11 shrink-0 touch-manipulation place-items-center rounded-lg text-fg-2 hover:bg-raised disabled:opacity-45", STUDIO_FOCUS_RING);

export function CastPortrait({ url, name, small = false, eager = false }: {
  readonly url?: string | null;
  readonly name: string;
  readonly small?: boolean;
  readonly eager?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span aria-hidden className={cn("relative grid shrink-0 place-items-center overflow-hidden border border-line bg-raised font-bold text-fg-2",
      small ? "size-8 rounded-full" : "size-[3.25rem] rounded-lg text-base")}>
      {url && failed !== url ? (
        <img src={url} width={48} height={48} alt="" loading={eager ? "eager" : "lazy"} decoding="async" draggable={false}
          className="absolute inset-x-0 top-0 h-[134%] w-full object-cover" onError={() => setFailed(url)} />
      ) : name.slice(0, 1)}
    </span>
  );
}

function words(text: string) {
  return text.normalize("NFKD").replace(/\p{M}+/gu, "").normalize("NFC").toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export function StudioWebtoonCastPicker({ cast, profile, busy, onChange }: Props) {
  const bt = useBilingual("StudioWebtoonCastPicker");
  const [expanded, setExpanded] = useState(false);
  const [target, setTarget] = useState<Seat>(0);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState<WebtoonStageActor | null>(null);
  const [columns, setColumns] = useState(4);
  const search = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const focusAfterPage = useRef(false);
  const controls = useId();
  const summary = useId();
  const title = bt("출연 인물 바꾸기", "Change cast");
  const swap = bt("자리 바꾸기", "Swap sides");
  const reset = bt("추천으로 복원", "Restore defaults");
  const labels = [bt("왼쪽 인물", "Left character"), bt("오른쪽 인물", "Right character")];
  const sides = [bt("왼쪽", "Left"), bt("오른쪽", "Right")];
  const roster = useMemo(() => WEBTOON_STAGE_CAST.map(model => {
    const entry = webtoonStageModel(model, profile);
    const height = entry.defaultHeightMeters ? `${Math.round(entry.defaultHeightMeters * 100)} cm` : "";
    const text = [entry.labelKo, entry.labelEn, entry.summaryKo, entry.summaryEn, height]
      .map(field => words(field).join("")).join(" ");
    return { model, name: bt(entry.labelKo, entry.labelEn), outfit: bt(entry.summaryKo, entry.summaryEn),
      portrait: entry.thumbnailUrl, height, text };
  }), [bt, profile]);
  const terms = words(query);
  const visible = roster.filter(actor => terms.every(word => actor.text.includes(word)));
  const current = cursor ?? (terms.length ? null : cast?.[target]);
  const index = Math.max(0, visible.findIndex(actor => actor.model === current));
  const start = Math.floor(index / columns) * columns;
  const page = visible.slice(start, start + columns);

  // 패널 크기에 따라 온전한 카드 한 줄만 표시한다. 화면 회전 후에도 같은 인물을 가리킨다.
  useEffect(() => {
    const node = strip.current;
    if (!expanded || !node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width;
      if (width) setColumns(Math.max(1, Math.min(8, Math.floor((width + 4) / 66))));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [expanded]);
  useLayoutEffect(() => {
    if (focusAfterPage.current) {
      focusAfterPage.current = false;
      strip.current?.querySelector<HTMLButtonElement>("button[tabindex='0']")?.focus({ preventScroll: true });
    }
  }, [cursor]);

  function move(next: number, focus = false) {
    const actor = visible[next];
    if (!actor || busy || next === index) return;
    focusAfterPage.current = focus;
    setCursor(actor.model);
  }
  function changeSeat(seat: Seat) {
    setTarget(seat);
    setCursor(null);
    setQuery("");
  }
  function choose(seat: Seat, actor: WebtoonStageActor) {
    if (busy) return;
    const next = chooseWebtoonStageActor(cast, seat, actor);
    if (next === cast) return;
    changeSeat(seat);
    onChange(next);
  }
  const seat = (side: Seat) => (
    <div className={cn("flex min-w-0 flex-wrap items-stretch rounded-lg border bg-field p-0.5",
      target === side ? "border-accent" : "border-line")}>
      <button type="button" aria-pressed={target === side} disabled={busy}
        aria-label={side ? bt("카드로 오른쪽 인물 고르기", "Pick the right character from cards")
          : bt("카드로 왼쪽 인물 고르기", "Pick the left character from cards")}
        className={cn("flex min-h-11 min-w-11 flex-[1_0_2.75rem] items-center justify-center rounded-md text-xs font-bold disabled:opacity-50",
          target === side ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}
        onClick={() => changeSeat(side)}>{sides[side]}</button>
      <select data-select-native aria-label={labels[side]} disabled={busy} value={cast?.[side] ?? ""}
        className={cn("min-h-11 min-w-11 flex-[2_1_auto] rounded-md border-0 bg-field px-0 text-center text-xs text-fg disabled:opacity-50", STUDIO_FOCUS_RING)}
        onChange={event => {
          const actor = WEBTOON_STAGE_CAST.find(id => id === event.currentTarget.value);
          if (actor) choose(side, actor);
        }}>
        {!cast && <option value="" disabled>{bt("추천", "Auto")}</option>}
        {roster.map(({ model, name }) => (
          <option key={model} value={model} disabled={model === cast?.[1 - side]}>{name}</option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="min-w-0 rounded-xl border border-line bg-panel touch-manipulation [word-break:keep-all] [overflow-wrap:anywhere]">
      <button ref={toggle} type="button" aria-expanded={expanded} aria-controls={controls}
        aria-describedby={summary} disabled={busy} onClick={() => setExpanded(open => !open)}
        className={cn("flex min-h-11 w-full items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50",
          STUDIO_FOCUS_RING)}>
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1.5">
          <span>{title}</span>
          <span id={summary} aria-hidden="true" className="flex flex-wrap items-center gap-2 text-fg-2">
            {cast ? cast.map((id, side) => {
              const actor = roster.find(item => item.model === id);
              return actor && (
                <span key={id} className="inline-flex items-center gap-1">
                  <CastPortrait url={actor.portrait} name={actor.name} small />
                  <span className="sr-only">{labels[side]} </span>
                  {actor.name}
                </span>
              );
            }) : bt("장면별 추천", "Scene defaults")}
          </span>
        </span>
        <ChevronDown size={16} aria-hidden className={cn("shrink-0", expanded && "rotate-180")} />
      </button>
      <div hidden={!expanded} id={controls} role="group" aria-label={title} data-studio-shortcut-boundary="true"
        data-studio-escape-scope="true"
        className="space-y-1.5 border-t border-line p-1.5"
        onKeyDownCapture={event => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          if (busy || event.nativeEvent.isComposing || event.target instanceof HTMLSelectElement) return;
          event.preventDefault();
          if (query) { changeSeat(target); search.current?.focus(); }
          else { setExpanded(false); toggle.current?.focus(); }
        }}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1">
          {seat(0)}
          <button type="button" aria-label={swap} title={swap} className={iconButton} disabled={busy || !cast}
            onClick={() => { if (cast) { changeSeat(target); onChange([cast[1], cast[0]]); } }}>
            <ArrowLeftRight size={17} aria-hidden />
          </button>
          {seat(1)}
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <div className="relative min-w-0 flex-1">
            <Search size={15} aria-hidden className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-2" />
            <input ref={search} type="search" value={query} maxLength={64} disabled={busy} autoComplete="off"
              spellCheck={false} aria-label={bt("배역 검색", "Search characters for a role")} title={bt("이름, 옷차림, 키로 검색", "Find by name, outfit or height in cm")}
              placeholder={bt("이름·옷·키", "Name or cm")}
              onChange={event => { setQuery(event.currentTarget.value); setCursor(null); }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || !visible.length || (event.key !== "Enter" && event.key !== "ArrowDown")) return;
                event.preventDefault();
                event.stopPropagation();
                if (event.key === "Enter" && visible.length === 1) choose(target, visible[0].model);
                else strip.current?.querySelector<HTMLButtonElement>("button[tabindex='0']")?.focus();
              }}
              className={cn("min-h-11 w-full min-w-0 rounded-lg border border-line bg-field pl-7 text-base text-fg placeholder:text-fg-2 md:text-sm [&::-webkit-search-cancel-button]:hidden",
                query ? "pr-11" : "pr-1", STUDIO_FOCUS_RING)} />
            {query && (
              <button type="button" aria-label={bt("배역 검색 지우기", "Clear role search")} disabled={busy}
                className={cn(iconButton, "absolute inset-y-0 right-0")}
                onClick={() => { changeSeat(target); search.current?.focus(); }}>
                <X size={15} aria-hidden />
              </button>
            )}
          </div>
          <button type="button" aria-label={reset} title={reset} disabled={busy || !cast}
            onClick={() => { changeSeat(0); onChange(null); }}
            className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-1.5 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-50",
              STUDIO_FOCUS_RING)}>
            <RotateCcw size={14} aria-hidden />
            {bt("추천으로 복원", "Restore")}
          </button>
        </div>
        <div ref={strip} role="toolbar" aria-label={target ? bt("오른쪽 인물 카드", "Right character cards") : bt("왼쪽 인물 카드", "Left character cards")}
          className="grid min-h-24 min-w-0 touch-pan-y touch-pinch-zoom gap-1"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: visible.length - 1,
              PageUp: start - columns, PageDown: start + columns }[event.key];
            if (next === undefined) return;
            event.stopPropagation();
            event.preventDefault();
            move(next, true);
          }}
          onTouchStart={event => {
            const point = event.touches[0];
            touch.current = event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
          }}
          onTouchCancel={() => { touch.current = null; }}
          onTouchEnd={event => {
            const from = touch.current;
            const to = event.changedTouches[0];
            touch.current = null;
            if (!from || !to) return;
            const dx = to.clientX - from.x;
            if (Math.abs(dx) > Math.max(32, Math.abs(to.clientY - from.y) * 1.5)) move(start + (dx < 0 ? columns : -columns));
          }}>
          {expanded && page.map(({ model, name, height, portrait, outfit }, offset) => {
            const selected = cast?.[target] === model;
            const occupied = cast?.[1 - target] === model;
            const info = [name, height, occupied ? sides[1 - target] : null, outfit].filter(Boolean).join(" ");
            return (
              <button key={model} type="button" tabIndex={start + offset === index ? 0 : -1}
                title={info} aria-pressed={selected} disabled={busy} aria-disabled={occupied || busy}
                onFocus={() => setCursor(model)} onClick={() => choose(target, model)}
                className={cn("relative flex min-h-11 min-w-0 flex-col items-center gap-0.5 rounded-xl border py-1 text-xs text-fg disabled:opacity-50",
                  selected ? "border-accent bg-accent-soft" : "border-line bg-card",
                  occupied ? "cursor-not-allowed" : "hover:border-accent hover:bg-raised", STUDIO_FOCUS_RING)}>
                <CastPortrait url={portrait} name={name} />
                <span className="max-w-full font-semibold">{name}</span>{" "}
                <span className="text-fg-2 tabular-nums">{height}</span>{" "}
                {selected && <span className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-accent text-on-accent">
                  <Check size={13} aria-hidden />
                </span>}
                {occupied && <span className="absolute top-10 rounded-md border border-line bg-panel px-1 text-xs font-semibold">
                  {sides[1 - target]}
                </span>}
                <span className="sr-only"> {outfit}</span>
              </button>
            );
          })}
          {!visible.length && (
            <p className="col-span-full self-center px-2 text-center text-xs leading-relaxed text-fg-2">
              {bt("일치하는 인물이 없어요. 다른 이름이나 옷, 키를 입력해 보세요.",
                "No matches. Try another name, outfit or height.")}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" disabled={busy || !start} aria-label={bt("이전 인물 보기", "Previous characters")}
            onClick={() => move(start - columns)} className={iconButton}><ChevronLeft size={18} aria-hidden /></button>
          <span role="status" aria-atomic="true" className="shrink-0 text-xs font-semibold tabular-nums text-fg">
            <span className="sr-only">
              {cast ? cast.map((model, side) => `${labels[side]} ${roster.find(actor => actor.model === model)?.name}`).join(", ")
                : bt("장면별 추천", "Scene defaults")}
            </span>
            {visible.length > 1 ? `${start + 1}–${start + page.length} / ${visible.length}`
              : visible.length ? bt("1명", "1 result") : bt("0명", "0 results")}
          </span>
          <button type="button" disabled={busy || start + columns >= visible.length} aria-label={bt("다음 인물 보기", "Next characters")}
            onClick={() => move(start + columns)} className={iconButton}><ChevronRight size={18} aria-hidden /></button>
          <p className="min-w-0 flex-1 text-xs leading-snug text-fg-2">
            {cast ? bt("1인 컷은 왼쪽만 나와요.", "Solo scenes use the left pick.")
              : bt("상대는 자동으로 추천해요.", "We suggest a partner.")}
          </p>
        </div>
      </div>
    </div>
  );
}
