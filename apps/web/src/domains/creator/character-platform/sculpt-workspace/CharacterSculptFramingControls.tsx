import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import { CHARACTER_OUTPUT_ASPECTS } from "./character-sculpt-framing";
import { applyCharacterOutputAspect, matchCharacterOutputAspect } from "./character-output-size";

import type { CharacterCompositionGuide, CharacterOutputAspect, CharacterOutputFraming } from "./character-sculpt-framing";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly value: CharacterOutputFraming;
  readonly disabled: boolean;
  readonly onChange: (value: CharacterOutputFraming) => void;
  /** 정확한 픽셀 모드에서 「현재 화면」을 고를 때 쓸 뷰포트 가로/세로 비. 모르면 null. */
  readonly readViewportRatio?: () => number | null;
}
const SELECT = cn("min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-xs text-fg disabled:opacity-45", STUDIO_FOCUS_RING);
/** 정확한 픽셀이 어느 비율 프리셋과도 맞지 않을 때 선택 상자에 보이는 값(고를 수는 없다). */
const CUSTOM_ASPECT = "custom";

function isOutputAspect(value: string): value is CharacterOutputAspect {
  return CHARACTER_OUTPUT_ASPECTS.some((entry) => entry.id === value);
}

function isCompositionGuide(value: string): value is CharacterCompositionGuide {
  return value === "none" || value === "thirds" || value === "center";
}

export function CharacterShaperFramingControls({ value, disabled, onChange, readViewportRatio }: Props) {
  const bt = useBilingual("CharacterShaperFramingControls");
  // 정확한 픽셀이면 그 크기와 맞는 프리셋을 보여 주고, 맞는 프리셋이 없으면 「직접 지정」으로 보여 준다.
  const shownAspect = value.pixels ? matchCharacterOutputAspect(value.pixels) ?? CUSTOM_ASPECT : value.aspect;
  return <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label="원고 구도">
    <label className="flex min-w-0 items-center gap-2 text-xs text-fg-2">PNG·PSD 비율
      <select aria-label="원고 출력 비율" className={SELECT} disabled={disabled} value={shownAspect}
        onChange={(event) => {
          const aspect = event.currentTarget.value;
          if (isOutputAspect(aspect)) onChange(applyCharacterOutputAspect(value, aspect, readViewportRatio?.() ?? null));
        }}>
        {CHARACTER_OUTPUT_ASPECTS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        {shownAspect === CUSTOM_ASPECT && value.pixels
          ? <option value={CUSTOM_ASPECT} disabled>{`${bt("직접 지정", "Custom")} ${value.pixels.width}×${value.pixels.height}`}</option>
          : null}
      </select>
    </label>
    <select aria-label="구도 가이드" className={SELECT} disabled={disabled} value={value.guide}
      onChange={(event) => {
        const guide = event.currentTarget.value;
        if (isCompositionGuide(guide)) onChange({ ...value, guide });
      }}>
      <option value="none">가이드 없음</option><option value="thirds">삼분할</option><option value="center">중앙 십자</option>
    </select>
    <button type="button" aria-pressed={value.safeArea} disabled={disabled} className={SELECT}
      title="프레임 안쪽 5% 여백을 표시해요. 가이드는 출력되지 않아요."
      onClick={() => onChange({ ...value, safeArea: !value.safeArea })}>안전 여백 5%</button>
  </div>;
}
