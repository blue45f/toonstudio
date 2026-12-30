import { Check } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { useStudioVrmHairPreviewSource } from "../../vrm/studio-vrm-hair-preview-source";
import { buildStudioVrmHairGeometryIdentity } from "../../vrm/studio-vrm-hair-transition";
import { useCharacterHairChoices } from "./character-sculpt-session-settings";
import { CharacterChipGroup } from "./CharacterSculptControls";
import { InspectorNote, InspectorSection, InspectorToggleRow } from "./CharacterSculptInspectorParts";
import { HAIR_COMBINATIONS, currentHairPalette, fringeCombinationPlan, hairCombinationPlan, rememberedHairPlan } from "./character-hair-combinations";
import { supportsCharacterHairPreview, useHairRenderPreview, type RegisterHairRetry } from "./character-hair-thumbnail-source";
import { HairArt } from "./character-portrait-art";

import type { AvatarForgeHairParams } from "../../vrm/studio-vrm-avatar-forge";
import type { StudioVrmHeadFit } from "../../vrm/studio-vrm-head-fit";
import type { CharacterHairView } from "./character-hair-sheets";
import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

function HairPortrait({ hair, head, view, selected, registerRetry }: {
  readonly hair: AvatarForgeHairParams;
  readonly head: StudioVrmHeadFit | null;
  readonly view: CharacterHairView;
  readonly selected: boolean;
  readonly registerRetry: RegisterHairRetry;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const url = useHairRenderPreview(hair, head, view, ref, registerRetry);
  const sketch = hair.frontPart === "front-slick-back" ? "none" : hair.frontPart === "front-full-bang" ? "blunt"
    : HAIR_COMBINATIONS.find(({ cut }) => cut.frontPart === hair.frontPart)?.cut.bangStyle ?? hair.bangStyle;
  return (
    <svg ref={ref} aria-hidden focusable="false" viewBox="0 0 80 100"
      className="mx-auto block h-auto w-full max-w-24 select-none">
      {url ? (
        <image href={url} width="80" height="100" preserveAspectRatio="xMidYMid slice" data-character-hair-render={view} />
      ) : (
        <HairArt {...hair} bangStyle={sketch} selected={selected} idBase={`hair-look-${id}`} />
      )}
    </svg>
  );
}

type Props = {
  readonly hair: AvatarForgeHairParams;
  readonly binding: Pick<CharacterShaperInspectorProps["binding"], "commitHairParams" | "profile" | "snapshot" | "recipe">;
  readonly locked: boolean;
  readonly hasCut?: boolean;
  readonly before?: AvatarForgeHairParams | null;
  readonly onRemember?: () => void;
};

const compareButton = cn("min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2",
  "hover:bg-raised disabled:opacity-45 [word-break:keep-all]", STUDIO_FOCUS_RING);

export function CharacterHairCombinations({ hair, binding, locked, hasCut = false, before, onRemember }: Props) {
  const bt = useBilingual("CharacterHairCombinations");
  const { view, setView, keep, toggleKeep } = useCharacterHairChoices(binding.profile.modelId);
  const { head } = useStudioVrmHairPreviewSource();
  const [fringe, setFringe] = useState(false);
  const fringeOnly = hasCut && fringe;
  const fringeNames = {
    "front-see-through": bt("시스루 뱅", "Airy bangs"),
    "front-m-bang": bt("M자 뱅", "M bangs"),
    "front-curtain": bt("커튼 뱅", "Curtain bangs"),
    "front-side-swept": bt("옆으로 넘김", "Side sweep"),
    "front-asym-bang": bt("비대칭 뱅", "Asymmetric bangs"),
    "front-center-part": bt("가운데 가르마", "Center part"),
    "front-full-bang": bt("풀뱅", "Full bangs"),
    "front-slick-back": bt("올백", "Slicked back"),
  };
  const [retries, setRetries] = useState<readonly (() => void)[]>([]);
  const registerRetry = useCallback<RegisterHairRetry>((retry) => {
    setRetries((current) => [...current, retry]);
    return () => setRetries((current) => current.filter((item) => item !== retry));
  }, []);
  const original = binding.profile.originalHairColors;
  const custom = binding.snapshot.customColors.hair;
  const selectedTip = binding.recipe.colors.hairTip;
  const palette = useMemo(() => currentHairPalette(hair, original, custom, selectedTip), [hair, original, custom, selectedTip]);
  const keepColors = keep && !!palette;
  const colors = keepColors ? palette : undefined;
  const current = useMemo(() => buildStudioVrmHairGeometryIdentity(hair), [hair]);
  const remembered = before && rememberedHairPlan(before, hair, fringeOnly);
  const changed = remembered && buildStudioVrmHairGeometryIdentity(remembered.preview) !== current;
  const restore = remembered?.fitOnly ? bt("기준 앞머리 치수 적용", "Use reference measurements")
    : fringeOnly ? bt("기준 앞머리 적용", "Use reference bangs") : bt("기준 커트 적용", "Use reference cut");
  const target = fringeOnly ? hair : null;
  const plans = useMemo(() => HAIR_COMBINATIONS.map(combination => {
    const { preview, patch } = target ? fringeCombinationPlan(combination, target)
      : hairCombinationPlan(combination, colors ?? undefined);
    return { combination, preview, patch, identity: buildStudioVrmHairGeometryIdentity(preview) };
  }), [colors, target]);

  return (
    <InspectorSection title={bt("추천 헤어 조합", "Hair combinations")} collapsible>
      {hasCut && (
        <CharacterChipGroup label={bt("추천 조합 적용 범위", "Apply recommendation to")}
          value={fringeOnly ? "front" : "all"} columns={2} disabled={locked}
          options={[{ id: "all", label: bt("전체 커트", "Full cut") }, { id: "front", label: bt("앞머리만", "Bangs only") }]}
          onSelect={id => {
            setFringe(id === "front");
            if (id === "front" && view === "hair-back") setView("hair-front");
          }} />
      )}
      {supportsCharacterHairPreview() ? (
        <div className="[&_button]:gap-1 [&_button]:px-1">
          <CharacterChipGroup label={bt("헤어 카드 시점", "Hair preview angle")} value={view} columns={3}
            options={[
              { id: "hair-front", label: bt("정면", "Front") },
              { id: "hair-profile", label: bt("옆면", "Side") },
              { id: "hair-back", label: bt("뒷면", "Back") },
            ]}
            onSelect={angle => {
              if (angle === "hair-front" || angle === "hair-profile" || angle === "hair-back") setView(angle);
            }}
          />
        </div>
      ) : (
        <InspectorNote>{bt("3D 미리보기를 사용할 수 없어 정면 그림으로 표시해요.",
          "3D preview is unavailable. Showing front sketches.")}</InspectorNote>
      )}
      {fringeOnly ? (
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("앞머리 모양과 길이만 바꿔요. 가닥 폭과 색, 머리핀, 옆머리와 뒷머리는 그대로예요.",
            "Only the bangs and their length change. Keep strand width, colors, clips, sides and back.")}
        </p>
      ) : (
        <InspectorToggleRow label={bt("내 색 유지", "Keep my colors")}
          checked={keepColors} disabled={locked || !palette} onToggle={toggleKeep} />
      )}
      {!palette ? (
        <InspectorNote>{bt("원본에서 색을 읽지 못했어요. 먼저 머리색을 골라 주세요.",
          "Choose a color first. No color was found on the original hair.")}</InspectorNote>
      ) : hair.style === "none" && !hair.replaceOriginal && selectedTip ? (
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("원본에는 기본색을 입혀요. 색을 유지하면 모발 끝 색도 조합에 이어져요.",
            "Base color tints the original hair. Keep my colors also carries the tip color into combinations.")}
        </p>
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,4.75rem),1fr))] gap-1.5"
        role="group" aria-label={bt("헤어 조합 적용", "Apply a hair combination")}>
        {plans.map(({ combination, preview, patch, identity }) => {
          const selected = (fringeOnly || hair.replaceOriginal) && current === identity;
          const label = fringeOnly ? fringeNames[combination.cut.frontPart] : bt(combination.ko, combination.en);
          return (
            <button key={combination.id} type="button" disabled={locked} aria-pressed={selected}
              className={cn("relative grid min-h-11 min-w-11 content-start rounded-xl border px-1 pb-1.5 text-xs font-semibold",
                "text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45 [word-break:keep-all]",
                selected ? "border-accent bg-accent-soft" : "border-line bg-card", STUDIO_FOCUS_RING)}
              onClick={() => {
                if (!selected) binding.commitHairParams(patch, bt("헤어 · {name}", "Hair · {name}").replace("{name}", label));
              }}>
              <HairPortrait hair={preview} head={head} view={view} selected={selected} registerRetry={registerRetry} />
              <span aria-hidden className="mx-auto mb-1 flex h-1.5 w-full max-w-20 overflow-hidden rounded-full ring-1 ring-inset ring-line">
                {[preview.frontTint, preview.sideTint, preview.backTint].map((tint, index) => (
                  <span key={index} className="flex-1" style={{ backgroundColor: tint ?? preview.baseColor }} />
                ))}
                <span className="flex-1" style={{ backgroundColor: preview.tipColor }} />
              </span>
              <span>{label}</span>
              {selected && <span aria-hidden className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent">
                <Check size={14} />
              </span>}
            </button>
          );
        })}
      </div>
      {remembered && onRemember && (
        <details className="rounded-lg border border-line px-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          <summary className={cn("min-h-11 cursor-pointer content-center py-2 font-semibold text-fg", STUDIO_FOCUS_RING)}>
            {bt("조절 전과 비교", "Compare with reference")}
          </summary>
          <div className="grid gap-2 pb-2">
            <div className="grid grid-cols-2 gap-1 text-center">
              {[remembered.preview, hair].map((cut, index) => (
                <figure key={index} className="rounded-lg bg-panel p-1">
                  <HairPortrait hair={cut} head={head} view={view} selected={false} registerRetry={registerRetry} />
                  <figcaption className="tabular-nums">
                    {index === 0 ? bt("기준", "Reference") : bt("현재", "Current")}
                    <span className="block">{bt("앞머리", "Bangs")} {cut.fringe.toFixed(2)}×</span>
                  </figcaption>
                </figure>
              ))}
            </div>
            <p>{bt("현재 색으로 비교해요. 이 탭을 나가면 기준이 사라져요. 다음에 쓰려면 변형을 저장하고 ‘헤어만’으로 불러오세요.",
              "Both use your current colors. The reference clears when you leave this tab. To reuse a cut later, save a look and load Hair only.")}</p>
            <button type="button" className={compareButton} disabled={locked || !changed}
              onClick={() => binding.commitHairParams(remembered.patch, restore)}>{restore}</button>
            <button type="button" className={compareButton} disabled={locked || !changed} onClick={onRemember}>
              {bt("현재 커트를 기준으로", "Set current cut as reference")}
            </button>
          </div>
        </details>
      )}
      {retries.length > 0 && (
        <div className="grid gap-1">
          <p role="status" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt("미리보기를 불러오지 못한 카드는 정면 그림으로 표시해요.",
              "Cards without a 3D preview show a front sketch.")}
          </p>
          <button type="button" onClick={() => retries.forEach((retry) => retry())}
            className={cn("min-h-11 px-1 rounded-xl border border-line bg-card text-xs font-semibold text-fg hover:bg-raised",
              "[word-break:keep-all]", STUDIO_FOCUS_RING)}>
            {bt("3D 미리보기 다시 시도", "Retry 3D previews")}
          </button>
        </div>
      )}
    </InspectorSection>
  );
}
