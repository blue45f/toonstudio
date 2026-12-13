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
  });

  it("원본 주소나 화면 내용을 남기지 않고 관찰값과 느린 기기 추정치를 따로 집계한다", () => {
    const example = {
      requestedUrl: config.ci.collect.url[1],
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
