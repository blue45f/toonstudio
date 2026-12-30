import { useRef, type KeyboardEvent } from "react";

import { vrmGenerateStatusText } from "../status-i18n/studio-vrm-generate-status-i18n";
import { readAvatarForgeVrmAuthoring, withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { useAvatarGenerateText } from "./studio-vrm-avatar-generate-i18n";
import { useAvatarGenerateNames } from "./studio-vrm-avatar-generate-names-i18n";
import {
  resolveStudioVrmSkirtParam,
  setStudioVrmSkirtParam,
  STUDIO_VRM_SKIRT_LIMITS,
  type StudioVrmOutfitAuthoring,
  type StudioVrmSkirtParamKey,
} from "./studio-vrm-generate-outfit";
import { StudioVrmForgeRangeControl } from "./StudioVrmForgeRangeControl";

import type { AvatarForgeState } from "./studio-vrm-avatar-forge";

type BottomsChoice = "fitted" | "skirt";

const BOTTOMS_CHOICES: readonly { readonly id: BottomsChoice; readonly label: "fittedBottom" | "skirt"; readonly hint: "fittedBottomHint" | "skirtHint" }[] = [
  { id: "fitted", label: "fittedBottom", hint: "fittedBottomHint" },
  { id: "skirt", label: "skirt", hint: "skirtHint" },
];

const SKIRT_PARAM_KEYS: readonly StudioVrmSkirtParamKey[] = ["length", "flare"];

function chipClass(selected: boolean): string {
  return `min-h-11 rounded-lg border px-2.5 py-1.5 text-left text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 ${
    selected ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"
  }`;
}

export interface StudioVrmGenerateOutfitControlsProps {
  readonly state: AvatarForgeState;
  /**
   * 생성될 체형에서 치마 길이를 바꿀 수 있는지(`resolveStudioVrmGenerateSkirtPlan(...).adjustable`). 다리가 짧은
   * 체형은 길이 0 과 1 의 밑단이 같아 길이 슬라이더를 잠근다.
   */
  readonly lengthAdjustable: boolean;
  readonly trousers?: boolean;
  readonly disabled?: boolean;
  readonly onChange: (state: AvatarForgeState) => void;
}

/**
 * 생성 VRM 의 의상(하의). VRoid Studio 의 의상 템플릿처럼 몸에 붙는 기본 하의와 흔들리는 치마 중에서 고르고,
 * 치마는 길이·퍼짐을 정한다. 치마는 허리 둘레 10갈래 스프링본으로 흔들리고 허벅지 콜라이더에 밀린다.
 */
export function StudioVrmGenerateOutfitControls({
  state,
  lengthAdjustable,
  trousers = false,
  disabled = false,
  onChange,
}: StudioVrmGenerateOutfitControlsProps) {
  "use no memo"; // 상태 문구가 언어를 스스로 읽어, 기억해 두면 언어를 바꿔도 예전 글이 남는다.
  const text = useAvatarGenerateText();
  const names = useAvatarGenerateNames();
  const outfit = readAvatarForgeVrmAuthoring(state)?.outfit;
  const skirt = outfit?.bottoms;
  const choice: BottomsChoice = skirt ? "skirt" : "fitted";
  const radios = useRef<(HTMLButtonElement | null)[]>([]);

  const emit = (next: StudioVrmOutfitAuthoring | undefined) => {
    onChange(withAvatarForgeVrmAuthoring(state, { outfit: next }));
  };
  const choose = (id: BottomsChoice) => {
    if (id === choice) return;
    // 기본 하의로 돌아가면 키를 지운다 — 치마 이전 조형과 바이트가 같다.
    emit(id === "skirt" ? { bottoms: { style: "skirt" } } : undefined);
  };
  // 라디오 그룹 키보드: 화살표로 옮기며 고르고, 선택된 항목만 탭 순서에 둔다.
  const moveWithKeys = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = BOTTOMS_CHOICES.length;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown"
      ? (index + 1) % count
      : event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? (index - 1 + count) % count
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? count - 1
            : null;
    if (next === null) return;
    event.preventDefault();
    radios.current[next]?.focus();
    choose(BOTTOMS_CHOICES[next]!.id);
  };

  return (
    <div className="space-y-3" data-studio-vrm-outfit="">
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={text("bottomTypes")}>
        {BOTTOMS_CHOICES.map((option, index) => {
          const selected = option.id === choice;
          const pants = trousers && option.id === "fitted";
          return (
            <button
              key={option.id}
              ref={(element) => {
                radios.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              data-studio-vrm-outfit-bottoms={option.id}
              className={chipClass(selected)}
              onClick={() => choose(option.id)}
              onKeyDown={(event) => moveWithKeys(event, index)}
            >
              <span className="block">{text(pants ? "trousers" : option.label)}</span>
              <span className="block text-xs font-semibold text-fg-3">{text(pants ? "trousersHint" : option.hint)}</span>
            </button>
          );
        })}
      </div>

      {skirt ? (
        <>
          <div className="grid gap-1.5 sm:grid-cols-2" data-studio-vrm-outfit-skirt="">
            {SKIRT_PARAM_KEYS.map((key) => {
              const limit = STUDIO_VRM_SKIRT_LIMITS[key];
              return (
                <StudioVrmForgeRangeControl
                  key={key}
                  label={names(`skirt.${key}`)}
                  hint={names(`skirt.${key}.hint`)}
                  value={resolveStudioVrmSkirtParam(skirt, key)}
                  minimum={limit.min}
                  maximum={limit.max}
                  step={limit.step}
                  defaultValue={limit.fallback}
                  unit="%"
                  disabled={disabled || (key === "length" && !lengthAdjustable)}
                  onChange={(value) => emit(setStudioVrmSkirtParam(outfit, key, value))}
                />
              );
            })}
          </div>
          {lengthAdjustable ? null : (
            <p
              role="note"
              data-studio-vrm-outfit-length-fixed=""
              className="rounded-xl border border-dashed border-line bg-card/55 p-2.5 text-xs text-fg-3"
            >
              {vrmGenerateStatusText(
                "studio.vrmGenerateStatus.skirtLengthFixed",
                "이 체형은 다리가 짧아 치마 길이를 바꿀 수 없어요. 밑단은 기본 하의 높이에 맞춰져요.",
              )}
            </p>
          )}
          <p className="text-xs leading-relaxed text-fg-3">
            {text("skirtNote")}
          </p>
        </>
      ) : (
        <p className="text-xs leading-relaxed text-fg-3">
          {text("fittedNote")}
        </p>
      )}
    </div>
  );
}
