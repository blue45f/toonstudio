import { Check, RotateCcw } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { CSP_MIX_PALETTE_TOOLS, type CspMixPaletteToolId } from "./studio-illustration-comprehensive-suite";

interface PaintPaletteProps {
  readonly activeColor: string;
  readonly padColor: string;
  readonly brushColor: string;
  readonly intermediate: readonly string[];
  readonly similar: readonly string[];
  readonly corners: readonly { readonly color: string; readonly assign: (color: string) => void }[];
  readonly onPick: (hex: string) => void;
  readonly onMix: (tool: CspMixPaletteToolId, paintHex?: string) => void;
  readonly onReset: () => void;
}

const surface = "min-w-0 rounded-xl border border-line bg-panel p-2.5";
const heading = "text-sm font-semibold text-fg";
const pigments = [
  ["#fffaf0", "흰색", "White"],
  ["#ffbe0b", "노랑", "Yellow"],
  ["#ff3b5c", "다홍", "Scarlet"],
  ["#2ec4b6", "청록", "Teal"],
  ["#3a86ff", "파랑", "Blue"],
] as const;

export function StudioPaintPalette({
  activeColor, padColor, brushColor, intermediate, similar, corners, onPick, onMix, onReset,
}: PaintPaletteProps) {
  const bt = useBilingual("studio.paintMix");
  const colors = {
    "mix-brush": { hex: activeColor, label: bt("선택한 색 올리기", "Add selected color") },
    "mix-blend": { hex: brushColor, label: bt("붓에 남은 색 섞기", "Blend paint left on brush") },
    "mix-eyedropper": { hex: padColor, label: bt("섞은 색 쓰기", "Use mixed color") },
  };
  const sameColor = brushColor === padColor && activeColor.toLowerCase() === padColor;
  const cornerLabels = [bt("왼쪽 위", "Top left"), bt("오른쪽 위", "Top right"), bt("왼쪽 아래", "Bottom left"), bt("오른쪽 아래", "Bottom right")];

  function colorGrid(grid: readonly string[], label: string) {
    return (
      <div className="grid grid-cols-5 gap-1">
        {grid.map((hex, index) => {
          const selected = activeColor.toLowerCase() === hex.toLowerCase();
          return (
            <button key={index} type="button" aria-pressed={selected} aria-label={`${label} ${index + 1} ${hex}`}
              data-app-tooltip-exclude="true" onClick={() => onPick(hex)}
              className={`grid min-h-11 place-items-center rounded-lg border border-line-strong hover:border-fg ${STUDIO_FOCUS_RING}`}
              style={{ backgroundColor: hex, forcedColorAdjust: "none" }}>
              {selected && <Check aria-hidden size={20} className="rounded-full border border-black/15 bg-white p-0.5 text-black" />}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div role="tabpanel" id="csp-ux-panel-color_palettes" aria-labelledby="csp-ux-tab-color_palettes"
      className="grid min-w-0 items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))] [word-break:keep-all]">
      <section className={surface}>
        <div className="flex items-center justify-between gap-1">
          <h3 className={heading}>{bt("색 혼합", "Mixing palette")}</h3>
          <button type="button" onClick={onReset} disabled={sameColor}
            className={`inline-flex min-h-11 min-w-11 items-center justify-end gap-1 rounded-lg px-1 font-medium text-fg-2 hover:bg-raised disabled:text-fg-3 ${STUDIO_FOCUS_RING}`}>
            <RotateCcw size={14} aria-hidden />{bt("선택한 색으로 시작", "Start with selection")}
          </button>
        </div>
        <p className="mb-2 leading-relaxed text-fg-2">{bt("물감을 눌러 섞고 마음에 들면 쓰세요.", "Tap a color to mix. Apply it when ready.")}</p>
        <div role="group" aria-label={bt("물감 더하기", "Add paint")} className="mb-2 grid grid-cols-5 gap-1">
          {pigments.map(([hex, ko, en]) => (
            <button key={hex} type="button" aria-label={bt(`${ko} 물감 더하기`, `Add ${en.toLowerCase()} paint`)}
              onClick={() => onMix("mix-brush", hex)} style={{ backgroundColor: hex, forcedColorAdjust: "none" }}
              className={`min-h-11 rounded-xl border border-line-strong hover:border-fg motion-safe:transition-transform motion-safe:active:scale-95 ${STUDIO_FOCUS_RING}`} />
          ))}
        </div>
        <div className="grid gap-1.5">
          {CSP_MIX_PALETTE_TOOLS.map(({ id }) => {
            const { label, hex } = colors[id];
            const picking = id === "mix-eyedropper";
            return (
              <button key={id} type="button" disabled={(id === "mix-blend" && brushColor === padColor) || (id === "mix-brush" && sameColor)}
                data-app-tooltip-exclude="true" onClick={() => onMix(id)}
                className={`flex min-h-12 min-w-0 items-center gap-2 rounded-xl border p-2 text-left text-xs font-medium disabled:text-fg-3 ${STUDIO_FOCUS_RING} ${
                  picking ? "border-accent bg-accent-soft text-fg" : "border-line bg-card enabled:hover:bg-raised"
                }`}>
                <span aria-hidden data-testid={picking ? "csp-mix-pad-swatch" : undefined}
                  style={{ backgroundColor: hex, forcedColorAdjust: "none" }}
                  className={`shrink-0 border border-line-strong ${picking ? "h-10 w-12 rounded-lg" : "size-8 rounded-full"}`} />
                <span className="min-w-0 flex-1">{label}</span>
                <span className="font-mono tabular-nums" aria-live={picking ? "polite" : undefined}>{hex.toUpperCase()}</span>
              </button>
            );
          })}
        </div>
      </section>
      <section className={surface}>
        <h3 className={heading}>{bt("중간색", "Between colors")}</h3>
        <p className="my-2 leading-relaxed text-fg-2">{bt("색을 고른 뒤 바꿀 모서리를 누르세요.", "Pick a swatch, then tap a corner to replace it.")}</p>
        <div className="mb-2 grid grid-cols-2 gap-1">
          {corners.map(({ color, assign }, i) => (
            <button key={i} type="button" className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card hover:bg-raised ${STUDIO_FOCUS_RING}`}
              aria-label={bt(`${cornerLabels[i]} 모서리에 선택한 색 넣기`, `Set ${cornerLabels[i]} to selected color`)}
              onClick={() => assign(activeColor)}>
              <span aria-hidden className="size-5 shrink-0 rounded-md border border-line-strong" style={{ backgroundColor: color, forcedColorAdjust: "none" }} />
              {cornerLabels[i]}
            </button>
          ))}
        </div>
        {colorGrid(intermediate, bt("중간색 타일", "Intermediate swatch"))}
      </section>
      <section className={surface}>
        <h3 className={heading}>{bt("비슷한 색", "Related colors")}</h3>
        <p className="my-2 leading-relaxed text-fg-2">{bt("선택한 색에서 밝기와 색감을 바꿔 보세요.", "Try lighter, darker, warmer and cooler shades.")}</p>
        {colorGrid(similar, bt("근사색 타일", "Related swatch"))}
      </section>
    </div>
  );
}
