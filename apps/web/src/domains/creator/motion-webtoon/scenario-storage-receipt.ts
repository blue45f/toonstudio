import type { ScenarioDeviceGuard, ScenarioDeviceRecord } from "./scenario-device-store";

/** 서버 revision과 별개로, 실제 읽은 계정 원장과 인증 세대를 다음 쓰기의 기대값으로 고정한다. */
export interface ScenarioDraftStorageReceipt {
  readonly actorId: string;
  readonly raw: string | null;
  readonly current: ScenarioDeviceGuard;
}

export function scenarioStorageReceipt(record: ScenarioDeviceRecord, actorId: string): ScenarioDraftStorageReceipt {
  return Object.freeze({ actorId, raw: record.raw, current: record.current });
}

export function scenarioReceiptMatches(record: ScenarioDeviceRecord, actorId: string,
  expected?: ScenarioDraftStorageReceipt | null): boolean {
  return expected ? expected.actorId === actorId && expected.current() && expected.raw === record.raw
    : record.raw === null;
}

export function scenarioReceiptScopeCurrent(actorId: string, expected?: ScenarioDraftStorageReceipt | null): boolean {
  return !expected || expected.actorId === actorId && expected.current();
}
