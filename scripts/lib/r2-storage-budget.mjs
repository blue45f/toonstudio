/** R2 재고·업로드 계획을 계산한다. 네트워크·원격 삭제·저장 등급 변경은 수행하지 않는다. */
export const R2_GB_BYTES = 1_000_000_000;
export const R2_STANDARD_PRICING = Object.freeze({
  currentStorageUsdPerGbMonth: 0.015,
  nextStorageUsdPerGbMonth: 0.0185,
  freeStorageGbMonths: 10,
  freeClassAOperations: 1_000_000,
  freeClassBOperations: 10_000_000,
  classAUsdPerMillion: 4.5,
  classBUsdPerMillion: 0.36,
});
export const R2_STORAGE_BUDGET_DEFAULTS = Object.freeze({
  warningBytes: 8_500_000_000,
  hardLimitBytes: 9_200_000_000,
});

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeInteger(value, label, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new Error(`${label}은 안전한 범위의 ${minimum} 이상 정수여야 합니다. 입력 또는 R2 목록을 다시 확인하세요.`);
  }
  return value;
}

function safeAdd(left, right) {
  return safeInteger(left + right, "R2 바이트 합계");
}

function safeKey(value) {
  if (typeof value !== "string" || !value || [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  })) throw new Error("R2 객체 키 형식이 올바르지 않습니다. 원문을 출력하지 말고 목록을 다시 조회하세요.");
  return value;
}

function millionUnits(operations) {
  // 큰 안전 정수에서도 백만 건 경계의 한 요청이 부동소수점 나눗셈으로 사라지지 않게 한다.
  return Number((BigInt(operations) + 999_999n) / 1_000_000n);
}

function usd(units) {
  if (units > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("R2 비용 합계가 안전한 계산 범위를 넘습니다. 계정 월 사용량 입력을 확인하세요.");
  }
  return Number(units) / 10_000;
}

/**
 * Standard 계정 사용량에 무료량을 한 번 적용하고 GB·백만 요청 단위로 올림한다.
 * 재고 시나리오는 현재 용량을 한 달 내내 보유한다는 가정이며 실제 월 사용량과 구분한다.
 * 근거: https://developers.cloudflare.com/r2/pricing/ (2026-12-09 확인).
 * @param {{storageGbMonths: number, classAOperations?: number, classBOperations?: number,
 * storageRateUsdPerGbMonth?: 0.015 | 0.0185,
 * usageKind?: "inventory-scenario" | "measured-monthly-usage"}} [options] 계산할 사용량과 요율
 */
export function estimateStandardMonthlyCost({
  storageGbMonths,
  classAOperations: suppliedClassAOperations,
  classBOperations: suppliedClassBOperations,
  storageRateUsdPerGbMonth = R2_STANDARD_PRICING.nextStorageUsdPerGbMonth,
  usageKind = "inventory-scenario",
} = {}) {
  if (typeof storageGbMonths !== "number" || !Number.isFinite(storageGbMonths)
    || storageGbMonths < 0 || storageGbMonths > Number.MAX_SAFE_INTEGER) {
    throw new Error("R2 GB-month 사용량은 유한한 0 이상 수여야 합니다. 재고 바이트와 월 사용량 단위를 확인하세요.");
  }
  if (![R2_STANDARD_PRICING.currentStorageUsdPerGbMonth, R2_STANDARD_PRICING.nextStorageUsdPerGbMonth].includes(storageRateUsdPerGbMonth)) {
    throw new Error("R2 Standard 공개 저장 요율 0.015 또는 0.0185를 지정하세요. 계약 요율은 별도 확인이 필요합니다.");
  }
  if (!["inventory-scenario", "measured-monthly-usage"].includes(usageKind)) {
    throw new Error("R2 계산 근거를 inventory-scenario 또는 measured-monthly-usage로 지정하세요.");
  }
  if (usageKind === "measured-monthly-usage" && (suppliedClassAOperations === undefined || suppliedClassBOperations === undefined)) {
    throw new Error("R2 실측 월 사용량 계산에는 Class A·B 요청 수를 모두 명시하세요. 미확인 요청 수를 0으로 간주하지 않습니다.");
  }
  const classAOperations = suppliedClassAOperations === undefined ? 0 : suppliedClassAOperations;
  const classBOperations = suppliedClassBOperations === undefined ? 0 : suppliedClassBOperations;
  safeInteger(classAOperations, "R2 Class A 요청 수");
  safeInteger(classBOperations, "R2 Class B 요청 수");
  const roundedStorageGbMonths = Math.ceil(storageGbMonths);
  const roundedClassAMillionOperations = millionUnits(classAOperations);
  const roundedClassBMillionOperations = millionUnits(classBOperations);
  const billableStorageGbMonths = Math.max(0, roundedStorageGbMonths - R2_STANDARD_PRICING.freeStorageGbMonths);
  const billableClassAMillionOperations = Math.max(0, roundedClassAMillionOperations - 1);
  const billableClassBMillionOperations = Math.max(0, roundedClassBMillionOperations - 10);
  // 요율을 0.0001 달러 정수 단위로 계산해 항목 합산에서 불필요한 소수 오차를 만들지 않는다.
  const storageUnits = BigInt(billableStorageGbMonths) * (storageRateUsdPerGbMonth === 0.015 ? 150n : 185n);
  const classAUnits = BigInt(billableClassAMillionOperations) * 45_000n;
  const classBUnits = BigInt(billableClassBMillionOperations) * 3_600n;
  return {
    usageKind,
    freeTierScope: "account",
    invoiceFinal: false,
    storageGbMonths,
    classAOperations,
    classBOperations,
    storageRateUsdPerGbMonth,
    roundedStorageGbMonths,
    roundedClassAMillionOperations,
    roundedClassBMillionOperations,
    billableStorageGbMonths,
    billableClassAMillionOperations,
    billableClassBMillionOperations,
    storageUsd: usd(storageUnits),
    classAUsd: usd(classAUnits),
    classBUsd: usd(classBUnits),
    totalUsd: usd(storageUnits + classAUnits + classBUnits),
    notes: [
      "무료량은 계정 전체에 한 번 적용합니다. 버킷별 결과의 무료량을 중복 합산하지 마세요.",
      usageKind === "inventory-scenario"
        ? "재고를 한 달 내내 유지하는 시나리오입니다. 생략한 요청 수는 0으로 가정하며 실제 GB-month·요청 사용량이나 최종 청구액이 아닙니다."
        : "입력한 월 사용량으로 계산한 추정입니다. 적용일을 걸치는 요율·계약·세금·크레딧은 별도 확인해야 합니다.",
      "Standard만 계산하며 Infrequent Access·다른 Cloudflare 서비스 비용은 포함하지 않습니다.",
    ],
  };
}

/**
 * 같은 key의 축소를 먼저 완료한다고 가정하지 않고 완료 객체의 보수적 최대 용량을 계산한다.
 * @param {{remoteObjects: Map<string, {size: number}>,
 * uploads?: ReadonlyArray<{key: string, bytes: number}>,
 * hardLimitBytes?: number, warningBytes?: number}} [options] 완전한 재고와 읽기 전용 업로드 계획
 */
export function planR2StorageBudget({
  remoteObjects,
  uploads = [],
  hardLimitBytes = R2_STORAGE_BUDGET_DEFAULTS.hardLimitBytes,
  warningBytes = Math.min(R2_STORAGE_BUDGET_DEFAULTS.warningBytes, hardLimitBytes),
} = {}) {
  safeInteger(hardLimitBytes, "R2 저장 예산", 1);
  safeInteger(warningBytes, "R2 저장 경고 기준", 1);
  if (warningBytes > hardLimitBytes) throw new Error("R2 경고 기준은 저장 예산 이하여야 합니다. 두 바이트 값을 확인하세요.");
  if (!(remoteObjects instanceof Map) || !Array.isArray(uploads)) {
    throw new Error("완전히 조회한 R2 객체 Map과 업로드 계획 배열이 필요합니다. 목록을 다시 조회하세요.");
  }
  let currentBytes = 0;
  for (const [key, object] of remoteObjects) {
    safeKey(key);
    if (!record(object)) throw new Error("R2 객체 메타데이터가 올바르지 않습니다. 목록을 다시 조회하세요.");
    currentBytes = safeAdd(currentBytes, safeInteger(object.size, "R2 객체 크기"));
  }
  let growthBytes = 0, shrinkBytes = 0, uploadBytes = 0, newObjects = 0;
  const seen = new Set();
  for (const upload of uploads) {
    if (!record(upload)) throw new Error("R2 업로드 계획 항목이 올바르지 않습니다. 계획을 다시 생성하세요.");
    const key = safeKey(upload.key);
    if (seen.has(key)) throw new Error("R2 업로드 계획에 중복 키가 있습니다. 중복을 제거한 뒤 다시 계산하세요.");
    seen.add(key);
    const bytes = safeInteger(upload.bytes, "R2 업로드 크기");
    const existing = remoteObjects.get(key);
    const previousBytes = existing?.size ?? 0;
    if (!existing) newObjects += 1;
    uploadBytes = safeAdd(uploadBytes, bytes);
    growthBytes = safeAdd(growthBytes, Math.max(bytes - previousBytes, 0));
    shrinkBytes = safeAdd(shrinkBytes, Math.max(previousBytes - bytes, 0));
  }
  const peakBytes = safeAdd(currentBytes, growthBytes);
  const finalBytes = safeAdd(currentBytes - shrinkBytes, growthBytes);
  const status = peakBytes >= hardLimitBytes ? "blocked" : peakBytes >= warningBytes ? "warning" : "ok";
  return {
    scope: "bucket",
    accountUsageKnown: false,
    accountFreeTierGuaranteed: false,
    currentBytes, finalBytes, peakBytes, growthBytes, shrinkBytes, uploadBytes,
    currentObjects: remoteObjects.size,
    uploadObjects: uploads.length,
    newObjects,
    warningBytes, hardLimitBytes, status,
    notes: [
      "이 예산은 조회한 버킷 범위입니다. 계정 전체 무료량이나 과금 상한을 보장하지 않습니다.",
      "객체 본문의 크기만 합산하며 메타데이터·다른 버킷·진행 중 multipart·목록 조회 후의 동시 쓰기 예약은 포함하지 않습니다.",
      "기존 객체는 자동 삭제하지 않습니다. 축소 교체보다 증가 교체가 먼저 끝나는 순서로 최대 용량을 계산합니다.",
    ],
  };
}

/** 호출자가 명시적으로 예산 차단을 선택한 경로에서만 사용한다. */
export function assertR2StorageBudget(plan) {
  if (!record(plan) || plan.scope !== "bucket" || !["ok", "warning", "blocked"].includes(plan.status)) {
    throw new Error("검증된 R2 버킷 예산 계획이 필요합니다. 전체 목록으로 계획을 다시 계산하세요.");
  }
  safeInteger(plan.peakBytes, "R2 최대 보유량");
  safeInteger(plan.hardLimitBytes, "R2 저장 예산", 1);
  if (plan.status === "blocked" || plan.peakBytes >= plan.hardLimitBytes) {
    throw new Error(`R2 버킷 최대 보유량 ${plan.peakBytes} B가 저장 예산 ${plan.hardLimitBytes} B에 도달했습니다. 업로드 전에 전체 계정 사용량과 예산을 재검토하세요.`);
  }
  return plan;
}

/**
 * REST 목록 한 페이지를 검사한다. seenKeys·seenCursors는 읽기만 하며 호출자가 성공 뒤 갱신한다.
 * 짧은 단일 페이지는 pagination 생략을 허용하지만 가득 찬 페이지의 조용한 종료는 거부한다.
 */
export function validateR2ObjectListPage(body, {
  seenKeys = new Set(), seenCursors = new Set(), pageNumber = 1, maximumPages = 10_000, pageSize = 1_000,
} = {}) {
  safeInteger(pageNumber, "R2 목록 페이지 번호", 1);
  safeInteger(maximumPages, "R2 목록 최대 페이지 수", 1);
  safeInteger(pageSize, "R2 목록 페이지 크기", 1);
  if (pageNumber > maximumPages) throw new Error("R2 목록 페이지 상한을 넘었습니다. 완전한 목록으로 간주하지 말고 조회 범위를 확인하세요.");
  if (!(seenKeys instanceof Set || seenKeys instanceof Map) || !(seenCursors instanceof Set)) {
    throw new Error("R2 목록 중복 검사용 키·cursor 집합이 필요합니다. 새 조회를 시작하세요.");
  }
  if (!record(body) || body.success !== true || !Array.isArray(body.result) || body.result.length > pageSize
    || (body.errors !== undefined && (!Array.isArray(body.errors) || body.errors.length !== 0))) {
    throw new Error("R2 객체 목록 응답이 완전한 성공 형식이 아닙니다. 원문을 출력하지 말고 다시 조회하세요.");
  }
  const info = body.result_info;
  if (info !== undefined && !record(info)) throw new Error("R2 목록 pagination 형식이 올바르지 않습니다. 다시 조회하세요.");
  const truncated = info?.is_truncated, cursor = info?.cursor;
  if (truncated !== undefined && typeof truncated !== "boolean") throw new Error("R2 목록 is_truncated 형식이 올바르지 않습니다. 다시 조회하세요.");
  if (cursor !== undefined && (typeof cursor !== "string" || cursor.length > 4096 || /[\r\n]/u.test(cursor))) {
    throw new Error("R2 목록 cursor 형식이 올바르지 않습니다. 다시 조회하세요.");
  }
  if (cursor && seenCursors.has(cursor)) throw new Error("R2 목록 cursor가 반복되었습니다. 새 조회로 전체 목록을 확인하세요.");
  if (truncated === true && !cursor) throw new Error("R2 목록의 다음 페이지 cursor가 누락되었습니다. 전체 목록을 다시 조회하세요.");
  if (truncated === undefined && !cursor && body.result.length === pageSize) {
    throw new Error("R2 목록이 가득 찼지만 다음 페이지 정보가 없습니다. 전체 목록 완료 여부를 확인하세요.");
  }
  const localKeys = new Set();
  const objects = body.result.map((object) => {
    if (!record(object)) throw new Error("R2 목록 객체 형식이 올바르지 않습니다. 다시 조회하세요.");
    const key = safeKey(object.key);
    if (localKeys.has(key) || seenKeys.has(key)) throw new Error("R2 목록에 중복 객체 키가 있습니다. 전체 목록을 새로 조회하세요.");
    localKeys.add(key);
    const size = typeof object.size === "string" && /^\d+$/u.test(object.size) ? Number(object.size) : object.size;
    safeInteger(size, "R2 목록 객체 크기");
    if (typeof object.etag !== "string" || !object.etag || /[\r\n]/u.test(object.etag)) {
      throw new Error("R2 목록 객체 ETag가 올바르지 않습니다. 목록을 다시 조회하세요.");
    }
    // 미지원·누락 등급을 Standard로 추정하면 무료 저장량을 잘못 적용하므로 unknown으로 남긴다.
    const storageClass = object.storage_class === "Standard" || object.storage_class === "InfrequentAccess"
      ? object.storage_class : "unknown";
    return { key, size, etag: object.etag, storageClass };
  });
  const done = truncated === false || !cursor;
  return { objects, nextCursor: done ? undefined : cursor, done };
}
