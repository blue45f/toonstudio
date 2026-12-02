/**
 * 제작·IP·안전·세계관 작업대 탭 식별자와 URL ?tab= 화이트리스트 해석 유틸.
 */

export type StudioEcosystemWorkbenchTabId =
  | "cut-timeline-patch"
  | "ip-dealroom-worldview"
  | "production-safety-merch"
  | "org-worldview-3d"
  | "serialization-ops-delivery"
  | "field-compatibility-script"
  | "visual-qa-lighting-rhythm";

const WORKBENCH_TAB_ID_WHITELIST: ReadonlySet<string> = new Set<StudioEcosystemWorkbenchTabId>([
  "cut-timeline-patch",
  "ip-dealroom-worldview",
  "production-safety-merch",
  "org-worldview-3d",
  "serialization-ops-delivery",
  "field-compatibility-script",
  "visual-qa-lighting-rhythm",
]);

export function resolveStudioEcosystemWorkbenchTabId(
  candidate: string | null | undefined,
): StudioEcosystemWorkbenchTabId | undefined {
  if (!candidate) return undefined;
  const trimmed = candidate.trim();
  return WORKBENCH_TAB_ID_WHITELIST.has(trimmed)
    ? (trimmed as StudioEcosystemWorkbenchTabId)
    : undefined;
}
