import { studioSpaceThemeArtworkUrl } from "./studio-virtual-space-theme-artwork";
import { Palette } from "lucide-react";
import { StudioVirtualCharacterPortrait } from "./StudioVirtualCharacterPreview";
import { STUDIO_CHARACTER_SKINS, studioCharacterSkinForArtStyle } from "./studio-virtual-space-character-skins";

import "./studio-virtual-space-theme-picker.css";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  STUDIO_CURATED_SPACE_THEMES,
  resolveCuratedStudioSpaceTheme,
  studioSpaceThemeSwatch,
  type StudioSpaceThemeKey,
} from "./studio-virtual-space-theme";

export interface StudioVirtualSpaceThemePickerProps {
  readonly value: StudioSpaceThemeKey;
  readonly onChange: (value: StudioSpaceThemeKey) => void;
}

/**
 * 핵심 작업실 테마 5종 선택기.
 * 바닥·벽·채광·외곽 배경을 한 세트로 즉시 전환하며 이 브라우저에 저장한다.
 */
export function StudioVirtualSpaceThemePicker({ value, onChange }: StudioVirtualSpaceThemePickerProps) {
  const bt = useBilingual("domains.creator.virtual-space.StudioVirtualSpaceThemePicker");
  const activeKey = resolveCuratedStudioSpaceTheme(value);
  return (
    <fieldset className="studio-theme-picker">
      <legend>
        <Palette size={13} aria-hidden />
        {bt("공간 테마", "Space theme")}
      </legend>
      <p className="studio-theme-picker__note">
        {bt("바닥 재질, 동서남북 벽체, 실내 채광과 배경을 작업실 분위기에 맞춰 한 번에 바꿔요.",
          "Restyles floor materials, walls, daylighting and backdrop together as one cohesive studio theme.")}
      </p>
      <div className="studio-theme-picker__grid">
        {STUDIO_CURATED_SPACE_THEMES.map((theme) => {
          const swatch = studioSpaceThemeSwatch(theme);
          const themeUrl = studioSpaceThemeArtworkUrl(theme.key);
          const selected = activeKey === theme.key;
          const recommended = theme.recommendedCharacterKeys.flatMap((key) => {
            const skin = STUDIO_CHARACTER_SKINS.find((item) => item.key === key);
            return skin ? [skin] : [];
          });
          const representative = recommended[0];
          return (
            <button
              key={theme.key}
              type="button"
              aria-pressed={selected}
              data-space-theme={theme.key}
              onClick={() => onChange(theme.key)}
            >
              <span
                className="studio-theme-picker__thumb"
                data-floor-pattern={swatch.floorPattern}
                style={{ background: swatch.gradientCss }}
                aria-hidden
              >
                <img
                  src={themeUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  data-atelier-theme-preview={theme.key}
                  className="studio-theme-picker__nano-art"
                />
                <span className="studio-theme-picker__window" />
                <span className="studio-theme-picker__badge">
                  {bt(theme.badgeKo, theme.badgeEn)}
                </span>
                <span className="studio-theme-picker__wall" style={{ background: swatch.wall }} />
                <span
                  className="studio-theme-picker__floor"
                  style={{
                    backgroundColor: swatch.floor,
                    backgroundImage: `repeating-linear-gradient(90deg, transparent 0 10px, ${swatch.floorAccent}33 10px 12px)`,
                  }}
                />
                <span
                  className="studio-theme-picker__desk"
                  style={{ background: swatch.desk, borderColor: swatch.accent }}
                />
                <span className="studio-theme-picker__accent" style={{ background: swatch.accent }} />
                {representative ? <span className="studio-theme-picker__nano-cast" data-atelier-cast-preview={theme.key}>
                  <StudioVirtualCharacterPortrait skin={studioCharacterSkinForArtStyle(representative, theme.recommendedArtStyle)} />
                </span> : null}
              </span>
              <span className="studio-theme-picker__copy">
                <strong>{bt(theme.labelKo, theme.labelEn)}</strong>
                <small>{bt(theme.descriptionKo, theme.descriptionEn)}</small>
                {recommended.length ? <small className="studio-theme-picker__characters">{bt("추천 캐릭터", "Suggested characters")} · {recommended.slice(0, 2).map((skin) => bt(skin.labelKo, skin.labelEn)).join(" · ")}</small> : null}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export default StudioVirtualSpaceThemePicker;
