/**
 * 저장 경로 ↔ OPFS 복구 런타임 배선 + 저장 실패 고지.
 *
 * 감사(ux-audit-v5 §2.10/§2.11):
 *  - 메인 문서 자동저장 실패는 `console.error("Auto-save failed:", cause)` 뿐 — 무음.
 *  - OPFS 쿼터 감지 메시지가 UI 에 닿지 않는다 — 무음.
 *  - `studio-opfs-recovery-runtime.ts` 는 importer 0. 특히 `cleanupQuota` 가 한 번도
 *    돌지 않는다.
 *
 * 이 모듈이 그 셋을 잇는다. 저장 실패가 보고되면
 *  1. 원인을 분류(쿼터 압박 / 그 외 실패)하고
 *  2. 사용자에게 도달하는 신호를 상태 스토어에 남기고
 *  3. 쿼터 압박이면 복구 런타임의 `cleanupQuota()` 를 실제로 돌려 공간을 회수하고
 *     결과(회수 바이트)를 다시 고지하며
 *  4. 회수해도 여전히 압박이면 Safe Mode(storage-pressure)로 들어간다.
 *
 * 정상 경로 무변경 규율: 저장 성공 경로는 이 모듈을 거치지 않는다(`noteStudioSaveSucceeded`
 * 는 신호를 내리기만 한다). 복구 런타임은 **첫 실패 때** 처음 만들어진다 — 설치만으로
 * OPFS 저널이 생기지 않는다.
 */

import { studioAutosaveDocumentBusy } from "./autosave-opfs-error";
import { resolveStudioAutosaveErrorFromCause } from "../status-i18n/studio-producer-error-i18n-autosave";
import { resolveStudioOpfsRecoveryJournalErrorFromCause } from "../status-i18n/studio-producer-error-i18n-opfs-recovery";
import {
  clearStudioReliabilityChannel,
  enterStudioSafeMode,
  getStudioReliabilityStatusSnapshot,
  reportStudioReliabilitySignal,
  resolveStudioSafeModeReason,
} from "../studio-reliability-status-store";

import type { StudioOpfsRecoveryRuntime } from "../studio-opfs-recovery-runtime";

import { getLang } from "@/shared/lib/i18n";
import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** OPFS/스토리지 계열이 공통으로 쓰는 쿼터 오류 이름들. */
const QUOTA_ERROR_NAMES = new Set([
  "QuotaExceededError",
  "NS_ERROR_FILE_NO_DEVICE_SPACE",
]);

function causeName(cause: unknown): string {
  if (typeof cause === "object" && cause !== null && "name" in cause) {
    const name = (cause as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return "";
}

/** 신호를 알리는 때의 화면 언어로 적는다. */
const words = (ko: string, en: string, values: Readonly<Record<string, string | number>> = {}) =>
  formatI18nTemplate(translateBilingualPair("studio.storageStatus", ko, en), values);

const HANGUL = /[가-힣]/u;
/** 저장 엔진이 한국어로만 적어 던진 까닭은 다른 언어의 화면에 보이지 않는다. */
const readable = (message: string): string | null =>
  message.length > 0 && (getLang().startsWith("ko") || !HANGUL.test(message)) ? message : null;

/** 까닭을 알 수 없으면 `null`. 보여 줄 말은 `causeMessage`가 고른다. */
function knownCause(cause: unknown): string | null {
  // 집계자 예외 (A4 D4): 구조화 생산자 오류(자동저장 검증·내구성, OPFS 복구 저널)는
  // 이 경계에서만 리졸버로 해석한다. AggregateError는 원소별로 재귀해 각각 해석한다.
  if (!(cause instanceof AggregateError)) {
    const resolved = resolveStudioOpfsRecoveryJournalErrorFromCause(cause)
      ?? resolveStudioAutosaveErrorFromCause(cause);
    if (resolved !== null) return resolved;
  }
  if (cause instanceof AggregateError && cause.errors.length > 0) {
    const nested = cause.errors
      .map((error) => knownCause(error))
      .filter((message): message is string => message !== null);
    if (nested.length > 0) return nested.join(" · ");
  }
  if (cause instanceof Error && cause.message.length > 0) {
    if (cause.message === "All promises were rejected" && "errors" in cause) {
      return knownCause(new AggregateError(
        (cause as AggregateError).errors ?? [],
        cause.message,
      ));
    }
    return readable(cause.message);
  }
  return typeof cause === "string" ? readable(cause) : null;
}

function causeMessage(cause: unknown): string {
  return knownCause(cause) ?? words("알 수 없는 오류", "Unknown error");
}

const QUOTA_REASON_CODES = new Set([
  "QUOTA_EXCEEDED",
  "quotaExceeded",
  "QuotaExceededError",
  "NS_ERROR_FILE_NO_DEVICE_SPACE",
  "SQLITE_FULL",
]);

function hasQuotaText(text: string): boolean {
  return (
    text.includes("quota")
    || text.includes("Quota")
    || text.includes("저장 공간")
    || text.includes("SQLITE_FULL")
    || text.includes("database or disk is full")
  );
}

/** 쿼터 압박 판정 — 이름·원격 워커 이름·코드·원인 체인·메시지를 재귀 탐색한다. */
export function isStudioStorageQuotaPressure(cause: unknown, depth = 0): boolean {
  if (depth > 8 || cause === null || cause === undefined) return false;
  if (QUOTA_ERROR_NAMES.has(causeName(cause))) return true;
  if (typeof cause === "object") {
    const record = cause as {
      remoteName?: unknown;
      code?: unknown;
      reason?: unknown;
      params?: { reason?: unknown } | null;
      errors?: unknown;
      cause?: unknown;
    };
    if (typeof record.remoteName === "string" && QUOTA_ERROR_NAMES.has(record.remoteName)) {
      return true;
    }
    // DOMException.QUOTA_EXCEEDED_ERR(22) / Firefox NS_ERROR_DOM_QUOTA_REACHED(1014) / SQLITE_FULL(13).
    if (
      record.code === 22
      || record.code === 1014
      || (typeof record.code === "string" && QUOTA_REASON_CODES.has(record.code))
    ) {
      return true;
    }
    if (typeof record.reason === "string" && QUOTA_REASON_CODES.has(record.reason)) {
      return true;
    }
    if (
      typeof record.params === "object"
      && record.params !== null
      && typeof record.params.reason === "string"
      && QUOTA_REASON_CODES.has(record.params.reason)
    ) {
      return true;
    }
    if (Array.isArray(record.errors) && record.errors.some((item) => isStudioStorageQuotaPressure(item, depth + 1))) {
      return true;
    }
    if (record.cause !== undefined && record.cause !== cause && isStudioStorageQuotaPressure(record.cause, depth + 1)) {
      return true;
    }
  }
  if (cause instanceof Error && hasQuotaText(cause.message)) return true;
  return hasQuotaText(causeMessage(cause));
}

/* ------------------------------------------------------------------ */
/* OPFS 복구 런타임 배선                                                */
/* ------------------------------------------------------------------ */

export interface StudioStorageRecoveryWiringOptions {
  /**
   * 복구 런타임 팩토리. 기본은 OPFS 저널 백엔드 결정을 실제 브라우저 능력으로
   * 프로브하는 `createStudioOpfsRecoveryRuntime`. 테스트는 가짜 런타임을 주입한다.
   */
  readonly createRuntime?: () => Promise<StudioOpfsRecoveryRuntime | null>;
  /** `pagehide` 긴급 플러시를 설치할 대상. 기본은 globalThis(window). */
  readonly pageHideTarget?: {
    addEventListener(type: "pagehide", listener: (event: Event) => void): void;
    removeEventListener(type: "pagehide", listener: (event: Event) => void): void;
  } | null;
  readonly now?: () => number;
}

let wiring: StudioStorageRecoveryWiringOptions = {};
let runtimePromise: Promise<StudioOpfsRecoveryRuntime | null> | null = null;
let detachPageHide: (() => void) | null = null;

/** 기본 팩토리 — 브라우저 능력을 프로브해 OPFS 저널 런타임을 만든다. */
async function defaultCreateRuntime(): Promise<StudioOpfsRecoveryRuntime | null> {
  const [
    { selectStudioOpfsFileSystem },
    journalModule,
    { createStudioOpfsRecoveryRuntime },
  ] = await Promise.all([
    import("../wasm64/core-runtime/studio-opfs-filesystem"),
    import("./opfs-recovery-journal"),
    import("../studio-opfs-recovery-runtime"),
  ]);
  const scope = globalThis as {
    navigator?: {
      storage?: { estimate?: () => Promise<StorageEstimate> };
      locks?: {
        request<T>(
          name: string,
          options: { readonly mode: "exclusive"; readonly signal?: AbortSignal },
          callback: () => Promise<T>,
        ): Promise<T>;
      };
    };
  };
  const lockManager = scope.navigator?.locks ?? null;
  if (!lockManager || typeof lockManager.request !== "function") return null;
  const selection = await selectStudioOpfsFileSystem(
    globalThis as Parameters<typeof selectStudioOpfsFileSystem>[0],
    { rootName: "studio-recovery" },
  );
  if (selection.kind !== "opfs") return null;
  const estimate = scope.navigator?.storage?.estimate;
  const journal = journalModule.createStudioOpfsRecoveryJournal({
    identity: {
      documentId: "studio-active-document",
      documentVersion: 1,
      engineVersion: "studio-recovery-v1",
    },
    adapter: journalModule.createStudioOpfsRecoveryJournalAdapter({
      fileSystem: selection.fs,
      lockManager,
      quotaEstimator: estimate ? { estimate: () => estimate.call(scope.navigator!.storage) } : null,
    }),
  });
  return createStudioOpfsRecoveryRuntime({
    probeCapabilities: () => ({
      fileSystemKind: "opfs",
      originLockAvailable: true,
    }),
    createOpfsJournal: () => journal,
  });
}

/**
 * 배선 구성 주입(테스트·부트스트랩). 이미 만들어진 런타임은 버려진다.
 */
export function configureStudioStorageRecovery(
  options: StudioStorageRecoveryWiringOptions,
): void {
  wiring = options;
  runtimePromise = null;
  detachPageHide?.();
  detachPageHide = null;
}

function now(): number {
  return (wiring.now ?? Date.now)();
}

function resolvePageHideTarget(): StudioStorageRecoveryWiringOptions["pageHideTarget"] {
  if (wiring.pageHideTarget !== undefined) return wiring.pageHideTarget;
  const scope = globalThis as {
    addEventListener?: unknown;
    removeEventListener?: unknown;
  };
  return typeof scope.addEventListener === "function"
    ? (globalThis as unknown as NonNullable<
        StudioStorageRecoveryWiringOptions["pageHideTarget"]
      >)
    : null;
}

/**
 * 복구 런타임 확보(최초 1회 생성). 만들지 못하면 null 이며, 그 사실도 사용자에게
 * 고지된다 — 내구 복구가 없다는 것은 조용히 넘어갈 사실이 아니다.
 */
export async function ensureStudioStorageRecoveryRuntime(): Promise<StudioOpfsRecoveryRuntime | null> {
  runtimePromise ??= (wiring.createRuntime ?? defaultCreateRuntime)()
    .then((runtime) => {
      if (!runtime) return null;
      const target = resolvePageHideTarget();
      if (target) {
        // 탭 종료 시 미기록 복구 항목을 마지막으로 밀어낸다(§2.10 "탭 종료" 경로).
        detachPageHide = runtime.installPageHideFlush(target, (error: unknown) => {
          reportStudioReliabilitySignal({
            channel: "storage",
            level: "failed",
            title: words("탭을 닫는 동안 복구 기록을 마무리하지 못했어요", "Couldn't finish the recovery record while the tab was closing"),
            detail: causeMessage(error),
            at: now(),
          });
        });
      }
      return runtime;
    })
    .catch((cause: unknown) => {
      reportStudioReliabilitySignal({
        channel: "storage",
        level: "degraded",
        title: words("복구용 저장소를 열지 못했어요", "Couldn't open the recovery storage"),
        detail: words("{cause} — 현재 작업은 이 탭 메모리에만 남아 있어요.", "{cause} — your work is only in this tab's memory.", { cause: causeMessage(cause) }),
        at: now(),
      });
      return null;
    });
  return runtimePromise;
}

/** 테스트 격리용 — 런타임과 pagehide 설치를 내린다. */
export function resetStudioStorageRecoveryRuntime(): void {
  detachPageHide?.();
  detachPageHide = null;
  runtimePromise = null;
  wiring = {};
}

/* ------------------------------------------------------------------ */
/* 저장 실패 고지                                                       */
/* ------------------------------------------------------------------ */

/**
 * 저장이 성공했다 — 남아 있던 실패 신호를 내린다.
 *
 * **내구 저장소로 성공했을 때만** 신호를 내린다. V12 제품 경로는 브라우저 KV 저장을
 * 성공으로 호출할 수 없으며, OPFS/SQLite receipt만 이 진입점에 전달한다.
 */
export function noteStudioSaveSucceeded(
  authority: "opfs-journal" | "sqlite-fallback" = "opfs-journal",
): void {
  void authority;
  clearStudioReliabilityChannel("save");
  const snapshot = getStudioReliabilityStatusSnapshot();
  if (snapshot.safeMode.reasons.includes("storage-pressure")) {
    resolveStudioSafeModeReason("storage-pressure");
  }
  if (snapshot.storage?.level === "failed") {
    clearStudioReliabilityChannel("storage");
  }
}

/**
 * 자동저장이 완전히 실패했을 때의 단일 진입점.
 * StudioPage 의 `console.error("Auto-save failed:", cause)` 옆에 이 한 줄이 붙어
 * 무음을 깬다. 쿼터 압박이면 복구 런타임의 `cleanupQuota()` 까지 이어진다.
 */
export function reportStudioAutosaveFailure(cause: unknown): Promise<void> {
  if (studioAutosaveDocumentBusy(cause)) return Promise.resolve();
  const quota = isStudioStorageQuotaPressure(cause);
  reportStudioReliabilitySignal({
    channel: "save",
    level: "failed",
    title: quota
      ? words("저장 공간이 부족해 임시저장하지 못했어요", "Couldn't auto-save: not enough storage")
      : words("임시저장하지 못했어요", "Couldn't auto-save"),
    detail: quota
      ? words("공간을 되찾고 있어요. 지금 작업을 파일로 내보내 두면 안전해요.", "Freeing up space. Export your work to a file to be safe.")
      : words("{cause} — 작업을 파일로 내보내 두면 안전해요.", "{cause} — export your work to a file to be safe.", { cause: causeMessage(cause) }),
    at: now(),
  });
  if (!quota) return Promise.resolve();
  enterStudioSafeMode("storage-pressure", now());
  return reclaimStudioStorage();
}

/**
 * OPFS와 SQLite 저장 권위를 모두 사용할 수 없을 때. 현재 탭의 메모리 작업은 유지되지만
 * 내구 저장 성공은 아니므로 그 사실이 사용자에게 도달해야 한다.
 */
export function reportStudioSaveAuthorityDegraded(cause: unknown): void {
  if (studioAutosaveDocumentBusy(cause)) return;
  reportStudioReliabilitySignal({
    channel: "save",
    level: "degraded",
    title: words("안전한 임시저장 경로를 쓸 수 없어요", "Safe auto-saving isn't available"),
    detail: words("{cause} — 현재 작업은 이 탭 메모리에만 남아 있어요. 파일로 내보내 두면 안전해요.", "{cause} — your work is only in this tab's memory. Export it to a file to be safe.", { cause: causeMessage(cause) }),
    at: now(),
  });
}

/**
 * 복구 저널에서 회수 가능한 공간을 실제로 비운다(`cleanupQuota` 배선 지점).
 * 결과는 언제나 사용자에게 고지된다 — 회수 성공도, 회수 실패도.
 */
export async function reclaimStudioStorage(): Promise<void> {
  const runtime = await ensureStudioStorageRecoveryRuntime();
  if (!runtime) {
    reportStudioReliabilitySignal({
      channel: "storage",
      level: "failed",
      title: words("저장 공간을 되찾을 수 없어요", "Couldn't free up storage"),
      detail: words("브라우저 저장소 설정에서 공간을 직접 확보해 주세요.", "Free up space in your browser's storage settings."),
      at: now(),
    });
    return;
  }
  let acquiredWriter = false;
  try {
    if (
      typeof runtime.status === "function"
      && typeof runtime.acquireWriter === "function"
      && runtime.status().writer === null
    ) {
      await runtime.acquireWriter({
        ownerId: `quota-reclaim-${now()}-${Math.random().toString(36).slice(2, 10)}`,
      });
      acquiredWriter = true;
    }
    const result = await runtime.cleanupQuota();
    if (result.freedBytes > 0) {
      reportStudioReliabilitySignal({
        channel: "storage",
        level: "ok",
        title: words("복구 기록을 정리해 {size}를 되찾았어요", "Cleaned up recovery records and freed {size}", { size: formatBytes(result.freedBytes) }),
        detail: words("정리한 항목 {count}개", "Items removed: {count}", { count: result.removedPaths.length }),
        at: now(),
      });
      resolveStudioSafeModeReason("storage-pressure");
      return;
    }
    reportStudioReliabilitySignal({
      channel: "storage",
      level: "failed",
      title: words("정리할 수 있는 복구 기록이 없어요", "No recovery records to clean up"),
      detail: words("브라우저 저장소 설정에서 공간을 직접 확보해 주세요.", "Free up space in your browser's storage settings."),
      at: now(),
    });
  } catch (cause: unknown) {
    if (isStudioStorageQuotaPressure(cause)) {
      reportStudioReliabilitySignal({
        channel: "storage",
        level: "failed",
        title: words("저장 공간이 가득 차 복구 기록을 정리하지 못했어요", "Storage is full, so recovery records couldn't be cleaned up"),
        detail: words("지금 로컬 백업을 내려받은 뒤 브라우저 저장소 공간을 확보해 주세요.", "Download a local backup now, then free up browser storage."),
        at: now(),
      });
      return;
    }
    reportStudioReliabilitySignal({
      channel: "storage",
      level: "failed",
      title: words("저장 공간을 되찾지 못했어요", "Couldn't free up storage"),
      detail: causeMessage(cause),
      at: now(),
    });
  } finally {
    if (acquiredWriter && typeof runtime.releaseWriter === "function") {
      await runtime.releaseWriter().catch(() => undefined);
    }
  }
}

function formatBytes(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}MB`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}KB`;
  return `${Math.max(0, Math.round(value))}B`;
}
