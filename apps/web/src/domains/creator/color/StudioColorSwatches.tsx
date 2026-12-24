import { Check } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import {
  auditPaletteLuminanceContrast,
  simulateColorVisionHex,
  type ColorVisionSoftProofMode,
} from "./oklch-colorblind-softproof";
import { contrastWarning } from "./color-window-names";

import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** One Tab stop per color set. Arrow navigation never applies a color. */
export function StudioColorSwatches({ title, colors, value, onChoose, softProofMode = "none", showContrastAudit = false, emptyMessage }: {
  readonly title: string;
  readonly colors: readonly string[];
  readonly value: string;
  readonly onChoose: (color: string) => void;
  readonly softProofMode?: ColorVisionSoftProofMode;
  readonly showContrastAudit?: boolean;
  readonly emptyMessage?: string;
}) {
  const bt = useBilingual("studio.colorSwatches");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const korean = useI18n((state) => state.lang).startsWith("ko");
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const entry = focused && colors.includes(focused) ? focused : colors.includes(value) ? value : colors[0];
  const contrastAudit = useMemo(
    () => (showContrastAudit && colors.length >= 2 ? auditPaletteLuminanceContrast(colors) : null),
    [showContrastAudit, colors],
  );
  const warning = contrastAudit && contrastWarning(contrastAudit, korean);
  return <section className="space-y-2" aria-label={title}>
    <h4 className="text-xs font-semibold text-fg-2">{title}</h4>
    {colors.length ? <>
      <p id={id} className="sr-only">{bt("방향키로 이동하고 Enter 또는 Space로 선택하세요. Home과 End로 처음과 마지막 색에 이동해요.", "Move with the arrow keys and pick with Enter or Space. Home and End jump to the first and last color.")}</p>
      <div ref={root} className="grid grid-cols-[repeat(auto-fill,minmax(36px,1fr))] gap-1.5 pointer-coarse:grid-cols-[repeat(auto-fill,minmax(44px,1fr))]"
        role="group" aria-label={say("{title} 목록", "{title} list", { title })} aria-describedby={id}>
        {colors.map((color, index) => {
          const displayColor = softProofMode === "none" ? color : simulateColorVisionHex(color, softProofMode);
          return <button key={color} type="button" aria-label={say("{title} {color} 적용", "Use {color} from {title}", { title, color })}
          aria-pressed={color === value} tabIndex={color === entry ? 0 : -1}
          onFocus={() => setFocused(color)} onClick={() => onChoose(color)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return;
            if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            const buttons = Array.from(root.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
            const firstTop = buttons[0]?.getBoundingClientRect().top ?? 0;
            const nextRow = buttons.findIndex((item) => Math.abs(item.getBoundingClientRect().top - firstTop) > 1);
            const columns = nextRow > 0 ? nextRow : colors.length;
            const next = event.key === "Home" ? 0 : event.key === "End" ? colors.length - 1
              : event.key === "ArrowLeft" ? (index - 1 + colors.length) % colors.length
                : event.key === "ArrowRight" ? (index + 1) % colors.length
                  : Math.max(0, Math.min(colors.length - 1, index + (event.key === "ArrowDown" ? columns : -columns)));
            buttons[next]?.focus({ preventScroll: true });
            buttons[next]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
          }}
          className="relative min-h-9 min-w-0 rounded-md border border-line-strong focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11"
          style={{ background: displayColor }}>
          {color === value ? <Check size={16} aria-hidden className="mx-auto text-on-scrim [filter:drop-shadow(0_1px_1px_black)]" /> : null}
        </button>;
        })}
      </div>
      {contrastAudit ? <p className="text-xs leading-snug text-fg-2 tabular-nums" role="status">
        {say("명도 대비 최소 {ratio}:1 · 밝기 차이 {gap}", "Lowest contrast {ratio}:1 · brightness gap {gap}", { ratio: contrastAudit.minWcagRatio, gap: contrastAudit.minOklchDeltaL })}
        {warning ? ` — ${warning}` : bt(" · 색약 3종 변별 양호", " · easy to tell apart for color-blind readers")}
      </p> : null}
    </> : <p className="text-xs leading-relaxed text-fg-2">{emptyMessage ?? say("{title}에 표시할 색상이 아직 없어요.", "No colors here yet.", { title })}</p>}
  </section>;
}
