// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ILLUSTRATION_FAL_RECEIPT_PREFIX, ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT,
  illustrationFalReceiptKey, parseIllustrationFalReceipt, writeIllustrationFalReceipt,
} from "./illustration-fal-queue";
import { listIllustrationFalReceipts, subscribeIllustrationFalReceipts } from "./illustration-fal-recovery";
import { recoveryFixture, replaceFixtureReceipt } from "./illustration-fal-recovery.test-fixtures";
import { connectTrainedModelAccount, trainedMemoryStorage, TRAINED_TEST_FAL_KEY } from "./illustration-trained-models.test-fixtures";

beforeEach(() => { vi.stubGlobal("crypto", webcrypto); localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("저장된 fal 추론 영수증 목록", () => {
  it("실제 Storage의 기존 영수증을 입력·모델 원장 없이 다시 열고 현재 키·다른 키·구형 범위를 구분한다", () => {
    const f = recoveryFixture();
    localStorage.setItem(f.key, f.raw);
    const other = { ...f.receipt, operationId: "other-key-operation", accountScope: "fal:" + "b".repeat(64) };
    localStorage.setItem(illustrationFalReceiptKey(other), JSON.stringify(other));
    const legacy = { ...f.receipt, version: 1, accountScope: undefined, operationId: "legacy-operation" };
    localStorage.setItem(illustrationFalReceiptKey(legacy), JSON.stringify(legacy));
    const before = Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return key ? [key, localStorage.getItem(key)] : null;
    });
    const result = listIllustrationFalReceipts(f.scope);
    expect(result.map((row) => [row.operationId, row.access])).toEqual([
      [legacy.operationId, "unverified"], [other.operationId, "different-scope"], [f.receipt.operationId, "current"],
    ]);
    expect(result[0]?.accountScope).toBeNull();
    expect(result[2]?.requestId).toBe(f.receipt.requestId);
    expect(JSON.stringify(result)).not.toContain(TRAINED_TEST_FAL_KEY);
    expect(Object.isFrozen(result)).toBe(true);
    expect(result.every(Object.isFrozen)).toBe(true);
    expect(Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index); return key ? [key, localStorage.getItem(key)] : null;
    })).toEqual(before);
  });

  it("다른 actor의 손상된 원문은 읽지 않으며 현재 actor의 빈 목록만 정상 반환한다", () => {
    const f = recoveryFixture();
    f.storage.values.clear();
    const foreignKey = ILLUSTRATION_FAL_RECEIPT_PREFIX + "actor-b:private-operation";
    f.storage.values.set(foreignKey, "broken foreign record");
    const read = vi.spyOn(f.storage, "getItem");
    expect(listIllustrationFalReceipts(f.scope, f.deps)).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(f.storage.values.get(foreignKey)).toBe("broken foreign record");
  });

  it.each([{ name: "empty", raw: "" }, { name: "malformed", raw: "not-json" }, { name: "null", raw: "null" },
    { name: "array", raw: "[]" }, { name: "oversized", raw: "x".repeat(4097) }])("손상 또는 초과 원문을 빈 성공 목록으로 바꾸지 않는다: $name", ({ raw }) => {
    const f = recoveryFixture();
    f.storage.values.set(f.key, raw);
    const write = vi.spyOn(f.storage, "setItem");
    expect(() => listIllustrationFalReceipts(f.scope, f.deps)).toThrow();
    expect(f.storage.getItem(f.key)).toBe(raw);
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    { actorId: "actor-b" }, { operationId: "changed-operation" }, { version: 3 },
    { accountScope: null }, { accountScope: "unverified-key" }, { fingerprint: "short" },
    { modelId: "evil/model" }, { requestId: "../../other" }, { requestId: undefined },
    { statusUrl: "https://other.invalid/requests/test/status" },
    { responseUrl: "https://queue.fal.run@other.invalid/fal-ai/flux-lora/requests/test" },
    { recoveryState: "pretend-success", checkedAtIso: "2026-12-09T00:00:00.000Z" },
    { recoveryState: "running", checkedAtIso: "not-a-date" }, { recoveryState: "completed" },
  ])("소유권·주소·상태가 손상된 기록을 거절하고 원문을 유지한다: %j", (patch) => {
    const f = recoveryFixture();
    const raw = replaceFixtureReceipt(f, patch);
    expect(() => listIllustrationFalReceipts(f.scope, f.deps)).toThrow();
    expect(f.storage.getItem(f.key)).toBe(raw);
  });

  it("scope 없는 구형 기록에 현재 키를 기입하지 않는다", () => {
    const f = recoveryFixture();
    const raw = replaceFixtureReceipt(f, { version: 1, accountScope: undefined });
    expect(listIllustrationFalReceipts(f.scope, f.deps)).toMatchObject([{ access: "unverified", accountScope: null }]);
    expect(f.storage.getItem(f.key)).toBe(raw);
  });

  it.each(["actor", "key", "captured-key"] as const)("%s가 현재 연결과 다르면 원장도 열지 않는다", (change) => {
    const f = recoveryFixture();
    if (change === "actor") connectTrainedModelAccount("actor-b");
    if (change === "key") connectTrainedModelAccount("actor-a", "other-test-fal-key");
    const read = vi.spyOn(f.storage, "getItem");
    expect(() => listIllustrationFalReceipts(f.scope, { ...f.deps,
      ...(change === "captured-key" ? { loadApiKey: () => "other-test-fal-key" } : {}),
    })).toThrow();
    expect(read).not.toHaveBeenCalled();
    expect(f.storage.values.get(f.key)).toBe(f.raw);
  });

  it("열거 불가·읽기 실패를 빈 목록으로 숨기지 않는다", () => {
    const f = recoveryFixture();
    expect(() => listIllustrationFalReceipts(f.scope, { ...f.deps, storage: trainedMemoryStorage() })).toThrow();
    vi.spyOn(f.storage, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(() => listIllustrationFalReceipts(f.scope, f.deps)).toThrow();
    expect(f.storage.values.get(f.key)).toBe(f.raw);
  });

  it("계정 기록 200건과 전체 키 조회 상한을 넘으면 일부 목록을 전체 성공으로 표시하지 않는다", () => {
    const f = recoveryFixture();
    for (let index = 0; index < 200; index += 1) {
      const receipt = { ...f.receipt, operationId: `bounded-operation-${index}` };
      f.storage.values.set(illustrationFalReceiptKey(receipt), JSON.stringify(receipt));
    }
    const before = [...f.storage.values];
    expect(() => listIllustrationFalReceipts(f.scope, f.deps)).toThrow("200건");
    expect([...f.storage.values]).toEqual(before);
    const large = { ...f.storage, length: 10_001, key: vi.fn(() => null) };
    expect(() => listIllustrationFalReceipts(f.scope, { ...f.deps, storage: large })).toThrow("한도");
    expect(large.key).not.toHaveBeenCalled();
  });

  it("동일 탭의 저장 확인·다른 탭 해당 계정 변경·focus를 구독하고 해제한다", () => {
    const f = recoveryFixture();
    const changed = vi.fn();
    const unsubscribe = subscribeIllustrationFalReceipts(f.scope.actorId, changed);
    const next = { ...parseIllustrationFalReceipt(f.raw, f.receipt), version: 2 as const, accountScope: f.scope.accountScope,
      recoveryState: "running" as const, checkedAtIso: "2026-12-09T00:00:00.000Z" };
    writeIllustrationFalReceipt(f.storage, f.key, next, f.raw);
    expect(changed).toHaveBeenCalledOnce();
    window.dispatchEvent(new CustomEvent(ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT, { detail: { actorId: "actor-b" } }));
    window.dispatchEvent(new StorageEvent("storage", { key: ILLUSTRATION_FAL_RECEIPT_PREFIX + "actor-b:other" }));
    expect(changed).toHaveBeenCalledOnce();
    window.dispatchEvent(new StorageEvent("storage", { key: f.key }));
    window.dispatchEvent(new Event("focus"));
    expect(changed).toHaveBeenCalledTimes(3);
    unsubscribe();
    window.dispatchEvent(new StorageEvent("storage", { key: f.key }));
    expect(changed).toHaveBeenCalledTimes(3);
  });
});
