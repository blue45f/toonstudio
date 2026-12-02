import { describe, expect, it } from "vitest";

import {
  decryptEducationCanvasToken,
  encryptEducationCanvasToken,
  resolveEducationCanvasEncryptionKey,
} from "./education-canvas-crypto";

const KEY_BASE64 = Buffer.alloc(32, 7).toString("base64");
const OTHER_KEY = Buffer.alloc(32, 9);

describe("education-canvas-crypto", () => {
  it("토큰을 암호화했다가 복호화하면 원문이 돌아온다", () => {
    const key = resolveEducationCanvasEncryptionKey({
      EDUCATION_CANVAS_ENCRYPTION_KEY: KEY_BASE64,
    });
    expect(key).not.toBeNull();
    if (!key) return;
    const sealed = encryptEducationCanvasToken("canvas-token-123", key);
    expect(sealed).toMatch(/^v1\./u);
    expect(sealed).not.toContain("canvas-token-123");
    expect(decryptEducationCanvasToken(sealed, key)).toBe("canvas-token-123");
  });

  it("암호화할 때마다 다른 봉투가 나온다", () => {
    const key = resolveEducationCanvasEncryptionKey({
      EDUCATION_CANVAS_ENCRYPTION_KEY: KEY_BASE64,
    });
    expect(key).not.toBeNull();
    if (!key) return;
    const first = encryptEducationCanvasToken("same-token", key);
    const second = encryptEducationCanvasToken("same-token", key);
    expect(first).not.toBe(second);
    expect(decryptEducationCanvasToken(first, key)).toBe("same-token");
    expect(decryptEducationCanvasToken(second, key)).toBe("same-token");
  });

  it("환경변수가 없거나 32바이트가 아니면 키가 없다", () => {
    expect(resolveEducationCanvasEncryptionKey({})).toBeNull();
    expect(
      resolveEducationCanvasEncryptionKey({
        EDUCATION_CANVAS_ENCRYPTION_KEY: Buffer.alloc(16, 1).toString("base64"),
      }),
    ).toBeNull();
    expect(
      resolveEducationCanvasEncryptionKey({
        EDUCATION_CANVAS_ENCRYPTION_KEY: "not-base64!!!",
      }),
    ).toBeNull();
  });

  it("다른 키로는 복호화할 수 없다", () => {
    const key = resolveEducationCanvasEncryptionKey({
      EDUCATION_CANVAS_ENCRYPTION_KEY: KEY_BASE64,
    });
    expect(key).not.toBeNull();
    if (!key) return;
    const sealed = encryptEducationCanvasToken("canvas-token-123", key);
    expect(() => decryptEducationCanvasToken(sealed, OTHER_KEY)).toThrow();
  });

  it("형식이 어긋난 봉투는 거부한다", () => {
    const key = resolveEducationCanvasEncryptionKey({
      EDUCATION_CANVAS_ENCRYPTION_KEY: KEY_BASE64,
    });
    expect(key).not.toBeNull();
    if (!key) return;
    expect(() => decryptEducationCanvasToken("plain-text", key)).toThrow(
      "invalid education canvas token envelope",
    );
    expect(() =>
      decryptEducationCanvasToken("v1.aaaa.bbbb.cccc.extra", key),
    ).toThrow("invalid education canvas token envelope");
  });
});
