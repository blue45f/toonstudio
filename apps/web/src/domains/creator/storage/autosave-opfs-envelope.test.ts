/** 체크포인트 봉투를 열 때 원고로 되살리면 안 되는 것들. */
import { describe, expect, it } from "vitest";

import { decodeStudioAutosaveOpfsEnvelope, encodeStudioAutosaveOpfsEnvelope } from "./autosave-opfs-envelope";
import { FIRST, image, KEY, plainText, saved, SAVED_AT, sha256 } from "./autosave-written-bytes.test-fixture";

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe("체크포인트 봉투 열기", () => {
  it("다른 원고의 체크포인트는 되살리지 않는다", async () => {
    const other = "다른 원고";
    const bytes = await encodeStudioAutosaveOpfsEnvelope(other, "snapshot", SAVED_AT, saved(0, [image("a", FIRST)]));
    await expect(decodeStudioAutosaveOpfsEnvelope(KEY, bytes)).rejects.toMatchObject({ code: "checkpointIdentity" });
    expect((await decodeStudioAutosaveOpfsEnvelope(other, bytes)).document?.pagesList).toHaveLength(1);
  });

  it("지웠다고 적힌 봉투에 원고나 그 요약이 들어 있으면 거절한다", async () => {
    const cleared = JSON.parse(new TextDecoder().decode(await encodeStudioAutosaveOpfsEnvelope(KEY, "cleared", SAVED_AT, null))) as Record<string, unknown>;
    expect(await decodeStudioAutosaveOpfsEnvelope(KEY, encode(cleared))).toEqual({ state: "cleared", savedAt: SAVED_AT, document: null });
    const payload = plainText(saved(0, [image("a", FIRST)]));
    for (const extra of [{ payload }, { payloadDigest: sha256(payload) }, { payload, payloadDigest: sha256(payload) }]) {
      await expect(decodeStudioAutosaveOpfsEnvelope(KEY, encode({ ...cleared, ...extra }))).rejects.toMatchObject({ code: "deletedCheckpointPayload" });
    }
  });
});
