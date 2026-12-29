import { describe, expect, it } from "vitest";

import { decodeBase64, encodeBase64, isCanonicalBase64 } from "./studio-base64";

describe("studio Node base64 helper", () => {
  it("round-trips empty, unaligned, subarray, and >64 KiB payloads with detached output", () => {
    expect(encodeBase64(new Uint8Array(0))).toBe("");
    expect(decodeBase64("")).toEqual(new Uint8Array(0));

    for (const length of [1, 2, 3, 19, 131_075]) {
      const source = Uint8Array.from({ length }, (_, index) => (index * 73 + 11) & 0xff);
      const encoded = encodeBase64(source);
      expect(isCanonicalBase64(encoded)).toBe(true);
      const decoded = decodeBase64(encoded);
      expect(decoded).toEqual(source);
      if (length > 0) {
        decoded[0] = (decoded[0]! ^ 0xff) & 0xff;
        expect(decodeBase64(encoded)[0]).toBe(source[0]);
      }
    }

    const padded = Uint8Array.from([10, 20, 30, 40, 50, 60, 70]);
    const view = padded.subarray(2, 6);
    expect(decodeBase64(encodeBase64(view))).toEqual(view);
  });

  it("rejects whitespace, invalid chars, wrong padding, and non-canonical trailing bits", () => {
    for (const invalid of [
      "AQID\n",
      " AQID",
      "AQ ID",
      "AQID=",
      "AB==",
      "AR==",
      "AQJ=",
      "====",
      "A===",
      "AA=A",
      "A=A=",
      "AQ-_",
      "A",
      "AQ",
      "AQI",
    ]) {
      expect(() => decodeBase64(invalid), JSON.stringify(invalid)).toThrow(TypeError);
    }
  });
});
