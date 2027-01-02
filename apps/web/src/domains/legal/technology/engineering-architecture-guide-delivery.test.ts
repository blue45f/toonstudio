import { readdirSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { ARCHITECTURE_DELIVERY_SECTIONS } from "./engineering-architecture-guide-delivery";

/**
 * 아키텍처 해설 · 만들고 지키는 구조(8~12번) 구간이 화면에 내보내는 구조 수치를 코드·설정과 대조한다.
 * 구간의 일반 계약(길이·경로·도감 id·도식)은 engineering-architecture-guide-content.test.ts 가 검사하므로 여기서는 수치만 본다.
 *
 * 규칙: 구조를 이루는 상수(앱·패키지 개수, 승인 SHA 자릿수, 프로토콜 버전, CI 필수 잡 수 …)만 정확히 대조한다.
 * 정리가 진행되며 해마다 달라지는 수치(래칫 상한, 시나리오 수 등)는 구간 안에서 "2026-10-08 기준"으로 날짜를 달고 여기서는 고정하지 않는다.
 * 읽는 파일은 모두 apps·packages·config·scripts·e2e·.github·render.yaml 안에 있다(docs·assets 는 읽지 않는다: 부분 체크아웃 호환).
 */

const read = (path: string): string => readFileSync(path, "utf8");

const directoriesIn = (path: string): string[] =>
  readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules")
    .map((entry) => entry.name);

/** `const NAME = [ "a", "b" ]` 꼴 배열에서 따옴표 항목을 센다. */
const quotedItems = (source: string, pattern: RegExp): string[] => {
  const block = pattern.exec(source)?.[1];
  if (block === undefined) throw new Error(`배열을 찾지 못함: ${pattern}`);
  return [...block.matchAll(/["']([^"']+)["']/gu)].map((match) => match[1] as string);
};

const sectionOf = (id: string) => {
  const found = ARCHITECTURE_DELIVERY_SECTIONS.find((section) => section.id === id);
  if (!found) throw new Error(`구간이 없음: ${id}`);
  return found;
};

const factValues = (id: string): string[] => (sectionOf(id).facts ?? []).map((fact) => fact.value);
const diagramText = (id: string): string => JSON.stringify(sectionOf(id).diagram);
const hint = "구간의 수치를 코드에 맞게 고치세요(engineering-architecture-guide-delivery-*.ts)";

describe("아키텍처 해설 · 만들고 지키는 구조 구간", () => {
  it("번호 8~12 와 id·묶음이 고정이다", () => {
    expect(ARCHITECTURE_DELIVERY_SECTIONS.map((section) => [section.number, section.id, section.group])).toEqual([
      [8, "monorepo-layout", "delivery"],
      [9, "build-and-ship", "delivery"],
      [10, "front-back-alignment", "delivery"],
      [11, "quality-gates", "delivery"],
      [12, "ai-assisted-dev", "delivery"],
    ]);
  });

  it("도식 종류를 섞어 쓴다(계층·그래프·순서도·계층·그래프)", () => {
    expect(ARCHITECTURE_DELIVERY_SECTIONS.map((section) => section.diagram.kind)).toEqual([
      "layers",
      "graph",
      "sequence",
      "layers",
      "graph",
    ]);
  });

  it(`monorepo-layout: 앱 7개·공유 패키지 15개·래칫 규칙 17개가 저장소와 같다 — ${hint}`, () => {
    const apps = directoriesIn("apps");
    const packages = directoriesIn("packages");
    const ratchetKeys = Object.keys(JSON.parse(read("config/architecture-boundary-ratchet.json")) as Record<string, number>);
    expect(apps).toHaveLength(7);
    expect(packages).toHaveLength(15);
    expect(packages).toEqual(expect.arrayContaining(["product-tour-film", "toonstudio-cli"]));
    expect(ratchetKeys).toHaveLength(17);
    expect(factValues("monorepo-layout")).toEqual(expect.arrayContaining(["7", "15", "17"]));
    const text = diagramText("monorepo-layout");
    expect(text).toContain("앱 7개");
    expect(text).toContain("공유 패키지 15개");
    expect(text).toContain("경계 래칫 17개 규칙");
    // 작업공간이 앱·패키지·교차 앱 시험을 한 곳에 묶는다.
    const workspace = read("pnpm-workspace.yaml");
    for (const glob of ["apps/*", "packages/*", "tests/integration/*"]) expect(workspace).toContain(glob);
  });

  it(`monorepo-layout: 앱 사이 6방향 import 와 계약 패키지의 환경 전용 import 는 0으로 고정이다 — ${hint}`, () => {
    const ratchet = JSON.parse(read("config/architecture-boundary-ratchet.json")) as Record<string, number>;
    for (const key of ["webToAdmin", "webToApi", "adminToWeb", "adminToApi", "apiToWeb", "apiToAdmin", "contractsToApps", "contractsForbiddenImport"]) {
      expect(ratchet[key], key).toBe(0);
    }
    const boundaries = read("scripts/validate-app-boundaries.mjs");
    for (const forbidden of ["react", "react-dom", "@nestjs/", "express", "socket.io", "node:"]) {
      expect(boundaries).toContain(`"${forbidden}"`);
    }
  });

  it(`build-and-ship: CI core 필수 잡 10개·회귀 샤드 5개·SHA 40자리·실행 명령 6개·자동 배포 꺼진 Render 서비스 2개 — ${hint}`, () => {
    const ci = read(".github/workflows/ci.yml");
    expect(quotedItems(ci, /const required = \[([^\]]*)\]/u)).toEqual(["lint", "typecheck", "typecheck-coverage", "static", "serial", "a11y", "build", "database", "vello", "assisted-ui"]);
    expect(quotedItems(read("scripts/ci-core-regression-shards-impl.mjs"), /SHARD_NAMES = Object\.freeze\(\[([^\]]*)\]/u)).toHaveLength(5);

    const deploy = read("scripts/deploy-cloudflare-static.mjs");
    expect(deploy).toContain("[0-9a-f]{40}");
    expect(deploy).toContain("TOONSPECTRUM_APPROVED_MAIN_SHA");
    // 실제 명령 배열만 평가한다. 명령을 실행하거나 배포 모듈을 import하지 않는다.
    const buildDecision = /const effectiveSkipBuild = [^;]+;/u.exec(deploy)?.[0];
    const pipeline = /const pipelineCommands = (\[[\s\S]*?\n {0,2}\]);/u.exec(deploy)?.[1];
    if (!buildDecision || !pipeline) throw new Error("정적 웹 배포의 빌드 판정·명령 배열이 없습니다.");
    expect(deploy).toContain('if (!skipBuild && !forceBuild && mode === "production" && productionHead)');
    for (const [skipBuild, reusable] of [[false, false], [true, false], [false, true]]) {
      const labels: unknown = runInNewContext(`${buildDecision}\n(${pipeline}).map(command => command.label)`, {
        skipBuild, autoReusedDist: { reusable }, baseChildEnvironment: {}, staticCatalogSource: "static",
        mode: "dry-run", skipR2Sync: true, useLocalOAuth: false, effectiveUseLocalOAuth: false,
        oauthChildEnvironment: undefined, publishEnvironment: undefined,
        oldWorkerIsolation: false, routeVariables: [],
      });
      expect(labels).toEqual([
        "static-rules-check",
        ...(skipBuild || reusable ? ["verify-static-csp", "verify-static-headers"] : ["build", "prepare-static-assets"]),
        "verify-service-worker", "sync-r2-dry-run", "wrangler-dry-run",
      ]);
      expect(labels).toHaveLength(6);
    }

    expect(read("render.yaml").match(/autoDeployTrigger:\s*"off"/gu)).toHaveLength(2);

    expect(factValues("build-and-ship")).toEqual(["10", "40", "6", "2"]);
    const text = `${diagramText("build-and-ship")}${JSON.stringify(sectionOf("build-and-ship").steps)}`;
    expect(text).toContain("10개 잡");
    expect(text).toContain("40자리");
  });

  it(`front-back-alignment: SHA 40자리·buildId 12자·프로토콜 버전 8(웹 쪽 선언)이 코드와 같다 — ${hint}`, () => {
    const shaGates = [
      "scripts/deploy-cloudflare-static.mjs",
      ".github/workflows/production-database-migrations.yml",
      ".github/workflows/api-container-release.yml",
    ];
    for (const path of shaGates) expect(read(path), path).toContain("{40}");

    expect(read("apps/web/src/app/service-worker/studio-service-worker-precache-plan.ts")).toContain(".slice(0, 12)");

    // API 쪽 선언·z.literal·CSRF 가져오기는 앱 사이를 가로지르는 단언이라 tests/integration/web-api/domains/legal/technology 의 api-facts 시험이 맡는다.
    expect(/STUDIO_CRDT_PROTOCOL_VERSION = (\d+) as const/u.exec(read("apps/web/src/domains/creator/live/studio-crdt-protocol.ts"))?.[1]).toBe("8");
    expect(read("tests/integration/api-web/api/modules/creator/studio-live.protocol.test.ts")).toContain(
      "expect(protocol.STUDIO_CRDT_PROTOCOL_VERSION).toBe(BROWSER_STUDIO_CRDT_PROTOCOL_VERSION)",
    );

    expect(factValues("front-back-alignment")).toEqual(["40", "12", "8"]);
  });

  it("front-back-alignment: '같은 SHA 로 묶여 있다'는 단정은 오해 방지 문구(pitfall)에서만 쓴다", () => {
    const { pitfall, ...rest } = sectionOf("front-back-alignment");
    expect(pitfall?.ko).toContain("말하면 안 됩니다");
    expect(JSON.stringify(rest)).not.toMatch(/SHA 로 묶/u);
    expect(JSON.stringify(rest)).not.toMatch(/bound by the same SHA/iu);
  });

  it(`quality-gates: 잡 10개·규칙 17개·새 파일 줄 수 상한·접근성 시나리오가 설정과 같다 — ${hint}`, () => {
    // 새 파일 줄 수 상한은 기준선 한 곳(scripts/source-file-size-baseline.json 의 limit)에만 있다. 구간이 말한 값(한·영)이 그 값과 같아야 한다.
    const sizeLimit = (JSON.parse(read("scripts/source-file-size-baseline.json")) as { limit: number }).limit;
    expect(Number.isInteger(sizeLimit) && sizeLimit > 0).toBe(true);
    const gateText = JSON.stringify(sectionOf("quality-gates"));
    expect(gateText).toContain(`새 파일 ${sizeLimit.toLocaleString("en-US")}줄`);
    expect(gateText).toContain(`${sizeLimit.toLocaleString("en-US")}-line new files`);
    expect(gateText).toContain("scripts/check-source-file-size.mjs");
    // CI core 의 typecheck 잡이 의존성 설치 전에 이 래칫을 돌린다.
    expect(read(".github/workflows/ci.yml")).toContain("run: node scripts/check-source-file-size.mjs");
    const spec = read("e2e/a11y-smoke.spec.ts");
    expect(quotedItems(spec, /DESKTOP_A11Y_ROUTES = \[([^\]]*)\]/u)).toHaveLength(11);
    expect(quotedItems(spec, /MOBILE_A11Y_ROUTES = \[([^\]]*)\]/u)).toHaveLength(4);
    // 라우트 반복 2곳, 독립 상호작용 4곳, CSS 모드별 2곳: 11 + 4 + 4 + (3 × 2) = 25.
    expect(spec.match(/^\s*test\(/gmu)).toHaveLength(8);
    expect(quotedItems(spec, /for \(const mode of \[([^\]]*)\]/u)).toEqual(["desktop", "touch", "contrast"]);
    expect(spec.split("for (const mode of")[1]?.match(/^\s*test\(/gmu)).toHaveLength(2);
    expect(spec.match(/await assertNoBlockingViolations\(/gu)).toHaveLength(3);
    const accessibilityFact = sectionOf("quality-gates").facts?.find((fact) => fact.source === "e2e/a11y-smoke.spec.ts");
    expect(accessibilityFact?.value).toBe(String(11 + 4 + 4 + 3 * 2));
    expect(accessibilityFact?.label.ko).toContain("그중 axe 16");
    const source = JSON.parse(read("config/architecture-source-ratchet.json")) as { lintStrictMaxWarnings: number };
    expect(Number.isInteger(source.lintStrictMaxWarnings) && source.lintStrictMaxWarnings >= 0).toBe(true);
    expect(read("package.json")).toContain(`--max-warnings=${source.lintStrictMaxWarnings}`);
    expect(factValues("quality-gates")).toEqual(expect.arrayContaining(["10", "17", "5"]));
    // 번들 바이트·청크 수는 기록만 하고(상한 없음, 42a1c01c) 구조 계약만 막는다. CI build 잡이 이 검사를 돌린다.
    const bundleCheck = read("scripts/check-studio-bundle.mjs");
    expect(bundleCheck).toContain("bundle size ratchet: disabled");
    expect(bundleCheck).toContain("bundle-baseline.json");
    expect(read(".github/workflows/ci.yml")).toContain("pnpm run check:studio-bundle");
    // 병합을 막는 잡 목록이 구간 설명과 같다.
    expect(read(".github/workflows/ci.yml")).toContain("needs: [lint, typecheck, typecheck-coverage, static, serial, a11y, build, database, vello, assisted-ui]");
  });

  it(`ai-assisted-dev: 하네스 필수 파일 26개·AGENTS.md 9개(루트 1 + 하위 8)·어댑터 5개가 코드와 같다 — ${hint}`, () => {
    const harness = read("scripts/agent-harness.mjs");
    const required = quotedItems(harness, /const REQUIRED_FILES = \[([^\]]*)\]/u);
    const adapters = quotedItems(harness, /const ADAPTER_FILES = \[([^\]]*)\]/u);
    expect(required).toHaveLength(26);
    expect(required.filter((path) => path.endsWith("AGENTS.md"))).toHaveLength(9);
    expect(adapters).toHaveLength(5);
    expect(factValues("ai-assisted-dev")).toEqual(["26", "1 + 8", "5", "10"]);
    // 한글 커밋 제목 규칙이 commitlint 에 연결되어 있다.
    expect(read("commitlint.config.cjs")).toContain('"subject-korean": [2, "always"]');
  });
});
