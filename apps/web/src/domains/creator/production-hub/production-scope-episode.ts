import type { ScopeRef } from "@toonstudio/contracts/production";

/** 범위 자체가 회차이거나 조상 중 회차가 있으면 그 회차 id를, 없으면 null을 준다. */
export function productionScopeEpisodeId(scope: ScopeRef): string | null {
  if (scope.kind === "episode") return scope.id;
  return scope.ancestors.find((entry) => entry.kind === "episode")?.id ?? null;
}
