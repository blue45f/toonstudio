/**
 * 브러시 편집기의 "새 획의 혼합 모드".
 *
 * 레이어 목록에 보이는 모드를 모두 쓴다. 보통 합성은 생략해 이전 획과 프리셋의 저장 형식을 그대로 유지한다.
 */
import { STUDIO_BLEND_MODE_GROUPS, STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";

import type { StudioBlendModeId } from "@toonstudio/contracts/studio-blend-mode";

import type { BilingualText } from "@/shared/lib/i18n-bilingual-copy";

export type StudioBrushBlendMode = Exclude<StudioBlendModeId, "source-over">;

interface StudioBrushBlendChoice extends BilingualText {
  readonly id: string;
}

/** 레이어 목록은 "색상 닷지 (Color Dodge)"처럼 적는다. 한국어와 영어로 나누되, 이름에 든 괄호는 남긴다. */
function namesOf(label: string): BilingualText {
  const english = label.indexOf(" (");
  return { ko: label.slice(0, english), en: label.slice(english + 2, -1) };
}

/** 선택 칸에 보이는 모드. 레이어 목록과 같은 용도로 묶는다. */
export const STUDIO_BRUSH_BLEND_GROUPS: readonly (StudioBrushBlendChoice & { readonly modes: readonly StudioBrushBlendChoice[] })[] =
  STUDIO_BLEND_MODE_GROUPS.map(({ id, label, labelEn }) => ({
    id,
    ko: label,
    en: labelEn,
    modes: STUDIO_LAYER_BLEND_MODE_OPTIONS.filter(({ group }) => group === id).map((mode) => ({ id: mode.id, ...namesOf(mode.label) })),
  }));

const MODES: ReadonlySet<unknown> = new Set(STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => id).filter((id) => id !== "source-over"));

export function isStudioBrushBlendMode(mode: unknown): mode is StudioBrushBlendMode {
  return MODES.has(mode);
}

export function studioBrushBlendFromSettings(settings: unknown): StudioBrushBlendMode | undefined {
  if (typeof settings !== "object" || settings === null || !("strokeBlendMode" in settings)) return undefined;
  return isStudioBrushBlendMode(settings.strokeBlendMode) ? settings.strokeBlendMode : undefined;
}
