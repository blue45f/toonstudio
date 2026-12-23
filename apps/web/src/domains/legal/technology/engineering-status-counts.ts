import type { EngineeringStatus } from "./engineering-story-content";

/** 상태별 개수. 상태 띠의 길이와 배지 옆 숫자에 쓴다. */
export function countByStatus(items: readonly { readonly status: EngineeringStatus }[]): Partial<Record<EngineeringStatus, number>> {
  const counts: Partial<Record<EngineeringStatus, number>> = {};
  for (const { status } of items) counts[status] = (counts[status] ?? 0) + 1;
  return counts;
}
