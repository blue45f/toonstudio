import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { verifyEarlyHintsLive, verifyEarlyHintsOffline } from "./verify-early-hints.mts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fixtureRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "verify-early-hints-"));
  for (const relative of [
    "apps/web/public/_headers",
    "apps/web/public/i18n/studio/ko.json",
    "config/http-response-headers.json",
    "config/studio-wasm-artifacts.json",
    "scripts/build-static-catalog.ts",
  ]) {
    cpSync(path.join(ROOT, relative), path.join(root, relative), { recursive: true });
  }
  return root;
}

describe("verify:early-hints", () => {
  it("현재 저장소의 경로별 힌트·COOP/COEP 계약은 위반 0건이다", () => {
    const report = verifyEarlyHintsOffline();
    expect(report.violations).toEqual([]);
    expect(report.checkedRoutes).toEqual(expect.arrayContaining(["/studio", "/draw-app", "/search", "/discover", "/ranking"]));
  });

  it("정적 _headers에서 /draw-app/* 격리 헤더가 빠지면 잡아낸다", () => {
    const root = fixtureRoot();
    try {
      expect(verifyEarlyHintsOffline({ root }).violations).toEqual([]);
      const file = path.join(root, "apps/web/public/_headers");
      const broken = readFileSync(file, "utf8").replace(
        /\/draw-app\/\*\n {2}Cross-Origin-Opener-Policy: same-origin\n/u,
        "/draw-app/*\n",
      );
      writeFileSync(file, broken);
      expect(verifyEarlyHintsOffline({ root }).violations).toContain(
        "apps/web/public/_headers /draw-app/*: cross-origin-opener-policy: same-origin 누락",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("빌드 산출물 검사에서 preload 대상이 없으면 404 preload로 보고한다", () => {
    const root = fixtureRoot();
    try {
      const violations = verifyEarlyHintsOffline({ root, dist: "dist-missing" }).violations;
      expect(violations.some((violation) => violation.includes("/data/catalog/manifest.json"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("배포 실측 모드는 Link·COOP/COEP 누락을 경로별로 보고한다", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const pathname = new URL(String(input)).pathname;
      const headers = new Headers({ "content-type": "text/html" });
      const core = '</wasm/studio-wasm64-drawing-core.wasm>; rel=preload; as=fetch; type="application/wasm"; crossorigin';
      if (pathname === "/draw-app") headers.set("link", core);
      if (pathname === "/studio") {
        const korean = '</i18n/studio/ko.json>; rel=preload; as=fetch; type="application/json"; crossorigin';
        headers.set("link", [core, korean].join(", "));
        headers.set("cross-origin-opener-policy", "same-origin");
        headers.set("cross-origin-embedder-policy", "credentialless");
      }
      return new Response("<!doctype html>", { headers });
    });
    const report = await verifyEarlyHintsLive({ origin: "https://www.toonstudio.cloud", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(report.violations).toContain("/search: 배포 응답 Link에 /data/catalog/manifest.json 없음(103 Early Hints 미생성)");
    expect(report.violations).toContain("/discover: 배포 응답 Link에 /data/home.json 없음(103 Early Hints 미생성)");
    expect(report.violations).toContain("/ranking: 배포 응답 Link에 /data/ranking/popular-all.json 없음(103 Early Hints 미생성)");
    expect(report.violations).toContain("/ranking: 배포 응답 Link에 /data/catalog/manifest.json 없음(103 Early Hints 미생성)");
    expect(report.violations.some((violation) => violation.startsWith("/: "))).toBe(false);
    expect(report.violations.filter(message => message.startsWith("/draw-app: 배포 응답 Link"))).toEqual([
      "/draw-app: 배포 응답 Link에 /i18n/studio/ko.json 없음(103 Early Hints 미생성)",
    ]);
    expect(report.violations).toContain("/draw-app: 배포 응답 cross-origin-embedder-policy=(없음) (기대 credentialless)");
    expect(report.violations).toContain("/draw-app: 배포 응답 cross-origin-opener-policy=(없음) (기대 same-origin)");
    expect(report.violations.some((violation) => violation.startsWith("/studio:"))).toBe(false);
  });
});
