import { describe, expect, it, vi } from "vitest";

import { clearConsumedLtiNoncesForTest, consumeLtiNonce, issueLtiState, readLtiState } from "./education-lti.state";

describe("LTI state", () => {
  it("발급한 state에서 플랫폼 id와 nonce를 읽는다", () => {
    const { state, nonce } = issueLtiState("platform-1");
    const parsed = readLtiState(state);
    expect(parsed?.platformId).toBe("platform-1");
    expect(parsed?.nonce).toBe(nonce);
  });

  it("바뀐 state는 거절한다", () => {
    const { state } = issueLtiState("platform-1");
    const tampered = `${state.slice(0, -2)}ab`;
    expect(readLtiState(tampered)).toBeNull();
  });

  it("만료된 state는 거절한다", () => {
    const { state } = issueLtiState("platform-1");
    expect(readLtiState(state, Date.now() + 11 * 60_000)).toBeNull();
  });

  it("로컬 nonce 용량을 넘겨도 아직 유효한 소비 기록을 제거하지 않는다", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    clearConsumedLtiNoncesForTest();
    const now = 1_000_000;
    const nonce = (index: number) => index.toString(16).padStart(32, "0");
    try {
      for (let index = 0; index < 10_000; index++) {
        if (!(await consumeLtiNonce(nonce(index), now))) throw new Error("nonce capacity underflow");
      }
      const overflow = await consumeLtiNonce(nonce(10_000), now);
      const replay = await consumeLtiNonce(nonce(0), now);
      expect([overflow, replay]).toEqual([false, false]);
      // 만료된 기록 정리 뒤에는 새로운 nonce를 정상 소비할 수 있다.
      expect(await consumeLtiNonce(nonce(10_000), now + 10 * 60_000)).toBe(true);
      expect(await consumeLtiNonce(nonce(10_000), now + 10 * 60_000)).toBe(false);
    } finally {
      clearConsumedLtiNoncesForTest();
      vi.unstubAllEnvs();
    }
  });

  it("빈 값은 거절한다", () => {
    expect(readLtiState(undefined)).toBeNull();
    expect(readLtiState("")).toBeNull();
    expect(readLtiState("no-dot")).toBeNull();
  });
});
