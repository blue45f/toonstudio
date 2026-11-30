import { useRef, type KeyboardEvent } from "react";

import { vrmGenerateStatusText } from "../status-i18n/studio-vrm-generate-status-i18n";
import { readAvatarForgeVrmAuthoring, withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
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

const BOTTOMS_CHOICES: readonly { readonly id: BottomsChoice; readonly label: string; readonly hint: string }[] = [
  { id: "fitted", label: "기본 하의", hint: "몸에 붙는 짧은 하의예요." },
  { id: "skirt", label: "치마", hint: "허리에서 퍼지고 걸음에 맞춰 흔들려요." },
];

const SKIRT_PARAM_KEYS: readonly StudioVrmSkirtParamKey[] = ["length", "flare"];

function chipClass(selected: boolean): string {
  return `min-h-11 rounded-lg border px-2.5 py-1.5 text-left text-[0.62rem] font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 ${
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
  disabled = false,
  onChange,
}: StudioVrmGenerateOutfitControlsProps) {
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
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="하의 종류">
        {BOTTOMS_CHOICES.map((option, index) => {
          const selected = option.id === choice;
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
              <span className="block">{option.label}</span>
              <span className="block text-[0.55rem] font-semibold text-fg-3">{option.hint}</span>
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
                  label={limit.label}
                  hint={limit.hint}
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
              className="rounded-xl border border-dashed border-line bg-card/55 p-2.5 text-[0.6rem] text-fg-3"
            >
              {vrmGenerateStatusText(
                "studio.vrmGenerateStatus.skirtLengthFixed",
                "이 체형은 다리가 짧아 치마 길이를 바꿀 수 없어요. 밑단은 기본 하의 높이에 맞춰집니다.",
              )}
            </p>
          )}
          <p className="text-[0.58rem] leading-relaxed text-fg-3">
            치마는 허리 둘레 10갈래 스프링본으로 흔들리고 허벅지에 밀려 다리를 비켜 가요. 허벅지를 45° 넘게 드는 자세(포저의 걷기·달리기
            포즈, 앉기, 발차기, 무릎 들기)에서는 다리가 치마 밖으로 비칠 수 있고, 무릎 들기는 치마가 길수록 더 비쳐요. 생성한 VRM 은 포저
            물리와 VRM 을 지원하는 다른 앱에서 그대로 흔들립니다.
          </p>
        </>
      ) : (
        <p className="text-[0.58rem] leading-relaxed text-fg-3">
          기본 하의는 몸에 붙어 따로 흔들리지 않아요. 치마를 고르면 길이와 퍼짐을 정할 수 있습니다.
        </p>
      )}
    </div>
  );
}
