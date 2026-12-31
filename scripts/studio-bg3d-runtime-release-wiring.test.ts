import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const read = (path: string) => readFileSync(require.resolve(path), "utf8");
const scripts = (JSON.parse(read("../package.json")) as {
  scripts: Record<string, string>;
}).scripts;

const workflow = read("../.github/workflows/nightly-qa.yml");

describe("배경 편집기의 WebGPU 브라우저 검증", () => {
  it("routes the release alias to the strict production gate, not the skippable dev suite", () => {
    expect(scripts["verify:studio-bg3d-webgpu-rotation"]).toBe(
      "STUDIO_BG3D_WEBGPU_GIZMO=1 playwright test --config=config/playwright/playwright.bg3d-runtime.config.ts",
    );
    expect(workflow)
      .toContain("pnpm run verify:studio-bg3d-webgpu-rotation");
  });

  it("preserves the original optional developer command separately", () => {
    expect(scripts["verify:studio-bg3d-webgpu-rotation:dev"]).toBe(
      "STUDIO_BG3D_WEBGPU_GIZMO=1 playwright test e2e/studio-3d-visual-verification.spec.ts --grep 'WebGPU 기즈모 연속 회전'",
    );
  });

  it("retains first-attempt visual failure traces without retrying or changing the guest scenario", () => {
    const config = read("../playwright.config.ts");
    expect(config).toContain("retries: 0");
    expect(config).toContain("expect: { timeout: 30_000 }");
    expect(scripts["verify:studio-3d-visual"]).toBe(
      "playwright test e2e/studio-3d-visual-verification.spec.ts --trace=retain-on-failure",
    );
    expect(workflow).toMatch(/studio-3d-visual\|xvfb-run[^\n]* pnpm run verify:studio-3d-visual\s*$/mu);
    expect(workflow).toMatch(/name: Preserve logs, screenshots, traces and browser evidence[\s\S]*?if: always\(\)[\s\S]*?test-results\//u);
  });

  it("collects desktop and fresh mobile guest direct entry under the same 30-second visual gate", () => {
    const spec = read("../e2e/studio-3d-visual-verification.spec.ts");
    expect(spec).toContain('session: info.tags.includes("@guest-render") ? null : TEST_CREATOR_SESSION');
    expect(spec).toContain('page.goto("/studio/bg3d", { waitUntil: "domcontentloaded" })');
    expect(spec).toContain('dialog.filter({ visible: true }).or(entry).first()).toBeVisible({ timeout: 30_000 })');
    expect(spec).toContain('storageState: { cookies: [], origins: [] }');
    expect(spec).toContain('viewport: { width: 390, height: 844 }');
    expect(spec).toContain("isMobile: true");
    expect(spec).toContain("hasTouch: true");
    expect(spec).toContain('test("3D 배경 편집기가 실제 3D 프레임을 그린다", { tag: "@guest-render" }');
    expect(spec).toContain('test("3D 배경 모바일 첫 직접 진입에서 실제 프레임을 그린다", { tag: "@guest-render" }');
    expect(spec.match(/await openGuestBg3dDirect\(page, testInfo\)/gu)).toHaveLength(2);
    expect(spec).toContain('await webgl.click()');
    expect(spec).toContain('guest-bg3d-entry-diagnostics');
  });

  it("keeps the exhaustive gate read-only and requires a real browser result", () => {
    expect(workflow).toContain("contents: read");
    expect(workflow).not.toContain("contents: write");
    expect(workflow).not.toContain("continue-on-error: true");
    expect(workflow).toContain("pnpm run verify:studio-bg3d-webgpu-rotation");
    expect(workflow).toContain("set -euo pipefail");
    expect(workflow).toContain("local status=${PIPESTATUS[0]}");
    expect(workflow).toContain('if [[ -s "$output_dir/failures.txt" ]]');
    expect(workflow).toMatch(/bg3d-webgpu-rotation\|xvfb-run[^\n]* pnpm run verify:studio-bg3d-webgpu-rotation\s*$/mu);
    expect(workflow).toMatch(/if \[\[ -s "\$output_dir\/failures\.txt" \]\]; then[\s\S]*?exit 1/u);
  });
});
