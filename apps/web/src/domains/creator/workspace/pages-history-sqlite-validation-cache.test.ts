import { describe, expect, it, vi } from "vitest";

import { createStudioSqliteValidationCache } from "./pages-history-sqlite-validation-cache";

const decodedLength = (payload: string) => payload.length;

describe("SQLite history validation memo", () => {
  it("reuses an exact row but not a changed payload, CRC, sequence, or snapshot slot", () => {
    const cache = createStudioSqliteValidationCache<string>();
    const parse = vi.fn(() => "validated");
    const read = (key: string, payload: string, crc: number) =>
      cache.read(key, payload, crc, parse, decodedLength);
    expect(read("journal:1", "row-a", 10)).toBe("validated");
    expect(read("journal:1", "row-" + "a", 10)).toBe("validated");
    expect(parse).toHaveBeenCalledTimes(1);

    read("journal:1", "row-a", 11);
    read("journal:1", "row-b", 11);
    read("journal:2", "row-b", 11);
    read("a:2", "row-b", 11);
    expect(parse).toHaveBeenCalledTimes(5);
  });

  it("does not retain oversized, invalid, evicted, or released records", () => {
    const cache = createStudioSqliteValidationCache<string>(1_100);
    const parse = vi.fn(() => "valid");
    const read = (key: string, payload = "row") => cache.read(key, payload, 1, parse, decodedLength);
    read("first");
    read("second");
    read("first"); // most recently used
    read("third");
    read("first");
    expect(parse).toHaveBeenCalledTimes(3);
    read("second");
    read("large", "x".repeat(300));
    read("large", "x".repeat(300));
    expect(parse).toHaveBeenCalledTimes(6);
    expect(cache.read("first", "bad", 1, () => null, decodedLength)).toBeNull();
    read("first");
    cache.clear();
    read("first");
    expect(parse).toHaveBeenCalledTimes(8);
  });
});
