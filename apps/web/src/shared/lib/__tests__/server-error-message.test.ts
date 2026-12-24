import { describe, expect, it } from "vitest";
import { extractUserFacingServerMessage } from "../server-error-message";

describe("opaque server messages", () => {
  it("preserves user-authored names and punctuation instead of guessing grammar", () => {
    const message = '원고 "책이(가)" 저장에 실패했어요.';
    expect(extractUserFacingServerMessage({ message })).toBe(message);
    expect(extractUserFacingServerMessage({ message: ["Bad Request", message] })).toBe(message);
  });
});
