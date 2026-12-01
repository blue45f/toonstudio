import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

import {
  checkPackageScriptsCatalog,
  DEFAULT_ROOT,
  formatReport,
  parseCliArgs,
} from "./check-package-scripts-catalog.mjs";

const CLI_PATH = fileURLToPath(new URL("./check-package-scripts-catalog.mjs", import.meta.url));

function withTempRepo(tree, fn) {
  const dir = mkdtempSync(path.join(tmpdir(), "toonstudio-catalog-gate-"));
  try {
    for (const [relPath, content] of Object.entries(tree)) {
      const abs = path.join(dir, relPath);
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`, "utf8");
    }
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function minimalValidRepo(overrides = {}) {
  return {
    "package.json": {
      name: "demo-repo",
      scripts: {
        dev: "vite --config apps/web/vite.config.ts",
        preview: "vite preview --config apps/web/vite.config.ts",
        start: "vite preview --config apps/web/vite.config.ts",
        "check:catalog": "node scripts/check.mjs",
        "test:app": "pnpm --filter @demo/app run test",
        "verify:all": "pnpm run check:catalog && pnpm run test:app",
        "verify:render-core-origin": "node scripts/verify-origin.mjs",
      },
    },
    "apps/web/vite.config.ts": "export default {};\n",
    "apps/app/package.json": { name: "@demo/app", scripts: { test: "node --test" } },
    "scripts/check.mjs": "console.log('ok');\n",
    "scripts/verify-origin.mjs": "console.log('ok');\n",
    "scripts/lib/helper.mjs": "export const ok = true;\n",
    "config/policy.json": { version: 1 },
    "config/deployment/environment-contract.json": { profile: "onpod-current" },
    "config/config-catalog.json": {
      schemaVersion: "toonstudio.config-catalog.v1",
      groups: [
        { id: "policy", title: "정책", directory: "config/", directoryPatterns: [] },
        { id: "deployment", title: "배포", directory: "config/deployment/", directoryPatterns: ["config/deployment/*.json"] },
      ],
      entries: [
        { path: "config/config-catalog.json", group: "policy", purpose: "카탈로그" },
        { path: "config/policy.json", group: "policy", purpose: "기본 정책" },
        { path: "config/deployment/environment-contract.json", group: "deployment", purpose: "환경 계약" },
      ],
    },
    "scripts/script-catalog.json": {
      schemaVersion: "toonstudio.script-catalog.v1",
      categories: [
        {
          id: "core",
          title: "핵심 검증",
          recommendedCommands: ["pnpm run check:catalog"],
          entrypoints: ["scripts/check.mjs"],
        },
      ],
      directories: [
        { path: "scripts/lib/", category: "core", status: "active", purpose: "공용 모듈" },
      ],
    },
    ...overrides,
  };
}

test("정상 저장소 픽스처는 카탈로그 무결성 게이트를 위반 0건으로 통과하고 하위 패턴 매칭을 지원한다", () => {
  withTempRepo(
    minimalValidRepo({
      // 병렬 트랙에서 추가되는 config/deployment/*.json 파일도 패턴으로 자동 분류·구문 검증된다.
      "config/deployment/secret-lineage-registry.json": { version: 1, entries: [] },
    }),
    (root) => {
      const report = checkPackageScriptsCatalog({ root });
      assert.equal(report.ok, true, JSON.stringify(report.violations));
      assert.deepEqual(report.violations, []);
      assert.equal(report.packageScripts.totalScripts, 7);
      assert.equal(report.configCatalog.totalJsonFiles, 4);
      assert.match(formatReport(report), /무결성 검증 통과/u);
    },
  );
});

test("깨진 로컬 파일 경로·미존재 하위 스크립트·미존재 워크스페이스 스크립트·중복 명령을 차단한다", () => {
  const base = minimalValidRepo();
  base["package.json"].scripts = {
    ...base["package.json"].scripts,
    "broken:file": "node scripts/does-not-exist.mjs",
    "broken:sub": "pnpm run missing:sub:script",
    "broken:ws": "pnpm --filter @demo/app run nonexistent",
    "dup:a": "node scripts/check.mjs --same",
    "dup:b": "node scripts/check.mjs --same",
  };
  withTempRepo(base, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.includes("scripts/does-not-exist.mjs")));
    assert.ok(report.violations.some((v) => v.includes("missing:sub:script")));
    assert.ok(report.violations.some((v) => v.includes("nonexistent")));
    assert.ok(report.violations.some((v) => v.includes("중복 스크립트 명령")));
  });
});

test("퇴역 공급자(Vercel·Render 배포·Supabase·Neon) 스크립트 재유입을 차단하고 활성 origin 헬스체크는 허용한다", () => {
  const base = minimalValidRepo();
  base["package.json"].scripts = {
    ...base["package.json"].scripts,
    "deploy:vercel": "vercel --prod",
    "deploy:render": "render deploy --service api",
    "db:supabase:push": "supabase db push",
    "db:neon:migrate": "neonctl branches list",
    "verify:render-rights": "node scripts/check.mjs --rights",
  };
  withTempRepo(base, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.includes("[deploy:vercel]") && v.includes("Vercel")));
    assert.ok(report.violations.some((v) => v.includes("[deploy:render]") && v.includes("Render")));
    assert.ok(report.violations.some((v) => v.includes("[db:supabase:push]") && v.includes("Supabase")));
    assert.ok(report.violations.some((v) => v.includes("[db:neon:migrate]") && v.includes("Neon")));
    // 그래픽 렌더 용어와 기존 활성 origin 헬스체크는 오탐하지 않는다.
    assert.equal(report.violations.some((v) => v.includes("[verify:render-rights]")), false);
    assert.equal(report.violations.some((v) => v.includes("[verify:render-core-origin]")), false);
  });
});

test("손상된 config JSON, 미등록 루트 config JSON, 삭제된 카탈로그 항목, 깨진 scripts 카탈로그를 탐지한다", () => {
  const base = minimalValidRepo({
    "config/broken.json": "{ invalid json",
    "config/unregistered-root.json": { orphan: true },
  });
  base["config/config-catalog.json"].entries.push({
    path: "config/ghost-entry.json",
    group: "policy",
    purpose: "존재하지 않는 파일",
  });
  base["scripts/script-catalog.json"].categories[0].entrypoints.push("scripts/missing-entry.mjs");
  base["scripts/script-catalog.json"].categories[0].recommendedCommands.push("pnpm run ghost:command");
  base["scripts/script-catalog.json"].directories.push({
    path: "scripts/no-such-dir/",
    category: "core",
    status: "active",
    purpose: "없는 폴더",
  });

  withTempRepo(base, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.includes("config JSON 구문 오류: config/broken.json")));
    assert.ok(report.violations.some((v) => v.includes("루트 config JSON이 카탈로그에 미등록 -> config/unregistered-root.json")));
    assert.ok(report.violations.some((v) => v.includes("존재하지 않는 파일이 등록되어 있습니다 -> config/ghost-entry.json")));
    assert.ok(report.violations.some((v) => v.includes("존재하지 않는 진입점 스크립트 -> scripts/missing-entry.mjs")));
    assert.ok(report.violations.some((v) => v.includes("존재하지 않는 추천 명령 스크립트 -> ghost:command")));
    assert.ok(report.violations.some((v) => v.includes("존재하지 않는 디렉터리 -> scripts/no-such-dir/")));
  });
});

test("CLI 옵션 파싱과 --json 출력 및 종료 코드(0/1/2)가 정확히 동작한다", () => {
  const parsed = parseCliArgs(["--root=/tmp/demo", "--json"]);
  assert.equal(parsed.json, true);
  assert.equal(parsed.root, path.resolve("/tmp/demo"));
  assert.throws(() => parseCliArgs(["--bad-flag"]), /알 수 없는 옵션/u);

  const badCli = spawnSync(process.execPath, [CLI_PATH, "--bad-flag"], { encoding: "utf8" });
  assert.equal(badCli.status, 2);

  withTempRepo(minimalValidRepo(), (root) => {
    const okCli = spawnSync(process.execPath, [CLI_PATH, "--root", root, "--json"], { encoding: "utf8" });
    assert.equal(okCli.status, 0, okCli.stderr);
    const json = JSON.parse(okCli.stdout);
    assert.equal(json.ok, true);
  });

  const broken = minimalValidRepo();
  broken["package.json"].scripts["dead:target"] = "node scripts/missing.mjs";
  withTempRepo(broken, (root) => {
    const failCli = spawnSync(process.execPath, [CLI_PATH, "--root", root], { encoding: "utf8" });
    assert.equal(failCli.status, 1);
    assert.match(failCli.stdout, /무결성 검증 실패/u);
  });
});

test("실제 ToonStudio 저장소가 package.json·config·scripts 카탈로그 무결성 게이트를 위반 0건으로 통과한다", () => {
  const report = checkPackageScriptsCatalog({ root: DEFAULT_ROOT });
  assert.equal(report.ok, true, JSON.stringify(report.violations, null, 2));
  assert.deepEqual(report.violations, []);
  assert.ok(report.packageScripts.totalScripts >= 339);
  assert.ok(report.configCatalog.totalJsonFiles >= 25);
  assert.equal(report.scriptCatalog.categories, 6);
  assert.equal(report.scriptCatalog.directories, 20);
});
