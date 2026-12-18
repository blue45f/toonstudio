/**
 * The SQLite worker sends immutable strings. Reuse validation only when the freshly read
 * row is identical, not merely when its sequence or CRC matches. A changed, missing or
 * torn row still goes through the original recovery rules.
 */
export function createStudioSqliteValidationCache<T>(byteBudget = 8 * 1024 * 1024) {
  const entries = new Map<string, {
    readonly serialized: string;
    readonly crc32: number;
    readonly parsed: T;
    readonly bytes: number;
  }>();
  let retainedBytes = 0;
  function remove(key: string): void {
    const entry = entries.get(key);
    if (!entry) return;
    retainedBytes -= entry.bytes;
    entries.delete(key);
  }
  return {
    read(
      key: string,
      serialized: string,
      crc32: number,
      parse: () => T | null,
      decodedByteLength: (parsed: T) => number,
    ): T | null {
      const previous = entries.get(key);
      if (previous?.crc32 === crc32 && previous.serialized === serialized) {
        entries.delete(key);
        entries.set(key, previous);
        return previous.parsed;
      }
      remove(key);
      const parsed = parse();
      if (parsed === null) return null;
      // The parsed descriptor also contains a base64 string. Budget both string copies
      // pessimistically as UTF-16, plus the decoded bytes and a per-record allowance.
      const bytes = serialized.length * 4 + decodedByteLength(parsed) + 512;
      if (bytes > byteBudget) return parsed;
      while (retainedBytes + bytes > byteBudget) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        remove(oldest);
      }
      entries.set(key, { serialized, crc32, parsed, bytes });
      retainedBytes += bytes;
      return parsed;
    },
    clear(): void {
      entries.clear();
      retainedBytes = 0;
    },
  };
}
