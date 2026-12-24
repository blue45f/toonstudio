/**
 * 페이지 중간에 세로 여백을 넣거나 빼는 자리.
 *
 * 누르기 전에 무엇이 내려가고 무엇이 제자리에 남는지, 뺄 수 없으면 무엇이 막는지 적는다. 넣고 빼는 규칙은 `studio-shift-drawing`에 있다.
 */
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ScissorsLineDashed } from "lucide-react";
import { useMemo, useState } from "react";

import { useStudioInspectorFocusDetails } from "../inspector/inspector-focus-effect";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { describeStudioElementKinds } from "./studio-element-kind-copy";
import { useStudioImageInk } from "./studio-image-ink";
import { readStudioPageLayout } from "./studio-page-layout";
import {
  planStudioVerticalSpace, planStudioVerticalSpaceMove, STUDIO_VERTICAL_SPACE_PRESETS, studioSheetsNearBaseline,
  type StudioVerticalSpaceOperation, type StudioVerticalSpacePage, type StudioVerticalSpacePlan,
} from "./studio-shift-drawing";

import type { StudioCanvasDimensionsFormProps } from "../canvas/StudioCanvasDimensionsForm";
import type { StudioPageMovePlanner } from "../canvas/studio-page-canvas-size";
import type { LayerGroup } from "../layer/layers";
import type { El, ImageEl } from "../studio-element-model";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface StudioShiftDrawingSectionProps extends Pick<StudioCanvasDimensionsFormProps, "pageId" | "comments"> {
  readonly elements: readonly El[];
  readonly groups?: readonly LayerGroup[];
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly selectedIds?: readonly string[];
  readonly initialAnchorY?: number;
  /** 가려진 동안에는 획을 그을 때마다 다시 계산하지 않는다. */
  readonly hidden?: boolean;
  readonly disabled?: boolean;
  /** 페이지의 내용을 옮긴다. 자리가 어긋난 팀 댓글 핀의 수를 주고, 옮기지 않았으면 null이다. */
  readonly onApplyMove: (plan: StudioPageMovePlanner) => { readonly leftTeamPins: number } | null;
  readonly className?: string;
}

type Translate = (ko: string, en: string) => string;

const BUTTON_BASE =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors duration-150 [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none";
const QUIET_BUTTON = cn(BUTTON_BASE, "border-line bg-card tabular-nums text-fg-2 hover:bg-raised");
const INPUT_CLASS =
  "min-h-11 rounded border border-line bg-panel px-2 text-xs font-medium tabular-nums text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

/** 누르기 전에 알아야 할 것. 막힌 까닭이 있으면 그것만 적는다. */
function describePlan(plan: StudioVerticalSpacePlan, groups: readonly LayerGroup[], bt: Translate): string[] {
  const { request: { operation, amount }, canvasH: height, limit, blockers, besideBlockers, moved, stretched, crossing, backdrops, maskedCorrections } = plan;
  const inserting = operation === "insertion";
  const hiddenIn = (elements: readonly El[]) => elements.filter((element) => isEffectivelyHidden(element, groups)).length;
  if (!plan.ok) {
    if (amount === 0) return [bt("높이를 1px보다 크게 적어 주세요.", "Enter a height of at least 1px.")];
    const lines: string[] = [];
    if (blockers.length > 0) {
      lines.push(formatI18nTemplate(bt("뺄 구간에 {kinds}가 있어요. 지우지 않으려고 멈췄어요.", "The band to remove contains {kinds}. Nothing is deleted, so it stops here."), { kinds: describeStudioElementKinds(blockers) }));
      const hidden = hiddenIn(blockers);
      if (hidden > 0) lines.push(formatI18nTemplate(bt("그중 {n}개는 숨긴 것이라 캔버스에 보이지 않아요.", "Hidden among them, so not visible on the canvas: {n}."), { n: hidden }));
      if (besideBlockers.length > 0) lines.push(formatI18nTemplate(bt(
        "그중 {n}개는 페이지의 왼쪽이나 오른쪽 밖에 있어 보이지 않아요. 페이지를 옆으로 늘리면 볼 수 있어요.",
        "Off the left or right side of the page among them, so not visible: {n}. Widen the page to see them.",
      ), { n: besideBlockers.length }));
    }
    lines.push(formatI18nTemplate(inserting
      ? bt("페이지는 30,000px까지 길어질 수 있어요. 지금은 {limit}px까지 넣을 수 있어요.", "A page can be up to 30,000px tall. You can add up to {limit}px now.")
      : bt("이 기준선 아래로는 {limit}px까지 뺄 수 있어요.", "Below this line you can remove up to {limit}px."), { limit }));
    return lines;
  }
  const lines = [moved.length === 0
    ? formatI18nTemplate(bt("기준선 아래에 놓인 것이 없어요. 페이지 높이만 {height}px로 바뀌어요.", "Nothing sits below the line. Only the page height changes, to {height}px."), { height })
    : formatI18nTemplate(inserting
      ? bt("아래에 있는 것 {n}개가 {amount}px 내려가고, 페이지는 {height}px가 돼요.", "Items below that move down {amount}px: {n}. The page becomes {height}px tall.")
      : bt("아래에 있는 것 {n}개가 {amount}px 올라오고, 페이지는 {height}px가 돼요.", "Items below that move up {amount}px: {n}. The page becomes {height}px tall."), { n: moved.length, amount, height })];
  if (stretched.length > 0) {
    lines.push(formatI18nTemplate(inserting
      ? bt("기준선에 걸친 컷 {n}개는 그만큼 길어져요.", "Cuts on the line that get that much taller: {n}.")
      : bt("구간을 지나는 컷 {n}개는 그만큼 짧아져요.", "Cuts across the band that get that much shorter: {n}."), { n: stretched.length }));
  }
  if (crossing.length > 0) {
    lines.push(formatI18nTemplate(bt(
      "기준선에 걸친 {kinds}는 늘리거나 자르지 않아요. 가운데가 기준선보다 위면 그대로 두고, 아래면 내려요.",
      "On the line, {kinds} keep their size and are not cut. They stay if their middle is above the line and move if it is below.",
    ), { kinds: describeStudioElementKinds(crossing) }));
  }
  if (backdrops.length > 0) {
    lines.push(formatI18nTemplate(bt(
      "페이지 전체를 덮는 {kinds}는 제자리에 둬요. 그 위에 올린 것과 어긋날 수 있어요.",
      "Covering the whole page, {kinds} stay in place. What sits on top may no longer line up.",
    ), { kinds: describeStudioElementKinds(backdrops) }));
  }
  if (maskedCorrections.length > 0) {
    lines.push(formatI18nTemplate(bt(
      "마스크로 한 곳에만 건 보정 {n}개는 제자리에 남아요. 옮겨지는 그림과 어긋날 수 있어요.",
      "Corrections limited by a mask that stay in place: {n}. They may no longer line up with the art that moves.",
    ), { n: maskedCorrections.length }));
  }
  const changed = [...moved, ...stretched];
  const hidden = hiddenIn(changed), locked = changed.filter((element) => isEffectivelyLocked(element, groups)).length;
  if (hidden > 0) lines.push(formatI18nTemplate(bt("그중 숨긴 것 {n}개도 함께 움직여요.", "Hidden items that move too: {n}."), { n: hidden }));
  if (locked > 0) lines.push(formatI18nTemplate(bt("그중 잠근 것 {n}개도 잠긴 채로 함께 움직여요.", "Locked items that move too and stay locked: {n}."), { n: locked }));
  return lines;
}

/** 고른 것이 보이는 칸의 위와 아래. */
function selectionEdges({ elements, groups = [] }: StudioVerticalSpacePage, selectedIds: readonly string[]): { readonly top: number; readonly bottom: number } | null {
  if (selectedIds.length === 0) return null;
  const { shownBox } = readStudioPageLayout(elements, groups);
  const boxes = elements.filter(({ id }) => selectedIds.includes(id)).flatMap((element) => shownBox(element) ?? []);
  return boxes.length === 0 ? null : { top: Math.floor(Math.min(...boxes.map(({ top }) => top))), bottom: Math.ceil(Math.max(...boxes.map(({ bottom }) => bottom))) };
}

const NOTHING_SELECTED: readonly string[] = [];
const NO_GROUPS: LayerGroup[] = [];

export function StudioShiftDrawingSection({
  elements, groups, canvasWidth, canvasHeight, selectedIds = NOTHING_SELECTED, initialAnchorY, hidden = false, disabled = false, onApplyMove, className,
}: StudioShiftDrawingSectionProps) {
  const bt = useBilingual("studio.verticalSpace");
  const [open, setOpen] = useState(false);
  const [operation, setOperation] = useState<StudioVerticalSpaceOperation>("insertion");
  const [baseline, setBaseline] = useState(() => Math.min(Math.ceil(canvasHeight), Math.max(0, Math.round(initialAnchorY ?? canvasHeight / 2))));
  const [amount, setAmount] = useState(300);
  const [notice, setNotice] = useState<string | null>(null);
  const ref = useStudioInspectorFocusDetails("canvas.vertical-space");

  const shown = open && !hidden;
  const page = useMemo<StudioVerticalSpacePage | null>(
    () => (shown ? { elements: [...elements], groups: groups ? [...groups] : NO_GROUPS, canvasW: canvasWidth, canvasH: canvasHeight } : null),
    [canvasHeight, canvasWidth, elements, groups, shown],
  );
  const request = useMemo(() => ({ operation, baseline, amount }), [amount, baseline, operation]);
  const sheets = useMemo(() => (page ? studioSheetsNearBaseline(page, request) : []), [page, request]);
  const inks = useStudioImageInk(sheets);
  const measuring = sheets.some(({ src }) => !inks.has(src));
  const inkOf = (image: ImageEl) => inks.get(image.src);
  const plan = useMemo(() => (page ? planStudioVerticalSpace(page, request, (image) => inks.get(image.src)) : null), [inks, page, request]);
  const edges = useMemo(() => (page ? selectionEdges(page, selectedIds) : null), [page, selectedIds]);
  const inserting = operation === "insertion";
  // 컷을 끌어 맞춘 페이지는 높이가 소수다. 넣고 뺀 뒤의 높이와 같이 올려 적는다.
  const pageHeight = Math.ceil(canvasHeight);

  const change = (next: { operation?: StudioVerticalSpaceOperation; baseline?: number; amount?: number }) => {
    if (next.operation) setOperation(next.operation);
    if (next.baseline !== undefined) setBaseline(Math.min(pageHeight, Math.max(0, Math.round(next.baseline) || 0)));
    if (next.amount !== undefined) setAmount(Math.max(0, Math.round(next.amount) || 0));
    setNotice(null);
  };
  const apply = () => {
    const result = onApplyMove((latest) => planStudioVerticalSpaceMove(latest, request, inkOf));
    if (!result) {
      setNotice(bt("지금은 옮기지 못했어요. 그리던 것을 마치고 다시 눌러 주세요.", "Couldn't move the page right now. Finish what you're drawing and try again."));
      return;
    }
    const done = formatI18nTemplate(inserting
      ? bt("{amount}px을 넣었어요. 되돌리기 한 번으로 돌아와요.", "Added {amount}px. One undo brings it back.")
      : bt("{amount}px을 뺐어요. 되돌리기 한 번으로 돌아와요.", "Removed {amount}px. One undo brings it back."), { amount });
    const pins = result.leftTeamPins === 0 ? "" : ` ${formatI18nTemplate(bt("팀 댓글 핀 {n}개는 페이지 높이가 바뀐 만큼 자리가 어긋났어요. 하나씩 확인하고 끌어 맞춰 주세요.", "Team comment pins shifted with the page height: {n}. Check each one and drag it into place."), { n: result.leftTeamPins })}`;
    setNotice(done + pins);
  };

  const inTheWay = inserting ? plan?.crossing : plan?.blockers;
  const gap = plan?.gap && inTheWay && inTheWay.length > 0 ? plan.gap : null;

  return (
    <details
      ref={ref}
      data-studio-shift-drawing="true"
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={cn("mt-2 rounded-xl border border-line bg-panel/90 p-2.5 text-xs text-fg [word-break:keep-all]", className)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-2 font-semibold text-fg transition-colors duration-150 hover:bg-raised/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none">
        <span className="inline-flex items-center gap-1.5">
          <ScissorsLineDashed size={15} aria-hidden />
          <span>{bt("세로 스크롤 여백 벌리기·좁히기", "Open or close vertical space")}</span>
        </span>
        <span className="rounded border border-line bg-card px-2 py-0.5 text-xs tabular-nums text-fg-2">
          {plan?.ok ? `${pageHeight}px → ${plan.canvasH}px` : `${pageHeight}px`}
        </span>
      </summary>

      <div className="mt-2.5 flex flex-col gap-3 px-1">
        <p className="text-xs leading-relaxed text-fg-2">
          {bt("기준선 아래에 있는 것을 통째로 밀거나 당겨요. 그림은 지우거나 자르거나 찌그러뜨리지 않아요.", "Pushes or pulls everything below the line as one piece. Art is never deleted, cut or squashed.")}
        </p>
        <details className="rounded-lg border border-line/75 bg-card/45 px-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center rounded px-1 font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            {bt("무엇이 어떻게 움직이나요?", "What moves, and how?")}
          </summary>
          <ul className="flex list-disc flex-col gap-1 pb-2 pl-5 text-xs leading-relaxed text-fg-2">
            <li>{bt("컷은 안에 든 것을 모두 데리고 움직여요. 기준선이 옆변을 지나는 컷만 길어지거나 짧아져요. 비스듬한 윗변이나 아랫변을 지나면 모양을 지키려고 통째로 두거나 옮겨요.", "Cuts carry everything inside them. A cut gets taller or shorter only when the line crosses its sides. If the line crosses a slanted top or bottom edge, the whole cut stays or moves so it keeps its shape.")}</li>
            <li>{bt("말풍선 꼬리를 고정한 점, 대칭으로 그린 획의 축, 이 페이지의 자, 이 원고의 댓글 핀은 놓인 높이를 따라 움직여요.", "Pinned bubble tails, the axis of mirrored strokes, this page's rulers and this manuscript's comment pins follow the height they sit at.")}</li>
            <li>{bt("재단선도 함께 움직여요. 기준선이 재단선 안을 지나면 넣거나 뺀 만큼 길이가 달라져서 종이 크기와 맞지 않게 돼요.", "Print guides move too. If the line runs through them, they get that much taller or shorter and no longer match your paper size.")}</li>
            <li>{bt("안내선과 대칭 그리기의 축은 모든 페이지가 함께 써요. 페이지가 하나일 때만 따라 움직이고, 여러 페이지면 그대로 둬요.", "Guides and the mirror-drawing axis are shared by every page. They follow only when there is one page; otherwise they stay where they are.")}</li>
            <li>{bt("3D 장면에서 뽑은 톤과 선은 한 장처럼 함께 움직여요. 3D 카메라는 바뀌지 않아요.", "Tone and line layers taken from a 3D scene move as one image. The 3D camera doesn't change.")}</li>
            <li>{bt("팀 댓글 핀은 서버에 있어 함께 옮기지 못해요. 페이지 높이가 바뀌면 기준선 위에 있는 핀도 어긋나니, 넣거나 뺀 뒤에 하나씩 확인해 주세요.", "Team comment pins live on the server and can't be moved here. Changing the page height shifts them all, even above the line, so check each one afterwards.")}</li>
          </ul>
        </details>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={bt("여백 편집 방식", "Add or remove space")}>
          {([
            ["insertion", ArrowDownWideNarrow, bt("여백 추가 (밀기)", "Add space (push)")],
            ["deletion", ArrowUpNarrowWide, bt("여백 삭제 (당기기)", "Remove space (pull)")],
          ] as const).map(([value, Icon, label]) => (
            <button
              key={value}
              type="button"
              disabled={disabled}
              aria-pressed={operation === value}
              onClick={() => change({ operation: value })}
              className={cn(BUTTON_BASE, operation === value ? "border-accent bg-accent-soft/65 text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}
            >
              <Icon size={14} aria-hidden />
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={bt("웹툰 연출 호흡 프리셋", "Webtoon pacing presets")}>
          {STUDIO_VERTICAL_SPACE_PRESETS.map((preset) => (
            <button key={preset.id} type="button" disabled={disabled} onClick={() => change(preset)} className={QUIET_BUTTON}>
              {bt(preset.ko, preset.en)}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs text-fg-2">
            <span>{bt("기준선 세로 위치 (px)", "Line position from the top (px)")}</span>
            <input
              type="number"
              aria-label={bt("기준선 Y 좌표", "Line Y position")}
              min={0}
              max={pageHeight}
              disabled={disabled}
              value={baseline}
              onChange={(event) => change({ baseline: Number(event.target.value) })}
              className={INPUT_CLASS}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-fg-2">
            <span>{bt("여백 변화량 (px)", "Space to add or remove (px)")}</span>
            <input
              type="number"
              aria-label={bt("여백 변화량", "Amount of space")}
              min={0}
              step={20}
              disabled={disabled}
              value={amount}
              onChange={(event) => change({ amount: Number(event.target.value) })}
              className={INPUT_CLASS}
            />
          </label>
        </div>

        {edges ? (
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={bt("고른 것에 기준선 맞추기", "Set the line from the selection")}>
            <button type="button" disabled={disabled} onClick={() => change({ baseline: edges.top })} className={QUIET_BUTTON}>
              {bt("고른 것 바로 위로", "Just above selection")}
            </button>
            <button type="button" disabled={disabled} onClick={() => change({ baseline: edges.bottom })} className={QUIET_BUTTON}>
              {bt("고른 것 바로 아래로", "Just below selection")}
            </button>
          </div>
        ) : null}

        {plan ? (
          <ul
            aria-live="polite"
            className={cn("flex list-disc flex-col gap-1 rounded border bg-card/45 py-2 pl-6 pr-2.5 text-xs leading-relaxed", plan.ok ? "border-line/60 text-fg-2" : "border-warn/40 text-warn")}
          >
            {measuring
              ? <li>{bt("기준선에 걸친 그림에서 색이 있는 자리를 재고 있어요.", "Checking where the images on the line actually have color.")}</li>
              : describePlan(plan, groups ?? NO_GROUPS, bt).map((line) => <li key={line}>{line}</li>)}
          </ul>
        ) : null}

        {gap ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => change(inserting ? { baseline: (gap.top + gap.bottom) / 2 } : { baseline: gap.top, amount: Math.min(amount, gap.bottom - gap.top) })}
            className={QUIET_BUTTON}
          >
            {formatI18nTemplate(bt("아래의 빈 구간으로 맞추기 ({top}~{bottom}px)", "Use the empty gap below ({top}–{bottom}px)"), { top: gap.top, bottom: gap.bottom })}
          </button>
        ) : null}

        <button
          type="button"
          disabled={disabled || measuring || !plan?.ok}
          onClick={apply}
          className={cn(BUTTON_BASE, "border-accent bg-accent text-on-accent hover:brightness-105")}
        >
          {inserting ? bt("여백 추가 적용", "Add this space") : bt("여백 삭제 적용", "Remove this space")}
        </button>
        {notice ? <p role="status" className="text-xs leading-relaxed text-fg-2">{notice}</p> : null}
      </div>
    </details>
  );
}
