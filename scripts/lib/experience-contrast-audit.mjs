import { createRequire } from "node:module";
import path from "node:path";

const NODE_LIMIT = 24;
const CHECK_LIMIT = 4;
export const experienceContrastPolicy = Object.freeze({
  rule: "color-contrast", standard: "WCAG 2 AA",
  normalTextMinimumRatio: 4.5, largeTextMinimumRatio: 3,
  largeTextMinimumSizePx: 24, boldLargeTextMinimumSizePx: 18.6667,
  scope: "requested, visibly open UI only; no document-wide sweep",
  incomplete: "manual review required; not an automated pass",
  numericBoundary: "axe pass alone does not prove every text node meets 4.5:1; retain each measured criterion",
  nodeLimitPerOutcome: NODE_LIMIT, checkLimitPerGroup: CHECK_LIMIT,
});

const text = (value, limit = 500) => typeof value === "string" ? value.slice(0, limit) : null;
function ratio(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?(?::1)?$/u.test(value.trim())) return null;
  return Number.parseFloat(value);
}
function targets(value) {
  return Array.isArray(value) ? value.slice(0, 4).map(item => Array.isArray(item) ? targets(item) : text(item, 500)) : [];
}
function checkFact(check) {
  const data = check.data && typeof check.data === "object" ? check.data : {};
  const measuredRatio = ratio(data.contrastRatio), expectedRatio = ratio(data.expectedContrastRatio);
  const fgColor = text(data.fgColor, 100), bgColor = text(data.bgColor, 100);
  return {
    id: text(check.id, 100), message: text(check.message, 600),
    fgColor, bgColor,
    contrastRatio: measuredRatio, expectedContrastRatio: expectedRatio,
    fontSize: typeof data.fontSize === "number" ? data.fontSize : text(data.fontSize, 120),
    fontWeight: typeof data.fontWeight === "number" ? data.fontWeight : text(data.fontWeight, 120),
    textCriterion: expectedRatio === 4.5 ? "normal-text-4.5" : expectedRatio === 3 ? "large-text-3.0" : "not-reported",
    numericMeasurementAvailable: measuredRatio !== null && measuredRatio >= 1 && expectedRatio !== null && expectedRatio >= 1 && Boolean(fgColor?.trim() && bgColor?.trim()),
    missingData: typeof data.missingData === "string" ? text(data.missingData) : data.missingData === true,
    relatedNodes: (check.relatedNodes || []).slice(0, 3).map(node => ({ target: targets(node.target), html: text(node.html, 300) })),
  };
}
function nodeFact(node) {
  return {
    target: targets(node.target), html: text(node.html, 500), impact: text(node.impact, 40),
    failureSummary: text(node.failureSummary, 1200),
    checks: Object.fromEntries(["any", "all", "none"].map(group => [group, (node[group] || []).slice(0, CHECK_LIMIT).map(checkFact)])),
    omittedChecks: Object.fromEntries(["any", "all", "none"].map(group => [group, Math.max(0, (node[group] || []).length - CHECK_LIMIT)])),
  };
}

/** 원본 분모는 유지하고 DOM/문구 샘플만 제한한다. 빈 결과를 통과로 해석하지 않는다. */
export function compactExperienceContrast(result) {
  if (!["violations", "incomplete", "passes"].every(key => Array.isArray(result?.[key]))) throw new Error("axe 대비 응답 형식이 불완전합니다.");
  const output = { engine: text(result.testEngine?.name, 80), engineVersion: text(result.testEngine?.version, 80), nodeCounts: {}, omittedNodes: {} };
  for (const group of ["violations", "incomplete", "passes"]) {
    const matching = result[group].filter(rule => rule.id === "color-contrast");
    const nodes = matching.flatMap(rule => rule.nodes || []);
    output.nodeCounts[group] = nodes.length;
    output.omittedNodes[group] = Math.max(0, nodes.length - NODE_LIMIT);
    output[group] = nodes.slice(0, NODE_LIMIT).map(nodeFact);
  }
  output.status = output.nodeCounts.violations ? "fail" : output.nodeCounts.incomplete ? "manual-review" : output.nodeCounts.passes ? "pass" : "not-run";
  if (output.status === "not-run") output.reason = "no-applicable-text-result; no contrast measurement proven";
  return output;
}

// 속성·스타일·기하학만 읽는다. selector를 위해 DOM 속성을 추가하지 않는다.
function inspectScope(element) {
  if (element === document.body || element === document.documentElement) return { error: "앱 전체를 대비 검사 범위로 사용할 수 없습니다." };
  const rect = element.getBoundingClientRect();
  let left = Math.max(0, rect.left), top = Math.max(0, rect.top), right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom);
  let reason = element.isConnected ? null : "detached";
  for (let node = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (node.matches("[hidden],[inert],[aria-hidden=true]") || style.display === "none" || ["hidden", "collapse"].includes(style.visibility) || Number(style.opacity) === 0) reason ||= "hidden-or-inert";
    if (node !== element && node.tagName === "DETAILS" && !node.open && !node.querySelector(":scope > summary")?.contains(element)) reason ||= "closed-disclosure";
    if (node !== element) {
      const parent = node.getBoundingClientRect();
      if (/hidden|clip|auto|scroll/u.test(style.overflowX)) { left = Math.max(left, parent.left); right = Math.min(right, parent.right); }
      if (/hidden|clip|auto|scroll/u.test(style.overflowY)) { top = Math.max(top, parent.top); bottom = Math.min(bottom, parent.bottom); }
    }
  }
  if (right <= left || bottom <= top || rect.width <= 0 || rect.height <= 0) reason ||= "outside-visible-viewport";
  const parts = [];
  for (let node = element; node && node.nodeType === Node.ELEMENT_NODE; node = node.parentElement) {
    if (node.id && document.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1) { parts.unshift(`#${CSS.escape(node.id)}`); break; }
    const siblings = node.parentElement ? [...node.parentElement.children].filter(sibling => sibling.localName === node.localName) : [node];
    parts.unshift(`${node.localName}:nth-of-type(${siblings.indexOf(node) + 1})`);
  }
  return { visible: !reason, reason, selector: parts.join(" > "), rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, visibleArea: Math.max(0, right - left) * Math.max(0, bottom - top) };
}

/** 기존 loopback 브라우저의 열린 범위만 검사한다. 외부 요청·UI 동작·초점 변경을 추가하지 않는다. */
export async function auditExperienceContrast({ page, root, scope, label }) {
  const result = { label, requested: Boolean(scope), policy: experienceContrastPolicy, status: "not-run", reason: "snapshot outside requested contrast scope" };
  if (!scope) return result;
  try {
    const url = new URL(page.url());
    if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("대비 검사는 기존 loopback 페이지에서만 실행하세요.");
    const count = await scope.count();
    if (!count) return { ...result, reason: "requested scope missing" };
    if (count !== 1) throw new Error(`대비 검사 범위가 하나가 아닙니다: ${count}`);
    result.scope = await scope.evaluate(inspectScope);
    if (result.scope.error) throw new Error(result.scope.error);
    if (!result.scope.visible) return { ...result, reason: result.scope.reason };
    const AxeBuilder = createRequire(path.join(root, "package.json"))("@axe-core/playwright").default;
    const axe = await new AxeBuilder({ page }).include(result.scope.selector).withRules(["color-contrast"]).analyze();
    delete result.reason;
    return { ...result, ...compactExperienceContrast(axe) };
  } catch (error) {
    return { ...result, status: "error", reason: "contrast audit did not complete", error: String(error.message || error).slice(0, 1200) };
  }
}

/** 기능 성공과 별도로 노출 범위·자동 판정 한계를 집계한다. */
export function summarizeExperienceContrast(observations) {
  const counts = Object.fromEntries(["pass", "fail", "manual-review", "error", "not-run"].map(status => [status, observations.filter(item => item?.status === status).length]));
  const requested = observations.filter(item => item?.requested);
  const nodeCounts = Object.fromEntries(["violations", "incomplete", "passes"].map(group => [group, observations.reduce((sum, item) => sum + (item?.nodeCounts?.[group] || 0), 0)]));
  const unexecuted = requested.filter(item => item.status === "not-run").length;
  const status = counts.fail ? "fail" : counts.error ? "error" : !requested.length || requested.every(item => item.status === "not-run") ? "not-run" : counts["manual-review"] ? "manual-review" : unexecuted ? "partial" : "pass";
  return { policy: experienceContrastPolicy, status, counts, nodeCounts, snapshots: observations.length, requestedSnapshots: requested.length, excludedSnapshots: observations.length - requested.length, requestedNotRun: unexecuted, failed: Boolean(counts.fail || counts.error), manualReviewRequired: counts["manual-review"] > 0 };
}
