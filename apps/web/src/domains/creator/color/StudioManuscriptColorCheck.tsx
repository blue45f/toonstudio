import { X } from "lucide-react";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { BRUSH_PRESETS } from "../brush/brush";
import { studioBrushDisplayName } from "../brush/studio-brush-discovery";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { useStudioLiveCanvasBridge } from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import { rememberSharedStudioRecentColor } from "../workspace/recent-colors-bridge";
import { normalizeHexColor } from "./color-utils";
import {
  findNearlySameColors,
  formatPageRanges,
  readManuscriptBrushes,
  readManuscriptColors,
  unifyManuscriptColors,
  type ManuscriptBrushUse,
  type ManuscriptBrushWidthUse,
  type ManuscriptColorUse,
} from "./manuscript-color-usage";
import { createPalette, MAX_COLORS_PER_PALETTE, MAX_PALETTE_NAME_LENGTH } from "./palette-library";
import { getProductStudioPaletteSqliteRepository } from "./palette-sqlite-repository";

import type { PageState } from "../project/page-state";
import type { StudioCuttoonEditorViewSession } from "../studio-cuttoon-editor/StudioCuttoonEditorViewSession";

const NO_PAGES: readonly PageState[] = [];
const FIRST_COLORS = 24;
const FIRST_BRUSHES = 6;
const FIRST_WIDTHS = 6;
const TILE = "flex min-h-11 min-w-0 items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const MORE = buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 text-xs" });

function Section({ title, note, children }: { readonly title: string; readonly note?: string; readonly children?: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-2 border-t border-line px-3 py-3 [word-break:keep-all] [overflow-wrap:anywhere]">
      <h3 id={id} className="text-sm font-semibold text-fg">{title}</h3>
      {note ? <p className="text-xs text-fg-2">{note}</p> : null}
      {children}
    </section>
  );
}

const Swatch = ({ hex }: { readonly hex: string }) =>
  <span aria-hidden="true" className="size-7 shrink-0 rounded-md border border-line-strong" style={{ background: hex }} />;

/**
 * 원고 전체에서 쓴 색과 붓을 보여 주고, 거의 같은 색을 한 색으로 맞춘다.
 * 그리면서 볼 수 있도록 화면을 막지 않는 창이다. 맞추기는 한 번의 실행 취소로 되돌아간다.
 */
export function StudioManuscriptColorCheck({ session: s, onClose, triggerRef }: {
  readonly session: Pick<
    StudioCuttoonEditorViewSession,
    "color" | "title" | "setColor" | "setStrokeWidth" | "setBrushOpacity" | "applyStudioBrushCatalogSelection"
  >;
  readonly onClose: () => void;
  readonly triggerRef: RefObject<HTMLElement | null>;
}): ReactElement {
  const bt = useBilingual("StudioManuscriptColorCheck");
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const brushRequestRef = useRef(0);
  const bridge = useStudioLiveCanvasBridge();
  // 획을 그리는 동안에는 캔버스가 먼저다. 목록은 그다음에 따라온다.
  const pages = useDeferredValue(bridge?.pages ?? NO_PAGES);
  const colors = useMemo(() => readManuscriptColors(pages), [pages]);
  const nearlySame = useMemo(() => findNearlySameColors(colors), [colors]);
  const brushes = useMemo(() => readManuscriptBrushes(pages), [pages]);
  const [notice, setNotice] = useState("");
  const [allColors, setAllColors] = useState(false);
  const [allBrushes, setAllBrushes] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, []);
  const close = () => {
    onClose();
    triggerRef.current?.focus({ preventScroll: true });
  };

  const say = (template: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(template, values);
  const where = (uses: string, usedPages: readonly number[]) => pages.length > 1
    ? `${uses} · ${say(bt("{pages}쪽", "p. {pages}"), { pages: formatPageRanges(usedPages) })}`
    : uses;
  const places = (use: ManuscriptColorUse) =>
    where(say(bt("{count}곳", "×{count}"), { count: use.uses.toLocaleString() }), use.pages);
  const brushName = (brush: ManuscriptBrushUse) =>
    studioBrushDisplayName(brush.brushId, brush.name ?? BRUSH_PRESETS.find((preset) => preset.id === brush.brushId)?.name, bt) ?? brush.brushId;

  const pickColor = (hex: string) => {
    s.setColor(hex);
    rememberSharedStudioRecentColor(hex);
    setNotice(say(bt("이제 {hex} 색으로 그려요.", "Now drawing with {hex}."), { hex }));
  };

  const pickBrush = async (brush: ManuscriptBrushUse, { width, opacity }: ManuscriptBrushWidthUse) => {
    const request = ++brushRequestRef.current;
    const selection = await materializeStudioBrushCatalogSelection(brush.brushId).catch(() => null);
    if (brushRequestRef.current !== request) return;
    // 지금 쓰는 색을 지키려고 붓이 권하는 색은 뺀다. 크기 고정을 켜 두었어도 고른 굵기로 바꾼다.
    if (selection) s.applyStudioBrushCatalogSelection({ ...selection, defaultColor: undefined });
    s.setStrokeWidth(width);
    s.setBrushOpacity(opacity);
    setNotice(selection
      ? say(bt("이제 {brush} {width}px로 그려요.", "Now drawing with {brush} at {width}px."), { brush: brushName(brush), width })
      : say(bt("이 붓은 지금 목록에 없어서 굵기만 {width}px로 맞췄어요.", "That brush is not in your list, so only the width changed to {width}px."), { width }));
  };

  const unify = (group: readonly ManuscriptColorUse[], hex: string) => {
    if (!bridge) return;
    const result = unifyManuscriptColors(bridge.readPages?.() ?? bridge.pages, group.map((color) => color.hex), hex);
    if (result.changed === 0) {
      setNotice(bt("다른 색을 쓴 곳이 모두 잠겨 있어서 바꾸지 않았어요. 잠금을 풀고 다시 눌러 주세요.", "Every place that uses the other color is locked, so nothing changed. Unlock them and try again."));
      return;
    }
    if (!bridge.commitPages(result.pages)) {
      setNotice(bt("지금은 원고를 바꿀 수 없어요. 그리던 획이나 저장을 마친 뒤 다시 눌러 주세요.", "The manuscript cannot be changed right now. Finish the current stroke or save, then try again."));
      return;
    }
    const kept = [
      result.lockedLayers > 0
        ? say(bt("잠근 레이어 {count}개는 그대로 두었어요.", "Locked layers left as they were: {count}."), { count: result.lockedLayers })
        : "",
      result.lockedPages > 0
        ? say(bt("검수로 잠근 페이지 {count}개는 그대로 두었어요.", "Pages locked for review left as they were: {count}."), { count: result.lockedPages })
        : "",
    ];
    setNotice([
      say(bt("{count}곳을 {hex} 색으로 맞췄어요. 실행 취소로 되돌릴 수 있어요.", "Changed to {hex}: {count}. Use Undo to go back."), { count: result.changed.toLocaleString(), hex }),
      ...kept,
    ].filter(Boolean).join(" "));
    // 누른 단추가 묶음과 함께 사라지므로 초점을 창 제목으로 옮긴다.
    titleRef.current?.focus({ preventScroll: true });
  };

  const savePalette = async () => {
    const saved = colors.slice(0, MAX_COLORS_PER_PALETTE).map((color) => color.hex);
    const title = s.title?.trim();
    const name = title ? say(bt("{title} 색", "{title} colors"), { title }) : bt("원고에서 쓴 색", "Manuscript colors");
    setSaving(true);
    try {
      await getProductStudioPaletteSqliteRepository().save(createPalette(name.slice(0, MAX_PALETTE_NAME_LENGTH), saved));
      setNotice(say(bt("이 기기의 내 팔레트에 색 {count}개를 저장했어요.", "Saved to your palettes on this device. Colors: {count}."), { count: saved.length }));
    } catch {
      setNotice(bt("팔레트를 저장하지 못했어요. 내 팔레트가 가득 찼다면 안 쓰는 것을 지운 뒤 다시 눌러 주세요.", "The palette could not be saved. If your palettes are full, delete one you no longer use and try again."));
    } finally {
      setSaving(false);
    }
  };

  const shownColors = allColors ? colors : colors.slice(0, FIRST_COLORS);
  const shownBrushes = allBrushes ? brushes : brushes.slice(0, FIRST_BRUSHES);
  const countWidths = (list: readonly ManuscriptBrushUse[], most: number) =>
    list.reduce((sum, brush) => sum + Math.min(brush.widths.length, most), 0);
  const hiddenWidths = allBrushes ? 0 : countWidths(brushes, Infinity) - countWidths(shownBrushes, FIRST_WIDTHS);
  const currentColor = normalizeHexColor(s.color);

  return createPortal(
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- 창 안 단추에서 누른 Esc를 창이 받아 닫는다(APG dialog).
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        // 캔버스에서 누른 Escape는 선택 해제에 쓰이므로 창 안에서 누른 것만 받는다.
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
      className="fixed inset-x-2 bottom-2 z-[70] flex max-h-[70dvh] flex-col overflow-hidden rounded-2xl border border-line-strong bg-panel text-fg shadow-xl sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-36 sm:max-h-[calc(100dvh-9.75rem)] sm:w-[23rem]"
    >
      <header className="flex items-start gap-2 px-3 pt-2">
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className="min-w-0 flex-1 py-2.5 text-sm font-semibold outline-none [word-break:keep-all]">
          {bt("원고에서 쓴 색과 붓", "Colors and brushes in this manuscript")}
        </h2>
        <button
          type="button"
          aria-label={bt("닫기", "Close")}
          className={buttonClass({ variant: "quiet", size: "icon", className: "size-11 shrink-0" })}
          onClick={close}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <p className="px-3 pb-3 text-xs text-fg-2 [word-break:keep-all]">
          {bt("원고에 적힌 색과 붓을 그대로 모았어요. 숨긴 레이어와 사진, 그라데이션의 색은 빠져요.", "Collected as they are written in the manuscript. Hidden layers, photos and gradients are left out.")}
        </p>
        {colors.length === 0 ? (
          <p className="border-t border-line px-3 py-6 text-center text-xs text-fg-2 [word-break:keep-all]">
            {bt("아직 그린 것이 없어요. 그리면 쓴 색과 붓이 여기에 모여요.", "Nothing drawn yet. The colors and brushes you use will collect here.")}
          </p>
        ) : (
          <>
            <Section
              title={bt("거의 같은 색", "Nearly the same color")}
              note={nearlySame.length > 0
                ? bt("나란히 놓아야 겨우 구별되는 색이에요. 하나를 고르면 나머지를 쓴 곳도 그 색으로 바뀌어요.", "Hard to tell apart even side by side. Choose one, and every place that uses the others changes to it.")
                : bt("거의 같은 색은 없어요.", "No two colors are nearly the same.")}
            >
              {nearlySame.map((group) => (
                <div key={group.map((color) => color.hex).join()} className="space-y-1.5 rounded-lg border border-line p-2">
                  <div aria-hidden="true" className="flex h-7 overflow-hidden rounded-md border border-line-strong">
                    {group.map((color) => <span key={color.hex} className="flex-1" style={{ background: color.hex }} />)}
                  </div>
                  {group.map((color) => (
                    <div key={color.hex} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Swatch hex={color.hex} />
                      <span className="min-w-[min(100%,6rem)] flex-1 text-xs text-fg-2">{places(color)}</span>
                      <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 text-xs" })} onClick={() => unify(group, color.hex)}>
                        {say(bt("{hex} 색으로 맞추기", "Use {hex}"), { hex: color.hex })}
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </Section>
            <Section
              title={say(bt("쓴 색 {count}개", "Colors used: {count}"), { count: colors.length.toLocaleString() })}
              note={bt("누르면 그 색으로 그려요.", "Choose one to draw with it.")}
            >
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9.5rem),1fr))] gap-1.5">
                {shownColors.map((color) => (
                  <button
                    key={color.hex}
                    type="button"
                    aria-pressed={color.hex === currentColor}
                    onClick={() => pickColor(color.hex)}
                    className={cn(TILE, color.hex === currentColor ? "border-accent bg-accent-soft" : "border-line bg-card")}
                  >
                    <Swatch hex={color.hex} />
                    <span className="min-w-0">
                      <span className="block font-mono text-fg">{color.hex}</span>{" "}
                      <span className="block text-fg-2">{places(color)}</span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {shownColors.length < colors.length ? (
                  <button type="button" className={MORE} onClick={() => setAllColors(true)}>
                    {say(bt("나머지 {count}개 더 보기", "Show the other {count}"), { count: colors.length - shownColors.length })}
                  </button>
                ) : null}
                <button type="button" disabled={saving} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 text-xs" })} onClick={() => void savePalette()}>
                  {bt("내 팔레트에 저장", "Save to my palettes")}
                </button>
              </div>
            </Section>
            {brushes.length > 0 ? (
              <Section
                title={bt("쓴 붓과 굵기", "Brushes and widths used")}
                note={bt("누르면 그 붓과 굵기로 그려요.", "Choose one to draw with that brush and width.")}
              >
                {shownBrushes.map((brush) => (
                  <div key={brush.brushId} className="space-y-1.5">
                    <p className="text-xs font-medium text-fg">{brushName(brush)}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(allBrushes ? brush.widths : brush.widths.slice(0, FIRST_WIDTHS)).map((use) => (
                        <button key={`${use.width}/${use.opacity}`} type="button" className={cn(TILE, "border-line bg-card")} onClick={() => void pickBrush(brush, use)}>
                          <span>
                            <span className="sr-only">{brushName(brush)}</span>{" "}
                            <span className="font-medium text-fg">
                              {use.width}px{use.opacity < 1 ? ` · ${say(bt("불투명도 {percent}%", "opacity {percent}%"), { percent: Math.round(use.opacity * 100) })}` : ""}
                            </span>{" "}
                            <span className="text-fg-2">{where(say(bt("{count}획", "×{count}"), { count: use.uses.toLocaleString() }), use.pages)}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {hiddenWidths > 0 ? (
                  <button type="button" className={MORE} onClick={() => setAllBrushes(true)}>
                    {say(bt("나머지 굵기 {count}개 더 보기", "Show the other {count} widths"), { count: hiddenWidths })}
                  </button>
                ) : null}
              </Section>
            ) : null}
          </>
        )}
      </div>
      <p role="status" className={cn("shrink-0 text-xs font-medium text-fg [word-break:keep-all]", notice && "border-t border-line bg-raised px-3 py-2.5")}>{notice}</p>
    </div>,
    document.body,
  );
}
