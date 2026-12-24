import { Check } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";

import { studioColorVisionHint } from "./color/color-vision-coach";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";

import type { CvdMode } from "./studio-color-vision-model";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const CVD_OPTIONS = [
  {
    mode: "none" as const,
    label: "원본",
    labelEn: "Original",
    accessibleLabel: "색각 미리보기 끄기 · 원본 색상",
    accessibleLabelEn: "Turn the preview off · original colors",
  },
  {
    mode: "grayscale" as const,
    label: "흑백",
    labelEn: "Grayscale",
    accessibleLabel: "흑백 명암 미리보기",
    accessibleLabelEn: "Grayscale preview",
  },
  {
    mode: "protanopia" as const,
    label: "적색맹",
    labelEn: "Protan",
    accessibleLabel: "1형 적록 색각 시뮬레이션",
    accessibleLabelEn: "Protanopia (red-green) simulation",
  },
  {
    mode: "deuteranopia" as const,
    label: "녹색맹",
    labelEn: "Deutan",
    accessibleLabel: "2형 적록 색각 시뮬레이션",
    accessibleLabelEn: "Deuteranopia (red-green) simulation",
  },
  {
    mode: "tritanopia" as const,
    label: "청색맹",
    labelEn: "Tritan",
    accessibleLabel: "3형 청황 색각 시뮬레이션 · 근사치",
    accessibleLabelEn: "Tritanopia (blue-yellow) simulation · approximate",
  },
] as const;

function cvdBtnClass(active: boolean) {
  return cn(
    "inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-xs font-semibold transition-colors pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:px-3 pointer-coarse:text-[0.8125rem]",
    active ? "border-accent/60 bg-accent-soft/50 text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"
  );
}

export function StudioColorBlindPreviewToggle({
  value,
  onChange,
}: {
  value: CvdMode;
  onChange: (mode: CvdMode) => void;
}) {
  const bt = useBilingual("studio.colorVisionPreview");
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleRadioKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    const lastIndex = CVD_OPTIONS.length - 1;
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? lastIndex
        : (currentIndex + (event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1) + CVD_OPTIONS.length) % CVD_OPTIONS.length;
    const next = CVD_OPTIONS[nextIndex];
    if (!next) return;
    onChange(next.mode);
    buttonRefs.current[nextIndex]?.focus();
  }

  return (
    <div role="radiogroup" aria-label={bt("흑백·색각 시뮬레이션 미리보기", "Grayscale and color vision preview")} className="flex items-center gap-1">
      {CVD_OPTIONS.map(({ mode, label, labelEn, accessibleLabel, accessibleLabelEn }, index) => (
        <StudioToolHintTarget key={mode} hint={studioColorVisionHint(mode, bt)} preferredSide="bottom">
          <button
            ref={(node) => {
              buttonRefs.current[index] = node;
            }}
            type="button"
            role="radio"
            onClick={() => onChange(mode)}
            onKeyDown={(event) => handleRadioKeyDown(event, index)}
            aria-label={bt(accessibleLabel, accessibleLabelEn)}
            aria-checked={value === mode}
            // 단독 `Q` 는 퀵 마스크의 화음이다 — 흑백 명암은 `⌥Q`
            // (conflict `q-quickmask-vs-grayscale` 해소, 2026-08-08).
            aria-keyshortcuts={mode === "grayscale" ? "Alt+Q" : undefined}
            tabIndex={value === mode ? 0 : -1}
            data-studio-color-vision-mode={mode}
            className={cvdBtnClass(value === mode)}
          >
            <span aria-hidden className="grid size-3 shrink-0 place-items-center">
              {value === mode ? <Check size={11} strokeWidth={2.4} /> : null}
            </span>
            {bt(label, labelEn)}
          </button>
        </StudioToolHintTarget>
      ))}
    </div>
  );
}
