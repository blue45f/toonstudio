#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parse as parseYaml } from "yaml";

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * GHSA-qwww-vcr4-c8h2 now correctly lists React Router 7.18.2 as patched.
 * The temporary metadata exception is retired: audits must report every
 * advisory, including development dependencies and low-severity findings.
 */
export function verifySecurityAdvisoryExceptions({ root = REPOSITORY_ROOT } = {}) {
  const workspace = parseYaml(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8"));
  const ignored = Object.entries(workspace?.auditConfig ?? {}).filter(([key, value]) =>
    key.startsWith("ignore") && (!Array.isArray(value) || value.length > 0),
  );
  if (ignored.length > 0) {
    throw new Error(
      `Security advisory exceptions are not permitted: ${ignored.map(([key]) => key).join(", ")}.`,
    );
  }
  for (const relativePath of ["scripts/osv-scanner.toml", "services/creator-inference/osv-scanner.toml"]) {
    const path = join(root, relativePath);
    if (!existsSync(path)) continue;
    const activeLines = readFileSync(path, "utf8").split(/\r?\n/u)
      .map((line) => line.trim()).filter((line) => !line.startsWith("#"));
    // Standard table, array-of-tables, quoted-key and inline-array forms.
    // Other scanner settings and comments remain permitted.
    if (activeLines.some((line) => /^(?:\[\[?\s*)?["']?IgnoredVulns["']?\s*(?:\]|=|\.)/u.test(line))) {
      throw new Error(`Security advisory exceptions are not permitted: ${relativePath}.`);
    }
  }
  return Object.freeze({ ignoredGhsas: Object.freeze([]) });
}

/**
 * Dependabot(#113, #114, #116~#119, #124, #127, #153~#157) 및 CodeQL(#131~#171) 보안 경고 수정이
 * 회귀하지 않도록 핵심 핀과 정적 소독 불변식을 함께 검증한다.
 */
export function verifyCodeScanningAndDependabotHardening({ root = REPOSITORY_ROOT } = {}) {
  const workspace = parseYaml(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8"));
  const overrides = workspace?.overrides ?? {};
  const requiredOverrides = {
    multer: ">=2.5.0",
    undici: "7.30.1",
    "fast-uri@>=3.0.0 <3.1.9": "3.1.9",
    "protobufjs@<=7.6.5": "7.6.6",
    "css-what@<8.1.0": "8.1.0",
    "body-parser@>=1.0.0 <1.20.9": "1.20.9",
    "body-parser@>=2.0.0 <2.4.0": "2.4.0",
    "zod@<4.6.6": "4.6.7",
    tar: "^8.2.2",
    "minimatch@>=4 <11": "11.0.31",
    "minimatch@>=11.0.0 <11.0.25": "11.0.31",
    "glob@>=9.0.0 <15.0.14": "15.0.14",
    ws: ">=8.23.2",
    "js-yaml@>=4.0.0 <4.3.3": "4.3.3",
  };
  for (const [key, expected] of Object.entries(requiredOverrides)) {
    if (String(overrides[key]) !== String(expected)) {
      throw new Error(
        `Security override regression for ${key}: expected ${String(expected)}, found ${String(overrides[key])}.`,
      );
    }
  }

  const brandFilmLock = JSON.parse(
    readFileSync(join(root, "tools/media/brand-film/package-lock.json"), "utf8"),
  );
  const brandFilmZodVersion = brandFilmLock?.packages?.["node_modules/zod"]?.version ?? "";
  if (brandFilmZodVersion !== "4.6.7") {
    throw new Error(
      `brand-film zod lockfile regression: expected 4.6.7, found ${String(brandFilmZodVersion)}.`,
    );
  }
  const promoRenderLock = JSON.parse(
    readFileSync(join(root, ".github/ci-tools/promo-render/package-lock.json"), "utf8"),
  );
  for (const [label, lock] of [
    ["brand-film", brandFilmLock],
    ["promo-render", promoRenderLock],
  ]) {
    const wsVersion = lock?.packages?.["node_modules/ws"]?.version ?? "";
    if (wsVersion !== "8.23.4") {
      throw new Error(`${label} ws lockfile regression: expected 8.23.4, found ${String(wsVersion)}.`);
    }
    const jsYamlVersion = lock?.packages?.["node_modules/js-yaml"]?.version ?? "";
    if (jsYamlVersion !== "4.3.3") {
      throw new Error(`${label} js-yaml lockfile regression: expected 4.3.3, found ${String(jsYamlVersion)}.`);
    }
  }

  const userAiStore = readFileSync(
    join(root, "apps/web/src/shared/ai/user-ai-store.ts"),
    "utf8",
  );
  if (userAiStore.includes('.includes("api.anthropic.com")')) {
    throw new Error("CodeQL #171 regression: user-ai-store.ts must use isAnthropicBaseUrl instead of substring includes.");
  }

  const canonEditor = readFileSync(
    join(root, "apps/web/src/domains/creator/ai/canon/StudioCharacterCanonEditor.tsx"),
    "utf8",
  );
  if (canonEditor.includes('getElementById("canon-shaper-url")')) {
    throw new Error("CodeQL #131 regression: StudioCharacterCanonEditor.tsx must not read uncontrolled DOM text via getElementById.");
  }

  return Object.freeze({
    verifiedOverrides: Object.keys(requiredOverrides).length,
    brandFilmZodVersion,
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifySecurityAdvisoryExceptions();
  verifyCodeScanningAndDependabotHardening();
  process.stdout.write("Verified that no security advisories are excluded from the audit.\n");
}
