import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  verifyCodeScanningAndDependabotHardening,
  verifySecurityAdvisoryExceptions,
} from "./verify-security-advisory-exceptions.mjs";

const roots = [];

function fixture(auditConfig) {
  const root = mkdtempSync(join(tmpdir(), "toonstudio-advisory-"));
  roots.push(root);
  writeFileSync(join(root, "pnpm-workspace.yaml"), JSON.stringify({ packages: ["."], auditConfig }));
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("security advisory audit coverage", () => {
  it.each([undefined, {}, { ignoreGhsas: [] }, { ignoreCves: [] }])(
    "accepts audits without excluded findings: %j", (auditConfig) => {
      expect(verifySecurityAdvisoryExceptions({ root: fixture(auditConfig) })).toEqual({ ignoredGhsas: [] });
    },
  );

  it.each([
    { ignoreGhsas: ["GHSA-qwww-vcr4-c8h2"] },
    { ignoreCves: ["CVE-2026-0000"] },
    { ignoreGhsas: "GHSA-qwww-vcr4-c8h2" },
    { ignoreGhsas: null },
  ])("rejects hidden advisories or malformed exclusions: %j", (auditConfig) => {
    expect(() => verifySecurityAdvisoryExceptions({ root: fixture(auditConfig) }))
      .toThrow("Security advisory exceptions are not permitted");
  });

  it("enforces Dependabot (#113, #114, #116~#119, #124, #127, #153~#157, #181, #182) and CodeQL (#131~#171) hardening invariants on the repository", () => {
    expect(verifyCodeScanningAndDependabotHardening()).toEqual({
      verifiedOverrides: 11,
      brandFilmZodVersion: "4.6.7",
    });
  });

  const scannerPaths = ["scripts/osv-scanner.toml", "services/creator-inference/osv-scanner.toml"];
  function scannerFixture(relativePath, contents) {
    const root = fixture(undefined);
    const path = join(root, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
    return root;
  }

  it.each(scannerPaths)("rejects active scanner suppressions in %s", (relativePath) => {
    for (const contents of [
      '[[IgnoredVulns]]\nid = "GHSA-test"\n',
      '[["IgnoredVulns"]]\nid = "GHSA-test"\n',
      'IgnoredVulns = [{ id = "GHSA-test" }]\n',
      "'IgnoredVulns'.id = \"GHSA-test\"\n",
    ]) {
      expect(() => verifySecurityAdvisoryExceptions({ root: scannerFixture(relativePath, contents) }))
        .toThrow(`Security advisory exceptions are not permitted: ${relativePath}.`);
    }
  });

  it.each(scannerPaths)("allows unrelated scanner settings and comments in %s", (relativePath) => {
    const root = scannerFixture(relativePath, "# [[IgnoredVulns]]\n[PackageOverrides]\n");
    expect(verifySecurityAdvisoryExceptions({ root })).toEqual({ ignoredGhsas: [] });
  });

  it("keeps the actual repository audit configurations unsuppressed", () => {
    expect(verifySecurityAdvisoryExceptions()).toEqual({ ignoredGhsas: [] });
  });

  it("loads eslint-plugin-react-compiler cleanly under zod 4.6.7 via the zod/v3 CJS compatibility shim", async () => {
    await import("./eslint-react-compiler-zod-v3-compat.mjs");
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const reactCompilerPlugin = require("eslint-plugin-react-compiler");
    expect(reactCompilerPlugin?.rules?.["react-compiler"]).toBeDefined();
  });
});
