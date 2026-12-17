import { describe, expect, it } from "vitest";

import {
  ScenarioStorageUserError,
  rethrowScenarioStorageOwnershipBusyError,
  scenarioStorageFailureMessage,
} from "./scenario-storage-error";

const WORKER_LOCK_MESSAGE = "SqliteUnavailableError: DedicatedWorker ownership lock failed";

describe("scenarioStorageFailureMessage", () => {
  it("소유권 경합이면 내부 오류 텍스트를 숨기고 다른 탭 안내를 돌려준다", () => {
    const message = scenarioStorageFailureMessage(new Error(WORKER_LOCK_MESSAGE), "draft");
    expect(message).toContain("다른 Studio 탭");
    expect(message).toContain("JSON");
    expect(message).not.toMatch(/Worker|SqliteUnavailableError|OPFS/u);
  });

  it("문체 소유권 경합이면 .ton 원본 유지 안내를 돌려준다", () => {
    const message = scenarioStorageFailureMessage(new Error(WORKER_LOCK_MESSAGE), "tone");
    expect(message).toContain("다른 Studio 탭");
    expect(message).toContain(".ton");
    expect(message).not.toMatch(/Worker|SqliteUnavailableError|OPFS/u);
  });

  it("이미 사용자 문구로 감싼 오류는 그 문구를 그대로 돌려준다", () => {
    const wrapped = new ScenarioStorageUserError("원고가 너무 커서 기기에 저장하지 못했어요.");
    expect(scenarioStorageFailureMessage(wrapped, "draft", "대체 안내")).toBe(
      "원고가 너무 커서 기기에 저장하지 못했어요.",
    );
  });

  it("일반 실패는 fallback을, 없으면 일반 안내를 돌려준다", () => {
    const quota = new DOMException("full", "QuotaExceededError");
    expect(scenarioStorageFailureMessage(quota, "draft", "저장을 완료하지 못했어요.")).toBe(
      "저장을 완료하지 못했어요.",
    );
    expect(scenarioStorageFailureMessage(quota, "tone")).toContain(".ton");
    expect(scenarioStorageFailureMessage(quota, "tone")).not.toMatch(/QuotaExceededError/u);
  });
});

describe("rethrowScenarioStorageOwnershipBusyError", () => {
  it("소유권 경합 오류만 다시 던진다", () => {
    const busy = new Error(WORKER_LOCK_MESSAGE);
    expect(() => rethrowScenarioStorageOwnershipBusyError(busy)).toThrow(busy);
    expect(() => rethrowScenarioStorageOwnershipBusyError(new Error("boom"))).not.toThrow();
  });
});
