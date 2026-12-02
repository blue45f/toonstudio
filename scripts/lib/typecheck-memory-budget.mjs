/**
 * 호스트 물리 메모리(totalmem)·가용 메모리(freemem)·CI 여부·NODE_OPTIONS를 종합해
 * typecheck-shards 워커의 안전한 힙·샤드 바이트 예산을 산출하는 순수 모듈.
 */
import { freemem, totalmem } from "node:os";

const GIB = 1024 ** 3;
export const MIB = 1024 ** 2;
export const DEFAULT_HEAP_MB = 8192;
export const MIN_SAFE_HEAP_MB = 1024;
export const FREE_MEMORY_HEADROOM_RATIO = 0.8;
export const DEFAULT_MAX_SOURCE_BYTES = 4 * MIB;

function parseNodeOptionsHeapMb(value = "") {
  let highest = null;
  for (const match of String(value).matchAll(/(?:^|\s)--max[-_]old[-_]space[-_]size(?:=|\s+)(\d+)/gu)) {
    const parsed = Number(match[1]);
    if (Number.isSafeInteger(parsed) && parsed >= MIN_SAFE_HEAP_MB) {
      highest = highest === null ? parsed : Math.max(highest, parsed);
    }
  }
  return highest;
}

export function clampHeapToFreeMemory(desiredHeapMb, desiredMaxBytes, freeMemoryBytes) {
  if (!Number.isFinite(freeMemoryBytes) || freeMemoryBytes <= 0) {
    return {
      heapMb: desiredHeapMb,
      maxBytes: desiredMaxBytes,
      clamped: false,
      freeMemoryGiB: null,
      safeFreeCapMb: null,
    };
  }
  const freeMemoryGiB = Number((freeMemoryBytes / GIB).toFixed(1));
  const rawCapMb = Math.floor((freeMemoryBytes / MIB) * FREE_MEMORY_HEADROOM_RATIO);
  const safeFreeCapMb = Math.max(MIN_SAFE_HEAP_MB, Math.floor(rawCapMb / 64) * 64);
  if (safeFreeCapMb >= desiredHeapMb) {
    return {
      heapMb: desiredHeapMb,
      maxBytes: desiredMaxBytes,
      clamped: false,
      freeMemoryGiB,
      safeFreeCapMb,
    };
  }
  const heapMb = safeFreeCapMb;
  const maxBytes = heapMb < 4096
    ? Math.min(desiredMaxBytes, 2 * MIB)
    : heapMb < 8192
      ? Math.min(desiredMaxBytes, 4 * MIB)
      : heapMb < 12288
        ? Math.min(desiredMaxBytes, 8 * MIB)
        : desiredMaxBytes;
  return {
    heapMb,
    maxBytes,
    clamped: true,
    freeMemoryGiB,
    safeFreeCapMb,
    unclampedHeapMb: desiredHeapMb,
  };
}

/**
 * 호스트 물리 메모리·가용 메모리(freemem)와 CI 여부에 맞춰 안전한 기본 heap·샤드 크기를 산출한다.
 * CI(7~16GiB) 러너는 기존 안전 상한(8192MB)을 유지하고, 로컬 머신은 병렬 워크트리 등으로
 * 여유 메모리가 낮을 때 V8 SIGABRT를 막기 위해 안전한 힙·샤드 상한으로 자동 클램프한다.
 */
export function resolveAdaptiveTypecheckLimits({
  totalMemoryBytes = totalmem(),
  freeMemoryBytes,
  isCi = Boolean(process.env.CI || process.env.GITHUB_ACTIONS),
} = {}) {
  const totalGiB = Number.isFinite(totalMemoryBytes) && totalMemoryBytes > 0
    ? totalMemoryBytes / GIB
    : 0;
  const totalMemoryGiB = Number(totalGiB.toFixed(1));
  let base;
  if (isCi || totalGiB < 22) {
    base = {
      heapMb: DEFAULT_HEAP_MB,
      maxBytes: DEFAULT_MAX_SOURCE_BYTES,
      tier: isCi ? "ci-safe" : "standard",
      totalMemoryGiB,
    };
  } else if (totalGiB < 30) {
    base = {
      heapMb: 12288,
      maxBytes: 16 * MIB,
      tier: "local-24g",
      totalMemoryGiB,
    };
  } else if (totalGiB < 48) {
    base = {
      heapMb: 16384,
      maxBytes: 32 * MIB,
      tier: "local-32g",
      totalMemoryGiB,
    };
  } else {
    base = {
      heapMb: 24576,
      maxBytes: 64 * MIB,
      tier: "local-48g+",
      totalMemoryGiB,
    };
  }
  if (isCi || freeMemoryBytes === undefined) return base;
  const guarded = clampHeapToFreeMemory(base.heapMb, base.maxBytes, freeMemoryBytes);
  if (!guarded.clamped) {
    return {
      ...base,
      freeMemoryGiB: guarded.freeMemoryGiB,
      memoryClamped: false,
    };
  }
  return {
    ...base,
    heapMb: guarded.heapMb,
    maxBytes: guarded.maxBytes,
    tier: `${base.tier}+free-clamped`,
    freeMemoryGiB: guarded.freeMemoryGiB,
    memoryClamped: true,
    unclampedHeapMb: guarded.unclampedHeapMb,
  };
}

/**
 * 호스트 물리 메모리(>= 14GiB), 가용 메모리(freemem), 부모 프로세스 NODE_OPTIONS(--max-old-space-size)를
 * 함께 고려해 워커 힙과 초기 샤드 바이트 예산을 안전 범위 안으로 조정한다.
 * 전체 프로그램·파일·진단 기준은 전혀 완화하지 않고 반복 OOM 분할·SIGABRT만 방지한다.
 */
export function resolveRuntimeExecutionBudget(options, runtime) {
  const hasRuntimeArg = runtime !== undefined;
  const env = runtime?.env ?? process.env;
  const totalMemoryBytes = runtime?.totalMemoryBytes ?? totalmem();
  const isCi = runtime?.isCi ?? Boolean(env?.CI || env?.GITHUB_ACTIONS);
  const freeMemoryBytes = !hasRuntimeArg
    ? freemem()
    : ("freeMemoryBytes" in runtime ? runtime.freeMemoryBytes : undefined);

  const totalGiB = Number.isFinite(totalMemoryBytes) && totalMemoryBytes > 0
    ? totalMemoryBytes / GIB
    : 0;
  const totalMemoryGiB = Number(totalGiB.toFixed(1));
  const freeGuard = !isCi && freeMemoryBytes !== undefined
    ? clampHeapToFreeMemory(options.heapMb, options.maxBytes, freeMemoryBytes)
    : null;

  let effective = options;
  if (freeGuard?.clamped) {
    if (!options.explicitHeap || options.autoTune) {
      effective = {
        ...options,
        heapMb: freeGuard.heapMb,
        maxBytes: freeGuard.maxBytes,
        tuningTier: `${options.tuningTier ?? "adaptive"}+free-clamped`,
        memoryGuard: {
          clamped: true,
          requestedHeapMb: options.memoryGuard?.requestedHeapMb ?? freeGuard.unclampedHeapMb,
          effectiveHeapMb: freeGuard.heapMb,
          freeMemoryGiB: freeGuard.freeMemoryGiB,
          totalMemoryGiB,
        },
      };
    } else {
      effective = {
        ...options,
        memoryWarning:
          `명시된 --heap-mb ${options.heapMb}MB가 현재 가용 메모리(${freeGuard.freeMemoryGiB}GiB / 전체 ${totalMemoryGiB}GiB)의 안전 상한(${freeGuard.safeFreeCapMb}MB)을 초과합니다. 병렬 작업 중 SIGABRT가 발생하면 --heap-mb 없이 실행하거나 --auto-tune을 사용하세요.`,
      };
    }
  }

  const nodeOptionsHeapMb = parseNodeOptionsHeapMb(env?.NODE_OPTIONS ?? "");
  if (nodeOptionsHeapMb === null || nodeOptionsHeapMb <= effective.heapMb || totalGiB < 14) {
    return effective;
  }
  const safeHostHeapMb = Math.floor((totalMemoryBytes / MIB) * 0.72);
  const freeCeilingMb = freeGuard?.safeFreeCapMb ?? Infinity;
  const heapMb = Math.max(
    effective.heapMb,
    Math.min(nodeOptionsHeapMb, safeHostHeapMb, freeCeilingMb),
  );
  if (heapMb <= effective.heapMb) return effective;
  const maxBytes = heapMb >= 16384
    ? Math.max(effective.maxBytes, 32 * MIB)
    : heapMb >= 11264
      ? Math.max(effective.maxBytes, 8 * MIB)
      : effective.maxBytes;
  return {
    ...effective,
    heapMb,
    maxBytes,
    tuningTier: `${effective.tuningTier ?? "explicit"}+host-heap`,
  };
}
