import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";

import { calculateStudioCrc32, finalizeStudioCrc32, STUDIO_CRC32_INITIAL_STATE, updateStudioCrc32 } from "../wasm64/core-runtime/studio-crc32";

/** 시험마다 같은, 값이 고루 섞인 바이트. */
function bytes(length: number, seed = 1): Uint8Array {
  let state = seed;
  return Uint8Array.from({ length }, () => { state = (Math.imul(state, 1_664_525) + 1_013_904_223) | 0; return state >>> 24; });
}

describe("CRC-32", () => {
  it("표준 확인값을 낸다", () => {
    expect(calculateStudioCrc32(new TextEncoder().encode("123456789"))).toBe(0xcbf4_3926);
    expect(calculateStudioCrc32(new Uint8Array(0))).toBe(0);
  });

  it("길이와 시작 자리가 어떻든 zlib 과 같은 값을 낸다", () => {
    const whole = bytes(4_200);
    for (const start of [0, 1, 3, 7, 8, 13]) for (const length of [0, 1, 7, 8, 9, 15, 16, 17, 31, 32, 33, 47, 63, 64, 65, 1_000, 4_096]) {
      // 다른 배열의 가운데를 가리키는 보기에서도 같아야 한다.
      const part = whole.subarray(start, start + length);
      expect(calculateStudioCrc32(part), `${start}+${length}`).toBe(crc32(part));
    }
  });

  it("몇 조각으로 나눠 넣어도, 범위를 정해 넣어도 통째로 넣은 것과 같다", () => {
    const whole = bytes(1_003, 9);
    let register = STUDIO_CRC32_INITIAL_STATE;
    for (const [start, end] of [[0, 5], [5, 5], [5, 21], [21, 500], [500, 1_003]] as const) register = updateStudioCrc32(register, whole, start, end);
    expect(finalizeStudioCrc32(register)).toBe(crc32(whole));
    expect(finalizeStudioCrc32(updateStudioCrc32(STUDIO_CRC32_INITIAL_STATE, whole, -4, 5_000))).toBe(crc32(whole));
  });
});
