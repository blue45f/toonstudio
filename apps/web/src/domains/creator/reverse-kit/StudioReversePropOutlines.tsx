import type { StudioSlimSamContour, StudioSlimSamContours } from "../onnx-slimsam/studio-onnx-slimsam";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface PropOutlineSelection {
  readonly group: StudioSlimSamContours;
  readonly selected: number;
  readonly point: { readonly x: number; readonly y: number };
}

interface Props {
  readonly selection: PropOutlineSelection;
  readonly busy: boolean;
  readonly onSelect: (choice: StudioSlimSamContour) => void;
}

/** 원화 크기를 바꾸지 않고 포함될 영역만 같은 배율로 보여준다. */
function outlinePath(mask: Uint8Array, width: number, height: number): string {
  const strips: string[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      const start = x;
      while (x + 1 < width && mask[y * width + x + 1]) x++;
      strips.push("M" + start + " " + y + "h" + (x + 1 - start) + "v1H" + start + "Z");
    }
  }
  return strips.join("");
}

export function StudioReversePropOutlines({ selection, busy, onSelect }: Props) {
  const t = useBilingual("creator.reverseKit.outlines");
  const { group, selected } = selection;
  if (group.options.length < 2) return null;
  return (
    <fieldset className="min-w-0 space-y-1" disabled={busy}>
      <legend className="text-xs font-semibold text-fg">{t("AI 윤곽 선택", "Choose an AI outline")}</legend>
      <div className="flex gap-1">
        {group.options.map((item, i) => {
          const picked = selected === item.index;
          const coverage = Math.max(1, Math.round(100 * item.preview.reduce((s, a) => s + (a ? 1 : 0), 0) / item.preview.length));
          const label = i === 0 ? t("추천", "Suggested") : t("윤곽 " + (i + 1), "Outline " + (i + 1));
          return (
            <button type="button" key={item.index} aria-pressed={picked}
              aria-label={t(label + ", 그림의 " + coverage + "%", label + ", " + coverage + "% of image")}
              className={"flex min-h-11 min-w-11 flex-1 flex-col items-center gap-1 rounded-lg border p-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent " +
                (picked ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}
              onClick={() => { if (!picked) onSelect(item); }}>
              <svg className="h-12 w-full" viewBox={"0 0 " + group.width + " " + group.height} aria-hidden>
                <path fill="currentColor" fillRule="nonzero" d={outlinePath(item.preview, group.width, group.height)} />
              </svg>
              <span className="[word-break:keep-all]">{picked && <span aria-hidden>✓ </span>}{label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
