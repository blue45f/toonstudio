import { Check } from "lucide-react";
import type { CSSProperties } from "react";

import { SettingsLiveManuscriptPreview } from "./SettingsLiveManuscriptPreview";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useSiteExperienceMode } from "@/shared/components/site-experience/use-site-experience-mode";
import { useTheme } from "@/shared/lib/theme";
import { THEME_PRESETS } from "@/shared/lib/theme-presets";
import type { DesignTheme } from "@/shared/lib/theme-presets";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SettingsPage", ko, en);

/** 첫 화면에 보이는 원고 세 장. 나머지 테마는 아래 "테마 더보기"에 있다. */
const SHEET_THEMES: readonly DesignTheme[] = ["dark", "light", "contrast"];

/** 원고 한 장이 곧 미리보기: 그 테마의 바탕색 위에 칸과 말풍선을 그린다. */
function ManuscriptSheet({ theme }: { readonly theme: DesignTheme }) {
  const preset = THEME_PRESETS.find((entry) => entry.id === theme);
  if (!preset) return null;
  return (
    <span className="settings-sheet" data-mode={preset.mode} data-theme-sheet={theme} style={{ "--sheet-paper": preset.chrome } as CSSProperties} aria-hidden="true">
      <span className="settings-sheet__panel settings-sheet__panel--wide" />
      <span className="settings-sheet__panel" />
      <span className="settings-sheet__panel settings-sheet__panel--spot" />
      <span className="settings-sheet__balloon" />
    </span>
  );
}

/**
 * 화면 탭의 첫 줄: 고르는 순간 바뀌는 그림과 미니 원고 미리보기가 설정 그 자체다.
 * 테마 = 원고 세 장, 움직임 = 움직이는 그림과 멈춘 그림 두 장.
 */
export function SettingsLookPanel({ onSaved }: { readonly onSaved: () => void }) {
  const preference = useTheme((state) => state.preference);
  const setPreference = useTheme((state) => state.setPreference);
  const experience = useSiteExperienceMode();

  return (
    <div className="space-y-4">
      <div className="settings-look">
        <div role="radiogroup" aria-label={bi("테마", "Theme")} className="settings-look__row" data-testid="settings-theme-sheets">
          {SHEET_THEMES.map((theme) => {
            const preset = THEME_PRESETS.find((entry) => entry.id === theme);
            const checked = preference === theme;
            return (
              <button
                key={theme}
                type="button"
                role="radio"
                aria-checked={checked}
                className="settings-look__choice min-h-11 motion-reduce:transition-none"
                onClick={() => { setPreference(theme); onSaved(); }}
              >
                <ManuscriptSheet theme={theme} />
                <span className="settings-look__label min-h-11">
                  {checked ? <Check size={16} strokeWidth={3} aria-hidden="true" /> : null}
                  {preset ? bi(preset.ko, preset.en) : theme}
                </span>
              </button>
            );
          })}
        </div>

        <div role="radiogroup" aria-label={bi("움직임", "Motion")} className="settings-look__row settings-look__row--two">
          {(["vivid", "calm"] as const).map((mode) => {
            const checked = experience.mode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={checked}
                className="settings-look__choice settings-motion min-h-11 motion-reduce:transition-none"
                data-motion={mode}
                onClick={() => { experience.setMode(mode); onSaved(); }}
              >
                <span className="settings-motion__art" aria-hidden="true">
                  <ScenePanel scene="move" ratio="wide" playback={mode === "vivid" ? "view" : "still"} decorative />
                </span>
                <span className="settings-look__label min-h-11">
                  {checked ? <Check size={16} strokeWidth={3} aria-hidden="true" /> : null}
                  {mode === "vivid" ? bi("화려하게", "Vivid") : bi("차분하게", "Calm")}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <SettingsLiveManuscriptPreview experienceMode={experience.mode} onSaved={onSaved} />
    </div>
  );
}
