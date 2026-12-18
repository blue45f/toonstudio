interface HistoryElement {
  readonly id: string;
}

interface HistoryPage {
  readonly id: string;
  readonly elements: readonly HistoryElement[];
}

/** Plan the prefix once per batch. The common append-only case copies contiguous ranges
 * instead of running an ID lookup for every historic element, for each new undo step. */
export function planStudioDeferredStrokeHistoryPrefixes<Page extends HistoryPage>(
  pages: Page[],
  pageId: string,
  strokes: readonly HistoryElement[],
): (kept: number) => Page[] {
  const ranks = new Map(strokes.map(({ id }, index) => [id, index + 1] as const));
  const plans = pages.map((page) => {
    if (page.id !== pageId) return () => page;
    const first = page.elements.length - strokes.length;
    const inOrder = first >= 0 && ranks.size === strokes.length && page.elements.every(
      ({ id }, index) => index < first ? !ranks.has(id) : ranks.get(id) === index - first + 1,
    );
    if (inOrder) return (kept: number) => ({ ...page, elements: page.elements.slice(0, first + kept) });

    // A remote echo or reordering can interleave IDs. Use the last batch occurrence,
    // just as removing every ID in the dropped suffix would; preserve actual page order.
    const elementRanks = page.elements.map(({ id }) => ranks.get(id) ?? 0);
    return (kept: number) => ({
      ...page,
      elements: page.elements.filter((_element, index) => elementRanks[index]! <= kept),
    });
  });
  return (kept) => kept >= strokes.length ? pages : plans.map((snapshot) => snapshot(kept));
}
