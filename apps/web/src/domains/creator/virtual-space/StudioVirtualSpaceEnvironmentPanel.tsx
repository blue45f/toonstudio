import { CloudRain, Contrast, Flower2, MoonStar, Snowflake, Compass, SunMedium, Sunrise, Sunset } from "lucide-react";

import "./studio-virtual-space-environment-panel.css";
import { StudioAtmospherePresets } from "./experience/StudioAtmospherePresets";
import { StudioVirtualSpaceThemePicker } from "./StudioVirtualSpaceThemePicker";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useTheme } from "@/shared/lib/theme";
import { DEFAULT_STUDIO_VIRTUAL_ART_STYLE, type StudioVirtualArtStyleKey } from "./studio-virtual-space-art-style";
import type { StudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";
import type { StudioSpaceThemeKey } from "./studio-virtual-space-theme";
import {
  STUDIO_VIRTUAL_BACKDROPS,
  STUDIO_VIRTUAL_DAY_PHASES,
  STUDIO_VIRTUAL_WEATHERS,
  studioVirtualBackdropUrl,
  type StudioVirtualBackdrop,
  type StudioVirtualDayPhasePreference,
  type StudioVirtualEnvironmentPreference,
  type StudioVirtualWeather,
} from "./studio-virtual-space-environment-preference";

export interface StudioVirtualSpaceEnvironmentPanelProps {
  readonly stageKind?: StudioVirtualStageKind;
  readonly artStyle?: StudioVirtualArtStyleKey;
  readonly value: StudioVirtualEnvironmentPreference;
  readonly onChange: (value: StudioVirtualEnvironmentPreference) => void;
  /** 공간 테마. 둘 다 있을 때만 테마 선택을 보여 준다. */
  readonly spaceTheme?: StudioSpaceThemeKey;
  readonly onSpaceThemeChange?: (value: StudioSpaceThemeKey) => void;
}

const BACKDROP_COPY: Readonly<Record<StudioVirtualBackdrop, readonly [string, string, string, string]>> = Object.freeze({
  sky: ["공중섬", "Sky islands", "밝은 하늘과 원경 섬", "Bright sky and distant islands"],
  coast: ["해변", "Coast", "파도와 부두가 있는 수평선", "A horizon of waves and docks"],
  forest: ["정원 숲", "Garden forest", "나무집과 폭포 정원", "Tree houses and waterfall gardens"],
  city: ["네온 시티", "Neon city", "야간 이벤트와 갤러리", "Night events and gallery lights"],
});

const DAY_COPY: Readonly<Record<StudioVirtualDayPhasePreference, readonly [string, string]>> = Object.freeze({
  auto: ["자동", "Auto"], dawn: ["새벽", "Dawn"], day: ["낮", "Day"], dusk: ["노을", "Dusk"], night: ["밤", "Night"],
});
const WEATHER_COPY: Readonly<Record<StudioVirtualWeather, readonly [string, string]>> = Object.freeze({
  clear: ["맑음", "Clear"], rain: ["비", "Rain"], petals: ["꽃잎", "Petals"], snow: ["눈", "Snow"],
});

const SITE_APPEARANCE_OPTIONS = [
  { id: "light", labelKo: "라이트", labelEn: "Light" },
  { id: "dark", labelKo: "다크", labelEn: "Dark" },
  { id: "contrast", labelKo: "고대비", labelEn: "High contrast" },
] as const;

function DayIcon({ phase }: { readonly phase: StudioVirtualDayPhasePreference }) {
  if (phase === "dawn") return <Sunrise size={15} aria-hidden />;
  if (phase === "day") return <SunMedium size={15} aria-hidden />;
  if (phase === "dusk") return <Sunset size={15} aria-hidden />;
  if (phase === "night") return <MoonStar size={15} aria-hidden />;
  return <Compass size={15} aria-hidden />;
}

function WeatherIcon({ weather }: { readonly weather: StudioVirtualWeather }) {
  if (weather === "rain") return <CloudRain size={15} aria-hidden />;
  if (weather === "petals") return <Flower2 size={15} aria-hidden />;
  if (weather === "snow") return <Snowflake size={15} aria-hidden />;
  return <SunMedium size={15} aria-hidden />;
}

export function StudioVirtualSpaceEnvironmentPanel({ stageKind, value, onChange, artStyle = DEFAULT_STUDIO_VIRTUAL_ART_STYLE, spaceTheme, onSpaceThemeChange }: StudioVirtualSpaceEnvironmentPanelProps) {
  const bt = useBilingual("domains.creator.virtual-space.StudioVirtualSpaceEnvironmentPanel");
  const resolvedTheme = useTheme((state) => state.resolvedTheme);
  const setStudioPreference = useTheme((state) => state.setStudioPreference);
  const isOffice2d = stageKind === "office2d";
  const patch = (next: Partial<Omit<StudioVirtualEnvironmentPreference, "version">>) => onChange({ ...value, ...next, version: 1 });
  return (
    <section className="studio-environment-panel" aria-labelledby="studio-environment-title">
      <div className="studio-environment-panel__heading">
        <p><Compass size={14} aria-hidden />{bt("작업실 테마 · 화면 외관", "Studio theme & display")}</p>
        <h2 id="studio-environment-title">{bt("공간 테마와 조도", "Studio theme & lighting")}</h2>
        <span>{bt("핵심 5종 작업실 테마와 화면 외관(라이트·다크·고대비), 시간대를 한곳에서 맞춥니다.", "Configure one of 5 studio themes, UI appearance (light/dark/contrast), and time of day in one place.")}</span>
      </div>
      <div className="studio-environment-panel__options">
        <fieldset>
          <legend>{bt("화면 외관 (UI 패널)", "UI appearance")}</legend>
          <div>
            {SITE_APPEARANCE_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="min-h-11"
                data-studio-ui-theme={option.id}
                aria-pressed={resolvedTheme === option.id}
                onClick={() => setStudioPreference(option.id)}
              >
                {option.id === "light" ? <SunMedium size={15} aria-hidden /> : option.id === "dark" ? <MoonStar size={15} aria-hidden /> : <Contrast size={15} aria-hidden />}
                {bt(option.labelKo, option.labelEn)}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>{bt("시간대", "Time of day")}</legend>
          <div>
            {STUDIO_VIRTUAL_DAY_PHASES.map((phase) => (
              <button key={phase} type="button" aria-pressed={value.dayPhase === phase} onClick={() => patch({ dayPhase: phase })}>
                <DayIcon phase={phase} />{bt(...DAY_COPY[phase])}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      {spaceTheme && onSpaceThemeChange ? (
        <StudioVirtualSpaceThemePicker value={spaceTheme} onChange={onSpaceThemeChange} />
      ) : null}
      <details className="rounded-xl border border-line bg-card/60 p-2.5 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer select-none items-center text-xs font-semibold text-fg">
          {isOffice2d
            ? bt("날씨 효과", "Weather effects")
            : bt("세부 분위기 프리셋 · 날씨", "Additional atmosphere presets & weather")}
        </summary>
        <div className="mt-2.5 space-y-3">
          {!isOffice2d ? <StudioAtmospherePresets value={value} onChange={onChange} artStyle={artStyle} /> : null}
          <div className="studio-environment-panel__options">
            <fieldset>
              <legend>{bt("날씨", "Weather")}</legend>
              <div>
                {STUDIO_VIRTUAL_WEATHERS.map((weather) => (
                  <button key={weather} type="button" aria-pressed={value.weather === weather} onClick={() => patch({ weather })}>
                    <WeatherIcon weather={weather} />{bt(...WEATHER_COPY[weather])}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
          {!isOffice2d ? (
            <fieldset className="studio-environment-panel__backdrops">
              <legend>{bt("창밖 원경 풍경", "Window horizon view")}</legend>
              <div>
                {STUDIO_VIRTUAL_BACKDROPS.map((backdrop) => {
                  const [ko, en, detailKo, detailEn] = BACKDROP_COPY[backdrop];
                  return (
                    <button key={backdrop} type="button" aria-pressed={value.backdrop === backdrop} onClick={() => patch({ backdrop })}>
                      <img src={studioVirtualBackdropUrl(backdrop, artStyle)} alt="" loading="lazy" decoding="async" draggable={false} />
                      <span><strong>{bt(ko, en)}</strong><small>{bt(detailKo, detailEn)}</small></span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
        </div>
      </details>
    </section>
  );
}

export default StudioVirtualSpaceEnvironmentPanel;
