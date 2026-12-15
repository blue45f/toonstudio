import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ROOT, parseArguments } from "./check-derived-code-isolation.mjs";
import { createRepository, git, runCli, writeTree } from "./lib/code-structure-gates-test-support.mjs";
import { DERIVED_MODULES, isCleanRoomPolicyNote, isProductSourceFile } from "./lib/derived-code-isolation-policy.mjs";
import {
  BASELINE_SCHEMA, BaselineError, DEFAULT_BASELINE, UsageError, buildBaseline, evaluateRatchet, findBaselineGrowth, tightenBaseline,
  validateBaseline,
} from "./lib/derived-code-isolation-ratchet.mjs";
import { createWorkspaceResolver, listWorkspaceFiles, scanMarkers, scanRepository } from "./lib/derived-code-isolation-scan.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const SCRIPT = fileURLToPath(new URL("./check-derived-code-isolation.mjs", import.meta.url));
const WHOLE_MODULE = "apps/web/src/domains/creator/character-platform/sculpt-workspace/character-shaper-mtoon-uniforms.ts";

const counts = (file, text) => scanMarkers(file, text).counts;

test("SHAPER 를 지목한 주석의 분석 표기와 바이너리 토큰을 세고, 사용자 문구가 아닌 주석은 상표로 세지 않는다", () => {
  const text = [
    "/**",
    " * StudioHORANG SHAPER (v1.05, Assembly-CSharp.dll) 역공학 명세 기반",
    " * `HairData::SetVerticesPosFromControlPoints` (`0x060001c2`) 명세",
    " */",
    "export const spline = 1;",
    "const token = 0x06000236;",
  ].join("\n");
  const { counts: found, lines } = scanMarkers("apps/web/src/a.ts", text);
  assert.deepEqual(found, { "binary-token": 3, "analysis-marker": 2, "brand-text": 0 });
  assert.deepEqual(lines["binary-token"], [2, 3, 6]);
  assert.deepEqual(lines["analysis-marker"], [2, 3]);
});

test("SHAPER 와 무관한 REA 표기와 연달아 붙지 않은 주석은 분석 표기로 세지 않는다", () => {
  const text = [
    "// SHAPER 공개 가이드의 동작을 따른다.",
    "",
    "// REA 정적 분석 근거: CSP 필터 46종(ev_" + "a".repeat(64) + ")",
    "export const filter = 1;",
  ].join("\n");
  assert.deepEqual(counts("apps/web/src/b.ts", text), { "binary-token": 0, "analysis-marker": 0, "brand-text": 0 });
});

test("클린룸 정책만 설명하는 주석은 세지 않지만, 바이너리 표기가 섞이면 정책 주석으로 보지 않는다", () => {
  assert.equal(isCleanRoomPolicyNote("// 클린룸: SHAPER 바이너리·Assembly-CSharp·REA 원장은 보지 않았다."), true);
  assert.equal(isCleanRoomPolicyNote("/* clean-room: we did not read SHAPER binaries (MaterialData::ToggleShader) */"), false);
  assert.equal(isCleanRoomPolicyNote("// SHAPER REA 클린룸 재구현"), false);
  const policy = "// 클린룸: SHAPER 바이너리·Assembly-CSharp·REA 원장은 보지 않았다. 공개 가이드만 근거로 했다.\nexport const x = 1;";
  assert.deepEqual(counts("apps/web/src/c.ts", policy), { "binary-token": 0, "analysis-marker": 0, "brand-text": 0 });
  const disguised = "// clean-room: does not include SHAPER code (`MaterialData::ToggleShader`)\nexport const y = 1;";
  assert.deepEqual(counts("apps/web/src/d.ts", disguised), { "binary-token": 0, "analysis-marker": 1, "brand-text": 0 });
});

test("상표 문구는 문자열·템플릿·JSX 텍스트만 세고 식별자·JSX 주석·자체 기능 이름은 세지 않는다", () => {
  const text = [
    'import { CHARACTER_SHAPER_DESKTOP_QUERY } from "./character-shaper-ui-model";',
    "export function Panel({ x }: { x: string }) {",
    "  const title = `${x} SHAPER 툰`;",
    "  return (",
    '    <div aria-label="SHAPER 식모" data-testid="shaper-badge" title={CHARACTER_SHAPER_DESKTOP_QUERY}>',
    "      {/* NAVER SHAPER 비교 메모 */}",
    "      <span>SHAPER 3정점 튜브 {title}</span>",
    "      <p>Don't stop // HORANG</p>",
    '      <em>{"CHARACTER SHAPER — PREVIEW"}</em>',
    "    </div>",
    "  );",
    "}",
  ].join("\n");
  const { counts: found, lines } = scanMarkers("apps/web/src/Panel.tsx", text);
  assert.deepEqual(found, { "binary-token": 0, "analysis-marker": 0, "brand-text": 4 });
  assert.deepEqual(lines["brand-text"], [3, 5, 7, 8]);
  assert.equal(counts("apps/web/src/e.ts", 'export const id = "com.StudioHORANG.SHAPER";')["brand-text"], 2);
});

test("검사 대상은 apps·packages 의 src 제품 코드이고 시험·픽스처·선언 파일은 뺀다", () => {
  for (const file of [
    "apps/web/src/domains/creator/a.ts", "apps/web/src/b.tsx", "packages/kit/src/c.mjs", "apps/api/src/d.cts",
  ]) assert.equal(isProductSourceFile(file), true, file);
  for (const file of [
    "apps/web/src/a.test.ts", "apps/web/src/a.spec.tsx", "apps/web/src/a.test-fixture.ts", "apps/web/src/a.test-support.ts",
    "apps/web/src/__tests__/a.ts", "apps/web/src/x/__fixtures__/a.ts", "packages/kit/src/testing/a.ts", "apps/web/src/a.d.ts",
    "apps/web/tools/a.ts", "scripts/a.mjs", "docs/a.ts", "apps/web/src/a.json",
  ]) assert.equal(isProductSourceFile(file), false, file);
});

test("금지 export 가져오기를 별칭·상대 경로·워크스페이스 패키지·재수출 경유로 이름 단위로 추적한다", (t) => {
  const root = createRepository(t, {
    "tsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["./apps/web/src/*"] } } }),
    "apps/web/src/derived/whole.ts": "export type WholeType = number;\nexport const wholeThing = 1;\n",
    "apps/web/src/derived/mixed.ts": "export const ownThing = 1;\nexport function derivedThing() { return 2; }\n",
    "apps/web/src/derived/barrel.ts": 'export * from "./mixed";\n',
    "apps/web/src/feature/alias.tsx": 'import { derivedThing } from "@/derived/mixed";\nexport const a = derivedThing();\n',
    "apps/web/src/feature/own.ts": 'import { ownThing } from "../derived/mixed";\nexport const b = ownThing;\n',
    "apps/web/src/feature/via-barrel.ts": 'import { derivedThing as renamed } from "../derived/barrel";\nexport const c = renamed;\n',
    "apps/web/src/feature/own-via-barrel.ts": 'import { ownThing } from "../derived/barrel";\nexport const d = ownThing;\n',
    "apps/web/src/feature/type-only.ts": 'import type { WholeType } from "../derived/whole";\nexport type E = WholeType;\n',
    "apps/web/src/feature/side-effect.ts": 'import "../derived/whole.js";\n',
    "apps/web/src/feature/dynamic.ts": 'export const f = () => import("../derived/mixed");\n',
    "apps/web/src/feature/namespace-own.ts": 'import * as m from "../derived/mixed";\nexport const g = m.ownThing;\n',
    "apps/web/src/feature/namespace-derived.ts": 'import * as m from "../derived/mixed";\nexport const h = m.derivedThing;\n',
    "apps/web/src/feature/consumer.test.ts": 'import { derivedThing } from "../derived/mixed";\nderivedThing();\n',
    "packages/kit/package.json": JSON.stringify({ name: "@acme/kit", exports: { "./sub": "./src/sub/index.ts" } }),
    "packages/kit/src/policy.ts": "export const OWN = 1;\nexport const PRESSURE = 2;\n",
    "packages/kit/src/sub/index.ts": 'export * from "../policy";\nexport const other = 3;\n',
    "apps/web/src/feature/package-derived.ts": 'import { PRESSURE } from "@acme/kit/sub";\nexport const i = PRESSURE;\n',
    "apps/web/src/feature/package-own.ts": 'import { other, OWN } from "@acme/kit/sub";\nexport const j = other + OWN;\n',
  });
  const scan = scanRepository({
    root,
    modules: [
      { path: "apps/web/src/derived/whole.ts", state: "live" },
      { path: "apps/web/src/derived/mixed.ts", state: "live", exports: ["derivedThing"] },
      { path: "packages/kit/src/policy.ts", state: "live", exports: ["PRESSURE", "GONE"] },
      { path: "apps/web/src/derived/removed.ts", state: "deleted" },
    ],
  });
  const importers = (module) => [...(scan.derivedImports.get(module)?.keys() ?? [])].sort();
  assert.deepEqual(importers("apps/web/src/derived/mixed.ts"), [
    "apps/web/src/derived/barrel.ts",
    "apps/web/src/feature/alias.tsx",
    "apps/web/src/feature/dynamic.ts",
    "apps/web/src/feature/namespace-derived.ts",
    "apps/web/src/feature/via-barrel.ts",
  ]);
  assert.deepEqual([...scan.derivedImports.get("apps/web/src/derived/mixed.ts").get("apps/web/src/feature/via-barrel.ts").via], [
    "apps/web/src/derived/barrel.ts",
  ]);
  assert.deepEqual(importers("apps/web/src/derived/whole.ts"), [
    "apps/web/src/feature/side-effect.ts",
    "apps/web/src/feature/type-only.ts",
  ]);
  assert.deepEqual(importers("packages/kit/src/policy.ts"), [
    "apps/web/src/feature/package-derived.ts",
    "packages/kit/src/sub/index.ts",
  ]);
  assert.ok(scan.notices.some((notice) => notice.includes("GONE")), "목록에만 있는 금지 export 는 참고로 알린다");
  assert.ok(!scan.notices.some((notice) => notice.includes("removed.ts")), "지운 모듈이 없으면 알리지 않는다");
});

test("모듈 지정자의 일치 부분을 파일 경로에 그대로 사용하고 패키지 패턴의 각 별표를 채운다", (t) => {
  const root = createRepository(t, {
    "tsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["./apps/web/src/*"] } } }),
    "apps/web/src/calendar$2026.ts": "export const period = 2026;",
    "packages/kit/package.json": JSON.stringify({ name: "@acme/kit", exports: { "./diagrams/*": "./src/*/preview/*.ts" } }),
    "packages/kit/src/layout/preview/layout.ts": "export const preview = true;",
  });
  const { resolve } = createWorkspaceResolver(root, listWorkspaceFiles(root));
  assert.equal(resolve("@/calendar$2026", "apps/web/src/main.ts"), "apps/web/src/calendar$2026.ts");
  assert.equal(resolve("@acme/kit/diagrams/layout", "apps/web/src/main.ts"), "packages/kit/src/layout/preview/layout.ts");
  assert.equal(resolve("@acme/kit/diagrams/absent", "apps/web/src/main.ts"), null);
});

function ratchetRepository(t) {
  const root = createRepository(t, {
    [WHOLE_MODULE]: "export const applyToon = 1;\n",
    "apps/web/src/feature/uses-toon.ts": 'import { applyToon } from "../domains/creator/character-shaper/character-shaper-mtoon-uniforms";\nexport const a = applyToon;\n',
    "apps/web/src/feature/Badge.tsx": "export const Badge = () => <span>SHAPER 배지</span>;\n",
  });
  git(root, ["config", "user.name", "Test Bot"]);
  git(root, ["config", "user.email", "test@example.com"]);
  git(root, ["commit", "--quiet", "--no-verify", "-m", "초기 커밋"]);
  return root;
}

const readBaseline = (root) => JSON.parse(readFileSync(path.join(root, DEFAULT_BASELINE), "utf8"));

test("CLI: 기준선을 한 번 만들고, 새 가져오기·새 상표 문구만 막으며, 줄어든 만큼만 낮춘다", (t) => {
  const root = ratchetRepository(t);
  assert.equal(runCli(SCRIPT, root).status, 2, "기준선이 없으면 환경 오류(2)");

  const init = runCli(SCRIPT, root, ["--init-baseline"]);
  assert.equal(init.status, 0, init.output);
  assert.deepEqual(readBaseline(root).totals, { derivedImports: 1, binaryTokens: 0, analysisMarkers: 0, brandTexts: 1 });
  assert.equal(runCli(SCRIPT, root).status, 0);

  writeTree(root, { "apps/web/src/feature/new-user.ts": 'import { applyToon } from "@/x";\nimport { applyToon as b } from "../domains/creator/character-shaper/character-shaper-mtoon-uniforms";\nexport const c = b;\n' });
  const newImport = runCli(SCRIPT, root);
  assert.equal(newImport.status, 1, newImport.output);
  assert.match(newImport.stdout, /새 위반 1건/u);
  assert.match(newImport.stdout, /new-user\.ts → .*character-shaper-mtoon-uniforms\.ts \(applyToon\)/u);
  rmSync(path.join(root, "apps/web/src/feature/new-user.ts"));

  writeTree(root, { "apps/web/src/feature/Badge.tsx": "export const Badge = () => <span>SHAPER 배지 · SHAPER</span>;\n" });
  const moreBrand = runCli(SCRIPT, root);
  assert.equal(moreBrand.status, 1, moreBrand.output);
  assert.match(moreBrand.stdout, /Badge\.tsx: 기준선 1 → 현재 2 \(1행\)/u);

  writeTree(root, { "apps/web/src/feature/Badge.tsx": "export const Badge = () => <span>툰 배지</span>;\n" });
  const cleaned = runCli(SCRIPT, root);
  assert.equal(cleaned.status, 0, cleaned.output);
  assert.match(cleaned.stdout, /기준선보다 줄어든 항목 1개/u);
  const dryRun = runCli(SCRIPT, root, ["--tighten", "--dry-run"]);
  assert.equal(dryRun.status, 0, dryRun.output);
  assert.equal(readBaseline(root).totals.brandTexts, 1, "--dry-run 은 기준선을 쓰지 않는다");
  assert.equal(runCli(SCRIPT, root, ["--tighten"]).status, 0);
  assert.deepEqual(readBaseline(root).totals, { derivedImports: 1, binaryTokens: 0, analysisMarkers: 0, brandTexts: 0 });
  assert.equal(runCli(SCRIPT, root).status, 0);
});

test("CLI: Git 에 커밋된 기준선보다 늘린 기준선과 기준선 재생성을 거부한다", (t) => {
  const root = ratchetRepository(t);
  assert.equal(runCli(SCRIPT, root, ["--init-baseline"]).status, 0);
  git(root, ["add", "-A"]);
  git(root, ["commit", "--quiet", "--no-verify", "-m", "기준선"]);

  const refused = runCli(SCRIPT, root, ["--init-baseline"]);
  assert.equal(refused.status, 1, refused.output);
  assert.match(refused.stderr, /이미 있습니다/u);

  const grown = readBaseline(root);
  grown.markers["brand-text"]["apps/web/src/feature/Other.tsx"] = 3;
  grown.totals.brandTexts += 3;
  writeFileSync(path.join(root, DEFAULT_BASELINE), `${JSON.stringify(grown, null, 2)}\n`);
  writeTree(root, { "apps/web/src/feature/Other.tsx": 'export const o = ["SHAPER", "SHAPER", "SHAPER"];\n' });
  const growth = runCli(SCRIPT, root);
  assert.equal(growth.status, 1, growth.output);
  assert.match(growth.stderr, /기준선 증가 거부/u);
  assert.match(growth.stderr, /brand-text apps\/web\/src\/feature\/Other\.tsx: 0 → 3/u);
});

test("기준선 형식·평가·낮추기·증가 판정은 순수 함수로 일관된다", () => {
  const scan = {
    productFileCount: 3,
    derivedImports: new Map([["m.ts", new Map([["a.ts", { names: new Set(["x"]), via: new Set() }]])]]),
    markers: {
      "binary-token": new Map([["m.ts", { count: 2, lines: [1, 2] }]]),
      "analysis-marker": new Map(),
      "brand-text": new Map([["a.ts", { count: 1, lines: [4] }]]),
    },
  };
  const baseline = validateBaseline(buildBaseline(scan));
  assert.equal(baseline.schema, BASELINE_SCHEMA);
  assert.deepEqual(baseline.totals, { derivedImports: 1, binaryTokens: 2, analysisMarkers: 0, brandTexts: 1 });
  assert.deepEqual(evaluateRatchet(scan, baseline), { violations: [], tightenable: [] });

  const worse = { ...scan, markers: { ...scan.markers, "brand-text": new Map([["a.ts", { count: 2, lines: [4, 5] }], ["b.ts", { count: 1, lines: [1] }]]) } };
  assert.deepEqual(evaluateRatchet(worse, baseline).violations.map((v) => `${v.rule}:${v.file}:${v.baseline}->${v.current}`), [
    "brand-text:a.ts:1->2", "brand-text:b.ts:0->1",
  ]);
  const better = { ...scan, derivedImports: new Map(), markers: { ...scan.markers, "binary-token": new Map([["m.ts", { count: 1, lines: [1] }]]) } };
  const tightened = tightenBaseline(baseline, better);
  assert.deepEqual(tightened.totals, { derivedImports: 0, binaryTokens: 1, analysisMarkers: 0, brandTexts: 1 });
  assert.deepEqual(findBaselineGrowth(tightened, baseline), []);
  assert.deepEqual(findBaselineGrowth(baseline, tightened), ["가져오기 a.ts → m.ts", "binary-token m.ts: 1 → 2"]);

  assert.throws(() => validateBaseline({ ...buildBaseline(scan), totals: { derivedImports: 9 } }), BaselineError);
  assert.throws(() => validateBaseline({ ...buildBaseline(scan), schema: "x" }), BaselineError);
  assert.throws(() => parseArguments(["--dry-run"]), UsageError);
  assert.throws(() => parseArguments(["--tighten", "--init-baseline"]), UsageError);
});

test("배선: validate:architecture 가 격리 래칫을 진입 그래프 래칫 뒤에 실행하고 커밋된 기준선은 유효하다", () => {
  const packageJson = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(packageJson.scripts["check:derived-code-isolation"], "node scripts/check-derived-code-isolation.mjs");
  const chain = packageJson.scripts["validate:architecture"].split(" && ");
  assert.ok(chain.indexOf("pnpm run check:derived-code-isolation") > chain.indexOf("pnpm run check:studio-eager-graph"));
  assert.doesNotMatch(packageJson.scripts["check:derived-code-isolation"], /--tighten|--init-baseline/u);
  validateBaseline(JSON.parse(readFileSync(path.join(ROOT, DEFAULT_BASELINE), "utf8")));

  const paths = DERIVED_MODULES.map((entry) => entry.path);
  assert.equal(new Set(paths).size, paths.length, "금지 모듈 경로는 한 번씩만 적는다");
  for (const entry of DERIVED_MODULES) {
    assert.ok(["live", "deleted"].includes(entry.state), entry.path);
    if (entry.exports) assert.ok(entry.exports.length > 0 && new Set(entry.exports).size === entry.exports.length, entry.path);
  }
});
