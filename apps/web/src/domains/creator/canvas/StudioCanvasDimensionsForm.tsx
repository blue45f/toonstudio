import { useId, useMemo, useState } from "react";
import {
  isStudioCanvasWidth,
  STUDIO_CANVAS_MIN_WIDTH, STUDIO_CANVAS_MAX_WIDTH,
  STUDIO_CANVAS_MIN_HEIGHT, STUDIO_CANVAS_MAX_HEIGHT,
} from "@toonstudio/contracts/studio-authoring-geometry";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { describeStudioElementKinds } from "../page/studio-element-kind-copy";
import { studioPageCanvasSizeError, type StudioPageCanvasSize, type StudioPageMovePlanner } from "./studio-page-canvas-size";
import { anchorStudioPageCrop, countStudioPinsLeavingPage, planStudioPageCrop, studioElementsLeavingPage, studioSelectionCrop, type StudioPageAnchor, type StudioPageCrop } from "./studio-page-crop";

import type { LayerGroup } from "../layer/layers";
import type { StudioCommentThread } from "../review/comments";
import type { El } from "../studio-element-model";

export interface StudioCanvasDimensionsFormProps {
  readonly size: StudioPageCanvasSize;
  readonly elements?: readonly El[];
  readonly groups?: readonly LayerGroup[];
  readonly selectedIds?: readonly string[];
  readonly pageId?: string;
  /** 이 원고의 댓글. 새 페이지에 들지 못하는 핀은 자리를 잃으므로 미리 알린다. */
  readonly comments?: readonly Pick<StudioCommentThread, "anchor" | "resolved">[];
  readonly disabled: boolean;
  /** 새 크기와, 페이지의 내용을 옮기는 계산을 넘긴다. */
  readonly onApply?: (size: StudioPageCanvasSize, plan: StudioPageMovePlanner) => boolean;
}

type Translate = (ko: string, en: string) => string;

const ANCHORS: readonly (StudioPageAnchor & { readonly ko: string; readonly en: string })[] = [
  { x: 0, y: 0, ko: "왼쪽 위", en: "Top left" }, { x: 0.5, y: 0, ko: "위 가운데", en: "Top center" }, { x: 1, y: 0, ko: "오른쪽 위", en: "Top right" },
  { x: 0, y: 0.5, ko: "왼쪽 가운데", en: "Middle left" }, { x: 0.5, y: 0.5, ko: "한가운데", en: "Center" }, { x: 1, y: 0.5, ko: "오른쪽 가운데", en: "Middle right" },
  { x: 0, y: 1, ko: "왼쪽 아래", en: "Bottom left" }, { x: 0.5, y: 1, ko: "아래 가운데", en: "Bottom center" }, { x: 1, y: 1, ko: "오른쪽 아래", en: "Bottom right" },
];
const NO_ELEMENTS: readonly El[] = [];
const NO_GROUPS: readonly LayerGroup[] = [];
const NOTHING_SELECTED: readonly string[] = [];
const NO_COMMENTS: NonNullable<StudioCanvasDimensionsFormProps["comments"]> = [];

const fill = (text: string, values: Readonly<Record<string, string | number>>): string =>
  Object.entries(values).reduce((copy, [name, value]) => copy.replace(`{${name}}`, String(value)), text);

/** 내용이 어느 쪽으로 얼마나 옮겨지는지. 그대로면 null이다. */
function describeShift({ x, y }: StudioPageCrop, bt: Translate): string | null {
  const parts = [
    x === 0 ? null : fill(x < 0 ? bt("오른쪽으로 {n}px", "right by {n}px") : bt("왼쪽으로 {n}px", "left by {n}px"), { n: Math.abs(x) }),
    y === 0 ? null : fill(y < 0 ? bt("아래로 {n}px", "down by {n}px") : bt("위로 {n}px", "up by {n}px"), { n: Math.abs(y) }),
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : fill(bt("페이지의 내용이 모두 {way} 옮겨져요.", "Everything on the page moves {way}."), { way: parts.join(", ") });
}

export function StudioCanvasDimensionsForm({
  size: { width: pageWidth, height: storedHeight }, elements = NO_ELEMENTS, groups = NO_GROUPS, selectedIds = NOTHING_SELECTED, pageId = "", comments = NO_COMMENTS, disabled, onApply,
}: StudioCanvasDimensionsFormProps) {
  const bt = useBilingual("studio.canvasSize");
  const id = useId();
  // 컷을 끌어 맞춘 페이지는 높이가 소수다. 크기는 정수로만 정할 수 있으므로 올려 적은 데서 시작한다.
  const pageHeight = Math.ceil(storedHeight);
  // 적은 값은 그때의 페이지 크기에 딸린 것이다. 크기가 바뀌면 새 크기부터 다시 보여 준다.
  const basis = `${pageWidth}x${pageHeight}`;
  const [draft, setDraft] = useState<{ readonly basis: string; readonly width: string; readonly height: string } | null>(null);
  const [anchor, setAnchor] = useState<StudioPageAnchor>({ x: 0, y: 0 });
  const [message, setMessage] = useState<string | null>(null);
  const { width, height } = draft?.basis === basis ? draft : { width: String(pageWidth), height: String(pageHeight) };
  const next = { width: Number(width), height: Number(height) };
  const error = studioPageCanvasSizeError(next);
  const blocked = disabled || !onApply;
  const crop = anchorStudioPageCrop({ width: pageWidth, height: pageHeight }, next, anchor);
  const page = useMemo(() => ({ elements: [...elements], groups: [...groups], canvasW: pageWidth, canvasH: pageHeight }), [elements, groups, pageHeight, pageWidth]);
  const selection = useMemo(() => studioSelectionCrop(page, selectedIds), [page, selectedIds]);
  const selectionError = selection ? studioPageCanvasSizeError(selection) : null;

  const leavingLines = (target: StudioPageCrop): string[] => {
    const leaving = studioElementsLeavingPage(page, target);
    const pins = countStudioPinsLeavingPage(comments, pageId, { width: pageWidth, height: pageHeight }, target);
    return [
      leaving.length === 0 ? null : fill(bt(
        "{kinds}가 페이지 밖으로 나가요. 지우지 않고 남겨 두니, 페이지를 다시 늘리면 보여요.",
        "Ending up outside the page: {kinds}. They are kept, so extending the page again brings them back.",
      ), { kinds: describeStudioElementKinds(leaving) }),
      pins === 0 ? null : fill(bt(
        "이 원고의 댓글 핀 {n}개가 페이지 밖으로 나가 가장자리에 붙어요. 페이지를 다시 늘려도 제자리로 가지 않고, 되돌리기를 해야 돌아와요.",
        "This manuscript's comment pins that end up outside stick to the edge: {n}. Extending the page again won't bring them back; only undo will.",
      ), { n: pins }),
    ].filter((line) => line !== null);
  };
  const edit = (values: { readonly width?: string; readonly height?: string }) => {
    setDraft({ basis, width, height, ...values });
    setMessage(null);
  };
  const apply = (target: StudioPageCrop) => {
    if (blocked || !onApply) return;
    const rejected = bt("대지 크기를 바꾸지 못했어요. 지금 편집할 수 있는 원고인지 확인해 주세요.", "The page size wasn't changed. Check whether this manuscript can be edited now.");
    try {
      const stays = target.x === 0 && target.y === 0;
      const left = leavingLines(target);
      const applied = onApply({ width: target.width, height: target.height }, (latest) => planStudioPageCrop(latest, target));
      setMessage(!applied ? rejected : [
        stays ? bt("대지 크기를 바꿨어요. 원고에 놓인 것은 그 자리에 그대로 있어요.", "The page size was changed. Everything stays where it was.")
          : fill(bt("페이지를 {width}×{height}px로 맞췄어요. 되돌리기 한 번으로 돌아와요.", "The page is now {width}×{height}px. One undo brings it back."), { width: target.width, height: target.height }),
        ...left,
      ].join(" "));
      if (applied) setDraft(null);
    } catch {
      setMessage(rejected);
    }
  };

  const changed = next.width !== pageWidth || next.height !== pageHeight;
  const preview = !error && changed ? [describeShift(crop, bt), ...leavingLines(crop)].filter((line) => line !== null) : [];
  const leftBySelection = selection ? leavingLines(selection) : [];
  const errorText = error ? bt(error, isStudioCanvasWidth(next.width)
    ? `Enter a page height between ${STUDIO_CANVAS_MIN_HEIGHT} and ${STUDIO_CANVAS_MAX_HEIGHT}px as a whole number.`
    : `Enter a page width between ${STUDIO_CANVAS_MIN_WIDTH} and ${STUDIO_CANVAS_MAX_WIDTH}px as a whole number.`) : null;
  const inputClass = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-2 tabular-nums text-fg focus-visible:outline-accent";

  return <form noValidate className="grid gap-2 rounded-xl border border-line bg-card p-2 [word-break:keep-all]"
    aria-label={bt("대지 실제 크기", "Page size")}
    onSubmit={(event) => {
      event.preventDefault();
      if (errorText) { setMessage(blocked ? null : errorText); return; }
      apply(crop);
    }}>
    <div className="grid grid-cols-2 gap-2">
      <label htmlFor={`${id}-width`} className="grid min-w-0 gap-1 text-xs font-semibold text-fg">
        {bt("대지 폭 (px)", "Page width (px)")}
        <input id={`${id}-width`} type="number" inputMode="numeric" min={STUDIO_CANVAS_MIN_WIDTH} max={STUDIO_CANVAS_MAX_WIDTH} step={1}
          value={width} disabled={blocked} aria-describedby={`${id}-limits`} aria-invalid={error !== null || undefined}
          onChange={(event) => edit({ width: event.currentTarget.value })} className={inputClass} />
      </label>
      <label htmlFor={`${id}-height`} className="grid min-w-0 gap-1 text-xs font-semibold text-fg">
        {bt("대지 높이 (px)", "Page height (px)")}
        <input id={`${id}-height`} type="number" inputMode="numeric" min={STUDIO_CANVAS_MIN_HEIGHT} max={STUDIO_CANVAS_MAX_HEIGHT} step={1}
          value={height} disabled={blocked} aria-describedby={`${id}-limits`} aria-invalid={error !== null || undefined}
          onChange={(event) => edit({ height: event.currentTarget.value })} className={inputClass} />
      </label>
    </div>
    <p id={`${id}-limits`} className="text-xs leading-relaxed text-fg-2">
      {bt("폭 100~4000px · 높이 100~30000px의 정수로 입력하세요. 그림의 크기는 바뀌지 않아요.", "Whole numbers: width 100–4000px, height 100–30000px. Your art keeps its size.")}
    </p>

    <fieldset disabled={blocked} className="flex items-start gap-3">
      <legend className="mb-1 text-xs font-semibold text-fg">{bt("기준점", "Anchor")}</legend>
      <div className="grid shrink-0 grid-cols-3 gap-0.5 rounded-lg border border-line bg-canvas p-0.5">
        {ANCHORS.map(({ x, y, ko, en }) => {
          const chosen = anchor.x === x && anchor.y === y;
          return (
            <label key={`${x}-${y}`} title={bt(ko, en)} className={cn("grid size-11 cursor-pointer place-items-center rounded-md focus-within:outline focus-within:outline-2 focus-within:outline-accent", chosen ? "bg-accent-soft" : "hover:bg-raised")}>
              <input type="radio" name={`${id}-anchor`} aria-label={bt(ko, en)} checked={chosen} onChange={() => { setAnchor({ x, y }); setMessage(null); }} className="sr-only" />
              <span aria-hidden className={cn("rounded-full", chosen ? "size-3 bg-accent" : "size-1.5 bg-fg-3")} />
            </label>
          );
        })}
      </div>
      <p className="min-w-0 text-xs leading-relaxed text-fg-2">
        {bt("지금 그림이 새 페이지에서 붙어 있을 자리예요. 아래쪽을 고르면 위가 늘거나 잘려요.", "Where your current art stays on the new page. Pick a bottom point to add or cut at the top.")}
      </p>
    </fieldset>

    <button type="submit" disabled={blocked || error !== null} className="min-h-11 min-w-11 rounded-lg border border-accent bg-accent-soft px-3 text-sm font-semibold text-fg disabled:opacity-50 focus-visible:outline-accent">
      {bt("현재 페이지 크기 적용", "Apply to this page")}
    </button>
    <button type="button" disabled={blocked || !selection || selectionError !== null} onClick={() => selection && apply(selection)}
      className="min-h-11 rounded-lg border border-line bg-canvas px-3 text-sm font-semibold tabular-nums text-fg hover:bg-raised disabled:opacity-50 focus-visible:outline-accent">
      {selection ? `${bt("선택에 맞춰 자르기", "Crop to selection")} (${selection.width}×${selection.height}px)` : bt("선택에 맞춰 자르기", "Crop to selection")}
    </button>
    <p className="text-xs leading-relaxed text-fg-3">
      {selectionError
        ? bt("고른 것이 페이지로 쓸 수 있는 크기를 벗어나 맞출 수 없어요.", "The selection is outside the sizes a page can have.")
        : selection
          ? leftBySelection.join(" ") || bt("고른 것의 테두리에 페이지를 맞춰요.", "Fits the page to the edges of the selection.")
          : bt("캔버스에서 요소를 고르면 그 테두리에 페이지를 맞춰 자를 수 있어요.", "Select items on the canvas to crop the page to their edges.")}
    </p>
    <p className="text-xs leading-relaxed text-fg-3">
      {bt("말풍선 꼬리, 이 페이지의 자와 재단선, 이 원고의 댓글 핀도 함께 옮겨요. 안내선은 모든 페이지가 함께 써서 페이지가 하나일 때만 옮겨요. 팀 댓글 핀은 서버에 있어 함께 옮기지 못하니, 바꾼 뒤에 하나씩 확인해 주세요.", "Bubble tails, this page's rulers and print guides, and this manuscript's comment pins move too. Guides are shared by every page, so they move only when there is one page. Team comment pins live on the server and can't be moved here, so check each one afterwards.")}
    </p>
    {preview.length > 0 && !message ? <ul className="grid gap-1 text-xs leading-relaxed text-fg-2">{preview.map((line) => <li key={line}>{line}</li>)}</ul> : null}
    {(message || errorText) && <p role="status" className="text-xs leading-relaxed text-fg-2">{message || errorText}</p>}
  </form>;
}
