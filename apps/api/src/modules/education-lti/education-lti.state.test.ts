import { describe, expect, it } from "vitest";

import { issueLtiState, readLtiState } from "./education-lti.state";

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

  it("빈 값은 거절한다", () => {
    expect(readLtiState(undefined)).toBeNull();
    expect(readLtiState("")).toBeNull();
    expect(readLtiState("no-dot")).toBeNull();
  });
});
