import type { StudioAdjustmentStack } from "../filter/adjustment-stack";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** Used by every mutation, including duplicate and recipe append, not just catalog insertion. */
export function studioSmartFilterMutationError(
  next: StudioAdjustmentStack,
  maxEntries?: number,
  validateStack?: (next: StudioAdjustmentStack) => string | null,
): string | null {
  if (maxEntries !== undefined && next.entries.length > maxEntries) {
    return formatI18nTemplate(translateBilingualPair("studio.smartFilters", "이 레이어에는 필터를 최대 {count}개까지 저장할 수 있어요.", "This layer can keep up to {count} filters."), { count: maxEntries });
  }
  return validateStack?.(next) ?? null;
}
