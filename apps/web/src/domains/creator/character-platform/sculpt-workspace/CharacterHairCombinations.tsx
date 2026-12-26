import { Check } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { useStudioVrmHairPreviewSource } from "../../vrm/studio-vrm-hair-preview-source";
import { buildStudioVrmHairGeometryIdentity } from "../../vrm/studio-vrm-hair-transition";
import { useCharacterHairChoices } from "./character-sculpt-session-settings";
import { CharacterChipGroup } from "./CharacterSculptControls";
import { InspectorNote, InspectorSection, InspectorToggleRow } from "./CharacterSculptInspectorParts";
import { HAIR_COMBINATIONS, currentHairPalette, hairCombinationPlan } from "./character-hair-combinations";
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
  return (
    <svg ref={ref} aria-hidden focusable="false" viewBox="0 0 80 100"
      className="mx-auto block h-auto w-full max-w-24 select-none">
      {url ? (
        <image href={url} width="80" height="100" preserveAspectRatio="xMidYMid slice" data-character-hair-render={view} />
      ) : (
        <HairArt {...hair} selected={selected} idBase={`hair-look-${id}`} />
      )}
    </svg>
  );
}

type Props = {
  readonly hair: AvatarForgeHairParams;
  readonly binding: Pick<CharacterShaperInspectorProps["binding"], "commitHairParams" | "profile" | "snapshot" | "recipe">;
  readonly locked: boolean;
};

export function CharacterHairCombinations({ hair, binding, locked }: Props) {
  const bt = useBilingual("CharacterHairCombinations");
  const { view, setView, keep, toggleKeep } = useCharacterHairChoices(binding.profile.modelId);
  const { head } = useStudioVrmHairPreviewSource();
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
  const current = useMemo(() => hair.replaceOriginal && buildStudioVrmHairGeometryIdentity(hair), [hair]);
  const plans = useMemo(() => HAIR_COMBINATIONS.map(combination => {
    const { preview, patch } = hairCombinationPlan(combination, colors ?? undefined);
    return { combination, preview, patch, identity: buildStudioVrmHairGeometryIdentity(preview) };
  }), [colors]);

  return (
    <InspectorSection title={bt("추천 헤어 조합", "Hair combinations")} collapsible>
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
      <InspectorToggleRow label={bt("내 색 유지", "Keep my colors")}
        checked={keepColors} disabled={locked || !palette} onToggle={toggleKeep}
      />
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
          const selected = current === identity;
          const label = bt(combination.ko, combination.en);
          return (
            <button key={combination.id} type="button" disabled={locked} aria-pressed={selected}
              className={cn("relative grid min-h-11 min-w-0 content-start rounded-xl border px-1 pb-1.5 text-xs font-semibold",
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
