import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";

export function adjustContiPageCutRect(
  page: HandDrawnContiPageDraft,
  cutId: string,
  patch: Partial<{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }>,
): HandDrawnContiPageDraft {
  return {
    ...page,
    cuts: Object.freeze(
      page.cuts.map((cut) => {
        if (cut.id !== cutId) return cut;
        const x = Math.max(0, Math.min(0.92, patch.x ?? cut.rect.x));
        const y = Math.max(0, Math.min(0.94, patch.y ?? cut.rect.y));
        const width = Math.max(0.08, Math.min(1 - x, patch.width ?? cut.rect.width));
        const height = Math.max(0.06, Math.min(1 - y, patch.height ?? cut.rect.height));
        return Object.freeze({ ...cut, source: "manual" as const, rect: Object.freeze({ x, y, width, height }) });
      }),
    ),
  };
}
