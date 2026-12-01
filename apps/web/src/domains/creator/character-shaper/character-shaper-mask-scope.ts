import { holdOutCharacterDrawsExcept } from "./character-shaper-holdout";

import type { Mesh } from "three";

export interface CharacterMaskTarget {
  readonly mesh: Mesh;
  readonly slots: ReadonlySet<number> | null;
}

/**
 * Render one semantic part as the viewport shows it. The kept draws draw as they are; every other
 * draw of the character becomes a holdout, so whatever is in front of the part — the fringe over the
 * forehead, an arm over the shirt — still covers it, translucent parts by their alpha. The mask is
 * then the part's own share of the frame, not its silhouette behind everything else.
 * No material is copied or swapped, so the draws keep the viewport's order; a material a kept draw
 * shares with other draws is switched back around the kept draw alone (`holdOutCharacterDrawsExcept`).
 * Line draws are not this scope's business: hide them separately.
 * This is a synchronous scope; restore it before every event-loop yield.
 */
export function isolateCharacterMask(
  meshes: readonly Mesh[],
  targets: readonly CharacterMaskTarget[],
): () => void {
  const kept = new Map<Mesh, ReadonlySet<number> | null>();
  for (const target of targets) {
    if (kept.get(target.mesh) === null) continue;
    if (target.slots === null) kept.set(target.mesh, null);
    else kept.set(target.mesh, new Set([...(kept.get(target.mesh) ?? []), ...target.slots]));
  }
  return holdOutCharacterDrawsExcept(meshes, (mesh, slot) => {
    const slots = kept.get(mesh);
    return slots === null || (slots?.has(slot) ?? false);
  });
}
