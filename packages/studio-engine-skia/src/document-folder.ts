import type { SkiaDocumentFolder, SkiaDocumentItem } from "./document-contract";

/** 폴더와 그 안의 항목을 그리는 차례대로 모두 늘어놓는다. */
export function everySkiaDocumentItem(items: readonly SkiaDocumentItem[]): readonly SkiaDocumentItem[] {
  if (!items.some(({ folder }) => folder)) return items;
  return items.flatMap((item) => (item.folder ? [item, ...everySkiaDocumentItem(item.folder.items)] : [item]));
}

const isPlainFolder = ({ blendMode, opacity }: SkiaDocumentFolder): boolean => blendMode === "source-over" && opacity === 1;

/** 바탕 위에 그대로 얹히는 항목인지. 지우거나 섞이는 것은 아니다. */
const paintsOver = ({ ink, text, panel, image }: SkiaDocumentItem): boolean =>
  Boolean((ink && !ink.erase) || text || panel || image?.blendMode === "source-over");

const startsWith = (items: readonly SkiaDocumentItem[], prefix: readonly SkiaDocumentItem[]): boolean =>
  prefix.every(({ id, revision }, index) => id === items[index]?.id && revision === items[index]?.revision);

/**
 * 이미 그린 화면 위에 덧그리기만 하면 되는 항목. 처음부터 다시 그려야 하면 null이다.
 *
 * 맨 위에 놓인 평범한 폴더에 덧칠한 것은 페이지에 바로 얹어도 같은 그림이다. 지우거나 섞이는 것은 폴더 안의 그림에만 걸려야 하므로 다시 그린다.
 */
export function addedSkiaDocumentItems(
  items: readonly SkiaDocumentItem[], painted: readonly SkiaDocumentItem[],
): readonly SkiaDocumentItem[] | null {
  if (items.length > painted.length) return startsWith(items, painted) ? items.slice(painted.length) : null;
  const top = items.at(-1);
  const before = painted.at(-1);
  if (items.length !== painted.length || !top?.folder || !before?.folder || top.id !== before.id
    || !isPlainFolder(top.folder) || !isPlainFolder(before.folder) || !startsWith(items, painted.slice(0, -1))) return null;
  const added = addedSkiaDocumentItems(top.folder.items, before.folder.items);
  return added?.every(paintsOver) ? added : null;
}
