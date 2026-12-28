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

  it("preserves own __proto__ keys as enumerable data properties without mutating prototypes", () => {
    const nullProtoInput = JSON.parse('{"__proto__":null,"ok":true}') as Record<string, unknown>;
    const nullProtoCloned = cloneJsonCompatibleValue(nullProtoInput);
    expect(Object.hasOwn(nullProtoCloned, "__proto__")).toBe(true);
    expect(Object.getOwnPropertyDescriptor(nullProtoCloned, "__proto__")).toEqual({
      value: null,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    expect(Object.getPrototypeOf(nullProtoCloned)).toBe(Object.prototype);
    expect(JSON.stringify(nullProtoCloned)).toBe(JSON.stringify(nullProtoInput));

    const objProtoInput = JSON.parse('{"nested":{"__proto__":{"polluted":true},"keep":1}}') as {
      nested: Record<string, unknown>;
    };
    const objProtoCloned = cloneJsonCompatibleValue(objProtoInput);
    expect(Object.hasOwn(objProtoCloned.nested, "__proto__")).toBe(true);
    expect(Object.getOwnPropertyDescriptor(objProtoCloned.nested, "__proto__")).toEqual({
      value: { polluted: true },
      writable: true,
      enumerable: true,
      configurable: true,
    });
    expect(Object.getPrototypeOf(objProtoCloned.nested)).toBe(Object.prototype);
    expect("polluted" in ({} as Record<string, unknown>)).toBe(false);
    expect(JSON.stringify(objProtoCloned)).toBe(JSON.stringify(objProtoInput));

    // 원본/사본 참조 격리
    (objProtoInput.nested["__proto__"] as { polluted: boolean }).polluted = false;
    expect(
      (Object.getOwnPropertyDescriptor(objProtoCloned.nested, "__proto__")?.value as { polluted: boolean }).polluted,
    ).toBe(true);

    // undefined 값의 자체 __proto__ 키는 JSON.stringify와 동일하게 제외한다.
    const droppedProtoInput = Object.defineProperty({}, "__proto__", {
      value: undefined,
      enumerable: true,
      writable: true,
      configurable: true,
    }) as Record<string, unknown>;
    expect(Object.hasOwn(cloneJsonCompatibleValue(droppedProtoInput), "__proto__")).toBe(false);
  });
});
