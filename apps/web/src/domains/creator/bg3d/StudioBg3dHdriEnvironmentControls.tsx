import { Check, ImageOff } from "lucide-react";
import { useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { LtRangeControl, LtToggleRow } from "./studio-bg3d-control-fields";
import { STUDIO_BG3D_CONTROL_BUTTON, roundStudioBg3dNumber } from "./studio-bg3d-editor-ui";
import {
  STUDIO_BG3D_ENVIRONMENT_INTENSITY_MAX,
  STUDIO_BG3D_ENVIRONMENT_INTENSITY_MIN,
  resolveStudioBg3dEnvironmentSettings,
  type StudioBg3dEnvironmentSettings,
} from "./studio-bg3d-hdri-environment";
import {
  STUDIO_BG3D_HDRI_ENVIRONMENT_ASSETS,
  getStudioBg3dHdriEnvironmentAsset,
  type StudioBg3dHdriEnvironmentAssetId,
} from "./studio-bg3d-hdri-environment-assets";

const ENVIRONMENTS = [null, ...STUDIO_BG3D_HDRI_ENVIRONMENT_ASSETS];

type LightSwatch = StudioBg3dHdriEnvironmentAssetId | "procedural";

// 원본(800×510)에서 전시 기획자의 윤곽을 따라 창가와 거리의 색을 비춰 본다.
// 카드를 둘러볼 때는 조명 파일 세 개와 별도 WebGL 뷰어를 불러오지 않는다.
const PORTRAIT_OUTLINE = `polygon(
  33.1% 61.8%, 35.6% 52.9%, 37.4% 47.3%, 38.4% 44.7%, 39.5% 43.5%, 45.1% 39.2%,
  46% 36.9%, 46.8% 35.9%, 46.5% 33.5%, 45.6% 30.8%, 45.3% 29.8%, 44.9% 29.2%,
  44.6% 26.7%, 44.9% 25.7%, 43.8% 26.1%, 44.3% 25.1%, 43.3% 24.9%, 42.6% 24.5%,
  43.4% 24.3%, 43% 22.5%, 43.3% 21.2%, 44% 19.8%, 43.3% 19.6%, 44.4% 18.8%,
  45.8% 16.7%, 46.9% 15.5%, 48.3% 14.7%, 47.8% 14.3%, 49.5% 14.7%, 50.8% 16.1%,
  51.6% 15.5%, 52.5% 15.7%, 53.1% 16.1%, 54.4% 17.8%, 55% 19.8%, 55.4% 20.6%,
  54.9% 21%, 55% 22.2%, 54.6% 24.1%, 54.1% 25.3%, 54.1% 27.3%, 53.6% 28.8%,
  52.9% 29.8%, 52.5% 29.8%, 52.5% 34.9%, 53.8% 36.3%, 55.1% 38.8%, 61.8% 43.9%,
  63.3% 45.7%, 64% 48.8%, 64.9% 52.9%, 66.3% 61.6%
)`;
const LIGHT_SWATCHES = {
  "procedural": {
    background: "linear-gradient(167deg, #6fbcfc, #9bd1ff 46%, #fff3ed 94%)",
    filter: "saturate(.75) contrast(1.13)",
    tint: "linear-gradient(178deg, #557fd96b, transparent 48%)",
  },
  "combination-room": {
    background: "linear-gradient(93deg, #958869, #e6d9c8 11%, #ddd8d4 17%, #f5f5fc 22%, #e6e9f0 32%, #babbc0 34%, #dbdce4 44%, #b3a994 76%, #9e8e61 85%, #cac09c)",
    filter: "saturate(.78) contrast(1.12) brightness(.98)",
    tint: "linear-gradient(115deg,#fff3d67d,transparent 54%,#6b553466)",
  },
  "konigsallee": {
    background: "radial-gradient(circle at 17% 52%, #fff9e4 1%, #efbd7f 3%, transparent 6%),radial-gradient(circle at 79% 43%, #fe8686, transparent 4%),linear-gradient(9deg,#978a86,transparent 47%),linear-gradient(95deg,#29344b,#717890 18%,#252d42 23%,#b4bed9 52%,#afa8b2 67%,#474c5f 78%,#192132)",
    filter: "saturate(.76) contrast(1.14)",
    tint: "linear-gradient(168deg,#6881ccac 12%,#576ac110 68%)",
  },
  "cobblestone-street-night": {
    background: "radial-gradient(circle at 28% 11%, #fffce7 3%, #ffda9e 5%, #5e3719 9%, transparent 20%),radial-gradient(circle at 9% 48%, #ffedbe 3%, #e6ad5e 5%, transparent 11%),linear-gradient(95deg, #472f13, #211309 32%, #131212 71%, #32506b 77%, #231409 85%)",
    filter: "contrast(1.13) brightness(.91) saturate(.95)",
    tint: "linear-gradient(120deg,#1f0a0566 16%,transparent 40%,#ffa851bc 62%)",
  },
} satisfies Record<LightSwatch, { background: string; filter: string; tint: string }>;

function EnvironmentPortrait({ id }: { readonly id: LightSwatch }) {
  const [failed, setFailed] = useState(false);
  const { background, filter, tint } = LIGHT_SWATCHES[id];
  return (
    <span
      className="relative flex aspect-[3/2] w-full items-center justify-center overflow-hidden rounded-md bg-raised"
      style={failed ? undefined : { background }}
      aria-hidden
    >
      {failed ? <ImageOff size={18} className="text-fg-2" /> : (
        <span
          className="absolute isolate"
          style={{ width: "222.222%", left: "-60.556%", top: "-20.833%", clipPath: PORTRAIT_OUTLINE }}
        >
          <img
            src="/assets/3d/toonstudio-props/workshop/gallery-runner.png"
            alt=""
            width={800}
            height={510}
            draggable={false}
            loading="lazy"
            decoding="async"
            className="block h-auto w-full"
            style={{ filter }}
            onError={() => setFailed(true)}
          />
          <span className="absolute inset-0 mix-blend-soft-light" style={{ background: tint }} />
        </span>
      )}
    </span>
  );
}

/** 구도 탭과 전문가 화면에서 같은 장면의 환경광과 실행 취소 기록을 사용한다. */
export function StudioStageReflectionLighting({ h, busy }: {
  readonly busy: boolean;
  readonly h: {
    readonly sceneBaseDocument?: { readonly lighting?: { readonly environment?: StudioBg3dEnvironmentSettings } };
    readonly updateLightingSettings?: (patch: { environment: StudioBg3dEnvironmentSettings }) => void;
    readonly finishLtDocumentGesture?: () => void;
    readonly immersiveSceneActive?: boolean;
    readonly physicsInteractionLocked?: boolean;
  };
}) {
  const id = useId();
  const { updateLightingSettings, finishLtDocumentGesture, sceneBaseDocument } = h;
  if (h.immersiveSceneActive || !sceneBaseDocument?.lighting || !updateLightingSettings || !finishLtDocumentGesture) return null;
  return (
    <StudioBg3dHdriEnvironmentControls
      panelId={id} settings={resolveStudioBg3dEnvironmentSettings(sceneBaseDocument.lighting)}
      disabled={busy || Boolean(h.physicsInteractionLocked)}
      onChange={(environment) => updateLightingSettings({ environment })}
      onCommit={finishLtDocumentGesture}
    />
  );
}

export function StudioBg3dHdriEnvironmentControls({
  panelId,
  settings,
  disabled,
  onChange,
  onCommit,
}: {
  readonly panelId: string;
  readonly settings: StudioBg3dEnvironmentSettings;
  readonly disabled: boolean;
  readonly onChange: (settings: StudioBg3dEnvironmentSettings) => void;
  readonly onCommit?: () => void;
}) {
  const copy = useBilingual("bg3d-lighting-studio-hdri");
  const hdri = settings.source === "hdri";
  const portraitIntensity = hdri
    ? getStudioBg3dHdriEnvironmentAsset(settings.assetId)?.portraitIntensity
    : undefined;
  const applied = settings.intensity === portraitIntensity;
  const apply = (patch: Partial<StudioBg3dEnvironmentSettings>) => {
    onChange({ ...settings, ...patch });
    onCommit?.();
  };

  return (
    <section
      data-testid="bg3d-hdri-environment-controls"
      aria-labelledby={`${panelId}-hdri-env-title`}
      className="mb-3 min-w-0 border-t border-line/70 pt-3 [overflow-wrap:anywhere] [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <h3 id={`${panelId}-hdri-env-title`} className="font-bold text-fg">
          {copy("하늘과 반사광", "Sky and reflections")}
        </h3>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-fg-2">
        {copy(
          "인물과 배경에 같은 빛을 비춰요. 배경은 그대로 두고 빛만 바꿀 수 있어요.",
          "Light the characters and scenery together. You can keep your background while changing the light.",
        )}
      </p>
      <div
        className="my-2 grid grid-cols-2 gap-2"
        role="group"
        aria-labelledby={`${panelId}-hdri-env-title`}
      >
        {ENVIRONMENTS.map((asset) => {
          const assetId = asset?.id ?? null;
          const id = assetId ?? "procedural";
          const selected = settings.assetId === assetId;
          return (
            <button
              key={id}
              type="button"
              data-testid={`bg3d-hdri-map-${id}`}
              aria-label={asset
                ? copy(`${asset.labelKo} HDRI 환경광 맵 선택`, `Select ${asset.labelEn} HDRI environment map`)
                : copy("장면 하늘의 반사광 사용", "Use the scene sky for reflections")}
              aria-pressed={selected}
              title={asset ? copy(asset.descriptionKo, asset.descriptionEn) : copy("현재 하늘색 반영", "Match the sky color")}
              disabled={disabled}
              className={cn(
                STUDIO_BG3D_CONTROL_BUTTON,
                "relative min-h-11 min-w-0 flex-col justify-start gap-1 whitespace-normal p-1 text-fg disabled:opacity-100 disabled:[&_img]:opacity-60 motion-reduce:transition-none",
                selected
                  ? "border-accent bg-accent-soft ring-1 ring-accent"
                  : "border-line bg-panel enabled:hover:border-line-strong enabled:hover:bg-raised",
              )}
              onClick={() => {
                if (!selected) apply({ source: asset ? "hdri" : "procedural", assetId });
              }}
            >
              <EnvironmentPortrait id={id} />
              {selected && (
                <span className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-fg text-panel" aria-hidden>
                  <Check size={14} strokeWidth={3} />
                </span>
              )}
              <span className="max-w-full pb-0.5">
                {asset ? copy(asset.labelKo, asset.labelEn) : copy("장면 하늘", "Scene sky")}
              </span>
            </button>
          );
        })}
      </div>
      {portraitIntensity !== undefined && (
        <button
          type="button"
          data-testid="bg3d-hdri-portrait-intensity"
          disabled={disabled || applied}
          className={cn(
            STUDIO_BG3D_CONTROL_BUTTON,
            "mb-1 min-h-11 w-full flex-wrap whitespace-normal border-accent bg-accent-soft text-fg enabled:hover:bg-raised disabled:border-line disabled:bg-panel disabled:text-fg-2 disabled:opacity-100 motion-reduce:transition-none",
          )}
          onClick={() => apply({ intensity: portraitIntensity })}
        >
          {applied && <Check size={14} aria-hidden />}
          <span>
            {applied
              ? copy("인물용 밝기 적용됨", "Portrait lighting applied")
              : copy("인물용 밝기 맞추기", "Apply portrait lighting")}
          </span>{" "}
          <span className="tabular-nums">{portraitIntensity.toFixed(2)}×</span>
        </button>
      )}
      <LtRangeControl
        id={`${panelId}-hdri-env-intensity`}
        label={hdri ? copy("HDRI 환경광 세기", "HDRI IBL intensity") : copy("하늘 반사광 세기", "Sky reflection intensity")}
        min={STUDIO_BG3D_ENVIRONMENT_INTENSITY_MIN}
        max={STUDIO_BG3D_ENVIRONMENT_INTENSITY_MAX}
        step={0.05}
        value={settings.intensity}
        valueText={`${settings.intensity.toFixed(2)}×`}
        disabled={disabled}
        onChange={(intensity) => onChange({ ...settings, intensity })}
        onChangeEnd={onCommit}
      />
      {hdri && (
        <>
          <LtRangeControl
            id={`${panelId}-hdri-env-rotation`}
            label={copy("HDRI 수평 회전", "HDRI horizontal rotation")}
            min={0}
            max={360}
            step={1}
            value={roundStudioBg3dNumber(settings.rotationDegrees, 0)}
            valueText={`${Math.round(settings.rotationDegrees)}°`}
            disabled={disabled}
            onChange={(rotationDegrees) => onChange({ ...settings, rotationDegrees })}
            onChangeEnd={onCommit}
          />
          <LtToggleRow
            label={copy("HDRI 배경 하늘 표시", "Show HDRI as background sky")}
            checked={settings.useAsBackground}
            disabled={disabled}
            onChange={(useAsBackground) => apply({ useAsBackground })}
          />
        </>
      )}
      <details className="mt-1 text-xs leading-relaxed text-fg-2">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold text-fg focus-visible:outline-accent">
          {copy("미리보기 출처", "Preview credits")}
        </summary>
        <p>{copy("조명 사진", "Lighting maps")} · Poly Haven (CC0)</p>
        <p>{copy("인물", "Character")} · Gallery Curator © blue45f · VARCO 3D</p>
        <p>{copy("미리보기는 인물의 구도와 색을 조정한 예시예요. 실제 빛은 장면에서 확인하세요.", "These color studies use a cropped, tinted portrait. Check the lighting in your scene.")}</p>
        <div className="flex flex-wrap items-center gap-x-4">
          <a href="/assets/3d/toonstudio-props/workshop/gallery-runner.json"
            className="inline-flex min-h-11 items-center underline" target="_blank" rel="noopener noreferrer">
            {copy("인물 제작 정보", "Character credits")}
          </a>
          <a href="https://creativecommons.org/licenses/by/4.0/"
            className="inline-flex min-h-11 items-center underline" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
        </div>
      </details>
    </section>
  );
}
