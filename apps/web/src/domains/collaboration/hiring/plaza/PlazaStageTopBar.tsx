/**
 * 구인 광장 무대 상단 분위기 조절 바([data-plaza-stage-slot] 내부 최상단, 바닥 그림 바깥).
 * - 1번 구역 간판·미니맵·명소와 절대 겹치지 않으며, 보기 전환(캐릭터/원고 도면)·4대 아틀리에 배경·3단 채광을 원클릭으로 노출한다.
 * - `h1~h3` 및 `data-plaza-primary`를 쓰지 않으며, 모든 문구는 `usePlazaCopy()`로 제공해 영어 모드 한글 0자를 보장한다.
 */

import { Compass, Layers, Moon, Sun, Sunset } from "lucide-react";
import { memo } from "react";

import { usePlazaCopy } from "./plaza-copy";
import { PLAZA_CURATED_STAGE_THEMES } from "./plaza-room-art-catalog";
import type { PlazaLightingId, PlazaStageThemeId, PlazaVisualMode } from "./plaza-types";

export interface PlazaStageTopBarProps {
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly lightingId: PlazaLightingId;
  readonly onChangeVisualMode: (mode: PlazaVisualMode) => void;
  readonly onChangeTheme: (themeId: PlazaStageThemeId) => void;
  readonly onChangeLighting: (lightingId: PlazaLightingId) => void;
}

const LIGHTING_ITEMS = [
  { id: "daylight" as const, copyKey: "lighting.daylight" as const, Icon: Sun },
  { id: "golden" as const, copyKey: "lighting.golden" as const, Icon: Sunset },
  { id: "night" as const, copyKey: "lighting.night" as const, Icon: Moon },
] as const;

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const PILL = `inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS}`;

export const PlazaStageTopBar = memo(function PlazaStageTopBar({
  visualMode,
  themeId,
  lightingId,
  onChangeVisualMode,
  onChangeTheme,
  onChangeLighting,
}: PlazaStageTopBarProps) {
  const { pc } = usePlazaCopy();
  const isStudio = visualMode === "studio";

  return (
    <div
      role="group"
      aria-label={pc("topbar.region")}
      data-testid="plaza-stage-topbar"
      className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-line bg-panel px-2 py-1.5 [scrollbar-width:none]"
    >
      {/* 보기 전환: 캐릭터 무대 / 원고 도면 */}
      <div role="group" aria-label={pc("hud.view")} className="inline-flex shrink-0 items-center gap-1">
        {(["studio", "blueprint"] as const).map((mode) => {
          const active = visualMode === mode;
          return (
            <button
              key={mode}
              type="button"
              data-testid={`plaza-topbar-mode-${mode}`}
              aria-pressed={active}
              onClick={() => onChangeVisualMode(mode)}
              className={`${PILL} ${
                active
                  ? "border-accent bg-accent-soft font-semibold text-fg"
                  : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
              }`}
            >
              {mode === "studio" ? (
                <Compass size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-accent" />
              ) : (
                <Layers size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-2" />
              )}
              <span>{pc(mode === "studio" ? "stage.modeStudio" : "stage.modeBlueprint")}</span>
            </button>
          );
        })}
      </div>

      {isStudio ? (
        <>
          <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />

          {/* 4대 아틀리에 배경 원클릭 전환 */}
          <div role="group" aria-label={pc("theme.pick")} className="inline-flex shrink-0 items-center gap-1">
            {PLAZA_CURATED_STAGE_THEMES.map((preset) => {
              const active = themeId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`plaza-topbar-theme-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => onChangeTheme(preset.id)}
                  className={`${PILL} ${
                    active
                      ? "border-fg bg-card font-semibold text-fg"
                      : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                  }`}
                >
                  <span>{pc(preset.copyKey)}</span>
                </button>
              );
            })}
          </div>

          <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />

          {/* 3단 채광 원클릭 전환 */}
          <div role="group" aria-label={pc("hud.lighting")} className="ml-auto inline-flex shrink-0 items-center gap-1">
            {LIGHTING_ITEMS.map(({ id, copyKey, Icon }) => {
              const active = lightingId === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`plaza-topbar-lighting-${id}`}
                  aria-pressed={active}
                  onClick={() => onChangeLighting(id)}
                  className={`${PILL} ${
                    active
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                  }`}
                >
                  <Icon size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0" />
                  <span className="hidden xl:inline">{pc(copyKey)}</span>
                  <span className="sr-only xl:hidden">{pc(copyKey)}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
});
