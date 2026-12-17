export function nextRovingIndex(
  key: string,
  currentIndex: number,
  length: number,
): number | null {
  if (length <= 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  if (key === "ArrowRight" || key === "ArrowDown") {
    return (currentIndex + 1 + length) % length;
  }
  if (key === "ArrowLeft" || key === "ArrowUp") {
    return (currentIndex - 1 + length) % length;
  }
  return null;
}

function countQuickAccessGridTracks(template: string): number | null {
  const normalized = template.trim();
  if (!normalized || normalized === "none") return null;
  const tracks: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index <= normalized.length; index += 1) {
    const character = normalized[index];
    if (character === "(" || character === "[") depth += 1;
    if (character === ")" || character === "]") depth = Math.max(0, depth - 1);
    if (
      index === normalized.length
      || (depth === 0 && character !== undefined && /\s/u.test(character))
    ) {
      const track = normalized.slice(start, index).trim();
      if (track) tracks.push(track);
      start = index + 1;
    }
  }
  let count = 0;
  for (const track of tracks) {
    const repeat = /^repeat\(\s*(\d+)\s*,([\s\S]+)\)$/u.exec(track);
    if (!repeat) {
      count += 1;
      continue;
    }
    const repetitions = Number.parseInt(repeat[1] ?? "", 10);
    count += repetitions * (countQuickAccessGridTracks(repeat[2] ?? "") ?? 1);
  }
  return count > 0 ? count : null;
}

export function quickAccessGridColumnCount(
  grid: HTMLElement | null,
  displayAsTiles: boolean,
): number {
  if (!displayAsTiles) return 1;
  if (grid && typeof globalThis.getComputedStyle === "function") {
    try {
      const count = countQuickAccessGridTracks(
        globalThis.getComputedStyle(grid).gridTemplateColumns,
      );
      if (count) return count;
    } catch {
      // Detached test nodes and older webviews can reject computed-style reads.
    }
  }
  return 2;
}
