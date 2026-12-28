import { Check, RotateCcw } from "lucide-react";
import { useEffect } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { STUDIO_GEN3D_VISUAL_PROFILES, type StudioGen3dVisualStyleId } from "./character-gen3d-mcp-bridge";
import {
  applyToonMaterialUniformsToVrm,
  DEFAULT_TOON_MATERIAL_SETTINGS,
  resetToonMaterialUniformsOnVrm,
  type ToonMaterialSettings,
} from "./character-toon-material-uniforms";
import { useCharacterShaperMaterialSettings } from "./character-sculpt-session-settings";
import { CharacterShaperArtStyleSection } from "./CharacterSculptArtStyleSection";
import { CharacterColorControl, type CharacterColorSwatch } from "./CharacterSculptControls";
import { InspectorSection, InspectorToggleRow } from "./CharacterSculptInspectorParts";
import { CharacterSculptStyleSample } from "./CharacterSculptStyleSample";

import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const PROFILE_NAMES: Record<StudioGen3dVisualStyleId, string> = {
  "shaper-cel": "Crisp cel",
  "shaper-romance-soft": "Soft romance",
  "shaper-semi-real": "Soft volume",
  "shaper-noir-ink": "Noir ink",
};

// 새로 고른 굵기만 슬라이더의 0.05 간격에 맞춘다. 원고에서 읽은 선색과 배율은 그대로 둔다.
const STYLES = STUDIO_GEN3D_VISUAL_PROFILES.map(profile => ({
  profile,
  patch: {
    shaderMode: "toon",
    shadeWidth: Number(Math.max(0.02, Math.min(1, (1 - profile.shadeToonyFactor) / 0.85)).toFixed(2)),
    shadePos: Number(Math.max(0, Math.min(1, 0.5 - profile.shadeShiftFactor / 0.6)).toFixed(2)),
    rLightWidth: Number(Math.max(0.05, Math.min(1, profile.rimLightingMix)).toFixed(2)),
    outlinePressure: profile.outlineWidthWorld >= 0.002,
    outlineScale: Math.round(Math.max(0.5, Math.min(2, profile.outlineWidthWorld / 0.0022)) * 20) / 20,
    outlineColorHex: profile.outlineColorHex,
  } satisfies Partial<ToonMaterialSettings>,
}));

function sameStyle(value: ToonMaterialSettings, style: typeof STYLES[number]["patch"]) {
  return value.shaderMode !== "modeling" && value.shadeWidth === style.shadeWidth && value.shadePos === style.shadePos
    && value.rLightWidth === style.rLightWidth && value.outlinePressure === style.outlinePressure
    && (value.outlineScale ?? 1) === style.outlineScale && value.outlineColorHex?.toLowerCase() === style.outlineColorHex;
}

const lineWeight = (scale: number) => Number(scale.toFixed(2)) + "×";

function StyleRange({ label, name = label, value, scale = false, disabled, onChange }: {
  readonly label: string;
  readonly name?: string;
  readonly value: number;
  readonly scale?: boolean;
  readonly disabled: boolean;
  readonly onChange: (next: number) => void;
}) {
  const text = scale ? lineWeight(value) : Math.round(value * 100) + "%";
  return (
    <label className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 text-sm font-semibold text-fg">
      <span>{label}</span>
      <span className="rounded-md bg-raised px-1.5 py-0.5 tabular-nums">{text}</span>
      <input type="range" aria-label={name} aria-valuetext={text}
        min={scale ? 0.4 : 0} max={scale ? 2.2 : 1} step={scale ? 0.05 : 0.01}
        value={value} disabled={disabled} onChange={event => onChange(event.currentTarget.valueAsNumber)}
        className={cn("col-span-2 h-11 w-full min-w-11 cursor-pointer touch-pan-y rounded-md accent-accent disabled:cursor-not-allowed disabled:opacity-45", STUDIO_FOCUS_RING)} />
    </label>
  );
}

/** 밝은 톤부터 깊은 톤까지 9가지 + 판타지 3가지. */
const CHARACTER_SKIN_TONE_SWATCHES: readonly CharacterColorSwatch[] = Object.freeze([
  { color: "#f9e4d6", label: "도자기" },
  { color: "#f3d3bd", label: "아이보리" },
  { color: "#ecc0a1", label: "라이트 피치" },
  { color: "#dca581", label: "웜 베이지" },
  { color: "#c68b5e", label: "허니" },
  { color: "#b0764b", label: "탠" },
  { color: "#93593a", label: "카라멜" },
  { color: "#7a4a2e", label: "브라운" },
  { color: "#5a3523", label: "딥 브라운" },
  { color: "#c8d7ef", label: "창백한 블루(판타지)" },
  { color: "#b7d9ae", label: "그린(판타지)" },
  { color: "#d6c1ea", label: "라일락(판타지)" },
]);

export function CharacterShaperSkinSection({
  h,
  binding,
  locked,
}: Pick<CharacterShaperInspectorProps, "binding"> & {
  readonly h?: StudioVrmPoserHost;
  readonly locked: boolean;
}) {
  const bt = useBilingual("CharacterShaperSkinSection");
  const { shaperMaterial, setShaperMaterial } = useCharacterShaperMaterialSettings();
  const {
    shadePos, shadeWidth, rLightPos, rLightWidth, outlinePressure, disableHairInline,
    shaderMode = "toon", shadeColorHex = null, rimColorHex = null, outlineScale = 1, outlineColorHex = null,
  } = shaperMaterial;
  const modeling = shaderMode === "modeling";
  const selected = STYLES.find(({ patch }) => sameStyle(shaperMaterial, patch));
  const { colors } = binding.recipe;
  const patchMaterial = (patch: Partial<ToonMaterialSettings>) => {
    setShaperMaterial(prev => ({ ...prev, ...patch }));
  };

  // 단독 패널도 재질을 적용한다. 작업실에서 이미 반영했거나 패널만 갱신되면 다시 그리지 않는다.
  const vrm = h?.vrm;
  const invalidateViewport = h?.invalidateViewport;
  useEffect(() => {
    const { changedMaterials } = applyToonMaterialUniformsToVrm(vrm, shaperMaterial);
    if (changedMaterials > 0) invalidateViewport?.();
  }, [vrm, invalidateViewport, shaperMaterial]);

  return (
    <>
      <InspectorSection title={bt("피부색", "Skin tone")}
        hint={bt("얼굴과 몸의 명암은 그대로 두고 피부색을 함께 바꿔요.", "Tint the face and body together while keeping their shading.")}>
        <CharacterColorControl
          label={bt("피부색", "Skin tone")}
          value={colors.skin}
          swatches={CHARACTER_SKIN_TONE_SWATCHES}
          allowClear
          disabled={locked}
          hint={bt("비우면 모델 원본 피부색으로 돌아가요.", "Clear to restore the original skin tone.")}
          onCommit={(color) => binding.commitColor("skin", color)}
        />
      </InspectorSection>

      <InspectorSection title={bt("웹툰 음영 · 외곽선 스타일", "Webtoon shading and outlines")}>
        <div data-testid="shaper-inspector-material-section" className="min-w-0 space-y-3 text-xs [word-break:keep-all] [overflow-wrap:anywhere]">
          <div role="group" aria-label={bt("캐릭터 보기 전환", "Character view")} className="grid grid-cols-2 gap-1.5">
            {(["toon", "modeling"] as const).map(mode => (
              <button key={mode} type="button" data-testid={"shaper-shader-mode-" + mode}
                aria-pressed={shaderMode === mode} disabled={locked} onClick={() => patchMaterial({ shaderMode: mode })}
                className={cn(
                  "flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border px-1.5 font-bold text-fg disabled:opacity-45",
                  STUDIO_FOCUS_RING,
                  shaderMode === mode ? "shaper-spectrum-active border-accent bg-accent-soft" : "border-line bg-panel hover:bg-raised",
                )}>
                {shaderMode === mode && <Check size={14} aria-hidden className="shrink-0" />}
                {mode === "toon" ? bt("웹툰 음영", "Webtoon") : bt("입체 보기", "3D form")}
              </button>
            ))}
          </div>
          <p className="leading-relaxed text-fg-2">
            <kbd className="rounded border border-line bg-card px-1 font-semibold text-fg">Space</kbd>{" "}
            {modeling ? bt("웹툰 음영과 선을 다시 켜요.", "Bring back the webtoon shading and lines.")
              : bt("선을 숨기고 얼굴의 입체감을 확인해요.", "Hide the lines to check the form.")}
          </p>

          <div role="group" aria-label={bt("음영과 선 비교", "Compare shading and outlines")} className="grid grid-cols-2 gap-2">
            {STYLES.map(({ profile, patch }) => {
              const active = selected?.profile.id === profile.id;
              const name = bt(profile.label, PROFILE_NAMES[profile.id]);
              return (
                <button key={profile.id} type="button" aria-pressed={active} disabled={locked}
                  aria-label={bt("{name} 음영 스타일 적용", "Apply {name} shading").replace("{name}", name)}
                  onClick={() => patchMaterial(patch)}
                  className={cn(
                    "relative min-h-11 min-w-11 overflow-hidden rounded-xl border bg-card pb-1.5 text-fg disabled:opacity-45",
                    active ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-strong hover:bg-raised",
                    STUDIO_FOCUS_RING,
                  )}>
                  <span className="block h-16 bg-on-scrim/85">
                    <CharacterSculptStyleSample colors={colors} material={{ ...shaperMaterial, ...patch }} />
                  </span>
                  {active && <span aria-hidden className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent">
                    <Check size={13} strokeWidth={3} />
                  </span>}
                  <span className="block px-1 pt-1 text-sm font-bold">{name}</span>
                  <span className="mt-0.5 flex items-center justify-center gap-1.5 font-semibold tabular-nums text-fg-2">
                    <span aria-hidden className="grid h-3 w-8 place-items-center rounded bg-on-scrim">
                      <span className="w-6 rounded-full" style={{ backgroundColor: patch.outlineColorHex, height: patch.outlineScale * 3 }} />
                    </span>
                    {lineWeight(patch.outlineScale)}
                  </span>
                </button>
              );
            })}
          </div>

          <div data-testid="shaper-inspector-material-readout"
            className="flex min-w-0 items-center gap-2 rounded-xl border border-line bg-card p-1.5 text-fg">
            <span aria-hidden className="h-14 w-20 shrink-0 overflow-hidden rounded-lg bg-on-scrim/85">
              <CharacterSculptStyleSample colors={colors} material={shaperMaterial} />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="font-bold">
                {modeling ? bt("입체 보기", "3D form") : selected
                  ? bt(selected.profile.label, PROFILE_NAMES[selected.profile.id]) : bt("현재 설정 예시", "Current sample")}
              </p>
              {modeling ? <p className="text-fg-2">{bt("외곽선 숨김", "Outlines hidden")}</p> : (
                <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                  {outlineColorHex && <span aria-hidden className="size-4 rounded border border-line" style={{ backgroundColor: outlineColorHex }} />}
                  <span>{outlineColorHex?.toUpperCase() ?? bt("모델 선색", "Original ink")}</span>
                  <span className="font-semibold">{lineWeight(outlineScale)}</span>
                </div>
              )}
            </div>
          </div>

          <div>
            <StyleRange label={bt("외곽선 굵기", "Outline width")} name={bt("외곽선 굵기 배율", "Outline width multiplier")}
              value={outlineScale} scale disabled={locked || modeling} onChange={next => patchMaterial({ outlineScale: next })} />
            <StyleRange label={bt("그림자 경계 위치", "Shadow edge position")} value={shadePos}
              disabled={locked} onChange={next => patchMaterial({ shadePos: next })} />
            <StyleRange label={bt("그림자 부드러움", "Shadow softness")} value={shadeWidth}
              disabled={locked} onChange={next => patchMaterial({ shadeWidth: next })} />
            <StyleRange label={bt("반사광 위치", "Rim light position")} value={rLightPos}
              disabled={locked} onChange={next => patchMaterial({ rLightPos: next })} />
            <StyleRange label={bt("반사광 폭", "Rim light width")} value={rLightWidth}
              disabled={locked} onChange={next => patchMaterial({ rLightWidth: next })} />
          </div>

          <div className="space-y-1.5">
            <InspectorToggleRow label={bt("외곽선 강조", "Strengthen outlines")} checked={outlinePressure} disabled={locked}
              onToggle={() => patchMaterial({ outlinePressure: !outlinePressure })} />
            <InspectorToggleRow label={bt("머리카락 선 정돈", "Soften hair lines")} checked={disableHairInline} disabled={locked}
              onToggle={() => patchMaterial({ disableHairInline: !disableHairInline })} />
          </div>
          <button type="button" disabled={locked} aria-label={bt("음영과 선 초기화", "Reset shading and lines")}
            onClick={() => {
              setShaperMaterial({ ...DEFAULT_TOON_MATERIAL_SETTINGS });
              resetToonMaterialUniformsOnVrm(h?.vrm);
            }}
            className={cn(
              "flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2 font-semibold text-fg hover:bg-raised disabled:opacity-45",
              STUDIO_FOCUS_RING,
            )}>
            <RotateCcw size={14} aria-hidden />
            {bt("음영과 선 초기화", "Reset shading and lines")}
          </button>
        </div>
      </InspectorSection>

      <InspectorSection title={bt("선과 그림자 색", "Outline and shading colors")} collapsible defaultOpen={false}
        hint={modeling ? bt("웹툰 음영으로 전환하면 색을 바꿀 수 있어요.", "Switch to Webtoon to edit colors.") : undefined}>
        <CharacterColorControl label={bt("외곽선 잉크 색", "Outline ink")} value={outlineColorHex}
          clearLabel={bt("원래 외곽선 색으로 되돌리기", "Restore original outline color")}
          swatches={[
            { color: "#1c1917", label: bt("먹선 블랙", "Ink black") },
            { color: "#443632", label: bt("따뜻한 브라운", "Warm brown") },
            { color: "#2b3048", label: bt("네이비 잉크", "Navy ink") },
            { color: "#09090b", label: bt("진한 검정", "Deep black") },
          ]}
          allowClear disabled={locked || modeling} onCommit={color => patchMaterial({ outlineColorHex: color })} />
        <CharacterColorControl label={bt("그림자 색", "Shadow color")} value={shadeColorHex}
          clearLabel={bt("원래 그림자 색으로 되돌리기", "Restore original shadow color")}
          swatches={[
            { color: "#d6a59e", label: bt("따뜻한 살구", "Warm peach") },
            { color: "#9da8c4", label: bt("차분한 파랑", "Cool blue") },
            { color: "#b6a2c4", label: bt("라벤더", "Lavender") },
            { color: "#6c656e", label: bt("짙은 회색", "Dark gray") },
          ]}
          allowClear disabled={locked || modeling} onCommit={color => patchMaterial({ shadeColorHex: color })} />
        <CharacterColorControl label={bt("반사광 색", "Rim light color")} value={rimColorHex}
          clearLabel={bt("원래 반사광 색으로 되돌리기", "Restore original rim light color")}
          swatches={[
            { color: "#fff6e8", label: bt("따뜻한 햇빛", "Warm sunlight") },
            { color: "#d9ecff", label: bt("푸른 하늘", "Blue sky") },
            { color: "#ffd8e8", label: bt("연분홍", "Soft pink") },
            { color: "#e5e7eb", label: bt("흰빛", "Neutral white") },
          ]}
          allowClear disabled={locked || modeling} onCommit={color => patchMaterial({ rimColorHex: color })} />
      </InspectorSection>

      <CharacterShaperArtStyleSection binding={binding} locked={locked} />
    </>
  );
}
