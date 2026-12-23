import { afterEach, describe, expect, it, vi } from "vitest";

import { sha256HexInBackground, sha256HexPortable } from "../studio-sha256";

const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const text = (value: string) => new TextEncoder().encode(value);

afterEach(() => { vi.unstubAllGlobals(); });

describe("화면을 막지 않는 SHA-256", () => {
  it("자바스크립트로 낸 값과 같다", async () => {
    expect(await sha256HexInBackground(text(""))).toBe(EMPTY);
    for (const value of ["abc", "원고 ".repeat(5_000)]) expect(await sha256HexInBackground(text(value))).toBe(sha256HexPortable(text(value)));
  });

  it("다른 배열의 가운데를 가리키는 보기는 그 부분만 센다", async () => {
    const whole = text("--abc--");
    expect(await sha256HexInBackground(whole.subarray(2, 5))).toBe(sha256HexPortable(text("abc")));
  });

  it("암호 모듈이 없는 주소에서도 같은 값을 낸다", async () => {
    vi.stubGlobal("crypto", {});
    expect(await sha256HexInBackground(text("abc"))).toBe(sha256HexPortable(text("abc")));
  });
});
