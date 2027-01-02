import { describe, expect, it, vi } from "vitest";
import type { OrgWorldviewDetail, OrgWorldviewMutationResult } from "@toonstudio/contracts/org-worldview";
import {
  SHARED_LIBRARY_FREE_POLICY,
  type SharedLibraryItem,
  type SharedLibraryViewerContext,
} from "@toonstudio/contracts/production-shared-library";

import type { ExtractedCharacter, ReverseWorldviewReport } from "./reverse-analysis-types";
import { parseEpisodeSourcesFromText } from "./reverse-episode-parser";
import { analyzeReverseWorldview } from "./reverse-style-dna-extractor";
import {
  ORG_CHARACTER_DESCRIPTION_MAX,
  ORG_CHARACTER_FIELD_MAX,
  ORG_WORLDVIEW_SUMMARY_MAX,
  ORG_WORLDVIEW_TITLE_MAX,
  ReverseOrgSyncPartialError,
  SHARED_LIBRARY_TITLE_MAX,
  syncReverseWorldviewToOrganization,
  type ReverseOrgServerSyncDeps,
} from "./reverse-org-server-sync";

function buildFixtureReport(): ReverseWorldviewReport {
  const script = `
1화: 옥상의 열쇠
장소: 학교 옥상
장소: 중앙 도서관
컷 1
서준: "열쇠는 여기 있어."
유나: "선배, 반지도 챙겨 주세요."
[소품: 열쇠, 반지]

2화: 밤의 도서관
장소: 학교 옥상
서준: "열쇠와 반지가 모두 모였어."
[소품: 열쇠, 반지]
`.trim();
  return analyzeReverseWorldview(parseEpisodeSourcesFromText(script, "옥상 사건"), {
    projectTitle: "옥상 사건",
  });
}

function makeViewerContext(role: "owner" | "admin" | "manager" | "member" | "guest" = "admin"): SharedLibraryViewerContext {
  return {
    userId: "user-1",
    workId: null,
    workspaceId: null,
    teamRole: null,
    organizationRoles: { "org-1": role },
    organizationLinkedWorkspaces: {},
  };
}

function makeDeps(options: {
  readonly existingDetail?: Partial<OrgWorldviewDetail>;
  readonly existingLibraryItems?: readonly SharedLibraryItem[];
  readonly viewerRole?: "owner" | "admin" | "manager" | "member" | "guest";
} = {}) {
  let currentRev = options.existingDetail?.worldview?.revision ?? 1;
  const createOrgWorldview = vi.fn(async (_orgId: string, _input: { title: string; summary: string }): Promise<OrgWorldviewMutationResult> => ({
    organizationId: "org-1",
    worldviewId: "wv-new",
    revision: 1,
  }));
  const getOrgWorldview = vi.fn(async (_orgId: string, worldviewId: string): Promise<OrgWorldviewDetail> => ({
    worldview: {
      id: worldviewId,
      organizationId: "org-1",
      title: "기존 세계관",
      summary: "기존 요약",
      revision: currentRev,
      createdBy: "user-1",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      ...options.existingDetail?.worldview,
    },
    myPermission: options.existingDetail?.myPermission ?? "approve",
    characters: options.existingDetail?.characters ?? [],
    links: options.existingDetail?.links ?? [],
    changes: options.existingDetail?.changes ?? [],
  }));
  const commandOrgWorldview = vi.fn(async (
    _orgId: string,
    worldviewId: string,
    expectedRevision: number,
    _command: unknown,
  ): Promise<OrgWorldviewMutationResult> => {
    expect(expectedRevision).toBe(currentRev);
    currentRev += 1;
    return {
      organizationId: "org-1",
      worldviewId,
      revision: currentRev,
    };
  });
  const listSharedLibrary = vi.fn(async () => ({
    items: options.existingLibraryItems ?? [],
    context: makeViewerContext(options.viewerRole ?? "admin"),
  }));
  const createSharedLibraryPlacement = vi.fn(async (input: {
    kind: "asset" | "brush" | "template";
    title: string;
    placement: {
      scope: "personal" | "work" | "team" | "organization" | "market";
      workId: string | null;
      workspaceId: string | null;
      organizationId: string | null;
    };
  }): Promise<SharedLibraryItem> => ({
    id: `lib-${input.title}`,
    kind: input.kind,
    title: input.title,
    placement: { ...input.placement, ownerUserId: "user-1" },
    revision: 1,
    updatedAt: "2026-12-28T00:00:00Z",
  }));

  const deps: ReverseOrgServerSyncDeps = {
    listOrganizations: vi.fn(async () => ({ organizations: [] })),
    listOrgWorldviews: vi.fn(async () => ({ worldviews: [] })),
    getOrgWorldview,
    createOrgWorldview,
    commandOrgWorldview,
    listSharedLibrary,
    createSharedLibraryPlacement,
  };
  return { deps, createOrgWorldview, getOrgWorldview, commandOrgWorldview, listSharedLibrary, createSharedLibraryPlacement };
}

describe("reverse-org-server-sync", () => {
  it("기존 조직 세계관 갱신 시 expectedRevision을 순차 체이닝하고 캐릭터 중복을 update로 처리하며 공용 라이브러리를 멱등 게시한다", async () => {
    const report = buildFixtureReport();
    const { deps, createOrgWorldview, commandOrgWorldview, listSharedLibrary, createSharedLibraryPlacement } = makeDeps({
      existingDetail: {
        myPermission: "approve",
        worldview: {
          id: "wv-existing",
          organizationId: "org-1",
          title: "기존 제목",
          summary: "기존 요약",
          revision: 5,
          createdBy: "user-1",
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
        },
        characters: [
          {
            id: "srv-char-1",
            worldviewId: "wv-existing",
            name: "서준",
            roleTitle: "기존 역할",
            faction: "",
            description: "기존 설명",
            revision: 1,
            createdBy: "user-1",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
          },
        ],
      },
      existingLibraryItems: [
        {
          id: "existing-loc",
          kind: "template",
          title: "[로케이션] 학교 옥상",
          placement: {
            scope: "organization",
            ownerUserId: "user-1",
            organizationId: "org-1",
            workId: null,
            workspaceId: null,
          },
          revision: 1,
          updatedAt: "2026-12-01T00:00:00Z",
        },
      ],
    });

    const result = await syncReverseWorldviewToOrganization(
      {
        report,
        organizationId: "org-1",
        targetWorldviewId: "wv-existing",
        workId: "work-01",
      },
      deps,
    );

    expect(createOrgWorldview).not.toHaveBeenCalled();
    expect(result.createdWorldview).toBe(false);
    expect(result.updatedCharacters).toBe(1);
    expect(result.addedCharacters).toBe(1);
    expect(result.workLinked).toBe(true);
    // 5 -> update-worldview(6) -> update-character(7) -> add-character(8) -> link-work(9)
    expect(result.finalRevision).toBe(9);
    expect(commandOrgWorldview.mock.calls.map((call) => call[2])).toEqual([5, 6, 7, 8]);
    expect(commandOrgWorldview.mock.calls.map((call) => (call[3] as { type: string }).type)).toEqual([
      "update-worldview",
      "update-character",
      "add-character",
      "link-work",
    ]);

    // 이미 있는 '[로케이션] 학교 옥상'은 건너뛰고 나머지만 organization 메타데이터로 게시
    expect(listSharedLibrary).toHaveBeenCalledWith({ organizationId: "org-1" });
    expect(result.skippedExistingLibraryItems).toBe(1);
    expect(result.publishedLocations).toBeGreaterThanOrEqual(1);
    expect(result.publishedProps).toBe(2);
    for (const call of createSharedLibraryPlacement.mock.calls) {
      const payload = call[0];
      expect(payload.title.length).toBeLessThanOrEqual(SHARED_LIBRARY_TITLE_MAX);
      expect(payload.placement).toEqual({
        scope: "organization",
        organizationId: "org-1",
        workId: null,
        workspaceId: null,
      });
    }
  });

  it("edit 권한에서는 link-work를 호출하지 않고 경고만 남기며, read 권한은 거부한다", async () => {
    const report = buildFixtureReport();
    const editHarness = makeDeps({ existingDetail: { myPermission: "edit" } });
    const editResult = await syncReverseWorldviewToOrganization(
      {
        report,
        organizationId: "org-1",
        workId: "work-02",
        publishSharedLibrary: false,
      },
      editHarness.deps,
    );

    expect(editHarness.createOrgWorldview).toHaveBeenCalledTimes(1);
    expect(editResult.workLinked).toBe(false);
    expect(editResult.warnings.some((w) => w.includes("승인(approve) 권한"))).toBe(true);
    expect(
      editHarness.commandOrgWorldview.mock.calls.some(
        (call) => (call[3] as { type: string }).type === "link-work",
      ),
    ).toBe(false);

    const readHarness = makeDeps({ existingDetail: { myPermission: "read" } });
    await expect(
      syncReverseWorldviewToOrganization(
        {
          report,
          organizationId: "org-1",
          targetWorldviewId: "wv-readonly",
        },
        readHarness.deps,
      ),
    ).rejects.toThrow(/편집\(edit\) 이상 권한/);
  });

  it("서버 Zod 길이 상한과 세계관당 100명 캐릭터 상한을 준수하고 초과분을 경고에 정직하게 보고한다", async () => {
    const base = buildFixtureReport();
    const longCharacters: ExtractedCharacter[] = Array.from({ length: 103 }, (_, index) => ({
      id: `char-${index + 1}`,
      name: `${"가".repeat(70)}_${index + 1}`,
      aliases: [],
      mentionCount: 3,
      dialogueLineCount: 4,
      episodeNumbers: [1],
      basis: "measured",
      evidence: [
        {
          episodeNumber: 1,
          episodeTitle: "1화",
          quote: "나".repeat(2500),
          basis: "measured",
        },
      ],
    }));

    const oversizedReport: ReverseWorldviewReport = {
      ...base,
      projectTitle: "장".repeat(90),
      characters: longCharacters,
      factions: [{ id: "f-1", name: "세".repeat(80), kind: "faction", count: 3, episodeNumbers: [1], basis: "inferred", evidence: [] }],
      locations: [{ id: "l-1", name: "로".repeat(150), kind: "location", count: 3, episodeNumbers: [1], basis: "measured", evidence: [] }],
      props: [{ id: "p-1", name: "소".repeat(150), kind: "prop", count: 3, episodeNumbers: [1], basis: "measured", evidence: [] }],
    };

    const { deps, createOrgWorldview, commandOrgWorldview, createSharedLibraryPlacement } = makeDeps({
      existingDetail: { myPermission: "approve" },
    });

    const result = await syncReverseWorldviewToOrganization(
      {
        report: oversizedReport,
        organizationId: "org-1",
      },
      deps,
    );

    const createdPayload = createOrgWorldview.mock.calls[0]?.[1];
    expect(createdPayload?.title.length).toBeLessThanOrEqual(ORG_WORLDVIEW_TITLE_MAX);
    expect(createdPayload?.summary.length).toBeLessThanOrEqual(ORG_WORLDVIEW_SUMMARY_MAX);

    // 103명 중 이름이 60자 잘림으로 동일해지지 않도록 유일한 이름을 만들려면 앞부분에 인덱스를 둬야 한다.
    // 위 이름은 앞 70자가 모두 '가'라 60자에서 잘리면 1명으로 중복 제거된다 — 103명 상한 검증을 별도 고유 이름으로 다시 확인!
    expect(result.addedCharacters).toBe(1);
    for (const call of commandOrgWorldview.mock.calls) {
      const cmd = call[3] as { type: string; name?: string; roleTitle?: string; faction?: string; description?: string };
      if (cmd.type === "add-character") {
        expect((cmd.name ?? "").length).toBeLessThanOrEqual(ORG_CHARACTER_FIELD_MAX);
        expect((cmd.roleTitle ?? "").length).toBeLessThanOrEqual(ORG_CHARACTER_FIELD_MAX);
        expect((cmd.faction ?? "").length).toBeLessThanOrEqual(ORG_CHARACTER_FIELD_MAX);
        expect((cmd.description ?? "").length).toBeLessThanOrEqual(ORG_CHARACTER_DESCRIPTION_MAX);
      }
    }
    for (const call of createSharedLibraryPlacement.mock.calls) {
      expect(call[0].title.length).toBeLessThanOrEqual(SHARED_LIBRARY_TITLE_MAX);
    }

    // 고유 이름 103명 -> 100명만 추가하고 3명 초과 건너뜀 경고 확인
    const unique103Chars: ExtractedCharacter[] = Array.from({ length: 103 }, (_, index) => ({
      id: `u-char-${index + 1}`,
      name: `인물${String(index + 1).padStart(3, "0")}`,
      aliases: [],
      mentionCount: 2,
      dialogueLineCount: 2,
      episodeNumbers: [1],
      basis: "measured",
      evidence: [],
    }));
    const overflowHarness = makeDeps({ existingDetail: { myPermission: "approve" } });
    const overflowResult = await syncReverseWorldviewToOrganization(
      {
        report: { ...base, characters: unique103Chars, locations: [], props: [] },
        organizationId: "org-1",
      },
      overflowHarness.deps,
    );

    expect(overflowResult.addedCharacters).toBe(100);
    expect(overflowResult.skippedOverflowCharacters).toBe(3);
    expect(overflowResult.warnings.some((warning) => warning.includes("100명") && warning.includes("3명"))).toBe(true);
  });

  it("기존 캐릭터 이름에 다중 공백이나 상한 초과 길이가 있어도 clampOrgText 기준으로 중복 갱신한다", async () => {
    const base = buildFixtureReport();
    const longBase = `${"홍".repeat(58)}길동추가문자`;
    const charReport: ReverseWorldviewReport = {
      ...base,
      characters: [
        {
          id: "c-space",
          name: "김   서준",
          aliases: [],
          mentionCount: 2,
          dialogueLineCount: 2,
          episodeNumbers: [1],
          basis: "measured",
          evidence: [],
        },
        {
          id: "c-long",
          name: longBase,
          aliases: [],
          mentionCount: 2,
          dialogueLineCount: 2,
          episodeNumbers: [1],
          basis: "measured",
          evidence: [],
        },
      ],
      locations: [],
      props: [],
    };
    const { deps } = makeDeps({
      existingDetail: {
        myPermission: "edit",
        characters: [
          {
            id: "srv-space",
            worldviewId: "wv-existing",
            name: "김  서준",
            roleTitle: "",
            faction: "",
            description: "",
            revision: 1,
            createdBy: "user-1",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
          },
          {
            id: "srv-long",
            worldviewId: "wv-existing",
            name: `${"홍".repeat(58)}길동다른접미사`,
            roleTitle: "",
            faction: "",
            description: "",
            revision: 1,
            createdBy: "user-1",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
          },
        ],
      },
    });

    const result = await syncReverseWorldviewToOrganization(
      {
        report: charReport,
        organizationId: "org-1",
        targetWorldviewId: "wv-existing",
        publishSharedLibrary: false,
      },
      deps,
    );

    expect(result.updatedCharacters).toBe(2);
    expect(result.addedCharacters).toBe(0);
  });

  it("공용 라이브러리 게시 중 429 오류가 나도 완료된 세계관·캐릭터 동기화 결과를 경고와 함께 반환한다", async () => {
    const report = buildFixtureReport();
    const { deps, createSharedLibraryPlacement } = makeDeps({
      existingDetail: { myPermission: "approve" },
    });
    createSharedLibraryPlacement.mockRejectedValueOnce(
      Object.assign(new Error("429 Too Many Requests"), { status: 429 }),
    );

    const result = await syncReverseWorldviewToOrganization(
      {
        report,
        organizationId: "org-1",
      },
      deps,
    );

    expect(result.worldviewId).toBe("wv-new");
    expect(result.createdWorldview).toBe(true);
    expect(result.addedCharacters).toBe(2);
    expect(result.publishedLocations).toBe(0);
    expect(result.warnings.some((w) => w.includes("조직 공용 라이브러리 게시를 일부 건너뛰었어요") && w.includes("429"))).toBe(true);
  });

  it("조직 공용 라이브러리 항목 수가 사전 상한에 도달하면 초과 게시를 건너뛰고 경고한다", async () => {
    const report = buildFixtureReport();
    const limit = SHARED_LIBRARY_FREE_POLICY.organizationItemsPerOrganization;
    const existingLibraryItems: SharedLibraryItem[] = Array.from({ length: limit }, (_, idx) => ({
      id: `lib-existing-${idx}`,
      kind: "asset",
      title: `기존 항목 ${idx}`,
      placement: {
        scope: "organization",
        ownerUserId: "user-1",
        organizationId: "org-1",
        workId: null,
        workspaceId: null,
      },
      revision: 1,
      updatedAt: "2026-12-01T00:00:00Z",
    }));

    const { deps, createSharedLibraryPlacement } = makeDeps({
      existingDetail: { myPermission: "approve" },
      existingLibraryItems,
    });

    const result = await syncReverseWorldviewToOrganization(
      {
        report,
        organizationId: "org-1",
      },
      deps,
    );

    expect(createSharedLibraryPlacement).not.toHaveBeenCalled();
    expect(result.publishedLocations).toBe(0);
    expect(result.publishedProps).toBe(0);
    expect(result.warnings.some((w) => w.includes(String(limit)))).toBe(true);
  });

  it("새 세계관 생성 후 캐릭터 동기화 단계가 실패하면 worldviewId가 담긴 ReverseOrgSyncPartialError를 던진다", async () => {
    const report = buildFixtureReport();
    const { deps, commandOrgWorldview } = makeDeps({
      existingDetail: { myPermission: "approve" },
    });
    const cause = new Error("character command failed");
    commandOrgWorldview.mockRejectedValueOnce(cause);

    let caught: unknown;
    try {
      await syncReverseWorldviewToOrganization(
        {
          report,
          organizationId: "org-1",
        },
        deps,
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ReverseOrgSyncPartialError);
    const partial = caught as ReverseOrgSyncPartialError;
    expect(partial.worldviewId).toBe("wv-new");
    expect(partial.cause).toBe(cause);
    expect(partial.message).toBe("character command failed");
    expect(partial.partial.createdWorldview).toBe(true);
  });

  it("기존 세계관 갱신 도중 실패하면 부분 반영 진행 상태가 담긴 ReverseOrgSyncPartialError를 던진다", async () => {
    const report = buildFixtureReport();
    const { deps, commandOrgWorldview } = makeDeps({
      existingDetail: {
        myPermission: "approve",
        worldview: {
          id: "wv-existing",
          organizationId: "org-1",
          title: "기존 세계관",
          summary: "기존 요약",
          revision: 3,
          createdBy: "user-1",
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
        },
        characters: [
          {
            id: "srv-char-1",
            worldviewId: "wv-existing",
            name: "서준",
            roleTitle: "주인공",
            faction: "수기 세력",
            description: "기존 설명",
            revision: 1,
            createdBy: "user-1",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
          },
        ],
      },
    });
    commandOrgWorldview
      .mockResolvedValueOnce({ organizationId: "org-1", worldviewId: "wv-existing", revision: 4 })
      .mockResolvedValueOnce({ organizationId: "org-1", worldviewId: "wv-existing", revision: 5 })
      .mockRejectedValueOnce(new Error("add character failed"));

    let caught: unknown;
    try {
      await syncReverseWorldviewToOrganization(
        {
          report,
          organizationId: "org-1",
          targetWorldviewId: "wv-existing",
          publishSharedLibrary: false,
        },
        deps,
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ReverseOrgSyncPartialError);
    const partialError = caught as ReverseOrgSyncPartialError;
    expect(partialError.worldviewId).toBe("wv-existing");
    expect(partialError.partial).toEqual({
      createdWorldview: false,
      updatedWorldview: true,
      addedCharacters: 0,
      updatedCharacters: 1,
      skippedOverflowCharacters: 0,
      workLinked: false,
      lastRevision: 5,
    });
    // 기존 수기 faction은 빈 초안으로 덮어쓰지 않아야 한다.
    expect(commandOrgWorldview.mock.calls[1]?.[3]).toMatchObject({
      type: "update-character",
      characterId: "srv-char-1",
      faction: "수기 세력",
    });
  });
});
