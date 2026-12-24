import { layerNames } from "./studio-layer-notices";

import type { LayerGroup } from "./layers";

/** 패널과 퀵 다이얼이 같은 이름 규칙으로 새 그리기 대상을 만든다. */
export function resolveNextArtistLayerName(groups: readonly LayerGroup[], preferredBase?: string): string {
  const existingNames = new Set(groups.map((group) => group.name.trim()));
  if (preferredBase) {
    const trimmed = preferredBase.trim();
    if (!existingNames.has(trimmed)) return trimmed;
    let suffix = 2;
    while (existingNames.has(`${trimmed} ${suffix}`)) suffix += 1;
    return `${trimmed} ${suffix}`;
  }
  let index = groups.length + 1;
  while (existingNames.has(layerNames.layer(index))) index += 1;
  return layerNames.layer(index);
}
