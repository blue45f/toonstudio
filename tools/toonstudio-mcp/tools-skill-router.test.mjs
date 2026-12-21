import assert from "node:assert/strict";
import test from "node:test";

import { createToonStudioMcpEngine } from "./server.mjs";

function callRoute(engine, id, args = {}) {
  const res = engine.handleJsonRpcRequest({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name: "studio.skills.route", arguments: args },
  });
  assert.equal(res.error, undefined, `unexpected error: ${JSON.stringify(res.error)}`);
  return res.result.structuredContent;
}

test("studio.skills.route v4.7 멀티턴 priorQuery 문맥 계승·채터 기권·시크릿 마스킹을 검증한다", () => {
  const engine = createToonStudioMcpEngine();
  const fakeSecret = ["ghp", "NeverLeakPriorQuerySecret987654321"].join("_");

  const follow = callRoute(engine, 1, {
    query: "방금 짠 거 렌더링 병목 점검하고 최적화해줘",
    priorQuery: `웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 파이프라인 구현 ${fakeSecret}`,
    topK: 3,
    includePlan: true,
  });
  assert.equal(follow.ok, true);
  assert.equal(follow.inputRedacted, true);
  assert.equal(follow.sessionCarryoverUsed, true);
  assert.equal(follow.skills[0].name, "webgpu-impl-performance");
  assert.equal(JSON.stringify(follow).includes(fakeSecret), false);
  assert.equal(JSON.stringify(follow).includes("/Users/"), false);

  const chatter = callRoute(engine, 2, {
    query: "방금 점심 먹었는데 오늘 저녁 메뉴로 치킨 먹을까 피자 먹을까",
    priorQuery: "웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 파이프라인 구현",
    topK: 3,
  });
  assert.equal(chatter.ok, true);
  assert.equal(chatter.totalMatched, 0);
  assert.equal(chatter.sessionCarryoverUsed, false);
});

test("studio.skills.route v4.7 alreadyLoadedSkills 중복 제외·코드 펜스·서브에이전트 workPackets·연쇄 배치를 검증한다", () => {
  const engine = createToonStudioMcpEngine();

  const dedup = callRoute(engine, 10, {
    query: '```mermaid\nC4Container\nContainer(api, "Studio API", "NestJS")\n```\n수파베이스 드리즐 스키마에 아키텍처 다이어그램이랑 플레이라이트 접근성 검증 붙여줘',
    alreadyLoadedSkills: ["user:postgres-drizzle-migrations", "drizzle-orm-patterns", "supabase-postgres-best-practices"],
    topK: 3,
    includePlan: true,
  });
  assert.equal(dedup.ok, true);
  assert.ok(dedup.dedupedLoadedSkills.includes("postgres-drizzle-migrations"));
  assert.ok(dedup.fencedLangsDetected.includes("mermaid"));
  assert.ok(dedup.codeSignaturesDetected.includes("ast-mermaid-c4-diagram"));
  assert.equal(
    dedup.skills.some((s) => s.name === "postgres-drizzle-migrations" || s.name === "drizzle-orm-patterns"),
    false,
  );
  assert.ok(dedup.skills.some((s) => s.name === "c4-architecture"));
  assert.ok(dedup.skills.some((s) => s.name === "playwright-ux-verification"));
  assert.ok(dedup.activationBundle.workPackets.length >= 2);

  const readOnly = callRoute(engine, 11, {
    query: "코드는 수정하지 말고 현재 변경분에 대해 레드팀 적대적 검증이랑 서비스 완성도 전수 감사만 해줘",
    topK: 2,
    includePlan: true,
  });
  assert.equal(readOnly.phaseLock, "readonly-audit");
  assert.ok(readOnly.activationBundle.workPackets.every((p) => p.readOnlyAudit === true));

  const batched = callRoute(engine, 12, {
    query: "스프린트 3단계 티켓 일괄 라우팅",
    batchQueries: [
      "수파베이스 드리즐 스키마 설계",
      "거기에 웹툰 WebGPU 브러시 셰이더 구현",
      "방금 만든 거 플레이라이트 접근성 검증",
    ],
    chainSession: true,
    topK: 2,
    includePlan: true,
  });
  assert.equal(batched.ok, true);
  assert.equal(batched.batchCount, 3);
  const seen = new Set();
  for (const step of batched.batchResults) {
    assert.ok(step.skills.length >= 1);
    for (const sk of step.skills) {
      assert.equal(seen.has(sk.name), false, `duplicate skill across chained batch: ${sk.name}`);
      seen.add(sk.name);
    }
  }
});

test("studio.skills.route v4.8 대조 보존 범위 게이트·CLI 시그니처·파일 친화도 workPackets 격리 모드를 검증한다", () => {
  const engine = createToonStudioMcpEngine();

  const retentionCli = callRoute(engine, 20, {
    query: "DB 스키마 마이그레이션은 그대로 두고 npx playwright test --project=chromium 접근성 검증돌려줘",
    topK: 2,
    includePlan: true,
  });
  assert.equal(retentionCli.ok, true);
  assert.ok(retentionCli.engine.includes("SKR4+ v4.8"));
  assert.ok(retentionCli.cliUrlSignalsDetected.includes("cli-playwright-test"));
  assert.ok(retentionCli.negatedTargets.includes("스키마"));
  assert.equal(retentionCli.skills[0].name, "playwright-ux-verification");
  assert.equal(
    retentionCli.skills.some((s) => s.name === "postgres-drizzle-migrations"),
    false,
  );

  const disjoint = callRoute(engine, 21, {
    query: "WebGPU WGSL 컴퓨트 셰이더 구현하고 오프라인 PWA 동기화 구현해줘",
    files: "apps/web/src/gpu/brush.wgsl,apps/web/src/storage/opfs-sync.ts",
    topK: 2,
    includePlan: true,
  });
  assert.equal(disjoint.ok, true);
  const pkts = disjoint.activationBundle.workPackets;
  assert.equal(pkts.length, 2);
  assert.ok(pkts.every((p) => p.isolationMode === "disjoint-files"));
  assert.ok(pkts.some((p) => p.scopedFiles.includes("apps/web/src/gpu/brush.wgsl")));
  assert.ok(pkts.some((p) => p.scopedFiles.includes("apps/web/src/storage/opfs-sync.ts")));
});

