/**
 * Track-10 Fable 5.2 보안·정합성 감사 14건(F1~F14) 전용 회귀 테스트 스위트.
 */

import { describe, expect, it } from "vitest";

import {
  DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS,
  DEMO_WATERMARK_SIGNING_SECRET,
  RoleCockpitError,
  analyzeForeshadowCausalityGraph,
  auditLetteringAndBg3dHandoff,
  buildAssistantStyleAssistPlan,
  canonicalizeJsonDeterministic,
  compileProductionCreditsAndPayout,
  createDefaultRoleCockpitWorkspace,
  createWatermarkNonceReplayGuard,
  encodeUtf8Bytes,
  evaluateMultiTitlePdDashboard,
  evaluateRoleCapabilityAccess,
  isSafeIdentifier,
  isSafeMachineId,
  issueWatermarkedReviewSession,
  simulateScriptToBalloonSync,
  verifyWatermarkedReviewSession,
  type ResolveActorGrantFn,
} from "./index";

const NOW_MS = DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS;

describe("Fable 5.2 P1 보안 하드닝 회귀 테스트 (F1~F5)", () => {
  it("F1. 컷 범위 권한은 targetPanelId 누락·문자열 assignedPanelIds 전달 시 PANEL_SCOPE_DENIED로 차단한다", () => {
    const missingPanel = evaluateRoleCapabilityAccess({
      actorId: "assist-01",
      roleId: "assistant-colorist",
      capability: "paint-assigned-panels",
    });
    expect(missingPanel.allowed).toBe(false);
    expect(missingPanel.reasonCode).toBe("PANEL_SCOPE_DENIED");

    // 문자열 "p1"이 new Set("p1")으로 분해되어 "p"/"1"을 허가하는 우회 차단
    const stringBypass = evaluateRoleCapabilityAccess({
      actorId: "assist-01",
      roleId: "assistant-colorist",
      capability: "adjust-cel-shading",
      targetPanelId: "p",
      assignedPanelIds: "p1" as unknown as readonly string[],
    });
    expect(stringBypass.allowed).toBe(false);
    expect(stringBypass.reasonCode).toBe("PANEL_SCOPE_DENIED");

    // 명시적 scopeCheck: "role-only"만 역할 수준 사전 검증 허용
    const roleOnly = evaluateRoleCapabilityAccess({
      actorId: "assist-01",
      roleId: "assistant-colorist",
      capability: "paint-assigned-panels",
      scopeCheck: "role-only",
    });
    expect(roleOnly.allowed).toBe(true);
  });

  it("F2. 서버 권위 resolveActorGrant 불일치·비불리언 승인('false'/1)·호출자 requirePdApproval=false 우회를 차단한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const serverGrantResolver: ResolveActorGrantFn = (actorId) => {
      if (actorId === "assist-minsu") {
        return { actorId: "assist-minsu", roleId: "assistant-colorist", assignedPanelIds: ["cut-01"] };
      }
      if (actorId === "pd-soojin") {
        return { actorId: "pd-soojin", roleId: "studio-pd" };
      }
      return null;
    };

    // 보조 작가가 PD 역할 사칭 시 서버 그랜트 불일치로 차단
    expect(() =>
      issueWatermarkedReviewSession({
        issuerId: "assist-minsu",
        issuerRole: "studio-pd",
        resolveActorGrant: serverGrantResolver,
        sessionId: "sess-spoof",
        titleId: "title-clockwork",
        episodeId: "ep-14",
        recipientId: "ext-01",
        recipientLabel: "외부 담당자",
        nonce: "nonce-spoof",
        authoritativeIssuedAtMs: NOW_MS,
        ttlSeconds: 600,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      }),
    ).toThrow(RoleCockpitError);

    // 보조 작가가 서버 배정 컷(["cut-01"])을 초과해 ["cut-01", "cut-02"]를 자칭하면 차단
    expect(() =>
      buildAssistantStyleAssistPlan({
        ...seed.assistantStyle,
        assignedPanelIds: ["cut-01", "cut-02"],
        resolveActorGrant: serverGrantResolver,
      }),
    ).toThrow(RoleCockpitError);

    // 문자열 "false" 또는 숫자 1 같은 비불리언 truthy 승인은 엄격 !== true 검사로 거부
    expect(() =>
      compileProductionCreditsAndPayout({
        ...seed.productionCredits,
        walEntries: seed.productionCredits.walEntries.map((entry, idx) =>
          idx === 0 ? { ...entry, approvedByPd: "false" as unknown as boolean } : entry,
        ),
      }),
    ).toThrow(RoleCockpitError);

    expect(() =>
      compileProductionCreditsAndPayout({
        ...seed.productionCredits,
        walEntries: seed.productionCredits.walEntries.map((entry, idx) =>
          idx === 0 ? { ...entry, approvedByPd: 1 as unknown as boolean } : entry,
        ),
      }),
    ).toThrow(RoleCockpitError);

    // 서버 정책 기본값(PD 승인 강제)에서 호출자가 requirePdApproval: false로 우회 시도 시 차단
    expect(() =>
      compileProductionCreditsAndPayout({
        ...seed.productionCredits,
        requirePdApproval: false,
      }),
    ).toThrow(RoleCockpitError);
  });

  it("F3. 워터마크 토큰 검증은 작품·회차·수신자 3중 스코프가 모두 일치해야만 통과한다", () => {
    const token = issueWatermarkedReviewSession({
      issuerId: "pd-soojin",
      issuerRole: "studio-pd",
      sessionId: "sess-f3",
      titleId: "title-clockwork",
      episodeId: "ep-014",
      recipientId: "ext-01",
      recipientLabel: "플랫폼 담당자",
      nonce: "nonce-f3",
      authoritativeIssuedAtMs: NOW_MS,
      ttlSeconds: 600,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    });

    // 다른 회차(ep-015) 재생 시 SCOPE_MISMATCH 차단
    expect(
      verifyWatermarkedReviewSession({
        token,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
        authoritativeNowMs: NOW_MS + 10_000,
        expectedTitleId: "title-clockwork",
        expectedEpisodeId: "ep-015",
        expectedRecipientId: "ext-01",
        revokedSessionIds: [],
      }).reasonCode,
    ).toBe("SCOPE_MISMATCH");

    // expectedEpisodeId 누락(undefined 강제 주입) 시 SCOPE_MISMATCH 차단
    expect(
      verifyWatermarkedReviewSession({
        token,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
        authoritativeNowMs: NOW_MS + 10_000,
        expectedTitleId: "title-clockwork",
        expectedEpisodeId: undefined as unknown as string,
        expectedRecipientId: "ext-01",
        revokedSessionIds: [],
      }).reasonCode,
    ).toBe("SCOPE_MISMATCH");
  });

  it("F4. 프로토타입 체인 키('constructor'/'__proto__'/'toString')로 플랫폼 규격·열거형 조회 우회를 차단한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);

    expect(() =>
      evaluateMultiTitlePdDashboard({
        ...seed.pdDashboard,
        titles: [
          {
            ...seed.pdDashboard.titles[0],
            targetPlatform: "constructor" as unknown as "naver",
            colorSpace: undefined as unknown as "sRGB",
          },
        ],
      }),
    ).toThrow(RoleCockpitError);

    expect(() =>
      simulateScriptToBalloonSync({
        ...seed.scriptSync,
        cuts: [
          {
            ...seed.scriptSync.cuts[0],
            beatMood: "toString" as unknown as "action",
          },
        ],
      }),
    ).toThrow(RoleCockpitError);

    expect(() =>
      simulateScriptToBalloonSync({
        ...seed.scriptSync,
        cuts: [
          {
            ...seed.scriptSync.cuts[0],
            balloons: [
              {
                ...seed.scriptSync.cuts[0].balloons[0],
                locale: "__proto__" as unknown as "ko",
              },
            ],
          },
        ],
      }),
    ).toThrow(RoleCockpitError);

    expect(() =>
      buildAssistantStyleAssistPlan({
        ...seed.assistantStyle,
        submissions: [
          {
            ...seed.assistantStyle.submissions[0],
            roleSlot: "constructor" as unknown as "skin",
          },
        ],
      }),
    ).toThrow(RoleCockpitError);

    expect(() =>
      analyzeForeshadowCausalityGraph({
        ...seed.foreshadow,
        nodes: [{ ...seed.foreshadow.nodes[0], kind: "toString" as unknown as "plant" }],
      }),
    ).toThrow(RoleCockpitError);
  });

  it("F5. 빈 핸드오프 검수는 handoffReady: false, 빈 targetLocales는 예외, 직군 교차 승인은 차단한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);

    const emptyAudit = auditLetteringAndBg3dHandoff({
      ...seed.handoff,
      letteringChecks: [],
      bg3dCutShots: [],
    });
    expect(emptyAudit.handoffReady).toBe(false);

    expect(() =>
      auditLetteringAndBg3dHandoff({
        ...seed.handoff,
        letteringChecks: [{ ...seed.handoff.letteringChecks[0], targetLocales: [] }],
        bg3dCutShots: [],
      }),
    ).toThrow(RoleCockpitError);

    // BG3D 아티스트가 식자 검수를 교차 승인하려 하면 차단
    expect(() =>
      auditLetteringAndBg3dHandoff({
        ...seed.handoff,
        actorId: "bg3d-01",
        actorRole: "bg3d-artist",
      }),
    ).toThrow(RoleCockpitError);

    // 식자 담당자가 BG3D 샷 검수를 교차 승인하려 하면 차단
    expect(() =>
      auditLetteringAndBg3dHandoff({
        ...seed.handoff,
        actorId: "letter-01",
        actorRole: "letterer-localizer",
      }),
    ).toThrow(RoleCockpitError);
  });
});

describe("Fable 5.2 P2 보안·정합성 하드닝 회귀 테스트 (F6~F14)", () => {
  it("F6. 회수 검증 미제공 시 REVOCATION_UNAVAILABLE 차단, 논스 재전송 시 SESSION_REPLAYED 차단", () => {
    const token = issueWatermarkedReviewSession({
      issuerId: "pd-soojin",
      issuerRole: "studio-pd",
      sessionId: "sess-f6",
      titleId: "title-clockwork",
      episodeId: "ep-014",
      recipientId: "ext-01",
      recipientLabel: "검수자",
      nonce: "nonce-f6",
      authoritativeIssuedAtMs: NOW_MS,
      ttlSeconds: 600,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    });

    // 회수 함수·배열 모두 누락 시 Fail-Closed
    expect(
      verifyWatermarkedReviewSession({
        token,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
        authoritativeNowMs: NOW_MS + 10_000,
        expectedTitleId: "title-clockwork",
        expectedEpisodeId: "ep-014",
        expectedRecipientId: "ext-01",
      }).reasonCode,
    ).toBe("REVOCATION_UNAVAILABLE");

    // 1회차 소비 성공, 2회차 리플레이 차단
    const replayGuard = createWatermarkNonceReplayGuard();
    const first = verifyWatermarkedReviewSession({
      token,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      authoritativeNowMs: NOW_MS + 10_000,
      expectedTitleId: "title-clockwork",
      expectedEpisodeId: "ep-014",
      expectedRecipientId: "ext-01",
      isRevoked: () => false,
      consumeNonce: replayGuard.consumeNonce,
    });
    expect(first.valid).toBe(true);

    const replay = verifyWatermarkedReviewSession({
      token,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      authoritativeNowMs: NOW_MS + 12_000,
      expectedTitleId: "title-clockwork",
      expectedEpisodeId: "ep-014",
      expectedRecipientId: "ext-01",
      isRevoked: () => false,
      consumeNonce: replayGuard.consumeNonce,
    });
    expect(replay.valid).toBe(false);
    expect(replay.reasonCode).toBe("SESSION_REPLAYED");
  });

  it("F7. 비문자열 signature·오염된 drmFlags·비정상 issuerId에서도 예외 없이 POLICY_TAMPERED로 거부한다", () => {
    const token = issueWatermarkedReviewSession({
      issuerId: "pd-soojin",
      issuerRole: "studio-pd",
      sessionId: "sess-f7",
      titleId: "title-clockwork",
      episodeId: "ep-014",
      recipientId: "ext-01",
      recipientLabel: "검수자",
      nonce: "nonce-f7",
      authoritativeIssuedAtMs: NOW_MS,
      ttlSeconds: 600,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    });

    const malformedSig = verifyWatermarkedReviewSession({
      token: { ...token, signature: 12345 as unknown as string },
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      authoritativeNowMs: NOW_MS + 10_000,
      expectedTitleId: "title-clockwork",
      expectedEpisodeId: "ep-014",
      expectedRecipientId: "ext-01",
      revokedSessionIds: [],
    });
    expect(malformedSig.valid).toBe(false);
    expect(malformedSig.reasonCode).toBe("POLICY_TAMPERED");

    const pollutedDrm = JSON.parse(
      '{"disableRightClickSave":true,"disableClipboardExport":true,"burnWatermarkIntoTiles":true,"__proto__":{"x":1}}',
    );
    const pollutedRes = verifyWatermarkedReviewSession({
      token: { ...token, drmFlags: pollutedDrm, issuerId: { nested: true } as unknown as string },
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      authoritativeNowMs: NOW_MS + 10_000,
      expectedTitleId: "title-clockwork",
      expectedEpisodeId: "ep-014",
      expectedRecipientId: "ext-01",
      revokedSessionIds: [],
    });
    expect(pollutedRes.valid).toBe(false);
    expect(pollutedRes.reasonCode).toBe("POLICY_TAMPERED");
  });

  it("F8. 비가시·Bidi·줄 구분자(\\u2028/\\u200B/\\u202E) 및 sessionId의 점(.) 주입을 차단한다", () => {
    expect(isSafeIdentifier("정상 이름")).toBe(true);
    expect(isSafeIdentifier("Kim\u2028PD · Mallory (50.00%)")).toBe(false);
    expect(isSafeIdentifier("\u200B\u2060")).toBe(false);
    expect(isSafeIdentifier("user\u202Efake")).toBe(false);
    expect(isSafeIdentifier("label\u00ADhidden")).toBe(false);

    expect(isSafeMachineId("sess_01-ok")).toBe(true);
    expect(isSafeMachineId("sess.inject.sig")).toBe(false);
    expect(isSafeMachineId("sess space")).toBe(false);

    expect(() =>
      issueWatermarkedReviewSession({
        issuerId: "pd-soojin",
        issuerRole: "studio-pd",
        sessionId: "sess.with.dot",
        titleId: "title-clockwork",
        episodeId: "ep-014",
        recipientId: "ext-01",
        recipientLabel: "정상 담당자",
        nonce: "nonce-ok",
        authoritativeIssuedAtMs: NOW_MS,
        ttlSeconds: 600,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      }),
    ).toThrow(RoleCockpitError);
  });

  it("F9. 정산 다이제스트는 키드 HMAC-SHA256으로 크레딧 문구까지 봉인하고 타 회차·기정산 WAL을 차단한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const first = compileProductionCreditsAndPayout(seed.productionCredits);
    const diffSecret = compileProductionCreditsAndPayout({
      ...seed.productionCredits,
      signingSecret: "another-secret-key-for-hmac-check-v2",
    });
    const diffTitleName = compileProductionCreditsAndPayout({
      ...seed.productionCredits,
      titleName: "시계태엽 수장고 개정판",
    });
    expect(first.localIntegrityDigestAlgorithm).toBe("HMAC-SHA256");
    expect(first.localIntegrityDigestSha256).not.toBe(diffSecret.localIntegrityDigestSha256);
    expect(first.localIntegrityDigestSha256).not.toBe(diffTitleName.localIntegrityDigestSha256);

    // 타 회차 WAL 이력 혼입 차단
    expect(() =>
      compileProductionCreditsAndPayout({
        ...seed.productionCredits,
        walEntries: seed.productionCredits.walEntries.map((entry, idx) =>
          idx === 0 ? { ...entry, episodeNumber: 13 } : entry,
        ),
      }),
    ).toThrow(RoleCockpitError);

    // 기정산(isSettled) 중복 정산 차단
    const settled = new Set<string>();
    compileProductionCreditsAndPayout(seed.productionCredits, {
      isSettled: (id) => settled.has(id),
      markSettled: (ids) => {
        for (const id of ids) settled.add(id);
      },
    });
    expect(() =>
      compileProductionCreditsAndPayout(seed.productionCredits, {
        isSettled: (id) => settled.has(id),
      }),
    ).toThrow(RoleCockpitError);
  });

  it("F10. 동일 memberId의 이름 충돌을 차단하고 동명이인은 memberId 단위로 각각 보존한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);

    expect(() =>
      compileProductionCreditsAndPayout({
        ...seed.productionCredits,
        walEntries: [
          seed.productionCredits.walEntries[0],
          { ...seed.productionCredits.walEntries[1], memberName: "위조이름" },
        ],
      }),
    ).toThrow(RoleCockpitError);

    // 서로 다른 memberId가 같은 한글 이름(동명이인)을 가져도 크레딧에서 병합 소실되지 않음
    const sameNameResult = compileProductionCreditsAndPayout({
      ...seed.productionCredits,
      walEntries: [
        {
          entryId: "wal-a",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "colorist-a",
          memberName: "김민수",
          creditRole: "coloring",
          activeMinutes: 120,
          panelWeightScore: 10,
          approvedByPd: true,
        },
        {
          entryId: "wal-b",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "colorist-b",
          memberName: "김민수",
          creditRole: "coloring",
          activeMinutes: 120,
          panelWeightScore: 10,
          approvedByPd: true,
        },
      ],
    });
    expect(sameNameResult.roleSummary[0].contributorMemberIds).toEqual(["colorist-a", "colorist-b"]);
    expect(sameNameResult.roleSummary[0].contributorNames).toEqual(["김민수", "김민수"]);
  });

  it("F11. 현지화 줄 수 계산이 다문단 개행을 반영하고 10px 오버플로 시 폰트 확대를 권장하지 않는다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const fiveParagraphs = "한 줄 문단\n둘째 문단\n셋째 문단\n넷째 문단\n다섯 문단";
    const audit = auditLetteringAndBg3dHandoff({
      ...seed.handoff,
      actorId: "letter-01",
      actorRole: "letterer-localizer",
      bg3dCutShots: [],
      letteringChecks: [
        {
          cutId: "cut-p",
          balloonId: "bal-p",
          sourceKoreanText: fiveParagraphs,
          boxWidthPx: 112,
          boxHeightPx: 92,
          fontSizePx: 10,
          lineHeightRatio: 1.4,
          paddingPx: 12,
          targetLocales: ["de"],
        },
      ],
    });
    const deProj = audit.letteringAudits[0].projections[0];
    // 5개 문단이 각각 1.44배로 래핑되어 최소 5줄 이상(단순 전체 폭 합산보다 정확) 산출
    expect(deProj.projectedLines).toBeGreaterThanOrEqual(5);
    expect(deProj.status).toBe("overflow");
    // 10px 오버플로 시 절대로 11px로 확대 권장하지 않음
    expect(deProj.recommendedFontSizePx).toBeLessThanOrEqual(10);
  });

  it("F12. 재할당 산술이 컷당 소요 시간과 90% 상한을 엄격히 지키고 원본 작업자 부하를 차감한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    // 컷당 20시간(1컷 남은 20시간)인데 유휴자 여유가 6시간뿐이면 1컷도 넘기지 않아야 함
    const indivisible = evaluateMultiTitlePdDashboard({
      ...seed.pdDashboard,
      titles: [
        {
          ...seed.pdDashboard.titles[0],
          assignments: [
            {
              memberId: "assist-minsu",
              memberName: "김민수(채색)",
              roleId: "assistant-colorist",
              assignedPanels: 10,
              completedPanels: 9,
              estimatedHoursRemaining: 20,
            },
          ],
        },
      ],
      collaboratorPool: [
        {
          memberId: "assist-minsu",
          memberName: "김민수(채색)",
          roleId: "assistant-colorist",
          maxCapacityHours: 36,
          currentAssignedHours: 46,
          availableForReassignment: false,
        },
        {
          memberId: "assist-yuna",
          memberName: "최유나(채색)",
          roleId: "assistant-colorist",
          maxCapacityHours: 30,
          currentAssignedHours: 21,
          availableForReassignment: true,
        },
      ],
    });
    expect(indivisible.reassignmentSuggestions).toHaveLength(0);

    // 두 작품에 걸친 동일 작업자의 초과 부하가 이중 이관되지 않는지 검증
    const twoTitles = evaluateMultiTitlePdDashboard({
      ...seed.pdDashboard,
      titles: [
        seed.pdDashboard.titles[0],
        {
          ...seed.pdDashboard.titles[1],
          titleId: "title-second-burn",
          assignments: [
            {
              memberId: "assist-minsu",
              memberName: "김민수(채색)",
              roleId: "assistant-colorist",
              assignedPanels: 16,
              completedPanels: 8,
              estimatedHoursRemaining: 8,
            },
          ],
        },
      ],
    });
    const totalTransferredHours = twoTitles.reassignmentSuggestions.reduce(
      (sum, item) => sum + item.suggestedTransferHours,
      0,
    );
    // 김민수 초과분(44 - 36*0.85 = 13.4h)을 초과해 이중 이관하지 않음
    expect(totalTransferredHours).toBeLessThanOrEqual(13.5);
  });

  it("F13. 비-순수 객체(Date/Map/Set/RegExp)·성긴 배열·깊이 33 초과·순환 참조를 거부한다", () => {
    expect(() => canonicalizeJsonDeterministic(new Date(NOW_MS))).toThrow(RoleCockpitError);
    expect(() => canonicalizeJsonDeterministic(new Map([["a", 1]]))).toThrow(RoleCockpitError);
    expect(() => canonicalizeJsonDeterministic(new Set([1, 2]))).toThrow(RoleCockpitError);
    expect(() => canonicalizeJsonDeterministic(/abc/u)).toThrow(RoleCockpitError);

    const sparse: unknown[] = [];
    sparse[0] = 1;
    sparse[2] = 3;
    expect(() => canonicalizeJsonDeterministic(sparse)).toThrow(RoleCockpitError);

    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 34; i += 1) deep = { next: deep };
    expect(() => canonicalizeJsonDeterministic(deep)).toThrow(RoleCockpitError);

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalizeJsonDeterministic(cyclic)).toThrow(RoleCockpitError);
  });

  it("F14. UTF-8 인코더가 단독 상위/하위 서로게이트를 표준 불일치 방지를 위해 거부한다", () => {
    expect(() => encodeUtf8Bytes("bad\uD800surrogate")).toThrow(RoleCockpitError);
    expect(() => encodeUtf8Bytes("bad\uDC00surrogate")).toThrow(RoleCockpitError);
    expect(encodeUtf8Bytes("🎨").length).toBe(4);
  });
});
