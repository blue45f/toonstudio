import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { publicRenderCost } from "../lib/public-page-render-cost.mjs";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const config = JSON.parse(readFileSync(path.join(repoRoot, "lighthouserc.json"), "utf8"));
const workflow = readFileSync(
  path.join(repoRoot, ".github/workflows/lighthouse-ci.yml"),
  "utf8",
);
const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));

/**
 * Build-free contract for Lighthouse CI telemetry. The lab run itself needs a
 * production build plus Chrome, so it lives in the workflow; this suite pins
 * public URLs, warning-only metrics, a dev-only CLI, and local report storage.
 */
describe("lighthouse CI telemetry contract", () => {
  it("measures only the public surfaces already used as CWV probe paths", () => {
    expect(config.ci.collect.url).toEqual([
      "http://127.0.0.1:4173/",
      "http://127.0.0.1:4173/discover",
    ]);
    expect(config.ci.collect.url.join(" ")).not.toMatch(/studio|account|admin/);
    expect(config.ci.collect.numberOfRuns).toBe(3);
    expect(config.ci.collect.startServerCommand).toContain("vite preview");
  });

  it("keeps CWV thresholds informational so lab variance cannot block release", () => {
    const assertions = config.ci.assert.assertions;
    expect(assertions["largest-contentful-paint"]).toEqual([
      "warn",
      { aggregationMethod: "median-run", maxNumericValue: 2500 },
    ]);
    expect(assertions["cumulative-layout-shift"]).toEqual([
      "warn",
      { aggregationMethod: "median-run", maxNumericValue: 0.1 },
    ]);
    // Lighthouse has no lab INP audit; TBT remains a warning-only proxy.
    // Field INP is owned by the web-vitals beacon.
    expect(assertions["total-blocking-time"]).toEqual([
      "warn",
      { aggregationMethod: "median-run", maxNumericValue: 200 },
    ]);
  });

  it("keeps reports local to the CI run (filesystem upload, no LHCI server)", () => {
    expect(config.ci.upload).toEqual({
      outputDir: ".lighthouseci",
      target: "filesystem",
    });
  });

  it("숨김 폴더에서도 공개 브라우저 보고서와 목록만 보존한다", () => {
    expect(workflow).toContain("include-hidden-files: true");
    expect(workflow.trim().split("\n").map((line) => line.trim()).filter((line) => line.startsWith(".lighthouseci"))).toEqual([
      ".lighthouseci/*.report.html", ".lighthouseci/*.report.json", ".lighthouseci/manifest.json",
    ]);
    expect(workflow).toContain("printPublicRenderCosts");
    expect(workflow).toContain("retention-days: 14");
  });

  it("원본 주소나 화면 내용을 남기지 않고 관찰값과 느린 기기 추정치를 따로 집계한다", () => {
    const example = {
      requestedUrl: config.ci.collect.url[1],
      configSettings: { throttlingMethod: "simulate" },
      audits: {
        metrics: { details: { items: [{ observedFirstContentfulPaint: 201.7, observedLargestContentfulPaint: 623.3 }] } },
        "first-contentful-paint": { numericValue: 1541.2 },
        "largest-contentful-paint": { numericValue: 4097.9 },
        "lcp-breakdown-insight": { details: { items: [
          { type: "table" }, { type: "node", snippet: '<img src="/private" alt="private">' },
        ] } },
        "cumulative-layout-shift": { numericValue: 0.04119 },
        "network-requests": { details: { items: [
          { resourceType: "Font", transferSize: 1024, url: "/private" },
          { resourceType: "Script", transferSize: 1024 },
          { resourceType: "Script", transferSize: 2048 },
        ] } },
        "mainthread-work-breakdown": { details: { items: [{ group: "scriptEvaluation", duration: 269.7 }] } },
      },
    };
    const summary = publicRenderCost(example);
    expect(summary).toMatchObject({
      page: "discover", observedFcpMs: 202, simulatedFcpMs: 1541, layoutShift: 0.0412,
      largestKind: "image", observedLcpMs: 623, simulatedLcpMs: 4098, blockingMs: null, evaluateMs: 270,
      resources: { Font: { count: 1, kib: 1 }, Script: { count: 2, kib: 3 } },
    });
    const oldAudit = (snippet) => publicRenderCost({
      requestedUrl: example.requestedUrl,
      audits: { "largest-contentful-paint-element": { details: { items: [{ node: { snippet } }] } } },
    });
    expect(oldAudit("<h1>private</h1>")?.largestKind).toBe("heading");
    expect(oldAudit("<private-card>")?.largestKind).toBeNull();
    expect(JSON.stringify(summary)).not.toMatch(/private|127\.0\.0\.1/u);
    expect(publicRenderCost({ requestedUrl: config.ci.collect.url[0] })).toMatchObject({ page: "home", observedLcpMs: null, layoutShift: null, observedFcpMs: null, simulatedFcpMs: null });
    expect(publicRenderCost({ ...example, requestedUrl: example.requestedUrl + "?q=private" })).toBeNull();
  });

  it("측정 누락·오류·잘못된 항목을 0개 요청이나 0ms 처리 시간으로 바꾸지 않는다", () => {
    const report = (audits, extra = {}) => publicRenderCost({
      requestedUrl: config.ci.collect.url[0], audits, ...extra,
    });
    const missing = report({});
    expect(missing.resources.Script).toEqual({ count: null, kib: null });
    expect(missing.resources.Font).toEqual({ count: null, kib: null });
    expect(missing.evaluateMs).toBeNull();
    expect(missing.renderMs).toBeNull();

    for (const audit of [
      { details: { items: {} } },
      { details: { items: [null] } },
      { scoreDisplayMode: "error", details: { items: [] } },
      { errorMessage: "audit unavailable", details: { items: [] } },
    ]) {
      const result = report({ "network-requests": audit, "mainthread-work-breakdown": audit });
      expect(result.resources.Script).toEqual({ count: null, kib: null });
      expect(result.evaluateMs).toBeNull();
    }
    const incomplete = report({
      "network-requests": { details: { items: [{ resourceType: "Script" }, { resourceType: "Font", transferSize: 0 }] } },
      "mainthread-work-breakdown": { details: { items: [{ group: "scriptEvaluation", duration: -1 }] } },
      "largest-contentful-paint": { numericValue: -1 },
      "total-blocking-time": { errorMessage: "unavailable", numericValue: 0 },
      "largest-contentful-paint-element": {
        scoreDisplayMode: "error", details: { items: [{ node: { snippet: "<img src='/private'>" } }] },
      },
    });
    expect(incomplete.resources.Script).toEqual({ count: 1, kib: null });
    expect(incomplete.resources.Font).toEqual({ count: 1, kib: 0 });
    expect(incomplete.evaluateMs).toBeNull();
    expect(incomplete.auditedLcpMs).toBeNull();
    expect(incomplete.blockingMs).toBeNull();
    expect(incomplete.largestKind).toBeNull();

    const failed = report({
      "largest-contentful-paint": { numericValue: 2000 },
      "network-requests": { details: { items: [] } },
    }, { runtimeError: { code: "NO_FCP" } });
    expect(failed.auditedLcpMs).toBeNull();
    expect(failed.resources.Script).toEqual({ count: null, kib: null });
  });

  it("정상 관찰에서 실제로 비어 있는 요청·작업과 0 CLS는 0으로 유지한다", () => {
    const result = publicRenderCost({
      requestedUrl: config.ci.collect.url[0],
      audits: {
        "network-requests": { details: { items: [] } },
        "mainthread-work-breakdown": { details: { items: [] } },
        "cumulative-layout-shift": { numericValue: 0 },
      },
    });
    expect(Object.values(result.resources)).toEqual(Array.from({ length: 4 }, () => ({ count: 0, kib: 0 })));
    expect(result.evaluateMs).toBe(0);
    expect(result.compileMs).toBe(0);
    expect(result.renderMs).toBe(0);
    expect(result.layoutShift).toBe(0);
  });

  it.each(["devtools", "provided", undefined])("%s 측정값을 모의 LCP로 표시하지 않고 측정 시각·조건을 남긴다", (throttlingMethod) => {
    const result = publicRenderCost({
      requestedUrl: config.ci.collect.url[1],
      fetchTime: "2026-12-14T08:00:00.000Z",
      lighthouseVersion: "13.6.0",
      configSettings: {
        formFactor: "mobile", throttlingMethod,
        throttling: { rttMs: 150, throughputKbps: 1638.4, cpuSlowdownMultiplier: 4 },
        screenEmulation: { width: 412, height: 823, deviceScaleFactor: 1.75 },
      },
      audits: { "largest-contentful-paint": { numericValue: 2340.5 } },
    });
    expect(result.auditedLcpMs).toBe(2341);
    expect(result.simulatedLcpMs).toBeNull();
    expect(result.measurement).toEqual({
      measuredAt: "2026-12-14T08:00:00.000Z", lighthouseVersion: "13.6.0",
      formFactor: "mobile", throttlingMethod: throttlingMethod ?? null,
      rttMs: null, throughputKbps: null, cpuSlowdownMultiplier: throttlingMethod === "devtools" ? 4 : null,
      viewportWidth: 412, viewportHeight: 823, deviceScaleFactor: 1.75,
    });
  });

  it("에뮬레이션을 끈 화면의 설정 폭을 실제 측정 기기 크기로 보고하지 않는다", () => {
    const result = publicRenderCost({
      requestedUrl: config.ci.collect.url[0],
      configSettings: { screenEmulation: { disabled: true, width: 412, height: 823, deviceScaleFactor: 1.75 } },
    });
    expect(result.measurement).toMatchObject({ viewportWidth: null, viewportHeight: null, deviceScaleFactor: null });
  });

  it("installs @lhci/cli as a dev-only dependency and exposes one autorun script", () => {
    expect(pkg.devDependencies["@lhci/cli"]).toBe("0.16.1");
    expect(pkg.dependencies?.["@lhci/cli"]).toBeUndefined();
    expect(pkg.scripts["lhci:autorun"]).toBe(
      "lhci autorun --config=lighthouserc.json",
    );
  });

  it("runs autorun on pull requests after building the candidate bundle", () => {
    expect(workflow).toContain("pull_request:");
    expect(workflow).toContain("pnpm run build:bundle");
    expect(workflow).toContain("pnpm run lhci:autorun");
    expect(workflow.indexOf("pnpm run build:bundle")).toBeLessThan(
      workflow.indexOf("pnpm run lhci:autorun"),
    );
    expect(workflow).toContain("actions/upload-artifact");
  });
});
