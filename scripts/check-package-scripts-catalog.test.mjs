import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
        "verify:core-api-origin": "node scripts/verify-core-api-origin.mjs",
        "deploy:status:origin": "node scripts/verify-core-api-origin.mjs --origin=https://toonstudio-api.onpod.ai",
      },
    },
    "tsconfig.json": { compilerOptions: {} },
    "apps/web/vite.config.ts": "export default {};\n",
    "apps/web/scripts/build.mjs": "console.log('web');\n",
    "apps/app/package.json": {
      name: "@demo/app",
      scripts: { test: "node --test", build: "node scripts/app-build.mjs" },
    },
    "apps/app/scripts/app-build.mjs": "console.log('app');\n",
    "scripts/check.mjs": "console.log('ok');\n",
    "scripts/verify-core-api-origin.mjs": "console.log('ok');\n",
    "scripts/lib/helper.mjs": "export const ok = true;\n",
    "config/policy.json": { version: 1 },
    "config/deployment/environment-contract.json": { profile: "onpod-current" },
    "config/blender/avatar.json": { rig: "orion" },
    "config/env/deploy.env.example": "CLOUDFLARE_ACCOUNT_ID=\n",
    "config/config-catalog.json": {
      schemaVersion: "toonstudio.config-catalog.v1",
      groups: [
        { id: "policy", title: "정책", directory: "config/", directoryPatterns: [] },
        {
          id: "deployment",
          title: "배포",
          directory: "config/deployment/",
          requireExplicitEntries: true,
          directoryPatterns: ["config/deployment/*.json"],
        },
        { id: "blender", title: "블렌더", directory: "config/blender/", directoryPatterns: ["config/blender/*.json"] },
        { id: "env", title: "환경", directory: "config/env/", directoryPatterns: ["config/env/*.env.example"] },
      ],
      entries: [
        { path: "config/config-catalog.json", group: "policy", purpose: "카탈로그", consumers: ["scripts/check.mjs"] },
        { path: "config/policy.json", group: "policy", purpose: "기본 정책", consumers: ["scripts/check.mjs"] },
        {
          path: "config/deployment/environment-contract.json",
          group: "deployment",
          purpose: "환경 계약",
          consumers: ["scripts/check.mjs"],
        },
      ],
    },
    "scripts/script-catalog.json": {
      schemaVersion: "toonstudio.script-catalog.v1",
      categories: [
        {
          id: "core",
          title: "핵심 검증",
          recommendedCommands: ["pnpm run check:catalog", "pnpm verify:all", "pnpm -s run test:app"],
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

test("정상 저장소 픽스처는 카탈로그 무결성 게이트를 위반 0건으로 통과한다", () => {
  const base = minimalValidRepo({
    "config/deployment/secret-lineage-registry.json": { version: 1, secrets: [] },
    "scripts/deploy-secrets-map.mjs": "console.log('map');\n",
  });
  base["config/config-catalog.json"].entries.push({
    path: "config/deployment/secret-lineage-registry.json",
    group: "deployment",
    purpose: "시크릿 계보 원장",
    consumers: ["scripts/deploy-secrets-map.mjs"],
  });
  withTempRepo(base, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, true, JSON.stringify(report.violations));
    assert.deepEqual(report.violations, []);
    assert.match(formatReport(report), /무결성 검증 통과/u);
  });
});

test("P1-1·P1-2·P1-3·P1-8: 퇴역 공급자 변형 우회·워크스페이스 숨김 실행을 차단하고 실행 인자 오탐을 방지한다", () => {
  const base = minimalValidRepo();
  base["package.json"].scripts = {
    ...base["package.json"].scripts,
    "deploy:render": "node scripts/check.mjs",
    "release:render": "node scripts/check.mjs --rel",
    "deploy:render:web": "node scripts/check.mjs --web",
    "deploy:status:origin": "vercel deploy --prod",
    "deploy_vercel": "node scripts/check.mjs --v",
    "db_supabase": "node scripts/check.mjs --s",
    "sneak:npx-vercel": "npx vercel@latest deploy",
    "sneak:dlx-supabase": "pnpm dlx supabase@1 db push",
    "sneak:bin-vercel": "./node_modules/.bin/vercel --prod",
    "sneak:quoted-vercel": "\"vercel\" deploy",
    "sneak:semi-vercel": "vercel;",
    "sneak:npx-neon": "npx neon branches list",
    "sneak:neon-pkg": "npx @neondatabase/cli@1 status",
    "sneak:render-bp": "render blueprint launch",
    "sneak:render-hook": "curl -X POST $RENDER_DEPLOY_HOOK_URL",
    "safe:lineage-args": "node scripts/check.mjs --provider supabase --from vercel",
    "safe:render-rights": "node scripts/check.mjs --rights",
  };
  base["apps/app/package.json"].scripts["sneak:ws-vercel"] = "vercel deploy --prod";

  withTempRepo(base, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, false);
    for (const key of [
      "[deploy:render]", "[release:render]", "[deploy:render:web]", "[deploy:status:origin]",
      "[deploy_vercel]", "[db_supabase]", "[sneak:npx-vercel]", "[sneak:dlx-supabase]",
      "[sneak:bin-vercel]", "[sneak:quoted-vercel]", "[sneak:semi-vercel]",
      "[sneak:npx-neon]", "[sneak:neon-pkg]", "[sneak:render-bp]", "[sneak:render-hook]",
      "apps/app/package.json [sneak:ws-vercel]",
    ]) {
      assert.ok(report.violations.some((v) => v.includes(key)), `미탐지 항목: ${key}\n${report.violations.join("\n")}`);
    }
    assert.equal(report.violations.some((v) => v.includes("[safe:lineage-args]")), false);
    assert.equal(report.violations.some((v) => v.includes("[safe:render-rights]")), false);
  });
});

test("P1-4·P1-5: 상대/중첩/할당 경로·연산자·리다이렉트·cd/-C/--filter 작업 디렉터리·디렉터리 오인·탈출을 정확히 처리한다", () => {
  const base = minimalValidRepo({
    "scripts/dir-as-file.mjs/keep.txt": "not a file\n",
  });
  base["package.json"].scripts = {
    ...base["package.json"].scripts,
    "ok:operators": "(node scripts/check.mjs);node ./scripts/check.mjs",
    "ok:redirects": "node scripts/check.mjs >> docs/out.log 2> docs/err.log >docs/raw.log -o docs/o.json --report docs/r.json",
    "ok:cwd-cd": "cd apps/web && node scripts/build.mjs",
    "ok:cwd-filter-exec": "pnpm --filter @demo/app exec node scripts/app-build.mjs",
    "ok:tsconfig": "tsc -p tsconfig.json",
    "bad:dot-slash": "node ./scripts/missing-rel.mjs",
    "bad:escape": "node scripts/../../outside.mjs",
    "bad:concurrently": "concurrently \"node scripts/check.mjs\" \"node scripts/missing-nested.mjs\"",
    "bad:bash-c": "bash -c 'node scripts/missing-bash.mjs'",
    "bad:assign": "FOO=scripts/missing-env.mjs --import=scripts/missing-import.mjs node scripts/check.mjs",
    "bad:dir-target": "node scripts/dir-as-file.mjs",
    "bad:cd-wrong": "cd apps/web && node scripts/check.mjs",
  };
  withTempRepo(base, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, false);
    for (const okKey of ["[ok:operators]", "[ok:redirects]", "[ok:cwd-cd]", "[ok:cwd-filter-exec]", "[ok:tsconfig]"]) {
      assert.equal(report.violations.some((v) => v.includes(okKey)), false, `오탐 발생: ${okKey} -> ${report.violations.join("\n")}`);
    }
    assert.ok(report.violations.some((v) => v.includes("scripts/missing-rel.mjs")));
    assert.ok(report.violations.some((v) => v.includes("[bad:escape]") && v.includes("탈출")));
    assert.ok(report.violations.some((v) => v.includes("scripts/missing-nested.mjs")));
    assert.ok(report.violations.some((v) => v.includes("scripts/missing-bash.mjs")));
    assert.ok(report.violations.some((v) => v.includes("scripts/missing-env.mjs")));
    assert.ok(report.violations.some((v) => v.includes("scripts/missing-import.mjs")));
    assert.ok(report.violations.some((v) => v.includes("[bad:dir-target]") && v.includes("디렉터리")));
    assert.ok(report.violations.some((v) => v.includes("[bad:cd-wrong]") && v.includes("apps/web/scripts/check.mjs")));
  });
});

test("P1-6·P1-7: pnpm 플래그·필터 셀렉터·빌트인·run build·점 포함 이름·프로토타입 조회를 정확히 검증한다", () => {
  const base = minimalValidRepo();
  base["package.json"].scripts = {
    ...base["package.json"].scripts,
    "build.prod": "node scripts/check.mjs --prod",
    "ok:filter-exec": "pnpm --filter @demo/app exec node scripts/app-build.mjs",
    "ok:filter-pattern": "pnpm --filter @demo/app... --filter \"./apps/*\" --filter !@demo/x build",
    "ok:flags-and-dot": "pnpm -s -w run build.prod && pnpm --filter=@demo/app build && pnpm -F @demo/app run test && pnpm run --filter @demo/app test",
    "ok:bin-fallback": "pnpm vitest && pnpm tsc --noEmit",
    "bad:after-cp-r": "cp -r a b && pnpm run missing:after-r",
    "bad:after-pnpm-r": "pnpm -r build && pnpm run missing:after-pnpm-r",
    "bad:run-missing-build": "pnpm run build",
    "bad:proto-constructor": "pnpm run constructor && pnpm run toString",
    "bad:multi-filter": "pnpm --filter @demo/app --filter @demo/ghost test",
    "bad:dir-missing-script": "pnpm -C apps/app run no-such-script",
  };
  withTempRepo(base, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, false);
    for (const okKey of ["[ok:filter-exec]", "[ok:filter-pattern]", "[ok:flags-and-dot]", "[ok:bin-fallback]"]) {
      assert.equal(report.violations.some((v) => v.includes(okKey)), false, `오탐 발생: ${okKey} -> ${report.violations.join("\n")}`);
    }
    assert.ok(report.violations.some((v) => v.includes("missing:after-r")));
    assert.ok(report.violations.some((v) => v.includes("missing:after-pnpm-r")));
    assert.ok(report.violations.some((v) => v.includes("[bad:run-missing-build]") && v.includes("build")));
    assert.ok(report.violations.some((v) => v.includes("[bad:proto-constructor]") && v.includes("constructor")));
    assert.ok(report.violations.some((v) => v.includes("[bad:proto-constructor]") && v.includes("toString")));
    assert.ok(report.violations.some((v) => v.includes("@demo/ghost")));
    assert.ok(report.violations.some((v) => v.includes("no-such-script")));
  });
});

test("P1-8·P2-9~P2-16: 명시 등록 필수 그룹·중복 JSON 키·심볼릭 링크·정규화·글롭·타입 가드·정합성·공백 중복을 차단한다", () => {
  const base = minimalValidRepo({
    // requireExplicitEntries=true인 deployment 그룹에 미등록 JSON 유입
    "config/deployment/secret-lineage-registry.json": { version: 1 },
    // scripts/ 역방향 누락 디렉터리
    "scripts/untracked-dir/tool.mjs": "console.log(1);\n",
    // 중복 키가 있는 raw package.json + 비문자열 명령 + 공백 변형 중복 명령
    "package.json": `{
      "name": "dup-demo",
      "scripts": {
        "check:catalog": "node scripts/check.mjs",
        "check:catalog": "node scripts/check.mjs",
        "ws:dup1": "node   scripts/check.mjs   --x",
        "ws:dup2": "node scripts/check.mjs --x",
        "bad:obj": { "cmd": "nope" }
      }
    }\n`,
  });
  // P2-10, P2-11, P2-13 위반 추가
  base["config/config-catalog.json"].groups.push(
    { id: "bad-glob", title: "글롭오류", directory: "config/blender/", directoryPatterns: ["config/blender/**/*.json", "config/other/*.json", "config/blender/a?.json", 123] },
  );
  base["config/config-catalog.json"].entries.push(
    { path: "config/./policy.json", group: "policy", purpose: "비정규 중복" },
    {
      path: "config/blender/avatar.json",
      group: "policy",
      purpose: "그룹 소속 불일치",
      consumers: ["scripts/missing-consumer.mjs"],
    },
  );
  base["scripts/script-catalog.json"].categories.push({
    id: "dup-cat",
    title: "중복 진입점",
    recommendedCommands: ["pnpm ghost:bare", "pnpm -s run ghost:flag"],
    entrypoints: ["scripts/check.mjs", 42],
  });
  base["scripts/script-catalog.json"].directories.push(
    { path: "scripts/lib", category: "core", status: "unknown-status", purpose: "중복·상태오류" },
  );

  withTempRepo(base, (root) => {
    // 심볼릭 링크 생성(P2-9)
    symlinkSync(path.join(root, "config/policy.json"), path.join(root, "config/link.json"));

    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.includes("중복 JSON 키 감지 -> scripts.check:catalog")));
    assert.ok(report.violations.some((v) => v.includes("[bad:obj]") && v.includes("문자열이어야")));
    assert.ok(report.violations.some((v) => v.includes("중복 스크립트 명령") && v.includes("ws:dup1")));
    assert.ok(report.violations.some((v) => v.includes("명시 등록 필수 그룹(deployment)") && v.includes("secret-lineage-registry.json")));
    assert.ok(report.violations.some((v) => v.includes("심볼릭 링크 금지: config/link.json")));
    assert.ok(report.violations.some((v) => v.includes("광역 와일드카드(**)")));
    assert.ok(report.violations.some((v) => v.includes("소속 디렉터리(config/blender/)")));
    assert.ok(report.violations.some((v) => v.includes("죽은 패턴(dead pattern)") && v.includes("a?.json")));
    assert.ok(report.violations.some((v) => v.includes("비정규 경로 표기") && v.includes("config/./policy.json")));
    assert.ok(report.violations.some((v) => v.includes("경로 소속과 불일치") && v.includes("config/blender/avatar.json")));
    assert.ok(report.violations.some((v) => v.includes("consumer 경로가 존재하지 않습니다") && v.includes("scripts/missing-consumer.mjs")));
    assert.ok(report.violations.some((v) => v.includes("카테고리 간 중복 진입점")));
    assert.ok(report.violations.some((v) => v.includes("ghost:bare")));
    assert.ok(report.violations.some((v) => v.includes("ghost:flag")));
    assert.ok(report.violations.some((v) => v.includes("status는 active 또는 historical")));
    assert.ok(report.violations.some((v) => v.includes("중복 디렉터리 등록 -> scripts/lib")));
    assert.ok(report.violations.some((v) => v.includes("실제 하위 디렉터리가 directories에 미등록 -> scripts/untracked-dir/")));
  });
});

test("P2-12: 최상위 null 카탈로그나 객체형 id·비문자열 필드가 TypeError 없이 위반 목록으로 보고된다", () => {
  const base = minimalValidRepo({
    "config/config-catalog.json": "null\n",
    "scripts/script-catalog.json": {
      categories: [{ id: { bad: 1 }, title: "객체 id", entrypoints: [null], recommendedCommands: [123] }],
      directories: [null],
    },
  });
  withTempRepo(base, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.includes("최상위 JSON 값이 객체가 아닙니다")));
    assert.ok(report.violations.some((v) => v.includes("올바른 문자열이 아닌 카테고리")));
    assert.ok(report.violations.some((v) => v.includes("directories 항목이 객체가 아닙니다")));
  });
});

test("P2-17·P2-18: --root에 '-' 시작 인자를 거부하고, 심볼릭 링크를 통한 CLI 실행도 정상 작동한다", () => {
  assert.throws(() => parseCliArgs(["--root", "--json"]), /'-'로 시작하지 않는/u);
  assert.throws(() => parseCliArgs(["--root=--json"]), /'-'로 시작하지 않는/u);
  assert.throws(() => parseCliArgs(["--bad-flag"]), /알 수 없는 옵션/u);

  const badCli = spawnSync(process.execPath, [CLI_PATH, "--root", "--json"], { encoding: "utf8" });
  assert.equal(badCli.status, 2);

  withTempRepo(minimalValidRepo(), (root) => {
    const linkCli = path.join(root, "run-gate-link.mjs");
    symlinkSync(CLI_PATH, linkCli);
    const okCli = spawnSync(process.execPath, [linkCli, "--root", root, "--json"], { encoding: "utf8" });
    assert.equal(okCli.status, 0, okCli.stderr);
    const json = JSON.parse(okCli.stdout);
    assert.equal(json.ok, true);
  });
});

test("실제 ToonStudio 저장소가 하드닝된 카탈로그 무결성 게이트를 위반 0건으로 통과한다", () => {
  const report = checkPackageScriptsCatalog({ root: DEFAULT_ROOT });
  assert.equal(report.ok, true, JSON.stringify(report.violations, null, 2));
  assert.deepEqual(report.violations, []);
  assert.ok(report.packageScripts.totalScripts >= 339);
  assert.ok(report.configCatalog.totalJsonFiles >= 25);
  assert.equal(report.scriptCatalog.categories, 6);
  assert.ok(report.scriptCatalog.directories >= 21);
});

test("tsgo 명령과 --tsBuildInfoFile/--tsbuildinfofile 출력 플래그는 오탐 없이 허용된다", () => {
  const repo = minimalValidRepo({
    "package.json": {
      name: "demo-repo",
      scripts: {
        dev: "vite --config apps/web/vite.config.ts",
        preview: "vite preview --config apps/web/vite.config.ts",
        start: "vite preview --config apps/web/vite.config.ts",
        "check:catalog": "node scripts/check.mjs",
        "test:app": "pnpm --filter @demo/app run test",
        "verify:all": "pnpm run check:catalog && pnpm run test:app",
        "check:types": "tsgo -p tsconfig.json --noEmit --tsBuildInfoFile config/missing.tsbuildinfo",
        "check:types-eq": "tsgo -p tsconfig.json --noEmit --tsbuildinfofile=scripts/out.tsbuildinfo",
        "verify:core-api-origin": "node scripts/verify-core-api-origin.mjs",
        "deploy:status:origin": "node scripts/verify-core-api-origin.mjs --origin=https://toonstudio-api.onpod.ai",
      },
      devDependencies: {
        "@typescript/native-preview": "7.0.0-dev.20260707.2",
        vite: "8.0.0",
      },
    },
    "tsconfig.json": "{}\n",
  });
  withTempRepo(repo, (root) => {
    const report = checkPackageScriptsCatalog({ root });
    assert.equal(report.ok, true, JSON.stringify(report.violations, null, 2));
  });
});
