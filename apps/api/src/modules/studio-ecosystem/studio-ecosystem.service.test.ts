import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { StudioEcosystemController } from "./studio-ecosystem.controller";
import { StudioEcosystemEventsService } from "./studio-ecosystem-events.service";
import { StudioEcosystemService } from "./studio-ecosystem.service";

const OWNER = "user-real-owner";

/** 상태 파일로 프로비저닝한 배정만 있는 서비스를 만든다. */
function provisionedService(
  assignments: readonly Record<string, unknown>[],
  extraState: Record<string, unknown> = {},
): { service: StudioEcosystemService; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-eco-"));
  const snapshotPath = join(dir, "state.json");
  writeFileSync(
    snapshotPath,
    JSON.stringify({ assignments, ...extraState }),
    "utf8",
  );
  const prevEnv = process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE;
  process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE = snapshotPath;
  try {
    return {
      service: new StudioEcosystemService(),
      cleanup: () => rmSync(dir, { recursive: true, force: true }),
    };
  } finally {
    if (prevEnv === undefined) delete process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE;
    else process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE = prevEnv;
  }
}

function ownerService(extraState: Record<string, unknown> = {}) {
  return provisionedService(
    [
      {
        userId: OWNER,
        displayName: "실제 대표",
        roleId: "studio_owner",
        scopeType: "studio",
        scopeId: "studio-real",
      },
      {
        userId: "user-line",
        displayName: "선화 어시스턴트",
        roleId: "line_assistant",
        scopeType: "work",
        scopeId: "work-real",
      },
    ],
    extraState,
  );
}

describe("StudioEcosystemService", () => {
  it("시드 배정이 없어 u-owner 사칭·인증만으로는 역할을 부여할 수 없다(fail-closed)", () => {
    const service = new StudioEcosystemService();

    // 공개 읽기에 시드 파티·메시지가 없다.
    expect(service.listPlazaParties().parties).toEqual([]);
    expect(service.listPlazaMessages().items).toEqual([]);
    expect(service.listRoles().roles.length).toBeGreaterThan(0);

    // 본문에 actorUserId="u-owner"를 넣어도 무시된다.
    expect(() =>
      service.assignRole(
        {
          actorUserId: "u-owner",
          targetUserId: "attacker",
          displayName: "공격자",
          roleId: "studio_owner",
          scopeType: "studio",
          scopeId: "studio-chronicle",
        } as never,
        "attacker",
      ),
    ).toThrow(ForbiddenException);
    // 인증 actor 자체가 u-owner여도 시드 배정이 없으므로 막힌다.
    expect(() =>
      service.assignRole(
        {
          targetUserId: "attacker",
          roleId: "color_assistant",
          scopeType: "team",
          scopeId: "team-alpha",
        },
        "u-owner",
      ),
    ).toThrow(ForbiddenException);
    // 배정 없는 본인 평가는 최소 권한 게스트로 떨어진다.
    expect(
      service.evaluatePermission({ permission: "rbac:manage_roles" }, "u-owner")
        .allowed,
    ).toBe(false);
  });

  it("모든 쓰기와 감사 로그·이벤트 조회는 인증 actor를 요구한다", () => {
    const events = new StudioEcosystemEventsService();
    const service = new StudioEcosystemService(events);
    const controller = new StudioEcosystemController(service, events);

    expect(() => controller.streamEvents(undefined)).toThrow(UnauthorizedException);
    expect(() => controller.listRecentEvents(undefined)).toThrow(UnauthorizedException);
    expect(controller.listRecentEvents("user-1")).toEqual({ items: [] });
    expect(() => service.listAuditLogs(undefined)).toThrow(UnauthorizedException);
    expect(() =>
      service.evaluatePermission({ permission: "manuscript:read" }, undefined),
    ).toThrow(UnauthorizedException);
    expect(() =>
      service.createPlazaParty({ title: "무인증 파티" }, undefined),
    ).toThrow(UnauthorizedException);
    expect(() =>
      service.assignPlazaSlot("party-1", "slot-1", "av-1", undefined),
    ).toThrow(UnauthorizedException);
    expect(() =>
      service.postPlazaMessage({ text: "무인증 메시지" }, "  "),
    ).toThrow(UnauthorizedException);
    expect(() => service.upsertPlazaPresence({}, undefined)).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      service.triggerPlazaEmote({ emoteId: "wave" }, undefined),
    ).toThrow(UnauthorizedException);
    expect(() =>
      service.createCafePost(
        { cafeId: "cafe-1", scope: "studio", title: "무인증 글", body: "본문" },
        undefined,
      ),
    ).toThrow(UnauthorizedException);
    expect(() =>
      service.compileModelerCut(
        { artStyle: "a", cameraShot: "b", lighting: "c" },
        undefined,
      ),
    ).toThrow(UnauthorizedException);
    expect(() =>
      service.evaluateIpReadiness(
        { publishedEpisodes: 1, hasCleanRightsBom: true },
        undefined,
      ),
    ).toThrow(UnauthorizedException);
    expect(() => service.triageSupportMessage("환불", undefined)).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      service.routeStudioSkills({ query: "웹툰 브러시 셰이더" }, undefined),
    ).toThrow(UnauthorizedException);
  });

  it("프로비저닝된 배정으로만 역할 부여·타인 평가·감사 로그 조회가 된다", () => {
    const { service, cleanup } = ownerService();
    try {
      expect(
        service.evaluatePermission({ permission: "manuscript:export_raw" }, "user-line")
          .allowed,
      ).toBe(false);
      expect(
        service.evaluatePermission({ permission: "rbac:manage_roles" }, OWNER).allowed,
      ).toBe(true);
      // 타인 평가는 rbac 관리 권한자만.
      expect(() =>
        service.evaluatePermission(
          { userId: OWNER, permission: "rbac:manage_roles" },
          "user-line",
        ),
      ).toThrow(ForbiddenException);
      expect(
        service.evaluatePermission(
          { userId: "user-line", permission: "manuscript:export_raw" },
          OWNER,
        ).allowed,
      ).toBe(false);

      const assigned = service.assignRole(
        {
          targetUserId: "user-new-color",
          displayName: "채색 어시",
          roleId: "color_assistant",
          scopeType: "team",
          scopeId: "team-alpha",
        },
        OWNER,
      );
      expect(assigned.assignment.roleId).toBe("color_assistant");
      expect(assigned.audit.actorUserId).toBe(OWNER);
      expect(service.listAuditLogs(OWNER).items).toHaveLength(1);
      // 감사 로그는 인증만으로 볼 수 없다.
      expect(() => service.listAuditLogs("user-line")).toThrow(ForbiddenException);
      expect(() => service.listAuditLogs("user-new-color")).toThrow(ForbiddenException);

      // 권한 없는 actor의 역할 부여와 자기 승격은 막힌다.
      expect(() =>
        service.assignRole(
          {
            targetUserId: "user-line",
            roleId: "studio_owner",
            scopeType: "studio",
            scopeId: "studio-real",
          },
          "user-line",
        ),
      ).toThrow(ForbiddenException);
      expect(() =>
        service.assignRole(
          {
            targetUserId: OWNER,
            roleId: "studio_owner",
            scopeType: "studio",
            scopeId: "studio-real",
          },
          OWNER,
        ),
      ).toThrow(ForbiddenException);
    } finally {
      cleanup();
    }
  });

  it("파티 생성자를 기록하고 슬롯 배정은 생성자만 할 수 있다", () => {
    const service = new StudioEcosystemService();
    const party = service.createPlazaParty(
      {
        title: "로판 원꾸·장신구 긴급 파티",
        studioName: "스튜디오 루미에르",
        genre: "romance-fantasy",
        roleCode: "001.019",
        budgetPerCutKrw: 20000,
        urgent: true,
      },
      "user-creator",
    );
    expect(party.creatorUserId).toBe("user-creator");
    expect(party.slots[0]?.roleCode).toBe("001.019");
    const slotId = party.slots[0]?.slotId ?? "";

    expect(() =>
      service.assignPlazaSlot(party.partyId, slotId, "av-1", "user-other"),
    ).toThrow(ForbiddenException);
    const res = service.assignPlazaSlot(party.partyId, slotId, "av-1", "user-creator");
    expect(res.assigned).toBe(true);
    expect(res.brokerageFeeRate).toBe(0);
    expect(res.handoffReviewPath).toContain(`party=${encodeURIComponent(party.partyId)}`);
    expect(() =>
      service.assignPlazaSlot(party.partyId, slotId, "av-2", "user-creator"),
    ).toThrow(BadRequestException);
  });

  it("메시지·카페 글 작성자와 프레즌스·이모트 sender를 actor로 강제한다", () => {
    const service = new StudioEcosystemService();

    const msg = service.postPlazaMessage(
      {
        partyId: "party-1",
        senderId: "user-victim",
        senderName: "선화어시_다온",
        roleLabel: "선화·펜선",
        text: "클튜 원본 레이어 규칙 맞춰서 오늘 밤 안으로 10컷 가능해요.",
      } as never,
      "user-author",
    );
    expect(msg.senderId).toBe("user-author");
    expect(service.listPlazaMessages("party-1").items[0]?.id).toBe(msg.id);

    // 타인 프레즌스를 덮어쓸 수 없다: 본문 userId는 무시된다.
    service.upsertPlazaPresence(
      { nickname: "피해자", availability: "online-ready" },
      "user-victim",
    );
    const spoofed = service.upsertPlazaPresence(
      {
        userId: "user-victim",
        nickname: "공격자",
        availability: "busy",
        cutRateKrw: 17000,
      } as never,
      "user-attacker",
    );
    expect(spoofed.userId).toBe("user-attacker");
    const presenceItems = service.listPlazaPresence().items;
    expect(presenceItems.find((item) => item.userId === "user-victim")?.nickname).toBe(
      "피해자",
    );
    expect(presenceItems).toHaveLength(2);

    const emote = service.triggerPlazaEmote(
      {
        senderId: "user-victim",
        senderName: "하율",
        emoteId: "coffee-cheers",
        zoneId: "bg3d-rigging",
        shoutoutText: "배경 3D 급한 분 말씀해 주세요!",
      } as never,
      "user-attacker",
    );
    expect(emote.senderId).toBe("user-attacker");
    expect(service.listPlazaEmotes().items[0]?.id).toBe(emote.id);

    const post = service.createCafePost(
      {
        cafeId: "cafe-studio-chronicle",
        scope: "studio",
        channel: "reference-moodboard",
        authorName: "작감",
        title: "3D 배경 레퍼런스 공유",
        body: "첨부 이미지 참고 부탁드립니다.",
        attachments: [
          {
            fileName: "ref.png",
            mimeType: "image/png",
            sizeBytes: 12000,
            dataUrl: "data:image/png;base64,iVBORw0KGgo=",
            spoilerBlur: false,
          },
        ],
      },
      "user-author",
    );
    expect(post.authorUserId).toBe("user-author");
    expect(post.attachments).toHaveLength(1);
    expect(service.listCafePosts("studio").items).toHaveLength(1);
  });

  it("비문자열·과길이·수치·배열 상한 위반 입력을 400으로 거른다", () => {
    const service = new StudioEcosystemService();
    const actor = "user-1";

    expect(() =>
      service.createPlazaParty({ title: 123 } as never, actor),
    ).toThrow(BadRequestException);
    expect(() =>
      service.createPlazaParty(
        { title: "정상 제목", budgetPerCutKrw: "20000" } as never,
        actor,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      service.createPlazaParty(
        { title: "정상 제목", budgetPerCutKrw: 999_999_999 },
        actor,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      service.postPlazaMessage({ text: "가".repeat(281) }, actor),
    ).toThrow(BadRequestException);
    expect(() =>
      service.upsertPlazaPresence({ tools: "clip" } as never, actor),
    ).toThrow(BadRequestException);
    expect(() =>
      service.upsertPlazaPresence(
        { tools: Array.from({ length: 11 }, (_, i) => `tool-${i}`) },
        actor,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      service.upsertPlazaPresence({ tools: [123] } as never, actor),
    ).toThrow(BadRequestException);
    expect(() =>
      service.upsertPlazaPresence({ availability: "away" } as never, actor),
    ).toThrow(BadRequestException);
    expect(() =>
      service.upsertPlazaPresence({ floorX: 99_999 }, actor),
    ).toThrow(BadRequestException);
    expect(() =>
      service.triggerPlazaEmote({ emoteId: 42 } as never, actor),
    ).toThrow(BadRequestException);
    expect(() =>
      service.createCafePost(
        {
          cafeId: "cafe-1",
          scope: "studio",
          title: "제목",
          body: "본문",
          attachments: Array.from({ length: 9 }, () => ({
            fileName: "a.png",
            mimeType: "image/png",
            sizeBytes: 10,
            dataUrl: "data:image/png;base64,AA==",
          })),
        },
        actor,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      service.createCafePost(
        {
          cafeId: "cafe-1",
          scope: "studio",
          title: "제목",
          body: "본문",
          attachments: [
            {
              fileName: "a.png",
              mimeType: "image/png",
              sizeBytes: 10,
              // 선언한 mime과 다른 data URL은 거른다.
              dataUrl: "data:text/html;base64,PHNjcmlwdD4=",
            },
          ],
        },
        actor,
      ),
    ).toThrow(BadRequestException);
    expect(() => service.listCafePosts("bogus-scope")).toThrow(BadRequestException);
    expect(() =>
      service.evaluatePermission({ permission: "bogus" } as never, actor),
    ).toThrow(BadRequestException);
  });

  it("웹툰 모델러 컴파일, IP 확장 준비도, AI 고객센터 트리아지를 반환한다", () => {
    const service = new StudioEcosystemService();
    const actor = "user-1";
    const compiled = service.compileModelerCut(
      {
        artStyle: "rofan-glow",
        cameraShot: "bust-shot",
        lighting: "sunlit-window",
        backgroundPrompt: "황궁 테라스",
      },
      actor,
    );
    expect(compiled.renderPasses).toEqual(["lineart", "flat-color", "cel-shade", "composite"]);

    expect(
      service.evaluateIpReadiness(
        { workTitle: "게이트 브레이커", publishedEpisodes: 40, hasCleanRightsBom: true },
        actor,
      ).status,
    ).toBe("ready");
    expect(service.triageSupportMessage("환불 문의합니다", actor).suggestHumanEscalation).toBe(true);

    const fakeSecret = ["sk", "proj", "NeverLeakApiRouterSecret99999"].join("-");
    const routed = service.routeStudioSkills(
      {
        query: `웹툰 ㅈ듀헤ㅕ qmfjtl 컴퓨트 셰이더 최적화 ${fakeSecret}`,
        files: "src/gpu/brush.wgsl",
        topK: 3,
      },
      actor,
    );
    expect(routed.engine).toContain("SKR4+");
    expect(routed.inputRedacted).toBe(true);
    expect(routed.totalMatched).toBeGreaterThan(0);
    expect(routed.collectiveCoveragePct).toBeGreaterThan(0);
    expect(routed.skills[0]?.imeRecovered).toContain("ㅈ듀헤ㅕ->webgpu");
    expect(routed.executionPlan?.length).toBeGreaterThan(0);
    expect(JSON.stringify(routed).includes(fakeSecret)).toBe(false);
    expect(JSON.stringify(routed).includes("/Users/")).toBe(false);

    const jamoDag = service.routeStudioSkills(
      {
        query: "수파배이스 드리쥴 스키마 설계하고 웹툰 브러쉬 쉐이더 구현하고 플래이라이트 접근성 검증",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(jamoDag.collectiveCoveragePct).toBeGreaterThanOrEqual(60);
    expect(jamoDag.skills[0]?.fuzzyRecovered).toContain("브러쉬->브러시");
    expect(jamoDag.skills[0]?.fuzzyRecovered).toContain("쉐이더->셰이더");
    const phaseOrders = (jamoDag.executionPlan ?? []).map((s) => s.phaseOrder);
    expect(phaseOrders.length).toBeGreaterThanOrEqual(2);
    expect(phaseOrders).toEqual([...phaseOrders].sort((a, b) => a - b));

    const choseongNeg = service.routeStudioSkills(
      {
        query: "수파배이스드리쥴스키마 설계하고 ㅍㄹㅇㄹㅇㅌ 접근성 검증",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(choseongNeg.skills.some((s) => s.name === "playwright-ux-verification")).toBe(true);
    expect(choseongNeg.skills[0]?.imeRecovered).toContain("ㅍㄹㅇㄹㅇㅌ->플레이라이트");
    expect(choseongNeg.skills[0]?.fuzzyRecovered).toContain("수파배이스->수파베이스");

    const migrationWave = service.routeStudioSkills(
      {
        query:
          "Prisma 대신 Drizzle 스키마 설계하고 ㅈ듀혀 브러시와 오프라인 OPFS 구현하고 tkdjqrpghlrtj 재무모델과 ㅍㄹㅇㄹㅇㅌ 접근성 검증",
        topK: 4,
        includePlan: true,
      },
      actor,
    );
    expect(migrationWave.skills.some((s) => s.name === "prisma-cli")).toBe(false);
    expect(
      migrationWave.skills.some((s) => s.imeRecovered?.includes("ㅈ듀혀->webgpu")),
    ).toBe(true);
    expect(migrationWave.activationBundle?.parallelWaves).toBeGreaterThanOrEqual(2);
    expect(migrationWave.activationBundle?.batchDirective.length).toBeGreaterThan(0);
    expect(
      (migrationWave.executionPlan ?? []).every(
        (step) => typeof step.wave === "number" && step.laneId.startsWith("W"),
      ),
    ).toBe(true);
    expect(JSON.stringify(migrationWave).includes("/Users/")).toBe(false);

    const stackDiag = service.routeStudioSkills(
      {
        query:
          "PostgresError: 42P01 relation does not exist 해결하고 drop Prisma and Firebase in favor of Drizzle이랑 PostgreSQL로 스키마 설계",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(stackDiag.diagnosticsDetected).toContain("postgres-drizzle-sqlstate");
    expect(stackDiag.negatedTargets).toContain("prisma");
    expect(stackDiag.negatedTargets).toContain("firebase");
    expect(
      stackDiag.skills.some((s) => s.name === "prisma-cli" || s.name.includes("firebase")),
    ).toBe(false);

    const slashInlineScoped = service.routeStudioSkills(
      {
        query:
          "/unslop 대시보드 간격 다듬고 3D 블렌더 모델링 말고 crates/brush-engine/src/lib.rs 메모리 레이아웃 최적화",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(slashInlineScoped.pinnedSkills).toContain("unslop");
    expect(slashInlineScoped.inlineFilesDetected).toContain("crates/brush-engine/src/lib.rs");
    expect(slashInlineScoped.negatedTargets).toContain("블렌더");
    expect(slashInlineScoped.skills.some((s) => s.name === "unslop")).toBe(true);
    expect(
      slashInlineScoped.skills.some(
        (s) => s.name.includes("blender") || s.name === "3d-spatial",
      ),
    ).toBe(false);

    const tsDiag = service.routeStudioSkills(
      {
        query:
          "error TS2322: Type 'string | undefined' is not assignable to type 'string' in React 타스 상태 스토어 수정",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(tsDiag.diagnosticsDetected).toContain("typescript-type-check");
    expect(tsDiag.skills.some((s) => s.name === "string-database")).toBe(false);

    const astAndDefer = service.routeStudioSkills(
      {
        query:
          "배포랑 플레이라이트 E2E 테스트는 나중에 하고 export const episodes = pgTable('episodes', { id: uuid('id').defaultRandom().primaryKey() }); 무중단 마이그레이션 점검",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(astAndDefer.codeSignaturesDetected).toContain("ast-drizzle-orm-schema");
    expect(astAndDefer.negatedTargets).toContain("플레이라이트");
    expect(astAndDefer.skills[0]?.name).toBe("postgres-drizzle-migrations");
    expect(
      astAndDefer.skills.some(
        (s) => s.name === "playwright-ux-verification" || s.name === "blender-export",
      ),
    ).toBe(false);

    const diffAndDefect = service.routeStudioSkills(
      {
        query: [
          "diff --git a/apps/api/src/db/schema.ts b/apps/api/src/db/schema.ts",
          "--- a/apps/api/src/db/schema.ts",
          "+++ b/apps/api/src/db/schema.ts",
          "@@ -1,2 +1,2 @@",
          "-import { PrismaClient } from '@prisma/client';",
          "+export const episodes = pgTable('episodes', { id: uuid('id').defaultRandom().primaryKey() });",
          "메모리 누수나 데드락 없이 마이그레이션 점검",
        ].join("\n"),
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(diffAndDefect.diffFilesDetected).toContain("apps/api/src/db/schema.ts");
    expect(diffAndDefect.codeSignaturesDetected).toContain("ast-unified-git-diff");
    expect(diffAndDefect.codeSignaturesDetected).toContain("ast-drizzle-orm-schema");
    expect(diffAndDefect.negatedTargets).toEqual(["prisma"]);
    expect(diffAndDefect.skills[0]?.name).toBe("postgres-drizzle-migrations");
    expect(diffAndDefect.skills.some((s) => s.name.includes("prisma"))).toBe(false);
    expect(typeof diffAndDefect.executionPlan?.[0]?.gateCheckKo).toBe("string");

    const emailRedacted = service.routeStudioSkills(
      {
        query: "웹툰 브러시 셰이더 문의 creator.lead@example.co.kr",
        files: "../../../../etc/passwd.ts",
        topK: 3,
      },
      actor,
    );
    expect(emailRedacted.inputRedacted).toBe(true);
    expect(JSON.stringify(emailRedacted).includes("creator.lead@example.co.kr")).toBe(false);

    expect(() =>
      service.routeStudioSkills({ query: " ", topK: 3 }, actor),
    ).toThrow(BadRequestException);
    expect(() =>
      service.routeStudioSkills({ query: "웹툰 브러시", topK: 99 }, actor),
    ).toThrow(BadRequestException);
  });

  it("파티 생성·카페 작성·RBAC 변경 시 실시간 이벤트를 발행한다", () => {
    const events = new StudioEcosystemEventsService();
    const service = new StudioEcosystemService(events);
    const received: string[] = [];
    const unsubscribe = events.subscribe((evt) => received.push(evt.type));

    service.createPlazaParty(
      {
        title: "실시간 이벤트 테스트 파티",
        studioName: "테스트 스튜디오",
        genre: "modern-fantasy",
        roleCode: "001.003",
        budgetPerCutKrw: 18000,
      },
      "user-creator",
    );
    unsubscribe();

    expect(received).toEqual(["plaza.party_created"]);
    expect(events.listRecent(10)).toHaveLength(1);
  });

  it("상태 파일의 시드 가짜 데이터는 되살리지 않고 프로비저닝된 배정·파티는 유지한다", () => {
    const { service, cleanup } = ownerService({
      plazaParties: [
        {
          partyId: "party-gate-01",
          title: "[긴급] 헌터 액션 주간연재 3인 파티 모집",
          studioName: "스튜디오 크로니클",
          genre: "modern-fantasy",
          slots: [
            { slotId: "s-line", roleCode: "001.003", requiredCount: 1, filledAvatarIds: [], budgetPerCutKrw: 18000, urgent: true },
          ],
        },
        {
          partyId: "party-real-1",
          title: "실제 파티",
          studioName: "실제 스튜디오",
          genre: "modern-fantasy",
          creatorUserId: "user-creator",
          slots: [
            { slotId: "slot-real-1", roleCode: "001.003", requiredCount: 1, filledAvatarIds: [], budgetPerCutKrw: 18000, urgent: false },
          ],
        },
      ],
      plazaMessages: [
        {
          id: "plaza-msg-seed-1",
          partyId: "party-gate-01",
          senderName: "스튜디오 크로니클 PD",
          roleLabel: "파티장",
          text: "시드 메시지",
          createdAt: "2026-11-26T06:00:00.000Z",
        },
      ],
    });
    try {
      expect(service.listPlazaParties().parties.map((p) => p.partyId)).toEqual([
        "party-real-1",
      ]);
      expect(service.listPlazaMessages().items).toEqual([]);
      // 복원된 실제 파티도 생성자만 슬롯을 배정할 수 있다.
      expect(() =>
        service.assignPlazaSlot("party-real-1", "slot-real-1", "av-1", "user-other"),
      ).toThrow(ForbiddenException);
      expect(
        service.assignPlazaSlot("party-real-1", "slot-real-1", "av-1", "user-creator")
          .assigned,
      ).toBe(true);
      // 프로비저닝된 대표 배정은 살아 있다.
      expect(
        service.evaluatePermission({ permission: "rbac:manage_roles" }, OWNER).allowed,
      ).toBe(true);
    } finally {
      cleanup();
    }

    // 상태 파일에 시드 배정이 그대로 있어도 복원하지 않는다.
    const seeded = provisionedService([
      {
        userId: "u-owner",
        displayName: "스튜디오 대표",
        roleId: "studio_owner",
        scopeType: "studio",
        scopeId: "studio-chronicle",
      },
    ]);
    try {
      expect(() =>
        seeded.service.assignRole(
          {
            targetUserId: "attacker",
            roleId: "studio_owner",
            scopeType: "studio",
            scopeId: "studio-chronicle",
          },
          "u-owner",
        ),
      ).toThrow(ForbiddenException);
    } finally {
      seeded.cleanup();
    }
  });

  it("TOONSTUDIO_ECOSYSTEM_STATE_FILE이 설정되면 재기동 후에도 상태를 복원한다", () => {
    const dir = mkdtempSync(join(tmpdir(), "toonstudio-eco-"));
    const snapshotPath = join(dir, "state.json");
    const prevEnv = process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE;
    process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE = snapshotPath;
    try {
      const first = new StudioEcosystemService();
      const party = first.createPlazaParty(
        {
          title: "영속화 테스트 파티",
          studioName: "테스트 스튜디오",
          genre: "modern-fantasy",
          roleCode: "001.003",
          budgetPerCutKrw: 19000,
        },
        "user-creator",
      );
      const restored = new StudioEcosystemService();
      const restoredParty = restored
        .listPlazaParties()
        .parties.find((p) => p.partyId === party.partyId);
      expect(restoredParty?.creatorUserId).toBe("user-creator");
    } finally {
      if (prevEnv === undefined) delete process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE;
      else process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE = prevEnv;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("파티·메시지·카페·프레즌스 저장 상한을 적용해 무한 성장을 막는다", () => {
    const service = new StudioEcosystemService();
    for (let i = 0; i < 105; i += 1) {
      service.createPlazaParty({ title: `상한 테스트 파티 ${i}` }, "user-creator");
    }
    expect(service.listPlazaParties().parties).toHaveLength(100);

    for (let i = 0; i < 105; i += 1) {
      service.postPlazaMessage({ text: `상한 테스트 메시지 ${i}` }, "user-author");
    }
    expect(service.listPlazaMessages().items).toHaveLength(50);
    // 내부 상한 100을 넘지 않으므로 가장 오래된 메시지는 사라진다.
    expect(
      service.listPlazaMessages().items.some((m) => m.text === "상한 테스트 메시지 0"),
    ).toBe(false);

    for (let i = 0; i < 205; i += 1) {
      service.createCafePost(
        { cafeId: "cafe-1", scope: "studio", title: `상한 글 ${i}`, body: "본문" },
        "user-author",
      );
    }
    expect(service.listCafePosts().items).toHaveLength(50); // 목록 응답 상한

    for (let i = 0; i < 205; i += 1) {
      service.upsertPlazaPresence({ nickname: `사용자 ${i}` }, `user-${i}`);
    }
    const presence = service.listPlazaPresence().items;
    expect(presence).toHaveLength(200);
    expect(presence.some((item) => item.userId === "user-0")).toBe(false);
    expect(presence.some((item) => item.userId === "user-204")).toBe(true);
  });

  it("광장 아바타 외형·한줄 간판·좌표 동기화, 감정 이펙트 브로드캐스트, 정식 공고 연결을 처리한다", () => {
    const events = new StudioEcosystemEventsService();
    const service = new StudioEcosystemService(events);
    const seenTypes: string[] = [];
    const stop = events.subscribe((evt) => seenTypes.push(evt.type));

    const presence = service.upsertPlazaPresence(
      {
        nickname: "하율",
        roleCode: "001.021",
        availability: "urgent-sub-ready",
        tools: ["blender", "clip-studio-ex"],
        cutRateKrw: 21000,
        avatarArchetype: "cgi-director",
        headline: "3D 성채·실내 투시 오늘 10컷 가능",
        emoteId: "sparkle-focus",
        floorX: 420,
        floorY: 280,
        facing: "right",
      },
      "user-avatar-1",
    );
    expect(presence.userId).toBe("user-avatar-1");
    expect(presence.avatarArchetype).toBe("cgi-director");
    expect(presence.headline).toBe("3D 성채·실내 투시 오늘 10컷 가능");
    expect(presence.floorX).toBe(420);
    expect(presence.facing).toBe("right");

    const emote = service.triggerPlazaEmote(
      {
        senderName: "하율",
        emoteId: "coffee-cheers",
        zoneId: "bg3d-rigging",
        shoutoutText: "배경 3D 급한 분 말씀해 주세요!",
      },
      "user-avatar-1",
    );
    expect(emote.senderId).toBe("user-avatar-1");
    expect(emote.emoteId).toBe("coffee-cheers");
    expect(emote.shoutoutText).toBe("배경 3D 급한 분 말씀해 주세요!");
    expect(service.listPlazaEmotes().items[0]?.id).toBe(emote.id);

    const linkedParty = service.createPlazaParty(
      {
        title: "주간 판타지 배경 3D 외주",
        studioName: "스튜디오 크라운",
        genre: "modern-fantasy",
        roleCode: "001.021",
        budgetPerCutKrw: 22000,
        urgent: true,
        collaborationPostId: "collab-post-99",
      },
      "user-avatar-1",
    );
    expect(linkedParty.collaborationPostId).toBe("collab-post-99");
    stop();

    expect(seenTypes).toEqual([
      "plaza.presence_updated",
      "plaza.emote_triggered",
      "plaza.party_created",
    ]);
  });
});
