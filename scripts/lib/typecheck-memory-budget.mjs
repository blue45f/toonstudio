/**
 * 호스트 물리 메모리(totalmem)·가용 메모리(freemem)·CI 여부·NODE_OPTIONS를 종합해
 * typecheck-shards 워커의 안전한 힙·샤드 바이트 예산을 산출하는 순수 모듈.
 */
import { execFileSync } from "node:child_process";
import { freemem, totalmem } from "node:os";

const GIB = 1024 ** 3;
export const MIB = 1024 ** 2;
export const DEFAULT_HEAP_MB = 8192;
export const MIN_SAFE_HEAP_MB = 1024;
/** 워커 종료 직후의 일시적 가용량 부족만 제한적으로 다시 측정할 수 있다. */
export class CoreMinimumHeapUnavailableError extends Error {
  constructor() {
    super("Core 타입 검사 워커의 최소 힙을 확보할 수 없습니다. 실행기의 가용 메모리를 확인하세요.");
    this.name = "CoreMinimumHeapUnavailableError";
  }
}

export const FREE_MEMORY_HEADROOM_RATIO = 0.8;
export const DEFAULT_MAX_SOURCE_BYTES = 4 * MIB;
export const WORKER_CONCURRENCY_MIN_FREE_BYTES = 12 * GIB;
// libuv는 제한 장치에 상한이 없으면 UINT64_MAX를 반환하고 Node는 이를 double로 변환한다.
// https://docs.libuv.org/en/v1.x/misc.html#c.uv_get_constrained_memory
const LIBUV_UNCONSTRAINED_MEMORY_BYTES = Number((1n << 64n) - 1n);

/** macOS `vm_stat` 출력에서 즉시 회수 가능한 가용 메모리(free+inactive+speculative+purgeable)를 바이트로 계산한다. */
export function parseDarwinVmStatAvailableBytes(output) {
  if (typeof output !== "string" || !output) return null;
  const pageSizeMatch = output.match(/page size of (\d+) bytes/u);
  const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 4096;
  if (!Number.isSafeInteger(pageSize) || pageSize <= 0) return null;
  let pages = 0;
  let matched = 0;
  for (const label of ["Pages free", "Pages inactive", "Pages speculative", "Pages purgeable"]) {
    const match = output.match(new RegExp(`^${label}:\\s+(\\d+)\\.?$`, "mu"));
    if (match) {
      pages += Number(match[1]);
      matched += 1;
    }
  }
  return matched > 0 ? pages * pageSize : null;
}

/** 호스트 OS의 실제 가용 메모리를 조회한다. macOS는 os.freemem()이 파일 캐시(inactive/purgeable)를 제외하므로 vm_stat을 합산한다. */
export function readHostAvailableMemoryBytes({
  platform = process.platform,
  freememFn = freemem,
  execFileFn = execFileSync,
} = {}) {
  const rawFree = freememFn();
  if (platform !== "darwin") return rawFree;
  try {
    const output = execFileFn("vm_stat", [], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1500 });
    const darwinAvailable = parseDarwinVmStatAvailableBytes(output);
    if (Number.isFinite(darwinAvailable) && darwinAvailable > rawFree) {
      return darwinAvailable;
    }
  } catch {
    // vm_stat 호출이 불가능한 환경에서는 os.freemem()을 그대로 사용한다.
  }
  return rawFree;
}

function parseNodeOptionsHeapMb(value = "") {
  let last = null;
  for (const match of String(value).matchAll(/(?:^|\s)--max[-_]old[-_]space[-_]size(?:=|\s+)(\d+)/gu)) {
    const parsed = Number(match[1]);
    if (Number.isSafeInteger(parsed) && parsed >= 0) {
      // Node의 단일 값 옵션은 같은 플래그를 반복하면 마지막 값을 사용한다.
      last = parsed;
    }
  }
  return last;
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
      : heapMb < 11264
        ? Math.min(desiredMaxBytes, 8 * MIB)
        : heapMb < 12288
          ? Math.min(desiredMaxBytes, 16 * MIB)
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
 * 명시적 `--worker-concurrency > 1` 요청 시 가용 메모리가 `concurrency * 12 GiB` 이상일 때만 허용한다.
 * 조건을 충족하지 못하면 안전한 병렬 수(`>= 1`)로 자동 하향한다.
 */
export function resolveWorkerConcurrency(
  requestedConcurrency = 1,
  explicitConcurrency = false,
  freeMemoryBytes = undefined,
) {
  if (!explicitConcurrency || !Number.isSafeInteger(requestedConcurrency) || requestedConcurrency <= 1) {
    return 1;
  }
  if (!Number.isFinite(freeMemoryBytes) || freeMemoryBytes <= 0) {
    return 1;
  }
  const maxSafeConcurrency = Math.floor(freeMemoryBytes / WORKER_CONCURRENCY_MIN_FREE_BYTES);
  return Math.max(1, Math.min(requestedConcurrency, maxSafeConcurrency));
}

/**
 * 영속 워커 재활용 임계치(RSS 및 V8 heapUsed)를 계산한다.
 * 워커 프로세스 재사용 중 한도가 가까워지면 샤드 경계에서 깨끗하게 프로세스를 교체한다.
 */
export function resolveWorkerRecycleThresholds({ heapMb, safeFreeCapMb = null }) {
  const effectiveFreeCapMb = safeFreeCapMb !== null && Number.isFinite(safeFreeCapMb)
    ? Math.max(safeFreeCapMb, heapMb * 0.95)
    : heapMb * 0.9;
  const rssLimitMb = safeFreeCapMb !== null && Number.isFinite(safeFreeCapMb)
    ? Math.min(heapMb * 0.9, safeFreeCapMb >= heapMb ? safeFreeCapMb * 0.95 : effectiveFreeCapMb)
    : heapMb * 0.9;
  const heapUsedRatio = heapMb >= 12288 ? 0.85 : 0.78;
  return {
    maxRssBytes: Math.floor(rssLimitMb * MIB),
    maxHeapUsedBytes: Math.floor(heapMb * heapUsedRatio * MIB),
  };
}

/** 기존 임계치를 넘긴 워커는 동기 GC 후 실제 여유를 입증한 단일 워커만 재사용한다. */
export function evaluateWorkerMemoryHeadroom({ memoryUsage, resources, collection, workerConcurrency = 1 }) {
  const reportedProcessLimitBytes = resources?.processLimitBytes;
  const libuvUnlimited = reportedProcessLimitBytes === LIBUV_UNCONSTRAINED_MEMORY_BYTES;
  // 알려진 무제한 표현만 기존 0과 같은 상한 계산에 쓴다. 다른 unsafe 값은 계속 거부한다.
  const processLimitBytes = libuvUnlimited ? 0 : reportedProcessLimitBytes;
  const processLimit = { processLimitBytes, processLimitType: typeof reportedProcessLimitBytes,
    processLimitValue: typeof reportedProcessLimitBytes === "number" || reportedProcessLimitBytes === null
      ? String(reportedProcessLimitBytes) : typeof reportedProcessLimitBytes,
    processLimitKind: libuvUnlimited ? "libuv-unlimited" : processLimitBytes === 0 ? "zero" : "reported" };
  const reject = (reason) => ({ reuse: false, reason, ...processLimit });
  if (workerConcurrency !== 1) return reject("단일 워커 아님");
  if (collection?.attempted !== true || collection.status !== "collected"
    || !memoryUsage || collection.after?.rss !== memoryUsage.rss
    || collection.after?.heapUsed !== memoryUsage.heapUsed) return reject("동기 GC 후 측정 확인 불가");
  const fields = {
    rss: memoryUsage.rss, heapUsed: memoryUsage.heapUsed,
    heapSizeLimitBytes: resources?.heapSizeLimitBytes, heapAvailableBytes: resources?.heapAvailableBytes,
    heapUsedBytes: resources?.heapUsedBytes, processAvailableBytes: resources?.processAvailableBytes,
    hostAvailableBytes: resources?.hostAvailableBytes, hostTotalBytes: resources?.hostTotalBytes,
    processLimitBytes,
  };
  const invalid = Object.keys(fields).filter((key) => !Number.isSafeInteger(fields[key]) || fields[key] < 0);
  if (invalid.length > 0) return reject(`메모리 통계 누락·비정상: ${invalid.join(", ")}`);
  const { heapSizeLimitBytes, heapAvailableBytes, processAvailableBytes, hostAvailableBytes, hostTotalBytes } = resources;
  const memoryLimitBytes = processLimitBytes === 0 ? hostTotalBytes : Math.min(hostTotalBytes, processLimitBytes);
  const heapUsedBytes = Math.max(memoryUsage.heapUsed, resources.heapUsedBytes);
  // RSS는 RAM 상주량이며 V8 힙 페이지는 비상주일 수 있다. 두 측정값의 대소는 불변식이 아니다.
  // 힙은 V8 한도·여유로, RSS는 아래의 프로세스·호스트 상한으로 각각 검증한다.
  if (memoryUsage.rss === 0 || heapSizeLimitBytes === 0 || memoryLimitBytes === 0
    || heapUsedBytes > heapSizeLimitBytes
    || heapAvailableBytes > heapSizeLimitBytes || hostAvailableBytes > hostTotalBytes
    || processAvailableBytes > memoryLimitBytes) return reject("메모리 통계 상호 모순");
  // 관측된 GC 직전 heap 증가 최대 369MiB의 두 배보다 큰 시작 여유다.
  // 실행 중 peak 할당의 보장은 아니므로 기존 새 워커 재시도·이분할을 유지한다.
  const heapReserveBytes = Math.max(768 * MIB, Math.ceil(heapSizeLimitBytes * 0.06));
  const availableReserveBytes = Math.max(2 * GIB, 2 * heapReserveBytes);
  const heapHeadroomBytes = Math.min(heapAvailableBytes, heapSizeLimitBytes - heapUsedBytes);
  const availableMemoryBytes = Math.min(processAvailableBytes, hostAvailableBytes);
  const rssLimitBytes = Math.min(Math.floor(memoryLimitBytes * FREE_MEMORY_HEADROOM_RATIO), heapSizeLimitBytes + heapReserveBytes);
  const metrics = { heapHeadroomBytes, heapReserveBytes, availableMemoryBytes, availableReserveBytes,
    rssBytes: memoryUsage.rss, rssLimitBytes, heapSizeLimitBytes, heapUsedBytes,
    processAvailableBytes, hostAvailableBytes, memoryLimitBytes, ...processLimit };
  const reason = heapHeadroomBytes < heapReserveBytes ? "V8 힙 여유 부족"
    : availableMemoryBytes < availableReserveBytes ? "프로세스·호스트 여유 부족"
      : memoryUsage.rss > rssLimitBytes ? "RSS 상한 초과" : "측정된 여유 충족";
  return { reuse: reason === "측정된 여유 충족", reason, ...metrics };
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
      heapMb: 6144,
      maxBytes: 4 * MIB,
      tier: "local-24g",
      totalMemoryGiB,
    };
  } else if (totalGiB < 48) {
    base = {
      heapMb: 8192,
      maxBytes: 8 * MIB,
      tier: "local-32g",
      totalMemoryGiB,
    };
  } else {
    base = {
      heapMb: 12288,
      maxBytes: 16 * MIB,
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

/** Core의 명시적인 두 번째 예산은 호스트와 cgroup 양쪽에서 워커와 OS 여유를 확보한 경우만 쓴다. */
function resolveCoreMemoryBudget(options, env, memory) {
  const maxHeapMb = Number(env.TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB);
  const maxBytes = Number(env.TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES);
  if (!Number.isSafeInteger(maxHeapMb) || maxHeapMb < MIN_SAFE_HEAP_MB
    || !Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error("Core의 고메모리 워커 힙(MiB)과 샤드 크기(바이트)를 양의 정수로 함께 지정해야 합니다.");
  }

  const { total, available, processAvailable, processLimit } = memory;
  // Node의 0은 제한을 알 수 없을 때도 반환한다.
  const unlimited = processLimit === LIBUV_UNCONSTRAINED_MEMORY_BYTES;
  const validHost = Number.isSafeInteger(total) && total > 0;
  const finiteLimit = Number.isSafeInteger(processLimit) && processLimit > 0;
  const capacity = Math.min(validHost ? total : Infinity, finiteLimit ? processLimit : Infinity);
  const hostFreeValid = Number.isSafeInteger(available) && available >= 0 && available <= total;
  const processFreeValid = Number.isSafeInteger(processAvailable) && processAvailable >= 0
    && processAvailable <= capacity;
  const measured = validHost && (unlimited || finiteLimit) && hostFreeValid && processFreeValid;
  const freeBytes = Math.min(capacity, hostFreeValid ? available : Infinity,
    processFreeValid ? processAvailable : Infinity);
  const safeHeapMb = Math.floor(freeBytes * FREE_MEMORY_HEADROOM_RATIO / MIB);
  if (safeHeapMb < MIN_SAFE_HEAP_MB) {
    throw new CoreMinimumHeapUnavailableError();
  }

  const coreMemory = {
    capacityMb: validHost && (unlimited || finiteLimit) ? Math.floor(capacity / MIB) : null,
    availableMb: measured ? Math.floor(freeBytes / MIB) : null,
  };
  const runnerShardMode = Boolean(options.runnerShard);
  const baseLimitMb = (freeBytes - 2 * GIB) / MIB;
  // 단일 분산 워커만 가용량 12.75~13.25GiB에서 시작 예약을 2GiB부터 1.5GiB까지
  // 점진적으로 줄인다. 13.5GiB 경계의 급변을 피하고 GC 후에는 그대로 2GiB를 요구한다.
  const runnerExtraMb = measured && runnerShardMode && options.workerConcurrency === 1
    && capacity >= 15 * GIB && maxHeapMb >= 12288
    ? Math.min(512, Math.max(0, (freeBytes - 12.75 * GIB) / MIB))
    : 0;
  const measuredLimitMb = measured
    ? Math.min(maxHeapMb, capacity * FREE_MEMORY_HEADROOM_RATIO / MIB,
      Math.max(baseLimitMb, Math.min(12288 + 64, baseLimitMb + runnerExtraMb)))
    : 0;
  const measuredHeapMb = Math.floor(measuredLimitMb / 64) * 64;
  if (measuredHeapMb >= 12288) {
    // 분산 러너 샤드(1/N..N/N)는 호스트별 여유 메모리 차이로 maxBytes가 달라지면 totalGroups가 어긋난다.
    return {
      ...options,
      heapMb: measuredHeapMb,
      maxBytes: runnerShardMode ? options.maxBytes : maxBytes,
      coreMemory,
      tuningTier: "core-high-memory",
    };
  }

  // 기존 CI의 NODE_OPTIONS 확장(호스트의 72%)은 실제 cgroup과 가용량 안에서만 유지한다.
  const parentHeapMb = parseNodeOptionsHeapMb(env.NODE_OPTIONS) ?? options.heapMb;
  const standardHeapMb = measured && capacity >= 14 * GIB
    ? Math.max(options.heapMb, Math.min(parentHeapMb, Math.floor((capacity / MIB) * 0.72)))
    : options.heapMb;
  // Keep the narrow shards below 12 GiB without discarding measured, reserved heap headroom.
  const heapMb = Math.max(Math.min(standardHeapMb, safeHeapMb), measuredHeapMb);
  // 12GiB 바로 아래 한 64MiB 구간만 기본 12MiB 샤드의 절반인 6MiB까지 승격한다.
  // 단, 분산 러너 샤드 모드에서는 모든 샤드가 동일한 분할 크기(options.maxBytes)를 유지해야 병합이 깨지지 않는다.
  const boundaryMaxBytes = !runnerShardMode && measuredHeapMb === 12288 - 64
    ? Math.min(maxBytes, 6 * MIB)
    : options.maxBytes;
  return { ...options, heapMb, maxBytes: Math.max(options.maxBytes, boundaryMaxBytes), coreMemory, tuningTier: "core-standard" };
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
    ? readHostAvailableMemoryBytes()
    : ("freeMemoryBytes" in runtime ? runtime.freeMemoryBytes : undefined);

  if (isCi && (env.TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB !== undefined
    || env.TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES !== undefined)) {
    return resolveCoreMemoryBudget({ ...options, workerConcurrency: 1 }, env, {
      total: totalMemoryBytes, available: freeMemoryBytes,
      processLimit: hasRuntimeArg ? runtime.processLimitBytes : process.constrainedMemory?.(),
      processAvailable: hasRuntimeArg ? runtime.processAvailableBytes : process.availableMemory?.(),
    });
  }

  const totalGiB = Number.isFinite(totalMemoryBytes) && totalMemoryBytes > 0
    ? totalMemoryBytes / GIB
    : 0;
  const totalMemoryGiB = Number(totalGiB.toFixed(1));
  const requestedConcurrency = options.workerConcurrency ?? 1;
  const explicitConcurrency = Boolean(options.explicitWorkerConcurrency);
  const effectiveConcurrency = resolveWorkerConcurrency(
    requestedConcurrency,
    explicitConcurrency,
    isCi ? undefined : freeMemoryBytes,
  );
  const perWorkerFreeBytes = freeMemoryBytes !== undefined && effectiveConcurrency > 1
    ? freeMemoryBytes / effectiveConcurrency
    : freeMemoryBytes;
  const freeGuard = !isCi && perWorkerFreeBytes !== undefined
    ? clampHeapToFreeMemory(options.heapMb, options.maxBytes, perWorkerFreeBytes)
    : null;

  let effective = options;
  if (explicitConcurrency && requestedConcurrency !== effectiveConcurrency) {
    effective = {
      ...effective,
      workerConcurrency: effectiveConcurrency,
      memoryWarning:
        effective.memoryWarning
        ?? `명시된 --worker-concurrency ${requestedConcurrency}가 현재 가용 메모리 기준(워커당 12GiB 필요)을 초과해 ${effectiveConcurrency}로 조정됐습니다.`,
    };
  } else if (effectiveConcurrency > 1 && effective.workerConcurrency !== effectiveConcurrency) {
    effective = { ...effective, workerConcurrency: effectiveConcurrency };
  }
  if (freeGuard?.clamped) {
    if (!options.explicitHeap || options.autoTune) {
      effective = {
        ...effective,
        heapMb: freeGuard.heapMb,
        maxBytes: effective.runnerShard ? effective.maxBytes : freeGuard.maxBytes,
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
        ...effective,
        memoryWarning:
          effective.memoryWarning
          ?? `명시된 --heap-mb ${options.heapMb}MB가 현재 가용 메모리(${freeGuard.freeMemoryGiB}GiB / 전체 ${totalMemoryGiB}GiB)의 안전 상한(${freeGuard.safeFreeCapMb}MB)을 초과합니다. 병렬 작업 중 SIGABRT가 발생하면 --heap-mb 없이 실행하거나 --auto-tune을 사용하세요.`,
      };
    }
  }

  const isFreeClamped = Boolean(effective.memoryGuard?.clamped)
    || String(effective.tuningTier ?? "").includes("+free-clamped");
  if (isFreeClamped) {
    return effective;
  }
  const nodeOptionsHeapMb = parseNodeOptionsHeapMb(env?.NODE_OPTIONS ?? "");
  if (nodeOptionsHeapMb === null || nodeOptionsHeapMb <= effective.heapMb || totalGiB < 14) {
    return effective;
  }
  const safeHostHeapMb = Math.floor((totalMemoryBytes / MIB) * 0.72);
  const singleWorkerDenseCapMb = effectiveConcurrency === 1
    && totalGiB >= 28
    && freeMemoryBytes !== undefined
    && freeMemoryBytes >= 12.5 * GIB
    ? Math.floor(((freeMemoryBytes / MIB) * 0.9) / 64) * 64
    : null;
  const freeCeilingMb = singleWorkerDenseCapMb !== null
    ? Math.max(freeGuard?.safeFreeCapMb ?? 0, singleWorkerDenseCapMb)
    : (freeGuard?.safeFreeCapMb ?? Infinity);
  const heapMb = Math.max(
    effective.heapMb,
    Math.min(nodeOptionsHeapMb, safeHostHeapMb, freeCeilingMb),
  );
  if (heapMb <= effective.heapMb) return effective;
  // CLI·환경 설정과 auto-tune·분산 러너 샤드에서 확정한 명시 분할 예산은 힙을 키워도 다시 올리지 않는다.
  const maxBytes = effective.explicitMaxBytes || effective.runnerShard
    ? effective.maxBytes
    : heapMb >= 16384
      ? Math.max(effective.maxBytes, 32 * MIB)
      : heapMb >= 12288
        ? Math.max(effective.maxBytes, 12 * MIB)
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
