import { Building2, Check, GalleryHorizontal, Minus, Mountain, Sailboat, Store, Trees, Waves } from "lucide-react";
import { useId } from "react";

import type { StudioStageScenery } from "../contracts/studio-bg3d-scene-document-constants";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dBackgroundSettings, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { STAGE_SKIES, studioStageBackdrop, studioStageFog, type StudioStageSkyId } from "./studio-stage-sky";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const LABELS = {
  apricot: ["저녁", "Dusk"],
  mist: ["안개", "Mist"],
  sage: ["정원", "Garden"],
  lilac: ["여명", "Dawn"],
  linen: ["실내", "Room"],
} as const satisfies Record<StudioStageSkyId, readonly [string, string]>;

const SURROUNDINGS = [
  { id: "plain", icon: Minus, ko: "기본", en: "Plain", light: "mist" },
  { id: "street", icon: Store, ko: "거리", en: "Street", light: "apricot" },
  { id: "park", icon: Trees, ko: "공원", en: "Park", light: "sage" },
  { id: "room", icon: GalleryHorizontal, ko: "창가", en: "Room", light: "linen" },
  { id: "skyline", icon: Building2, ko: "도심", en: "City", light: "mist" },
  { id: "mountains", icon: Mountain, ko: "산수", en: "Hills", light: "mist" },
  { id: "river", icon: Waves, ko: "강변", en: "River", light: "apricot" },
  { id: "coast", icon: Sailboat, ko: "해안", en: "Coast", light: "mist" },
] as const satisfies readonly {
  id: StudioStageScenery; icon: typeof Check; ko: string; en: string; light: StudioStageSkyId;
}[];

interface Props {
  readonly scene: Pick<StudioBg3dSceneDocument, "background" | "lighting">;
  readonly showAlley?: boolean;
  readonly busy: boolean;
  readonly transparent: boolean;
  readonly lineArt: boolean;
  readonly onApply: (patch: Partial<StudioBg3dBackgroundSettings>) => void;
}

/** 인물·카메라·조명에 손대지 않고, 배경의 하늘·바닥·원경색만 바꾼다. */
export function StudioStageBackdropPicker({ scene, transparent, lineArt, busy, onApply, showAlley }: Props) {
  const bt = useBilingual("StudioStageBackdropPicker");
  const title = useId();
  const { background, lighting } = scene;
  const environment = lighting.environment;
  const active = background.mode === "sky-preset" ? background.skyPresetId : null;
  const withFloor = STAGE_SKIES.some(sky => active === sky.id);
  const alleyOn = showAlley && background.stageScenery === "street";
  const scenery = withFloor ? background.stageScenery ?? "plain" : "plain";
  const restricted = background.backplate?.enabled || (environment?.source === "hdri" && environment.useAsBackground);
  const message = restricted
    ? bt("정밀 편집에서 이미지 배경을 끄면 하늘을 바꿀 수 있어요.", "Turn off the image background in Precision to choose a sky.")
    : (transparent || background.mode === "transparent")
      ? bt("투명 배경을 끄면 하늘과 바닥이 보여요.", "Turn off transparency to show the sky and floor.")
      : lineArt ? bt("선화 미리보기를 끄면 바닥색이 보여요.", "Turn off the line preview to see the floor color.") : null;
  return (
    <section aria-labelledby={title} data-testid="studio-stage-backdrop" className="@container grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 id={title} className="text-sm font-semibold text-fg">{bt("하늘과 바닥", "Sky and floor")}</h4>
        {!message && <button type="button" disabled={busy || active === "blank"} onClick={() => onApply({
          ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background, stageScenery: "plain", panoramaRotation: background.panoramaRotation,
        })}
          className={cn("min-h-11 min-w-11 rounded-lg px-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-60", STUDIO_FOCUS_RING)}>
          {bt("흰 배경", "Plain white")}
        </button>}
      </div>
      {message ? <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{message}</p> : (
        <div className="grid grid-cols-5 gap-1" role="group" aria-labelledby={title}>
          {STAGE_SKIES.map(sky => {
            const selected = active === sky.id;
            const [ko, en] = LABELS[sky.id];
            return (
              <button key={sky.id} type="button" aria-pressed={selected} data-sky={sky.id}
                title={bt(sky.description, en)} disabled={busy}
                onClick={() => {
                  if (selected) return;
                  const next = studioStageBackdrop(sky.id, scenery);
                  if (!withFloor) return onApply(next);
                  // 장소 깊이에 맞춘 안개와 사용자가 따로 지정한 색은 그대로 둔다.
                  onApply({
                    ...next,
                    fogEnabled: background.fogEnabled,
                    fogNear: background.fogNear,
                    fogFar: background.fogFar,
                    fogColor: background.fogColor === background.color ? next.fogColor : background.fogColor,
                  });
                }}
                className={cn("grid min-h-11 min-w-0 gap-1 rounded-lg border p-1 text-xs font-semibold",
                  STUDIO_FOCUS_RING, selected ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}>
                <span aria-hidden className="grid h-8 place-items-center rounded-md" style={{
                  background: `linear-gradient(165deg, rgb(${sky.zenith.join(" ")}), ${sky.clearColor} 64%, ${sky.floor} 65%)`,
                }}>
                  {selected && <Check size={19} strokeWidth={3} className="rounded-full bg-panel p-0.5 text-fg" />}
                </span>
                <span className="[overflow-wrap:anywhere]">{bt(ko, en)}</span>
              </button>
            );
          })}
        </div>
      )}
      {showAlley && !message && (
        <button type="button" disabled={busy} aria-pressed={alleyOn}
          onClick={() => onApply({ stageScenery: alleyOn ? "plain" : "street" })}
          className={cn("flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all]",
            STUDIO_FOCUS_RING, alleyOn ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}>
          <Building2 size={18} aria-hidden />{bt("골목 끝 야경", "Night skyline beyond the alley")}
          {alleyOn && <Check size={16} aria-hidden />}
        </button>
      )}
      {!message && (
        <div role="group" aria-label={bt("주변 풍경", "Surroundings")} className="grid grid-cols-4 gap-1 @[396px]:grid-cols-8">
          {SURROUNDINGS.map(({ id, icon: Icon, ko, en, light }) => (
            <button key={id} type="button" aria-pressed={scenery === id} data-scenery={id} disabled={busy}
              onClick={() => {
                if (scenery === id) return;
                const from = studioStageFog(scenery);
                const fitVisibility = (id === "coast" || scenery === "coast")
                  && background.fogNear === from.fogNear && background.fogFar === from.fogFar;
                onApply({
                  ...(!withFloor && studioStageBackdrop(light, id)),
                  ...(fitVisibility && studioStageFog(id)),
                  stageScenery: id,
                });
              }}
              className={cn("grid min-h-11 min-w-0 content-center justify-items-center gap-1 rounded-lg border py-1 text-xs font-semibold [word-break:keep-all]",
                STUDIO_FOCUS_RING, scenery === id ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}>
              <Icon aria-hidden size={17} />
              {bt(ko, en)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
