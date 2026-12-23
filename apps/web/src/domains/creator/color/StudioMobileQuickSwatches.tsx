import { useStudioSharedColorHistory } from "./useStudioSharedColorHistory";
import { WEBTOON_PHONE_SWATCH_ROWS, WEBTOON_SWATCHES_PER_ROW } from "./webtoon-swatch-sections";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const KNOWN: ReadonlySet<string> = new Set(WEBTOON_PHONE_SWATCH_ROWS.flatMap((row) => row.swatches));

/** 폰 색 창의 바로 고르는 색. 누르면 주 색만 바뀌고 창은 그대로 남아 이어서 비교할 수 있다. */
export function StudioMobileQuickSwatches({ color, onPick }: {
  readonly color: string;
  readonly onPick: (hex: string) => void;
}): ReactElement {
  const bt = useBilingual("studio.mobileQuickSwatches");
  const history = useStudioSharedColorHistory();
  const current = color.toLowerCase();
  // 아래 줄에 이미 있는 색은 빼서, 색을 누를 때 줄이 새로 생기거나 밀리지 않게 한다.
  const recent = [...new Set(history.colors.map((hex) => hex.toLowerCase()))]
    .filter((hex) => !KNOWN.has(hex))
    .slice(0, WEBTOON_SWATCHES_PER_ROW);
  const rows = [
    ...(recent.length > 0 ? [{ id: "recent", label: bt("최근 쓴 색", "Recent colors"), swatches: recent }] : []),
    ...WEBTOON_PHONE_SWATCH_ROWS.map((row) => ({ id: row.id, label: bt(row.title, row.titleEn), swatches: row.swatches })),
  ];
  return (
    <div className="mt-3 flex flex-col gap-1.5" data-studio-mobile-quick-swatches="true">
      {rows.map((row) => (
        <div key={row.id} role="group" aria-label={row.label} data-studio-quick-swatch-row={row.id} className="grid grid-cols-6 gap-1.5">
          {row.swatches.map((hex) => {
            const picked = hex === current;
            return (
              <button
                key={hex}
                type="button"
                aria-label={bt(`색상 ${hex} 선택`, `Select color ${hex}`)}
                aria-pressed={picked}
                onClick={() => {
                  onPick(hex);
                  history.rememberColor(hex);
                }}
                className={cn(
                  "h-11 min-w-0 rounded-lg border border-line-strong transition-transform duration-[var(--motion-press)] ease-[var(--ease-out)] active:scale-95 motion-reduce:transition-none [forced-color-adjust:none]",
                  picked && "ring-2 ring-accent ring-offset-2 ring-offset-panel",
                  STUDIO_FOCUS_RING,
                )}
                style={{ background: hex }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
