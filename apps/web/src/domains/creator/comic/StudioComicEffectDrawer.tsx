/**
 * 집중선·속도선·섬광 v2 프리셋, 사선·다각형 컷 분할 나이프 및 만화 연출 툴킷 지연 드로어.
 */
import { Suspense, useState } from "react";

import { studioEffectLinePresetName, studioFlashPresetName } from "./cut-effect-names";
import { generateRoughFrameOutline } from "./studio-frame-polygon-author";
import {
  effectLinePresetToElementPatch,
  type StudioFocusPresetId,
  type StudioSpeedPresetId,
} from "../render/studio-effect-line-planner";
import {
  flashVariantToFocusLinesPatch,
  type StudioFlashVariant,
} from "../render/studio-flash-geometry";

import type { PanelKnifeCommitResult } from "./studio-panel-knife-pointer";
import type { El, FocusLinesEl, FrameEl, SpeedLinesEl } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyPanelKnifeControlSection = lazyRetry(
  () =>
    import("./StudioPanelKnifeControlSection").then((m) => ({
      default: m.StudioPanelKnifeControlSection,
    })),
  "StudioComicPanelKnifeControlSection",
);

const LazyMangaToolkitPanel = lazyRetry(
  () =>
    import("../manga-toolkit/MangaToolkitPanel").then((m) => ({
      default: m.MangaToolkitPanel,
    })),
  "MangaToolkitPanel",
);

const LazyProceduralEffectLinesPanel = lazyRetry(
  () =>
    import("../drawing/perspective-effect-rulers/StudioMangaRulersEffectLinesPanel").then((m) => ({
      default: m.StudioMangaRulersEffectLinesPanel,
    })),
  "StudioComicProceduralEffectLinesPanel",
);

const FOCUS_V2_IDS: readonly StudioFocusPresetId[] = [
  "scattered-focus",
  "dense-focus",
  "dark-curved-focus",
  "burst",
];
const SPEED_V2_IDS: readonly StudioSpeedPresetId[] = [
  "scattered-speed",
  "dark-speed",
  "gloom",
  "rain",
];
const FLASH_IDS: readonly StudioFlashVariant[] = [
  "flash",
  "dense-flash",
  "sea-urchin",
  "firework",
  "flash-pattern",
];

const DRAWER_BUTTON_CLASS =
  "min-h-11 rounded-md border border-line bg-panel px-2 py-1 text-xs font-medium text-fg-2 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none enabled:active:scale-[0.98] hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function LazyMangaToolkitDisclosure(): ReactElement {
  const bt = useBilingual("studio.comicEffectDrawer");
  const [opened, setOpened] = useState(false);
  return (
    <details
      onToggle={(event) => setOpened(event.currentTarget.open)}
      className="rounded-lg border border-line/70 bg-card/45 p-2 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg-2">
        <span>{bt("만화 연출 툴킷", "Comic toolkit")}</span>
        <span className="text-xs font-normal text-fg-3">{bt("컷·말풍선·효과선 연습", "Practice cuts · balloons · lines")}</span>
      </summary>
      {opened ? (
        <div className="mt-2 rounded-lg border border-line/60 bg-panel/60">
          <Suspense
            fallback={
              <p className="px-3 py-4 text-xs text-fg-3" role="status">
                {bt("만화 연출 툴킷을 불러오는 중이에요...", "Loading the comic toolkit...")}
              </p>
            }
          >
            <LazyMangaToolkitPanel />
          </Suspense>
        </div>
      ) : null}
    </details>
  );
}

function LazyProceduralEffectDisclosure({
  selected,
  onPatch,
}: {
  readonly selected: FocusLinesEl | SpeedLinesEl | FrameEl;
  readonly onPatch: (patch: Partial<El>) => void;
}): ReactElement {
  const bt = useBilingual("studio.comicEffectDrawer");
  const [opened, setOpened] = useState(false);
  return (
    <details
      onToggle={(event) => setOpened(event.currentTarget.open)}
      className="rounded-lg border border-line/70 bg-card/45 p-2 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg-2">
        <span>{bt("절차적 효과선 벡터 생성기", "Effect line generator")}</span>
        <span className="text-xs font-normal text-fg-3">{bt("집중·스피드·유선·폭발", "Focus to burst")}</span>
      </summary>
      {opened ? (
        <div className="mt-2 rounded-lg border border-line/60 bg-panel/60 p-2">
          <Suspense fallback={null}>
            <LazyProceduralEffectLinesPanel
              defaultTab="effect-lines"
              selectedElement={selected}
              onApplyElementPatch={onPatch}
            />
          </Suspense>
        </div>
      ) : null}
    </details>
  );
}

export interface StudioComicEffectV2DrawerProps {
  readonly selected: FocusLinesEl | SpeedLinesEl | FrameEl;
  readonly panelGutter: number;
  readonly panelSplitRatio: number;
  readonly onPatch: (patch: Partial<El>) => void;
  readonly elements?: readonly El[];
  readonly groups?: readonly LayerGroup[];
  /** 나누지 못했으면 false를 준다. */
  readonly onCommitKnifeSplit?: (result: PanelKnifeCommitResult) => void | Promise<boolean>;
}

export function StudioComicEffectV2Drawer({
  selected,
  panelGutter,
  panelSplitRatio,
  onPatch,
  elements,
  groups,
  onCommitKnifeSplit,
}: StudioComicEffectV2DrawerProps): ReactElement {
  const bt = useBilingual("studio.comicEffectDrawer");
  const [knifeOpened, setKnifeOpened] = useState(false);

  if (selected.type === "focusLines") {
    return (
      <div className="space-y-2">
        <details className="rounded-lg border border-line/70 bg-card/45 p-2 [word-break:keep-all]">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2">
            <span>{bt("고급 스트림·플래시 프리셋", "More line and flash presets")}</span>
          </summary>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {FOCUS_V2_IDS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onPatch(effectLinePresetToElementPatch(id) as Partial<El>)}
                className={DRAWER_BUTTON_CLASS}
              >
                {studioEffectLinePresetName(bt, id)}
              </button>
            ))}
            {FLASH_IDS.map((variant) => (
              <button
                key={variant}
                type="button"
                onClick={() => onPatch(flashVariantToFocusLinesPatch(variant) as Partial<El>)}
                className={DRAWER_BUTTON_CLASS}
              >
                {studioFlashPresetName(bt, variant)}
              </button>
            ))}
          </div>
        </details>
        <LazyProceduralEffectDisclosure selected={selected} onPatch={onPatch} />
        <LazyMangaToolkitDisclosure />
      </div>
    );
  }

  if (selected.type === "speedLines") {
    return (
      <div className="space-y-2">
        <details className="rounded-lg border border-line/70 bg-card/45 p-2 [word-break:keep-all]">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2">
            <span>{bt("침울선·빗줄기 스트림 프리셋", "Gloom and rain presets")}</span>
          </summary>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {SPEED_V2_IDS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onPatch(effectLinePresetToElementPatch(id) as Partial<El>)}
                className={DRAWER_BUTTON_CLASS}
              >
                {studioEffectLinePresetName(bt, id)}
              </button>
            ))}
          </div>
        </details>
        <LazyProceduralEffectDisclosure selected={selected} onPatch={onPatch} />
        <LazyMangaToolkitDisclosure />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <details
        onToggle={(event) => setKnifeOpened(event.currentTarget.open)}
        className="rounded-lg border border-line/70 bg-card/45 p-2 [word-break:keep-all]"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg-2">
          <span>{bt("사선·다각형 컷 나이프", "Diagonal cut knife")}</span>
          <span className="text-xs font-normal text-fg-3">{bt("드래그 분할", "Drag to split")}</span>
        </summary>
        {knifeOpened ? (
          <div className="mt-2">
            <Suspense
              fallback={
                <p className="px-2 py-3 text-xs text-fg-3" role="status">
                  {bt("컷 분할 나이프를 여는 중이에요...", "Opening the cut knife...")}
                </p>
              }
            >
              <LazyPanelKnifeControlSection
                frame={selected}
                panelGutter={panelGutter}
                panelSplitRatio={panelSplitRatio}
                elements={elements}
                groups={groups}
                onCommitKnifeSplit={onCommitKnifeSplit}
              />
            </Suspense>
          </div>
        ) : null}
      </details>

      <details className="rounded-lg border border-line/70 bg-card/45 p-2 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2">
          <span>{bt("거친 손그림 테두리", "Rough hand-drawn border")}</span>
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              const rough = generateRoughFrameOutline(selected);
              onPatch({ points: rough.closedLocalPoints } as Partial<El>);
            }}
            className={`${DRAWER_BUTTON_CLASS} font-semibold`}
          >
            {bt("거친 손그림 테두리", "Rough hand-drawn border")}
          </button>
          <button
            type="button"
            onClick={() => onPatch({ points: undefined } as Partial<El>)}
            className={`${DRAWER_BUTTON_CLASS} font-semibold`}
          >
            {bt("직사각형 테두리 복원", "Back to a rectangle")}
          </button>
        </div>
      </details>

      <LazyProceduralEffectDisclosure selected={selected} onPatch={onPatch} />
      <LazyMangaToolkitDisclosure />
    </div>
  );
}
