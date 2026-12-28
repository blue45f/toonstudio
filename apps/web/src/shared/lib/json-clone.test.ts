import { describe, expect, it, vi } from "vitest";

import { cloneJsonCompatibleValue } from "./json-clone";

describe("cloneJsonCompatibleValue", () => {
  it("matches JSON.parse(JSON.stringify(...)) semantics across edge cases without stringifying", () => {
    const stringifySpy = vi.spyOn(JSON, "stringify");
    const parseSpy = vi.spyOn(JSON, "parse");
    const sample = {
      id: "stroke-1",
      color: "#112233",
      points: [0, 1.5, -0, Number.NaN, Number.POSITIVE_INFINITY, undefined],
      dropped: undefined,
      fn: () => "ignored",
      nested: {
        a: true,
        b: null,
        c: undefined,
        d: { toJSON: () => ({ serialized: 42 }) },
      },
      shared: undefined as unknown,
    };
    const shared = { x: 1, y: 2 };
    sample.shared = shared;
    const input = { ...sample, sharedCopy: shared };

    const actual = cloneJsonCompatibleValue(input);
    expect(stringifySpy).not.toHaveBeenCalled();
    expect(parseSpy).not.toHaveBeenCalled();
    stringifySpy.mockRestore();
    parseSpy.mockRestore();

    const expected = JSON.parse(JSON.stringify(input)) as unknown;

    expect(actual).toEqual(expected);
    expect(Object.hasOwn(actual, "dropped")).toBe(false);
    expect(Object.hasOwn(actual, "fn")).toBe(false);
    expect(Object.is((actual.points as unknown[])[2], 0)).toBe(true);

    // 원본/사본 참조 격리 확인
    shared.x = 999;
    expect((actual.shared as { x: number }).x).toBe(1);
    expect((actual.sharedCopy as { x: number }).x).toBe(1);
  });

  it("throws on circular references and BigInt matching JSON.stringify", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => cloneJsonCompatibleValue(cyclic)).toThrow(TypeError);
    expect(() => cloneJsonCompatibleValue({ count: BigInt(1) })).toThrow(TypeError);
    const seenKeys: string[] = [];
    const withKey = {
      item: {
        toJSON(key: string) {
          seenKeys.push(key);
          return key;
        },
      },
      list: [{
        toJSON(key: string) {
          seenKeys.push(key);
          return key;
        },
      }],
    };
    expect(cloneJsonCompatibleValue(withKey)).toEqual({ item: "item", list: ["0"] });
    expect(seenKeys).toEqual(["item", "0"]);
  });
});
