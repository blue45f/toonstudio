// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { reserveGeneratedVideoReceipt, releaseGeneratedVideoReceipt, retainGeneratedVideoReceipt, pendingGeneratedVideoReceipts } from "./generated-video-submission-receipts";

describe("미저장 유료 영수증의 제한된 탭 수명", () => {
  it("64개 한도를 넘으면 이전 영수증을 없애지 않고 새 유료 접수 자리를 거절한다", () => {
    const slots = Array.from({ length: 64 }, (_, index) => reserveGeneratedVideoReceipt("scope-limit", `slot-${index}`));
    try { expect(() => reserveGeneratedVideoReceipt("scope-limit", "new")).toThrow("영수증"); }
    finally { for (const slot of slots) releaseGeneratedVideoReceipt(slot); }
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); expect(event.defaultPrevented).toBe(false);
  });
  it("이전 세대의 해제는 같은 ID의 새 예약을 지우지 않고 다른 scope에는 ID를 노출하지 않는다", () => {
    const id = "11111111-1111-4111-8111-111111111111"; const old = reserveGeneratedVideoReceipt("receipt-owner", id); releaseGeneratedVideoReceipt(old);
    const current = reserveGeneratedVideoReceipt("receipt-owner", id); releaseGeneratedVideoReceipt(old);
    try {
      retainGeneratedVideoReceipt(current, { id, scope: "receipt-owner", engine: "veo", prompt: "이동", fingerprint: "a".repeat(64), durationSec: 6,
        generateAudio: false, aspect: "16:9", state: "queued", providerRequestId: "valid-receipt", createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z" });
      expect(pendingGeneratedVideoReceipts("receipt-owner")[0]?.job.providerRequestId).toBe("valid-receipt");
      expect(pendingGeneratedVideoReceipts("other-owner")).toEqual([]);
    } finally { releaseGeneratedVideoReceipt(current); }
  });
});
