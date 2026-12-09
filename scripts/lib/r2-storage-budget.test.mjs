import assert from "node:assert/strict";

import {
  R2_GB_BYTES,
  R2_STANDARD_PRICING,
  R2_STORAGE_BUDGET_DEFAULTS,
  assertR2StorageBudget,
  estimateStandardMonthlyCost,
  planR2StorageBudget,
  validateR2ObjectListPage,
} from "./r2-storage-budget.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

function remote(entries) {
  return new Map(entries.map(([key, size]) => [key, { size, etag: "확인된 ETag" }]));
}

function page(objects, resultInfo) {
  return {
    success: true,
    result: objects.map(([key, size]) => ({ key, size, etag: "etag" })),
    ...(resultInfo === undefined ? {} : { result_info: resultInfo }),
  };
}

test("십진 GB와 무료량 안 재고는 인상 전후 모두 0달러 시나리오다", () => {
  assert.equal(R2_GB_BYTES, 1_000_000_000);
  for (const storageRateUsdPerGbMonth of [0.015, 0.0185]) {
    const cost = estimateStandardMonthlyCost({ storageGbMonths: 6.25, storageRateUsdPerGbMonth });
    assert.equal(cost.totalUsd, 0);
    assert.equal(cost.roundedStorageGbMonths, 7);
    assert.equal(cost.usageKind, "inventory-scenario");
    assert.equal(cost.freeTierScope, "account");
    assert.equal(cost.invoiceFinal, false);
    assert.match(cost.notes.join(" "), /한 달 내내/u);
  }
});

test("무료 경계 직후 저장은 1 GB·요청은 1백만 단위로 올림한다", () => {
  const free = estimateStandardMonthlyCost({ storageGbMonths: 10, classAOperations: 1_000_000, classBOperations: 10_000_000 });
  assert.equal(free.totalUsd, 0);
  const paid = estimateStandardMonthlyCost({ storageGbMonths: 10.01, classAOperations: 1_000_001, classBOperations: 10_000_001 });
  assert.equal(paid.billableStorageGbMonths, 1);
  assert.equal(paid.billableClassAMillionOperations, 1);
  assert.equal(paid.billableClassBMillionOperations, 1);
  assert.equal(paid.storageUsd, 0.0185);
  assert.equal(paid.classAUsd, 4.5);
  assert.equal(paid.classBUsd, 0.36);
  assert.equal(paid.totalUsd, 4.8785);
});

test("1000 GB 월 사용량에서 계정 무료량 10 GB를 한 번 빼고 기존·새 요율을 계산한다", () => {
  const usage = { storageGbMonths: 1000, classAOperations: 1000, classBOperations: 1_000_000, usageKind: "measured-monthly-usage" };
  const before = estimateStandardMonthlyCost({ ...usage, storageRateUsdPerGbMonth: R2_STANDARD_PRICING.currentStorageUsdPerGbMonth });
  const after = estimateStandardMonthlyCost(usage);
  assert.equal(before.storageUsd, 14.85);
  assert.equal(after.storageUsd, 18.315);
  assert.equal(after.usageKind, "measured-monthly-usage");
  assert.equal(after.invoiceFinal, false);
  assert.match(after.notes.join(" "), /월 사용량/u);
});

test("실측 계산은 A·B를 모두 명시해야 하며 미확인을 0으로 바꾸지 않는다", () => {
  const usage = { storageGbMonths: 6, usageKind: "measured-monthly-usage" };
  for (const extra of [{}, { classAOperations: 0 }, { classBOperations: 0 }]) {
    assert.throws(() => estimateStandardMonthlyCost({ ...usage, ...extra }), /모두 명시/u);
  }
  assert.equal(estimateStandardMonthlyCost({ ...usage, classAOperations: 0, classBOperations: 0 }).totalUsd, 0);
  assert.throws(() => estimateStandardMonthlyCost({ storageGbMonths: 6, classAOperations: null }), /요청 수/u);
  assert.match(estimateStandardMonthlyCost({ storageGbMonths: 6 }).notes.join(" "), /생략한 요청 수는 0/u);
});

test("백만 요청 경계는 큰 안전 정수에서도 한 요청을 잃지 않는다", () => {
  const operations = 9_007_199_000_000_001;
  const result = estimateStandardMonthlyCost({ storageGbMonths: 0, classAOperations: operations });
  assert.equal(result.roundedClassAMillionOperations, 9_007_199_001);
  assert.equal(result.billableClassAMillionOperations, 9_007_199_000);
});

test("잘못된 월 사용량·분수 요청 수·지원하지 않는 요율·과도한 비용 입력을 거부한다", () => {
  for (const storageGbMonths of [NaN, Infinity, -1, "10", null, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => estimateStandardMonthlyCost({ storageGbMonths }), /GB-month/u);
  }
  for (const value of [NaN, Infinity, -1, 0.5, "1", Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => estimateStandardMonthlyCost({ storageGbMonths: 0, classAOperations: value }), /요청 수/u);
    assert.throws(() => estimateStandardMonthlyCost({ storageGbMonths: 0, classBOperations: value }), /요청 수/u);
  }
  assert.throws(() => estimateStandardMonthlyCost({ storageGbMonths: 0, storageRateUsdPerGbMonth: 0.01 }), /Standard/u);
  assert.throws(() => estimateStandardMonthlyCost({ storageGbMonths: 0, usageKind: "최종 청구" }), /계산 근거/u);
  assert.throws(() => estimateStandardMonthlyCost({ storageGbMonths: Number.MAX_SAFE_INTEGER }), /안전한 계산 범위/u);
});

test("같은 key 교체는 차이만 더하고 목록에 남은 과거 배포 객체를 보존한다", () => {
  const current = remote([["유지", 40], ["축소", 50], ["확대", 10], ["이전 배포", 100]]);
  const uploads = [{ key: "축소", bytes: 20 }, { key: "확대", bytes: 35 }, { key: "신규", bytes: 15 }];
  const result = planR2StorageBudget({ remoteObjects: current, uploads });
  assert.equal(result.currentBytes, 200);
  assert.equal(result.growthBytes, 40);
  assert.equal(result.shrinkBytes, 30);
  assert.equal(result.finalBytes, 210);
  assert.equal(result.peakBytes, 240);
  assert.equal(result.uploadBytes, 70);
  assert.equal(result.newObjects, 1);
  assert.equal(current.get("축소").size, 50);
  assert.equal(current.has("이전 배포"), true);
  assert.equal(result.scope, "bucket");
  assert.equal(result.accountUsageKnown, false);
  assert.equal(result.accountFreeTierGuaranteed, false);
  assert.match(result.notes.join(" "), /multipart/u);
});

test("최종량이 예산 미만이어도 증가 교체가 먼저 완료되는 최대 용량으로 차단을 보고한다", () => {
  const result = planR2StorageBudget({
    remoteObjects: remote([["크게 줄임", 6_000_000_000], ["유지", 2_000_000_000]]),
    uploads: [{ key: "크게 줄임", bytes: 1_000_000_000 }, { key: "새 에셋", bytes: 1_300_000_000 }],
  });
  assert.equal(result.finalBytes, 4_300_000_000);
  assert.equal(result.peakBytes, 9_300_000_000);
  assert.equal(result.status, "blocked");
  assert.throws(() => assertR2StorageBudget(result), /저장 예산/u);
});

test("기본 경고·상한은 8.5·9.2 십진 GB이며 경계에서 상태가 바뀐다", () => {
  assert.deepEqual(R2_STORAGE_BUDGET_DEFAULTS, { warningBytes: 8_500_000_000, hardLimitBytes: 9_200_000_000 });
  for (const [size, status] of [[8_499_999_999, "ok"], [8_500_000_000, "warning"], [9_199_999_999, "warning"], [9_200_000_000, "blocked"]]) {
    const result = planR2StorageBudget({ remoteObjects: remote([["에셋", size]]) });
    assert.equal(result.status, status);
    if (status !== "blocked") assert.equal(assertR2StorageBudget(result), result);
  }
});

test("상한을 넘긴 재고의 무증가·축소 계획도 보고하며 명시적 assert에서만 실패한다", () => {
  const result = planR2StorageBudget({ remoteObjects: remote([["에셋", 10_000_000_000]]), uploads: [{ key: "에셋", bytes: 1 }] });
  assert.equal(result.growthBytes, 0);
  assert.equal(result.peakBytes, 10_000_000_000);
  assert.equal(result.finalBytes, 1);
  assert.equal(result.status, "blocked");
  assert.throws(() => assertR2StorageBudget(result), /계정 사용량/u);
});

test("더 작은 명시 예산에 맞게 기본 경고를 조정하고 모순된 명시 기준은 거부한다", () => {
  const result = planR2StorageBudget({ remoteObjects: remote([["에셋", 1]]), hardLimitBytes: 100 });
  assert.equal(result.warningBytes, 100);
  assert.equal(result.hardLimitBytes, 100);
  assert.throws(() => planR2StorageBudget({ remoteObjects: new Map(), hardLimitBytes: 100, warningBytes: 101 }), /경고 기준/u);
  for (const hardLimitBytes of [0, -1, NaN, Infinity, 1.1]) {
    assert.throws(() => planR2StorageBudget({ remoteObjects: new Map(), hardLimitBytes }), /저장 예산/u);
  }
});

test("재고·업로드 중복과 잘못된 크기는 계획 단계에서 거부한다", () => {
  assert.throws(() => planR2StorageBudget({ remoteObjects: [] }), /Map/u);
  for (const size of [NaN, Infinity, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => planR2StorageBudget({ remoteObjects: remote([["에셋", size]]) }), /크기/u);
    assert.throws(() => planR2StorageBudget({ remoteObjects: new Map(), uploads: [{ key: "에셋", bytes: size }] }), /크기/u);
  }
  assert.throws(() => planR2StorageBudget({ remoteObjects: new Map(), uploads: [{ key: "동일", bytes: 1 }, { key: "동일", bytes: 1 }] }), /중복/u);
  assert.throws(() => planR2StorageBudget({ remoteObjects: remote([["줄\n바꿈", 1]]) }), /키 형식/u);
});

test("바이트 합계와 최대 보유량이 안전 정수 범위를 넘으면 계산을 중단한다", () => {
  assert.throws(() => planR2StorageBudget({ remoteObjects: remote([["큰 객체", Number.MAX_SAFE_INTEGER], ["추가", 1]]) }), /바이트 합계/u);
  assert.throws(() => planR2StorageBudget({ remoteObjects: remote([["큰 객체", Number.MAX_SAFE_INTEGER]]), uploads: [{ key: "추가", bytes: 1 }] }), /바이트 합계/u);
  assert.throws(() => assertR2StorageBudget({ scope: "bucket", status: "ok", peakBytes: NaN, hardLimitBytes: 1 }), /최대 보유량/u);
  assert.throws(() => assertR2StorageBudget({ scope: "bucket", status: "ok", peakBytes: 2, hardLimitBytes: 1 }), /저장 예산/u);
});

test("짧은 단일 페이지의 생략 metadata·숫자 문자열·빈 객체를 정상 처리한다", () => {
  assert.deepEqual(validateR2ObjectListPage(page([["에셋", "123"]])), {
    objects: [{ key: "에셋", size: 123, etag: "etag", storageClass: "unknown" }], nextCursor: undefined, done: true,
  });
  assert.equal(validateR2ObjectListPage(page([])).done, true);
  assert.equal(validateR2ObjectListPage(page([["빈 객체", 0]], { is_truncated: false, cursor: "" })).done, true);
});

test("명시된 저장 등급만 유지하며 누락·미지원 등급은 Standard로 추정하지 않는다", () => {
  const storageClasses = ["Standard", "InfrequentAccess", undefined, "향후 새 등급", "STANDARD", null, true];
  const body = {
    success: true,
    result: storageClasses.map((storageClass, index) => ({
      key: `객체-${index}`, size: 1, etag: "etag", storage_class: storageClass,
    })),
  };
  assert.deepEqual(validateR2ObjectListPage(body).objects.map((object) => object.storageClass), [
    "Standard", "InfrequentAccess", "unknown", "unknown", "unknown", "unknown", "unknown",
  ]);
});

test("다음 cursor를 반환하되 호출자의 중복 검사 집합을 변경하지 않는다", () => {
  const seenKeys = new Map([["이전", { size: 1 }]]), seenCursors = new Set(["이전 cursor"]);
  const result = validateR2ObjectListPage(page([["다음", 2]], { is_truncated: true, cursor: "새 cursor" }), { seenKeys, seenCursors });
  assert.equal(result.done, false);
  assert.equal(result.nextCursor, "새 cursor");
  assert.equal(seenKeys.size, 1);
  assert.equal(seenCursors.size, 1);
  assert.equal(validateR2ObjectListPage(page([], { cursor: "중간 빈 페이지" })).done, false);
});

test("가득 찬 페이지는 완료 marker가 있어야 종료하며 빈 페이지라도 다음 cursor를 존중한다", () => {
  const full = Array.from({ length: 1000 }, (_, index) => [`객체-${index}`, 1]);
  assert.throws(() => validateR2ObjectListPage(page(full)), /완료 여부/u);
  assert.equal(validateR2ObjectListPage(page(full, { is_truncated: false })).done, true);
  assert.equal(validateR2ObjectListPage(page([], { is_truncated: true, cursor: "다음" })).nextCursor, "다음");
});

test("불완전한 pagination·cursor 반복·페이지 초과를 거부한다", () => {
  for (const resultInfo of [null, [], { is_truncated: "true" }, { is_truncated: true }, { is_truncated: true, cursor: "" }, { cursor: 1 }, { cursor: "줄\n바꿈" }]) {
    assert.throws(() => validateR2ObjectListPage(page([], resultInfo)), /pagination|truncated|cursor/u);
  }
  assert.throws(() => validateR2ObjectListPage(page([], { cursor: "반복" }), { seenCursors: new Set(["반복"]) }), /반복/u);
  assert.throws(() => validateR2ObjectListPage(page([]), { pageNumber: 3, maximumPages: 2 }), /상한/u);
});

test("목록 내부·페이지 간 중복과 잘못된 크기·오류 응답은 원문 노출 없이 거부한다", () => {
  assert.throws(() => validateR2ObjectListPage(page([["동일", 1], ["동일", 2]])), /중복/u);
  assert.throws(() => validateR2ObjectListPage(page([["동일", 1]]), { seenKeys: new Set(["동일"]) }), /중복/u);
  for (const size of ["-1", "", "1.5", null, true, NaN, Infinity, -1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => validateR2ObjectListPage(page([["에셋", size]])), /크기/u);
  }
  const privateText = "원격 오류에 섞인 비공개 값";
  assert.throws(() => validateR2ObjectListPage({ success: true, result: [], errors: [privateText] }), (error) => !error.message.includes(privateText));
  assert.throws(() => validateR2ObjectListPage({ success: false, result: [] }), /성공 형식/u);
  assert.throws(() => validateR2ObjectListPage({ success: true, result: [{ key: "에셋", size: 1, etag: null }] }), /ETag/u);
});
