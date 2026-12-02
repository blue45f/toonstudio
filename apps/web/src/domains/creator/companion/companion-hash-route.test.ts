import { describe, expect, it } from "vitest";

import { parseCompanionQueryAndHash } from "./companion-hash-route";

describe("companion-hash-route QR 세션 토큰 판정", () => {
  it.each([
    "#session=qr-test",
    "#session=qr-abc_123",
    "#session=qr-abcdef123456&mode=qr-palette",
  ])("짧은·영숫자 QR 세션 해시(%s)를 팔레트 리모컨 모드로 판정한다", (hash) => {
    const parsed = parseCompanionQueryAndHash("/studio/companion/workspace", "?view=workspace", hash);
    expect(parsed.isQrPaletteMode).toBe(true);
    expect(parsed.qrSessionId).toMatch(/^qr-/u);
  });

  it("길이가 부족하거나 qr- 접두사가 없는 세션은 mode=qr-palette 없이 팔레트 모드로 열지 않는다", () => {
    expect(parseCompanionQueryAndHash("/studio/companion/workspace", "?view=workspace", "#session=qr-ab").isQrPaletteMode).toBe(false);
    expect(parseCompanionQueryAndHash("/studio/companion/workspace", "?view=workspace", "#session=primary-1").isQrPaletteMode).toBe(false);
    expect(parseCompanionQueryAndHash("/studio/companion/review", "?view=review", "#session=qr-test").isQrPaletteMode).toBe(false);
  });
});
