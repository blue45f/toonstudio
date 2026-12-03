/**
 * 바이너리 유래 코드 격리 래칫 — 기준선 형식 · 평가 · 낮추기 · 이력 대조(순수 계산).
 *
 * 기준선은 도입 시점의 현황이다. 검사는 기준선에 없는 가져오기와 기준선보다 많아진 표기를 막고,
 * 기준선은 `--tighten` 으로 줄어든 만큼만 낮출 수 있다. Git 의 기준선(merge-base · origin/main · HEAD)보다
 * 늘어난 기준선은 거부한다.
 */
import { compareText } from "./derived-code-isolation-scan.mjs";
import { MARKER_RULES } from "./derived-code-isolation-policy.mjs";

export const BASELINE_SCHEMA = "toonstudio.derived-code-isolation-ratchet/1";
export const DEFAULT_BASELINE = "config/derived-code-isolation-ratchet.json";
export const POLICY_REF = "docs/reports/shaper-cleanroom-gap-analysis-2026-11-30.md (G07)";

const BASELINE_NOTE = "scripts/check-derived-code-isolation.mjs 의 기준선이다. 금지 목록은 scripts/lib/derived-code-isolation-policy.mjs 에 있다. "
  + "derivedImports 는 바이너리 유래 export 를 가져오는 제품 파일, markers 는 파일별 표기 수다. 이 값은 늘릴 수 없고 "
  + "정리한 뒤 `node scripts/check-derived-code-isolation.mjs --tighten` 으로만 낮춘다.";

export class UsageError extends Error {}
export class BaselineError extends Error {}
export class RefusedError extends Error {}

const sortedObject = (entries) => Object.fromEntries([...entries].sort((left, right) => compareText(left[0], right[0])));

function totalsOf(derivedImports, markers) {
  const sum = (record) => Object.values(record).reduce((total, value) => total + value, 0);
  return {
    derivedImports: Object.values(derivedImports).reduce((total, importers) => total + importers.length, 0),
    binaryTokens: sum(markers["binary-token"]),
    analysisMarkers: sum(markers["analysis-marker"]),
    brandTexts: sum(markers["brand-text"]),
  };
}

function assemble(derivedImports, markers) {
  return {
    schema: BASELINE_SCHEMA,
    note: BASELINE_NOTE,
    policyRef: POLICY_REF,
    totals: totalsOf(derivedImports, markers),
    derivedImports,
    markers,
  };
}

/** 스캔 결과 → 기준선 JSON 객체(키 정렬, 0 은 빼고 기록). */
export function buildBaseline(scan) {
  const derivedImports = sortedObject([...scan.derivedImports]
    .filter(([, rows]) => rows.size > 0)
    .map(([module, rows]) => [module, [...rows.keys()].sort(compareText)]));
  const markers = Object.fromEntries(MARKER_RULES.map((rule) => [
    rule, sortedObject([...scan.markers[rule]].map(([file, { count }]) => [file, count])),
  ]));
  return assemble(derivedImports, markers);
}

/** 기준선 JSON 검증. 형식이 틀리면 BaselineError. */
export function validateBaseline(raw, label = "기준선") {
  const fail = (message) => { throw new BaselineError(`${label} 형식 오류: ${message}`); };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("JSON 객체가 아닙니다.");
  if (raw.schema !== BASELINE_SCHEMA) fail(`schema 는 "${BASELINE_SCHEMA}" 여야 합니다(받은 값: ${JSON.stringify(raw.schema)}).`);
  const derivedImports = raw.derivedImports;
  if (!derivedImports || typeof derivedImports !== "object" || Array.isArray(derivedImports)) fail("derivedImports 는 객체여야 합니다.");
  for (const [module, importers] of Object.entries(derivedImports)) {
    if (!Array.isArray(importers) || importers.some((file) => typeof file !== "string" || file.length === 0)) {
      fail(`derivedImports["${module}"] 는 파일 경로 배열이어야 합니다.`);
    }
    if (new Set(importers).size !== importers.length) fail(`derivedImports["${module}"] 에 중복 경로가 있습니다.`);
  }
  const markers = raw.markers;
  if (!markers || typeof markers !== "object" || Array.isArray(markers)) fail("markers 는 객체여야 합니다.");
  for (const rule of MARKER_RULES) {
    const counts = markers[rule];
    if (!counts || typeof counts !== "object" || Array.isArray(counts)) fail(`markers["${rule}"] 가 없습니다.`);
    for (const [file, count] of Object.entries(counts)) {
      if (!Number.isInteger(count) || count < 1) fail(`markers["${rule}"]["${file}"] 는 1 이상의 정수여야 합니다.`);
    }
  }
  const extraRules = Object.keys(markers).filter((rule) => !MARKER_RULES.includes(rule));
  if (extraRules.length > 0) fail(`알 수 없는 표기 규칙: ${extraRules.join(", ")}`);
  const expected = totalsOf(derivedImports, markers);
  if (JSON.stringify(raw.totals) !== JSON.stringify(expected)) {
    fail(`totals 가 본문과 다릅니다(기록 ${JSON.stringify(raw.totals)} · 계산 ${JSON.stringify(expected)}).`);
  }
  return assemble(
    sortedObject(Object.entries(derivedImports).map(([module, importers]) => [module, [...importers].sort(compareText)])),
    Object.fromEntries(MARKER_RULES.map((rule) => [rule, sortedObject(Object.entries(markers[rule]))])),
  );
}

/**
 * 현재 스캔을 기준선과 비교한다.
 * violations: 기준선에 없는 가져오기 · 기준선보다 많은 표기. tightenable: 기준선보다 줄어든 항목.
 */
export function evaluateRatchet(scan, baseline) {
  const violations = [];
  const tightenable = [];
  for (const [module, rows] of [...scan.derivedImports].sort((left, right) => compareText(left[0], right[0]))) {
    const known = new Set(baseline.derivedImports[module] ?? []);
    for (const [importer, row] of [...rows].sort((left, right) => compareText(left[0], right[0]))) {
      if (known.has(importer)) continue;
      violations.push({
        rule: "derived-import", file: importer, module, names: [...row.names].sort(compareText), via: [...row.via].sort(compareText),
      });
    }
  }
  for (const [module, importers] of Object.entries(baseline.derivedImports)) {
    const rows = scan.derivedImports.get(module);
    for (const importer of importers) if (!rows?.has(importer)) tightenable.push({ rule: "derived-import", file: importer, module });
  }
  for (const rule of MARKER_RULES) {
    const recorded = baseline.markers[rule];
    for (const [file, { count, lines }] of [...scan.markers[rule]].sort((left, right) => compareText(left[0], right[0]))) {
      const allowed = recorded[file] ?? 0;
      if (count > allowed) violations.push({ rule, file, baseline: allowed, current: count, lines });
    }
    for (const [file, allowed] of Object.entries(recorded)) {
      const current = scan.markers[rule].get(file)?.count ?? 0;
      if (current < allowed) tightenable.push({ rule, file, baseline: allowed, current });
    }
  }
  return { violations, tightenable };
}

/** 줄어든 항목만 반영한 새 기준선(늘어난 항목은 그대로 위반으로 남는다). */
export function tightenBaseline(baseline, scan) {
  const derivedImports = sortedObject(Object.entries(baseline.derivedImports)
    .map(([module, importers]) => [module, importers.filter((importer) => scan.derivedImports.get(module)?.has(importer))])
    .filter(([, importers]) => importers.length > 0));
  const markers = Object.fromEntries(MARKER_RULES.map((rule) => [rule, sortedObject(Object.entries(baseline.markers[rule])
    .map(([file, allowed]) => [file, Math.min(allowed, scan.markers[rule].get(file)?.count ?? 0)])
    .filter(([, count]) => count > 0))]));
  return assemble(derivedImports, markers);
}

/** current 가 reference 보다 늘어난 항목(이력 대조용). */
export function findBaselineGrowth(current, reference) {
  const growth = [];
  for (const [module, importers] of Object.entries(current.derivedImports)) {
    const known = new Set(reference.derivedImports[module] ?? []);
    for (const importer of importers) if (!known.has(importer)) growth.push(`가져오기 ${importer} → ${module}`);
  }
  for (const rule of MARKER_RULES) {
    for (const [file, count] of Object.entries(current.markers[rule])) {
      const allowed = reference.markers[rule][file] ?? 0;
      if (count > allowed) growth.push(`${rule} ${file}: ${allowed} → ${count}`);
    }
  }
  return growth;
}

/** 스캔 결과 요약(출력용). */
export function summarizeScan(scan) {
  const sum = (rule) => [...scan.markers[rule].values()].reduce((total, { count }) => total + count, 0);
  return {
    productFiles: scan.productFileCount,
    derivedImports: [...scan.derivedImports.values()].reduce((total, rows) => total + rows.size, 0),
    binaryTokens: sum("binary-token"),
    analysisMarkers: sum("analysis-marker"),
    brandTexts: sum("brand-text"),
  };
}
