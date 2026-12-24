import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { computeHmacSha256Hex, computeOrgLedgerHmacSha256, verifyOrgLedgerHmacSha256 } from "./org-ledger-crypto";

describe("조직 세계관 기록의 HMAC-SHA256", () => {
  it("RFC 4231 시험값과 node:crypto의 결과와 같다", () => {
    expect(computeHmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
    // 64바이트가 넘는 키는 먼저 해시한다.
    const longKey = "k".repeat(131);
    const message = "toonstudio-org-ledger-hmac-parity-vector";
    expect(computeHmacSha256Hex(longKey, message)).toBe(createHmac("sha256", longKey).update(message).digest("hex"));
  });

  it("다른 키나 바뀐 내용의 서명을 받아들이지 않는다", () => {
    const secret = "server-audit-hmac-key";
    const mac = computeOrgLedgerHmacSha256(secret, "ledger", { id: "a", amount: 1 });
    expect(verifyOrgLedgerHmacSha256(secret, "ledger", { amount: 1, id: "a" }, mac)).toBe(true);
    expect(verifyOrgLedgerHmacSha256(secret, "ledger", { id: "a", amount: 2 }, mac)).toBe(false);
    expect(verifyOrgLedgerHmacSha256("another-audit-key", "ledger", { id: "a", amount: 1 }, mac)).toBe(false);
  });
});
