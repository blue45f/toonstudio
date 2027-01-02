import { describe, expect, it } from "vitest";

import {
  consumePendingReauthAction,
  isReauthenticationRequiredPayload,
  parseReauthReturnMarker,
  peekPendingReauthAction,
  reauthErrorMessage,
  responseErrorMessage,
  savePendingReauthAction,
  stripReauthReturnMarker,
} from "./reauthentication-flow";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe("재인증 대기 동작", () => {
  it("저장한 동작을 한 번만 소비한다", () => {
    const storage = memoryStorage();
    savePendingReauthAction(
      { kind: "unlink-provider", provider: "apple" },
      storage,
    );
    expect(peekPendingReauthAction(storage)).toEqual({
      kind: "unlink-provider",
      provider: "apple",
    });
    expect(consumePendingReauthAction(storage)).toEqual({
      kind: "unlink-provider",
      provider: "apple",
    });
    expect(consumePendingReauthAction(storage)).toBeNull();
  });

  it("형식이 틀린 대기 동작은 버린다", () => {
    const storage = memoryStorage();
    storage.setItem(
      "toonstudio:pending-reauth-action",
      JSON.stringify({ kind: "unlink-provider", provider: "evil" }),
    );
    expect(consumePendingReauthAction(storage)).toBeNull();
  });
});

describe("재인증 복귀 표식", () => {
  it("성공·실패 표식을 읽고 주소에서 지운다", () => {
    expect(parseReauthReturnMarker("?view=account&reauthenticated=1"))
      .toEqual({ reauthenticated: true, reauthError: null });
    expect(parseReauthReturnMarker("?reauthError=identity_mismatch"))
      .toEqual({ reauthenticated: false, reauthError: "identity_mismatch" });
    expect(stripReauthReturnMarker(
      "https://www.toonstudio.cloud/settings?view=account&reauthenticated=1#account-security",
    )).toBe("/settings?view=account#account-security");
  });

  it("신원 불일치 사유를 안내 문구로 바꾼다", () => {
    expect(reauthErrorMessage("identity_mismatch")).toContain("다른 계정");
    expect(reauthErrorMessage(null)).toBeNull();
  });
});

describe("재인증 오류 본문", () => {
  it("error가 없으면 message 필드를 읽는다", () => {
    expect(responseErrorMessage(
      { code: "reauthentication_required", message: "다시 확인해 주세요." },
      "실패했어요.",
    )).toBe("다시 확인해 주세요.");
    expect(responseErrorMessage({ error: "오류예요.", message: "안내예요." }, "실패"))
      .toBe("오류예요.");
    expect(responseErrorMessage(null, "실패했어요.")).toBe("실패했어요.");
  });

  it("reauthentication_required 코드를 판정한다", () => {
    expect(isReauthenticationRequiredPayload({
      code: "reauthentication_required",
      message: "다시 확인해 주세요.",
    })).toBe(true);
    expect(isReauthenticationRequiredPayload({ code: "LAST_LOGIN_METHOD" }))
      .toBe(false);
  });
});
