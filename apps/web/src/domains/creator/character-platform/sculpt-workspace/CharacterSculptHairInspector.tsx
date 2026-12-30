/**
 * Character Shaper — 헤어 슬롯 정밀 조절.
 *
 * 앞머리 형태·길이, 팔레트(기본·끝 색 + 그라데이션 위치·경계), 하이라이트(브릿지·이너 컬러),
 * 형태(길이·볼륨·모발 굵기·컬·웨이브·윤기·삐침머리·묶음 높이), 원본 헤어 감추기.
 * 머리 모양과 색은 헤어 설정에, 머리핀은 액세서리 슬롯에 저장하고 한 번씩 되돌린다.
 */
import { useMemo, useState } from "react";

import {
  avatarForgeBangStyleOptions,
  AVATAR_FORGE_HAIR_LIMITS,
  DEFAULT_AVATAR_FORGE_STATE,
} from "../../vrm/studio-vrm-avatar-forge";
import {
  AVATAR_FORGE_DEFAULT_HAIR_ACCENT_COLOR,
  AVATAR_FORGE_HAIR_ACCENT_MODE_OPTIONS,
  AVATAR_FORGE_TIED_HAIR_STYLES,
} from "../../vrm/studio-vrm-avatar-forge-hair-color";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { frozenStatus3Text } from "../../studio-authoring-tools-status-i18n";
import { hairSectionAdjustments } from "../../vrm/studio-vrm-hair-sections";
import { CHARACTER_HAIR_PALETTES } from "./character-sculpt-catalog";
import { characterSlotSelection } from "./character-sculpt-ui-model";
import { CharacterChipGroup, CharacterColorControl } from "./CharacterSculptControls";
import { InspectorNote, InspectorSection, InspectorToggleRow } from "./CharacterSculptInspectorParts";
import { CharacterAccessoryEditor } from "./CharacterAccessoryEditor";
import { FringeClearance } from "./CharacterHairSectionFit";
import { CharacterHairCombinations } from "./CharacterHairCombinations";
import { CharacterHairMotionControls, CharacterShaperHairAdvancedControls } from "./CharacterSculptHairAdvancedControls";
import { HairRange, type HairSliderKey } from "./CharacterSculptHairRange";

import type { CharacterColorSwatch } from "./CharacterSculptControls";
import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type {
  AvatarForgeHairLimitKey,
  AvatarForgeState,
} from "../../vrm/studio-vrm-avatar-forge";
import type { AvatarForgeHairAccentMode } from "../../vrm/studio-vrm-avatar-forge-hair-color";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 원본 머리에서는 조합이나 부위 선택으로 편집을 시작한다. */
const ORIGINAL_HAIR_ENTRY_ID = "hair:original";

/** 형태 슬라이더 순서. 묶음 높이는 묶는 스타일에서만 따로 보인다. */
const HAIR_SHAPE_KEYS: readonly AvatarForgeHairLimitKey[] = [
  "length",
  "volume",
  "strandWidth",
  "curl",
  "wave",
  "shine",
  "ahoge",
];

/** 하이라이트 추천 색 — 애니풍 브릿지·이너 컬러에 자주 쓰는 밝은 색. */
const HAIR_ACCENT_SWATCHES: readonly CharacterColorSwatch[] = [
  { color: "#f2a7c3", label: "로즈" },
  { color: "#c4b5fd", label: "라벤더" },
  { color: "#7dd3fc", label: "스카이" },
  { color: "#5eead4", label: "민트" },
  { color: "#fde68a", label: "골드" },
  { color: "#fb923c", label: "오렌지" },
  { color: "#ef4444", label: "레드" },
  { color: "#f5f5f4", label: "실버 화이트" },
];


export function CharacterShaperHairInspector({
  h,
  binding,
  locked: inspectorLocked,
}: Pick<CharacterShaperInspectorProps, "h" | "binding"> & { readonly locked: boolean }) {
  const bt = useBilingual("CharacterShaperHairInspector");
  const locked = inspectorLocked || Boolean(h.vrmCreativeReadOnly || binding.busyReason)
    || binding.compareActive || binding.previewEntryId != null;
  const forgeState = (h.avatarForgeState ?? null) as AvatarForgeState | null;
  const hair = forgeState?.hair ?? DEFAULT_AVATAR_FORGE_STATE.hair;
  const baseColor = binding.snapshot.hairBaseColor ?? hair.baseColor;
  const tipColor = binding.snapshot.hairTipColor ?? hair.tipColor;
  const activePalette = CHARACTER_HAIR_PALETTES.find(
    (palette) =>
      palette.baseColor.toLowerCase() === String(baseColor).toLowerCase() &&
      palette.tipColor.toLowerCase() === String(tipColor).toLowerCase(),
  );
  const replaceOriginal = binding.snapshot.hairReplaceOriginal ?? hair.replaceOriginal;
  const originalHairCount = binding.profile.originalHairMeshCount ?? 0;
  const hasCut = hair.style !== "none" && !characterSlotSelection(binding.recipe, "hair").includes(ORIGINAL_HAIR_ENTRY_ID);
  // 같은 모델이어도 원고를 다시 열거나 배역을 바꾸면 비교 기준과 다듬던 부위를 모두 버린다.
  const owner = useMemo(() => ({
    document: binding.precisionEditor?.owner, cast: h.castSetup?.owner, model: binding.profile.modelId, vrm: h.vrm,
  }), [binding.precisionEditor?.owner, h.castSetup?.owner, binding.profile.modelId, h.vrm]);
  const initial = hasCut && !locked ? hair : null;
  const [comparison, setComparison] = useState({ owner, key: 0, before: initial });
  if (comparison.owner !== owner) {
    setComparison({ owner, key: comparison.key + 1, before: initial });
  } else if (!locked && Boolean(comparison.before) !== hasCut) {
    setComparison({ ...comparison, before: initial });
  }
  const before = hasCut && comparison.owner === owner ? comparison.before : null;
  const accentMode: AvatarForgeHairAccentMode = hair.accentMode ?? "none";
  const accentColor = hair.accentColor ?? AVATAR_FORGE_DEFAULT_HAIR_ACCENT_COLOR;
  const tied = hair.backPart
    ? ["back-high-ponytail", "back-twintail", "back-low-bun"].includes(hair.backPart)
    : AVATAR_FORGE_TIED_HAIR_STYLES.has(hair.style);
  const commitNumber = (key: HairSliderKey, value: number, label: string) =>
    binding.commitHairParams({ [key]: value }, `헤어: ${label}`);

  return (
    <div key={comparison.key} className="[word-break:keep-all] [&>details]:py-1 [&>details>div]:pb-2">
      <CharacterShaperHairAdvancedControls
        binding={binding} locked={locked} hair={hair}
        baseColor={baseColor} tipColor={tipColor}
        hasCut={hasCut} replaceOriginal={Boolean(replaceOriginal)} before={before}
      />
      {hasCut && <FringeClearance binding={binding} locked={locked} hair={hair} before={before} />}
      {!hasCut && (
        <div className="px-3 pb-2" data-character-hair-original-note={replaceOriginal ? undefined : "true"}>
          <InspectorNote>
            {replaceOriginal || !originalHairCount
              ? bt("부위별 커트나 추천 조합을 고르면 길이와 컬을 조절할 수 있어요.",
                "Choose a section or a combination to adjust length and curl.")
              : bt("원본 헤어는 바로 염색할 수 있어요. 길이와 컬을 조절하려면 부위별 커트나 추천 조합을 고르세요.",
                "You can dye the original hair. Choose a section or a combination to adjust length and curl.")}
          </InspectorNote>
        </div>
      )}
      <CharacterHairCombinations hair={hair} binding={binding} locked={locked} hasCut={hasCut}
        before={before} onRemember={() => setComparison({ ...comparison, before: hair })} />
      <CharacterAccessoryEditor h={h} binding={binding} locked={locked} hairOnly />
      {hasCut && <InspectorSection title={bt("앞머리 모양과 길이", "Bangs and fringe length")} collapsible defaultOpen={false}>
        <CharacterChipGroup
          label="앞머리 형태"
          value={hair.frontPart ? null : binding.snapshot.hairBangStyle ?? hair.bangStyle}
          disabled={locked}
          options={avatarForgeBangStyleOptions(hair.style).map((option) => ({
            id: option.id,
            label: option.label,
            hint: option.hint,
          }))}
          onSelect={(id) => binding.commitHairParams({
            bangStyle: id, ...(hair.frontStrandWidth !== undefined ? { frontStrandWidth: hair.frontStrandWidth } : {}),
          }, `헤어: 앞머리 ${id}`)}
        />
        {hairSectionAdjustments(hair, "front").width && (
          <HairRange binding={binding} hair={hair} limitKey="fringe" locked={locked} onCommit={commitNumber} />
        )}
      </InspectorSection>}
      <InspectorSection title={bt("헤어 팔레트", "Hair palette")} collapsible defaultOpen={false}>
        <CharacterChipGroup
          label="헤어 팔레트"
          appearance="swatches"
          value={activePalette?.id ?? null}
          disabled={locked}
          options={CHARACTER_HAIR_PALETTES.map((palette) => ({
            id: palette.id,
            label: palette.label,
            swatch: palette.baseColor,
            swatchTip: palette.tipColor,
          }))}
          onSelect={(id) => {
            const palette = CHARACTER_HAIR_PALETTES.find((item) => item.id === id);
            if (!palette) return;
            binding.commitHairParams(
              { baseColor: palette.baseColor, tipColor: palette.tipColor },
              `헤어: ${palette.label}`,
            );
          }}
        />
        <CharacterColorControl
          label="헤어 기본색"
          value={baseColor}
          disabled={locked}
          onCommit={(color) => {
            if (color === null) return;
            binding.commitHairParams({ baseColor: color }, "헤어: 기본색");
          }}
        />
        <CharacterColorControl
          label="모발 끝 색"
          value={tipColor}
          disabled={locked}
          onCommit={(color) => {
            if (color === null) return;
            binding.commitHairParams({ tipColor: color }, "헤어: 끝 색");
          }}
        />
        {hasCut && <HairRange binding={binding} hair={hair} limitKey="gradientPosition" locked={locked} onCommit={commitNumber} />}
        {hasCut && <HairRange binding={binding} hair={hair} limitKey="gradientSoftness" locked={locked} onCommit={commitNumber} />}
      </InspectorSection>
      {hasCut && <InspectorSection
        title={bt("하이라이트·브릿지", "Highlights and streaks")}
        collapsible defaultOpen={false}
        hint="브릿지는 앞머리·옆머리 한 갈래와 가르마 쪽 줄무늬를, 이너 컬러는 겉머리 안쪽과 늘어진 머리 아래쪽을 물들여요."
      >
        <CharacterChipGroup
          label="하이라이트 방식"
          value={accentMode}
          disabled={locked}
          options={AVATAR_FORGE_HAIR_ACCENT_MODE_OPTIONS.map((option) => ({
            id: option.id,
            label: option.label,
            hint: option.hint,
          }))}
          onSelect={(id) => {
            const mode = id as AvatarForgeHairAccentMode;
            binding.commitHairParams(
              mode === "none"
                ? { accentMode: undefined }
                : { accentMode: mode, accentColor },
              `헤어: 하이라이트 ${AVATAR_FORGE_HAIR_ACCENT_MODE_OPTIONS.find((option) => option.id === mode)?.label ?? mode}`,
            );
          }}
        />
        <CharacterColorControl
          label="하이라이트 색"
          value={accentColor}
          swatches={HAIR_ACCENT_SWATCHES}
          disabled={locked || accentMode === "none"}
          hint={accentMode === "none" ? "방식을 고르면 이 색이 적용돼요." : undefined}
          onCommit={(color) => {
            if (color === null) return;
            binding.commitHairParams({ accentColor: color }, "헤어: 하이라이트 색");
          }}
        />
      </InspectorSection>}
      {hasCut && <InspectorSection title={bt("길이·볼륨·컬", "Length, volume and curl")} collapsible defaultOpen={false}>
        <div
          data-testid="shaper-hair-inspector-shortcuts"
          className="grid grid-cols-3 gap-1.5"
        >
          {([
            ["length", 0.1, bt("길이", "Length")],
            ["curl", 0.05, bt("컬", "Curl")],
            ["strandWidth", 0.01, bt("모발 굵기", "Thickness")],
          ] as const).map(([key, step, label]) => {
            const limit = AVATAR_FORGE_HAIR_LIMITS[key];
            const next = Math.min(limit.max, Number((hair[key] + step).toFixed(2)));
            return (
              <button key={key} type="button" disabled={locked || next === hair[key]}
                onClick={() => commitNumber(key, next, label)}
                className={cn("min-h-11 min-w-11 rounded-lg border border-line bg-card px-1 py-1 text-xs font-medium",
                  "text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]", STUDIO_FOCUS_RING)}>
                {label} <span className="block font-semibold tabular-nums text-accent">
                  {next === hair[key] ? bt("최대", "Max") : `+${Number((next - hair[key]).toFixed(2))}`}
                </span>
              </button>
            );
          })}
        </div>
        {HAIR_SHAPE_KEYS.map((key) => (
          <HairRange binding={binding} key={key} hair={hair} limitKey={key} locked={locked} onCommit={commitNumber} />
        ))}
        {tied ? (
          <HairRange binding={binding} hair={hair} limitKey="tailHeight" locked={locked} onCommit={commitNumber} />
        ) : (
          <InspectorNote>묶음 높이는 포니테일, 트윈테일, 번, 땋은 머리·반묶음에서 조절할 수 있어요.</InspectorNote>
        )}
      </InspectorSection>}
      <div className="px-3 py-2">
        <InspectorToggleRow
          label={bt("원본 헤어 감추기", "Hide original hair")}
          hint={
            originalHairCount > 0
              ? bt("원본 머리카락만 숨겨요. 직접 만든 커트와 머리 장식은 그대로 남아요.",
                "Only the original hair is hidden. Your custom cut and hair accessories stay visible.")
              : frozenStatus3Text("studio.frozenStatus3.shaper.noOriginalHairMesh", "이 모델에는 감출 원본 헤어 메시가 없어요.")
          }
          checked={Boolean(replaceOriginal)}
          disabled={locked || originalHairCount === 0}
          onToggle={() =>
            binding.commitHairParams(
              { replaceOriginal: !replaceOriginal },
              replaceOriginal ? "헤어: 원본 헤어 표시" : "헤어: 원본 헤어 감추기",
            )}
        />
      </div>
      <CharacterHairMotionControls h={h} binding={binding} hair={hair} locked={locked} />
    </div>
  );
}
