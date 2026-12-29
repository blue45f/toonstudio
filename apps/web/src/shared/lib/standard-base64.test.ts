import { describe, expect, it } from "vitest";

import {
  decodeStandardBase64,
  encodeStandardBase64,
  isStandardBase64,
} from "./standard-base64";

const INVALID_CANONICAL_INPUTS = [
  "AQID\n",
  "\nAQID",
  "AQ ID",
  "AQID\t",
  "AQID\r\n",
  "AQID=",
  "AB==",
  "AR==",
  "AQJ=",
  "====",
  "A===",
  "AA=A",
  "A=A=",
  "AQ-_",
  "AQ_",
  "A",
  "AQ",
  "AQI",
] as const;

describe("standard base64 helper", () => {
  it("round-trips empty, unaligned, subarray, and >64 KiB binary payloads", () => {
    const empty = new Uint8Array(0);
    expect(encodeStandardBase64(empty)).toBe("");
    expect(decodeStandardBase64("")).toEqual(empty);

    for (const length of [1, 2, 3, 4, 5, 17, 65_537, 196_613]) {
      const source = Uint8Array.from({ length }, (_, index) => (index * 131 + 17) & 0xff);
      const encoded = encodeStandardBase64(source);
      expect(encoded).toBe(Buffer.from(source).toString("base64"));
      expect(isStandardBase64(encoded)).toBe(true);
      expect(decodeStandardBase64(encoded)).toEqual(source);
    }

    const padded = Uint8Array.from({ length: 12 }, (_, index) => index + 1);
    const slice = padded.subarray(3, 8);
    const sliceEncoded = encodeStandardBase64(slice);
    expect(sliceEncoded).toBe(Buffer.from(slice).toString("base64"));
    expect(decodeStandardBase64(sliceEncoded)).toEqual(slice);
  });

  it("rejects whitespace, invalid characters, bad padding, and non-canonical trailing bits", () => {
    expect(decodeStandardBase64("AQ==")).toEqual(Uint8Array.of(1));
    expect(decodeStandardBase64("AQI=")).toEqual(Uint8Array.of(1, 2));
    expect(decodeStandardBase64("AQID")).toEqual(Uint8Array.of(1, 2, 3));

    for (const invalid of INVALID_CANONICAL_INPUTS) {
      expect(() => decodeStandardBase64(invalid), JSON.stringify(invalid)).toThrow(TypeError);
    }
  });

  it("keeps strict rejection when native Uint8Array base64 methods are unavailable", () => {
    const prototypeDescriptor = Object.getOwnPropertyDescriptor(Uint8Array.prototype, "toBase64");
    const ctorDescriptor = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
    Object.defineProperty(Uint8Array.prototype, "toBase64", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(Uint8Array, "fromBase64", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      const large = Uint8Array.from({ length: 98_309 }, (_, index) => (index * 37) & 0xff);
      const encoded = encodeStandardBase64(large);
      expect(encoded).toBe(Buffer.from(large).toString("base64"));
      expect(decodeStandardBase64(encoded)).toEqual(large);
      expect(() => decodeStandardBase64("AR==")).toThrow(TypeError);
      expect(() => decodeStandardBase64("AQID\n")).toThrow(TypeError);
    } finally {
      if (prototypeDescriptor) {
        Object.defineProperty(Uint8Array.prototype, "toBase64", prototypeDescriptor);
      } else {
        delete (Uint8Array.prototype as { toBase64?: unknown }).toBase64;
      }
      if (ctorDescriptor) {
        Object.defineProperty(Uint8Array, "fromBase64", ctorDescriptor);
      } else {
        delete (Uint8Array as unknown as { fromBase64?: unknown }).fromBase64;
      }
    }
  });

  it("normalizes native Uint8Array.fromBase64 SyntaxError into TypeError", () => {
    const ctorDescriptor = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
    Object.defineProperty(Uint8Array, "fromBase64", {
      value: () => {
        throw new SyntaxError("invalid non-zero padding bits");
      },
      configurable: true,
      writable: true,
    });
    try {
      expect(() => decodeStandardBase64("AR==")).toThrow(TypeError);
    } finally {
      if (ctorDescriptor) {
        Object.defineProperty(Uint8Array, "fromBase64", ctorDescriptor);
      } else {
        delete (Uint8Array as unknown as { fromBase64?: unknown }).fromBase64;
      }
    }
  });
});
