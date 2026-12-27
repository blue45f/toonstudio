import { Check, Eye } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";

import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./studio-paper-comfort.css";
import {
  STUDIO_PAPER_COMFORT_OPTIONS,
  syncStudioPaperComfortAttribute,
  useStudioPaperComfortTone,
  type StudioPaperComfortTone,
} from "./studio-paper-comfort";

interface StudioPaperComfortToggleProps {
  readonly onChange?: (tone: StudioPaperComfortTone) => void;
}

/**
 * 작업실 캔버스 바깥 여백의 눈부심을 낮추는 눈보호 톤 전환 컨트롤.
 * 문서 루트 data-studio-paper-comfort 속성을 갱신해 순수 CSS 톤을 즉시 반영한다.
 */
export function StudioPaperComfortToggle({ onChange }: StudioPaperComfortToggleProps) {
  const bt = useBilingual("studio.paperComfort");
  const [tone, setTone] = useStudioPaperComfortTone();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeOption = STUDIO_PAPER_COMFORT_OPTIONS.find((item) => item.id === tone) ?? STUDIO_PAPER_COMFORT_OPTIONS[0]!;
  const groupLabel = bt("캔버스 바깥 여백 눈보호 톤", "Canvas surround eye-comfort tone");
  const activeLabel = bt(activeOption.label, activeOption.labelEn);

  useEffect(() => {
    syncStudioPaperComfortAttribute(tone);
  }, [tone]);

  const selectTone = (next: StudioPaperComfortTone) => {
    setTone(next);
    onChange?.(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % STUDIO_PAPER_COMFORT_OPTIONS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + STUDIO_PAPER_COMFORT_OPTIONS.length) % STUDIO_PAPER_COMFORT_OPTIONS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = STUDIO_PAPER_COMFORT_OPTIONS.length - 1;
    }
    if (nextIndex < 0) return;
    event.preventDefault();
    const target = STUDIO_PAPER_COMFORT_OPTIONS[nextIndex];
    if (!target) return;
    selectTone(target.id);
    buttonRefs.current[nextIndex]?.focus();
  };

  return (
    <section
      aria-label={groupLabel}
      data-testid="studio-paper-comfort-toggle"
      className="space-y-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            <Eye size={15} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{bt("캔버스 바깥 여백 눈보호", "Canvas surround eye comfort")}</span>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-fg-2">
            {bt(activeOption.description, activeOption.descriptionEn)}
          </p>
        </div>
        <span className="inline-flex min-h-7 items-center rounded-full border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2">
          {bt(`현재: ${activeLabel}`, `Current: ${activeLabel}`)}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label={groupLabel}
        className="grid grid-cols-1 gap-2 sm:grid-cols-3"
      >
        {STUDIO_PAPER_COMFORT_OPTIONS.map((option, index) => {
          const checked = tone === option.id;
          return (
            <button
              key={option.id}
              ref={(node) => {
                buttonRefs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              onClick={() => selectTone(option.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={cx(
                "flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                checked
                  ? "border-accent bg-accent-soft/35 text-fg"
                  : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              <span
                aria-hidden="true"
                data-paper-comfort-swatch={option.id}
                className="size-5 shrink-0 rounded-full border border-line-strong"
              />
              <span className="min-w-0 flex-1 truncate">{bt(option.label, option.labelEn)}</span>
              {checked ? <Check size={14} className="shrink-0 text-accent" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
