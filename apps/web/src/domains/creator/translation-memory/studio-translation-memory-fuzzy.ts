import { normalizeCaseInsensitive } from "../studio-translation-glossary";

function normalizeForFuzzy(value: string): string {
  return normalizeCaseInsensitive(value)
    .replace(/\p{P}+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function ngramCounts(value: string): Map<string, number> {
  const normalized = normalizeForFuzzy(value);
  const width = normalized.length < 8 ? 2 : 3;
  const counts = new Map<string, number>();
  if (normalized.length < width) return counts;
  for (let index = 0; index <= normalized.length - width; index += 1) {
    const gram = normalized.slice(index, index + width);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

export function conservativeSimilarity(left: string, right: string): number {
  const normalizedLeft = normalizeForFuzzy(left);
  const normalizedRight = normalizeForFuzzy(right);
  if (
    normalizedLeft.length < 4
    || normalizedRight.length < 4
    || normalizedLeft === normalizedRight
  ) {
    return normalizedLeft === normalizedRight ? 1 : 0;
  }
  const lengthRatio =
    Math.min(normalizedLeft.length, normalizedRight.length)
    / Math.max(normalizedLeft.length, normalizedRight.length);
  if (lengthRatio < 0.75) return 0;
  const leftCounts = ngramCounts(normalizedLeft);
  const rightCounts = ngramCounts(normalizedRight);
  let intersection = 0;
  let leftTotal = 0;
  let rightTotal = 0;
  for (const count of leftCounts.values()) leftTotal += count;
  for (const count of rightCounts.values()) rightTotal += count;
  for (const [gram, count] of leftCounts) {
    intersection += Math.min(count, rightCounts.get(gram) ?? 0);
  }
  if (leftTotal + rightTotal === 0) return 0;
  const dice = (2 * intersection) / (leftTotal + rightTotal);
  return dice * 0.85 + lengthRatio * 0.15;
}
