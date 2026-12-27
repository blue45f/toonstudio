import { Contrast, Type } from "lucide-react";
import { useRef, useState } from "react";

import type { ExperienceMode } from "@/shared/components/site-experience/site-experience-policy";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { useTheme } from "@/shared/lib/theme";
import { getThemePreset } from "@/shared/lib/theme-presets";
import type { DesignTheme } from "@/shared/lib/theme-presets";

type PreviewTextSize = "normal" | "large";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SettingsPage", ko, en);

/**
 * 선택한 테마·움직임·대비가 종이 온기, 선 두께, 말풍선 가독성에 어떻게 반영되는지
 * 그 자리에서 바로 확인하는 미니 원고 미리보기 카드.
 * 글자 크기는 미리보기 전용이며, 선 대비 강화 버튼은 실제 고대비 테마와 연결된다.
 */
export function SettingsLiveManuscriptPreview({
  experienceMode,
  onSaved,
}: {
  readonly experienceMode: ExperienceMode;
  readonly onSaved: () => void;
}) {
  const resolvedTheme = useTheme((state) => state.resolvedTheme);
  const preference = useTheme((state) => state.preference);
  const setPreference = useTheme((state) => state.setPreference);
  const [textSize, setTextSize] = useState<PreviewTextSize>("normal");
  const lastStandardThemeRef = useRef<DesignTheme>(
    resolvedTheme === "contrast" ? "dark" : resolvedTheme,
  );

  if (resolvedTheme !== "contrast") {
    lastStandardThemeRef.current = resolvedTheme;
  }

  const preset = getThemePreset(resolvedTheme);
  const isContrast = resolvedTheme === "contrast";
  const isLight = preset.mode === "light";
  const isLarge = textSize === "large";
  const isVivid = experienceMode === "vivid";

  const frameOutlineClass = isContrast ? "ring-2 ring-fg" : "ring-1 ring-fg/75";
  const balloonOutlineClass = isContrast ? "ring-[3px] ring-fg" : "ring-2 ring-fg";

  const toggleHighContrast = () => {
    if (isContrast) {
      setPreference(lastStandardThemeRef.current);
    } else {
      setPreference("contrast");
    }
    onSaved();
  };

  const paperToneLabel = isContrast
    ? bi("고대비 · 굵은 선", "High contrast · bold lines")
    : resolvedTheme === "sepia"
      ? bi("따뜻한 미색 종이", "Warm cream paper")
      : isLight
        ? bi("밝은 종이 · 표준 선", "Light paper · standard lines")
        : bi("먹색 종이 · 표준 선", "Ink paper · standard lines");

  const motionLabel = isVivid
    ? bi("화려하게 · 부드러운 전환", "Vivid · gentle transitions")
    : bi("차분하게 · 정지", "Calm · still");

  return (
    <section
      data-testid="settings-live-manuscript-preview"
      data-appearance-preview={resolvedTheme}
      data-preview-mode={preset.mode}
      data-preview-contrast={isContrast ? "more" : "standard"}
      data-preview-text-size={textSize}
      aria-label={bi("미니 원고 라이브 미리보기", "Live mini manuscript preview")}
      className="rounded-2xl border border-line bg-panel p-4 text-fg transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none [word-break:keep-all]"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-fg">
              {bi("원고 미리보기", "Manuscript preview")}
            </span>
            <span className="rounded-full bg-raised px-2.5 py-0.5 text-xs font-semibold text-fg">
              {bi(preset.ko, preset.en)}
            </span>
            <span className="text-xs font-medium text-fg-2">
              {paperToneLabel}
            </span>
          </div>
          <p className="m-0 mt-1 text-xs leading-5 text-fg-2">
            {isLarge
              ? bi(
                "큰 말풍선으로 가독성을 확인 중이에요 (크기는 미리보기 전용).",
                "Checking larger balloon text (preview only).",
              )
              : bi(
                "지금 고른 테마가 종이 온기·선 대비·말풍선에 바로 보여요.",
                "Your choice shows paper warmth, ink contrast, and balloons live.",
              )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={bi("미리보기 글자 크기", "Preview text size")}
            className="inline-flex items-center gap-1 rounded-xl bg-raised p-1"
          >
            <Type size={14} aria-hidden="true" className="ml-1.5 shrink-0 text-fg-2" />
            {(["normal", "large"] as const).map((size) => {
              const active = textSize === size;
              return (
                <button
                  key={size}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTextSize(size)}
                  className={`inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                    active ? "bg-accent text-on-accent" : "text-fg-2 hover:text-fg"
                  }`}
                >
                  {size === "normal" ? bi("보통", "Normal") : bi("크게", "Large")}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="settings-preview-contrast-toggle"
            aria-pressed={isContrast}
            onClick={toggleHighContrast}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
              isContrast ? "bg-accent text-on-accent" : "bg-raised text-fg hover:bg-accent-soft"
            }`}
          >
            <Contrast size={15} aria-hidden="true" className="shrink-0" />
            <span>
              {isContrast
                ? bi("표준 대비로", "Standard contrast")
                : bi("선 대비 강화", "Boost contrast")}
            </span>
          </button>
        </div>
      </div>

      <figure className="m-0 grid gap-2.5 rounded-xl bg-canvas p-3 transition-[background-color] duration-150 motion-reduce:transition-none">
        <div
          className={`relative grid min-h-28 content-between gap-2 overflow-hidden rounded-lg bg-card p-3 transition-[background-color,color] duration-150 motion-reduce:transition-none ${frameOutlineClass}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-xs font-semibold text-fg-2 tabular-nums">
              CUT 01
            </span>
            <span
              className={`h-2 w-16 rounded-full bg-accent-soft transition-[background-color,transform] duration-150 motion-reduce:transition-none ${
                isVivid ? "translate-x-0.5" : "translate-x-0"
              }`}
              aria-hidden="true"
            />
          </div>

          <div
            data-testid="settings-live-preview-balloon"
            className={`max-w-[26rem] justify-self-center rounded-[999px] bg-card px-5 py-2.5 text-center font-bold text-fg transition-[background-color,color,transform] duration-150 motion-reduce:transition-none ${balloonOutlineClass} ${
              isLarge ? "text-base leading-6" : "text-sm leading-5"
            }`}
          >
            {bi("오늘 첫 컷, 눈이 편한가요?", "Is this first panel easy on your eyes?")}
          </div>

          <span className="sr-only">
            {preference === "system"
              ? bi("시스템 설정을 따라 자동 적용 중", "Following OS appearance automatically")
              : bi(`${preset.ko} 테마 미리보기`, `${preset.en} theme preview`)}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div
            className={`flex items-center justify-between gap-3 rounded-lg bg-card px-3 py-2.5 transition-[background-color,color] duration-150 motion-reduce:transition-none ${frameOutlineClass}`}
          >
            <div className="min-w-0">
              <span className="block font-display text-xs font-semibold text-fg-2 tabular-nums">
                CUT 02
              </span>
              <span className="text-xs font-semibold text-fg">
                {isContrast ? bi("굵은 먹선", "Bold ink line") : bi("표준 먹선", "Standard ink line")}
              </span>
            </div>
            <svg
              width="88"
              height="28"
              viewBox="0 0 88 28"
              fill="none"
              aria-hidden="true"
              className="shrink-0 text-fg"
            >
              <path
                d="M4 21 C 22 6, 42 24, 62 11 S 78 10, 84 6"
                stroke="currentColor"
                strokeWidth={isContrast ? 3.2 : 2}
                strokeLinecap="round"
              />
              <path
                d="M10 24 C 34 19, 54 22, 80 18"
                stroke="currentColor"
                strokeOpacity={isContrast ? 1 : 0.45}
                strokeWidth={isContrast ? 2 : 1.2}
                strokeLinecap="round"
              />
            </svg>
          </div>

          <div
            className={`flex items-center justify-between gap-3 rounded-lg bg-card px-3 py-2.5 transition-[background-color,color] duration-150 motion-reduce:transition-none ${frameOutlineClass}`}
          >
            <div className="min-w-0">
              <span className="block font-display text-xs font-semibold text-fg-2 tabular-nums">
                TONE
              </span>
              <span className="text-xs font-semibold text-fg">{motionLabel}</span>
            </div>
            <span className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
              <span className="size-4 rounded-full bg-canvas ring-1 ring-line-strong" />
              <span className="size-4 rounded-full bg-fg" />
              <span className="size-4 rounded-full bg-accent" />
            </span>
          </div>
        </div>

        <figcaption
          data-testid="settings-live-preview-status"
          className="text-xs leading-5 text-fg-2"
        >
          {bi(
            "원고 픽셀과 내보내기 파일의 색은 바뀌지 않고 화면 틀에만 적용돼요.",
            "Artwork pixels and exports stay untouched; only interface chrome changes.",
          )}
        </figcaption>
      </figure>
    </section>
  );
}
