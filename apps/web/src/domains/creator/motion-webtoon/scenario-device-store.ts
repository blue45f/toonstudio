import { useCallback, useLayoutEffect, useMemo, useRef } from "react";

import { useApp } from "@/shared/lib/store";
import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";

export type ScenarioDeviceGuard = () => boolean;
type AtomicDatabase = StudioAtomicKeyValueDatabase;

export class ScenarioDeviceScopeChangedError extends Error {
  constructor() { super("계정이나 작업 화면이 바뀌어 이전 저장 요청을 중단했어요."); }
}

/** 계정 식별자를 축약하거나 문자 치환하지 않아 서로 다른 계정·작품이 같은 키가 되지 않는다. */
export function scenarioDeviceKey(actorId: string | null, projectId?: string): string {
  for (const value of [actorId, projectId]) {
    if (value !== null && value !== undefined && (!value || value.length > 240 || value.includes("\u0000"))) {
      throw new Error("저장할 계정이나 작품 식별자가 올바르지 않아요.");
    }
  }
  return JSON.stringify(projectId === undefined ? [actorId] : [actorId, projectId]);
}

export function captureScenarioDeviceGuard(additional: ScenarioDeviceGuard = () => true): ScenarioDeviceGuard {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return () => {
    const current = useApp.getState();
    return additional() && current.userId === userId && current.authGeneration === authGeneration
      && current.sessionToken === sessionToken;
  };
}

/** 인증 A→B→A와 StrictMode 재마운트도 이전 작업과 다른 세대로 취급한다. */
export function useScenarioDeviceScope(actorId: string | null) {
  const userId = useApp((state) => state.userId);
  const authGeneration = useApp((state) => state.authGeneration);
  const sessionToken = useApp((state) => state.sessionToken);
  const epoch = useMemo(() => ({ actorId, userId, authGeneration, sessionToken }), [actorId, userId, authGeneration, sessionToken]);
  const currentEpoch = useRef(epoch);
  currentEpoch.current = epoch;
  const lifetime = useRef(0);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    lifetime.current += 1;
    mounted.current = true;
    return () => { mounted.current = false; lifetime.current += 1; };
  }, [epoch]);
  const capture = useCallback(() => {
    const issued = lifetime.current;
    return captureScenarioDeviceGuard(() => mounted.current && lifetime.current === issued && currentEpoch.current === epoch);
  }, [epoch]);
  return { epoch, capture };
}

function requireCurrent(guard: ScenarioDeviceGuard): void {
  if (!guard()) throw new ScenarioDeviceScopeChangedError();
}

function requireBounded(raw: string | null, maxBytes: number): void {
  if (raw !== null && (raw.length > maxBytes || new TextEncoder().encode(raw).byteLength > maxBytes)) {
    throw new Error("저장 원문이 크기 제한을 넘어요. 기존 내용은 보존했어요.");
  }
}

/** 이전 저장소는 정확한 계정 키만 읽는다. 이관 뒤에도 원본을 수정하거나 지우지 않는다. */
export function readScenarioLegacyValue(key: string, maxChars: number): string | null {
  if (typeof localStorage === "undefined") throw new Error("이전 기기 저장소를 읽을 수 없어요. 기존 원문은 보존했어요.");
  const raw = localStorage.getItem(key);
  if (raw !== null && raw.length > maxChars) throw new Error("이전 저장 원문이 크기 제한을 넘어요. 원본은 보존했어요.");
  return raw;
}

export interface ScenarioDeviceRecord {
  readonly database: AtomicDatabase;
  readonly namespace: string;
  readonly key: string;
  readonly raw: string | null;
  readonly maxBytes: number;
  readonly current: ScenarioDeviceGuard;
  readonly imported: boolean;
}

export async function readScenarioDeviceRecord(options: {
  readonly namespace: string;
  readonly key: string;
  readonly maxBytes: number;
  /** 사용자 명시 가져오기에서만 전달한다. 부팅·일반 읽기·저장에서는 이전 저장소에 접근하지 않는다. */
  readonly legacy?: () => string | null;
  readonly current?: ScenarioDeviceGuard;
}): Promise<ScenarioDeviceRecord> {
  const current = captureScenarioDeviceGuard(options.current);
  requireCurrent(current);
  const [{ acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership }, { requireStudioAtomicKeyValueDatabase }] = await Promise.all([
    import("../workspace/local-database-runtime"), import("../storage/studio-local-conditional-writes"),
  ]);
  requireCurrent(current);
  await resetFailedStudioLocalDatabaseOwnership();
  requireCurrent(current);
  const database = requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
  requireCurrent(current);
  let raw = await database.kvGet(options.namespace, options.key);
  let imported = false;
  requireCurrent(current);
  if (raw === null && options.legacy) {
    const legacy = options.legacy();
    requireBounded(legacy, options.maxBytes);
    if (legacy !== null) {
      requireCurrent(current);
      imported = await database.kvCompareAndSet(options.namespace, options.key, null, legacy);
      requireCurrent(current);
      raw = imported ? legacy : await database.kvGet(options.namespace, options.key);
      requireCurrent(current);
      if (raw === null) throw new Error("이전 저장본을 이관하는 동안 내용이 바뀌었어요. 다시 열어 주세요.");
    }
  }
  requireBounded(raw, options.maxBytes);
  return { database, namespace: options.namespace, key: options.key, raw, maxBytes: options.maxBytes, current, imported };
}

export async function commitScenarioDeviceRecord(record: ScenarioDeviceRecord, next: string): Promise<boolean> {
  requireBounded(next, record.maxBytes);
  requireCurrent(record.current);
  const saved = await record.database.kvCompareAndSet(record.namespace, record.key, record.raw, next);
  requireCurrent(record.current);
  return saved;
}
