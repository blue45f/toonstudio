import { describe, expect, it } from "vitest";

import { createDefaultCreatorCommunityMetadata } from "@/shared/lib/creator-community-publication-contract";
import { createDefaultCreatorPublicationDirective } from "@/shared/lib/creator-publication-contract";

import {
  extractRightsBomFromPublicationDocument,
  formatStudioPreflightIssueSummary,
  formatStudioPublicationLocalDateTime,
  parseStudioPublicationTags,
  resolveStudioPublicationErrorStep,
  resolveStudioPublicationSchedule,
  suggestStudioPublicationSocialMetadata,
  validateStudioPublicationPreflight,
} from "../../workspace/publication-preflight";

const now = new Date("2026-09-09T09:00:00.000Z");

function directive(overrides: Record<string, unknown> = {}) {
  return {
    ...createDefaultCreatorPublicationDirective("Asia/Seoul"),
    socialTitle: "공유 제목",
    socialDescription: "공유 설명",
    canonicalSlug: "episode-1",
    ...overrides,
  };
}

function validInput() {
  return {
    title: "오늘의 툰",
    description: "오늘 있었던 일을 그린 작품입니다.",
    tags: ["일상", "코미디"],
    pages: [
      { id: "page-1", name: "1.webp", width: 720, height: 1280 },
      { id: "page-2", name: "2.webp", width: 720, height: 1280 },
    ],
    directive: directive(),
    community: {
      ...createDefaultCreatorCommunityMetadata("upload"),
      altText: "두 명의 친구가 오늘 있었던 일을 이야기하는 웹툰 장면",
    },
    now,
  };
}

describe("episode QC handoff in preflight (F-5)", () => {
  it("검수에서 막힌 QC 항목은 게시 사전검사 오류가 되어 게시를 막는다", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      episodeQc: { blocked: [{ id: "review-gate", label: "검수 승인 (공개 전 필수)" }] },
    });
    expect(result.canPublish).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({
      code: "EPISODE_QC_BLOCKED_REVIEW_GATE",
      path: "episodeQc.review-gate",
    }));
  });

  it("막힌 QC 항목이 없으면 인계가 있어도 게시 가능 판정은 그대로다", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      episodeQc: { blocked: [] },
    });
    expect(result.issues.some((issue) => issue.code.startsWith("EPISODE_QC_"))).toBe(false);
  });

  it("인계가 없으면(직접 진입) 기존 판정과 같다", () => {
    const withNull = validateStudioPublicationPreflight({ ...validInput(), episodeQc: null });
    const without = validateStudioPublicationPreflight(validInput());
    expect(withNull.issues).toEqual(without.issues);
  });
});

describe("studio publication metadata helpers", () => {
  it("normalizes tags and limits the payload", () => {
    expect(
      parseStudioPublicationTags("#일상, 일상   코미디 판타지 액션 드라마 로맨스 SF 공포 추가"),
    ).toEqual(["일상", "일상", "코미디", "판타지", "액션", "드라마", "로맨스", "SF"]);
  });

  it("suggests bounded social metadata and a readable slug", () => {
    expect(suggestStudioPublicationSocialMetadata("  나의 첫 작품!  ", "  긴   소개 문장  ")).toEqual({
      socialTitle: "나의 첫 작품!",
      socialDescription: "긴 소개 문장",
      canonicalSlug: "나의-첫-작품",
    });
  });

  it("shortens long social copy at a sentence or word boundary", () => {
    const sentence = "첫 문장은 작품의 핵심을 설명합니다. ";
    const longDescription = `${sentence}${"별빛과 성운의 장면을 자세히 소개하는 문장 ".repeat(8)}`;
    const suggested = suggestStudioPublicationSocialMetadata("제목", longDescription);

    expect(suggested.socialDescription.length).toBeLessThanOrEqual(160);
    expect(suggested.socialDescription).toMatch(/…$/u);
    expect(suggested.socialDescription).not.toMatch(/\s…$/u);
    expect(suggested.socialDescription).toContain("첫 문장은 작품의 핵심을 설명합니다.");
  });

  it("converts an IANA-zone wall clock to canonical UTC and back", () => {
    expect(resolveStudioPublicationSchedule("2026-09-10T18:30", "Asia/Seoul")).toEqual({
      ok: true,
      iso: "2026-09-10T09:30:00.000Z",
      message: null,
    });
    expect(
      formatStudioPublicationLocalDateTime("2026-09-10T09:30:00.000Z", "Asia/Seoul"),
    ).toBe("2026-09-10T18:30");
  });

  it("rejects malformed and daylight-saving ambiguous wall clocks", () => {
    expect(resolveStudioPublicationSchedule("", "Asia/Seoul")).toMatchObject({
      ok: false,
      iso: null,
    });
    expect(resolveStudioPublicationSchedule("2026-11-01T01:30", "America/New_York")).toEqual({
      ok: false,
      iso: null,
      message: "서머타임 전환 때문에 두 번 있는 시각이에요. 다른 시간을 골라 주세요.",
    });
  });
});

describe("validateStudioPublicationPreflight", () => {
  it("accepts a complete immediate publication", () => {
    const result = validateStudioPublicationPreflight(validInput());

    expect(result.canPublish).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("blocks missing content and invalid page metadata", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      title: " ",
      pages: [
        { id: "same", width: 0, height: 1280 },
        { id: "same", width: 720, height: Number.NaN },
      ],
    });

    expect(result.canPublish).toBe(false);
    expect(result.errors.map((issue) => issue.code)).toEqual([
      "TITLE_REQUIRED",
      "PAGE_DIMENSIONS_INVALID",
      "PAGE_ID_DUPLICATE",
      "PAGE_DIMENSIONS_INVALID",
    ]);
  });

  it("warns about weak discovery metadata, duplicate tags, and vertical-layout risk", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      description: "",
      tags: ["#Romance", " romance "],
      pages: [
        { id: "a", width: 1280, height: 720 },
        { id: "b", width: 720, height: 1280 },
      ],
      directive: directive({
        socialTitle: "",
        socialDescription: "",
        canonicalSlug: "",
      }),
      seriesLinked: true,
    });

    expect(result.canPublish).toBe(true);
    expect(result.warnings.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        "DESCRIPTION_MISSING",
        "TAG_DUPLICATE",
        "VERTICAL_LANDSCAPE_PAGE",
        "VERTICAL_WIDTHS_INCONSISTENT",
        "SERIES_METADATA_RECOMMENDED",
        "SOCIAL_TITLE_MISSING",
        "SOCIAL_DESCRIPTION_MISSING",
        "CANONICAL_SLUG_MISSING",
      ]),
    );
  });

  it("blocks public publication until alternative text is provided", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      community: createDefaultCreatorCommunityMetadata("upload"),
    });

    expect(result.canPublish).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "ALT_TEXT_REQUIRED",
        path: "community.altText",
      }),
    ]));
  });

  it("requires an explicit disclosure for agent-assisted public work", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      community: {
        ...createDefaultCreatorCommunityMetadata("upload"),
        provenance: "agent_assisted",
        altText: "보석 왕관을 쓴 판타지 소녀",
      },
    });

    expect(result.canPublish).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "ASSISTANCE_DISCLOSURE_REQUIRED",
        path: "community.attributionText",
      }),
    ]));
  });

  it("keeps missing accessibility metadata as a warning for private drafts", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      community: createDefaultCreatorCommunityMetadata("upload"),
      directive: directive({ visibility: "private" }),
    });

    expect(result.errors.map((issue) => issue.code)).not.toContain("ALT_TEXT_REQUIRED");
    expect(result.warnings.map((issue) => issue.code)).toContain("ALT_TEXT_REQUIRED");
  });

  it("blocks a private scheduled challenge publication", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      directive: directive({
        mode: "scheduled",
        visibility: "private",
        scheduledAt: "2026-09-10T09:00:00.000Z",
      }),
      challengeLinked: true,
    });

    expect(result.canPublish).toBe(false);
    expect(result.errors.map((issue) => issue.code)).toEqual([
      "PRIVATE_SCHEDULE_UNSUPPORTED",
      "CHALLENGE_REQUIRES_PUBLIC",
    ]);
  });

  it("suggests vertical scrolling for extremely tall paged content", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      pages: [{ id: "long", width: 720, height: 4000 }],
      directive: directive({ readingMode: "paged" }),
    });

    expect(result.canPublish).toBe(true);
    expect(result.warnings.map((issue) => issue.code)).toContain(
      "PAGED_EXTREME_ASPECT_RATIO",
    );
  });

  it("blocks public publication on non-commercial Rights BOM assets and expired rentals", () => {
    const result = validateStudioPublicationPreflight({
      ...validInput(),
      rightsBomItems: [
        {
          id: "tex-nc",
          name: "외부 웹 텍스처 팩",
          category: "texture",
          author: "FreePack",
          license: "CC-BY-NC-4.0",
        },
        {
          id: "font-by",
          name: "표기형 폰트",
          category: "font",
          author: "Designer",
          license: "CC-BY-4.0",
        },
      ],
      rightsBomReceipts: [
        {
          id: "bg-rent-1",
          name: "대여 3D 카페 배경",
          license: "Commercial-Rental",
          expiresAtMs: now.getTime() - 60_000,
        },
      ],
    });

    expect(result.canPublish).toBe(false);
    expect(result.errors.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["NON_COMMERCIAL_BLOCK", "RENTAL_EXPIRED_BLOCK"]),
    );
    expect(result.warnings.map((issue) => issue.code)).toContain(
      "RIGHTS_ATTRIBUTION_RECOMMENDED",
    );
  });

  it("extracts Rights BOM metadata safely from publication documents and routes steps accurately", () => {
    const extracted = extractRightsBomFromPublicationDocument({
      rightsBom: [
        { id: "a-1", name: "옥상 세트", category: "3d", author: "Toon", license: "CC0" },
      ],
      rightsBomReceipts: [
        { id: "r-1", name: "임시 소품", license: "Rental", expiresAtMs: now.getTime() - 10 },
      ],
    });
    expect(extracted.rightsBomItems).toHaveLength(1);
    expect(extracted.rightsBomReceipts).toHaveLength(1);

    const contentErrorResult = validateStudioPublicationPreflight({
      ...validInput(),
      title: "",
    });
    expect(resolveStudioPublicationErrorStep(contentErrorResult.errors)).toBe("content");

    const rightsErrorResult = validateStudioPublicationPreflight({
      ...validInput(),
      rightsBomReceipts: extracted.rightsBomReceipts,
    });
    expect(resolveStudioPublicationErrorStep(rightsErrorResult.errors)).toBe("distribution");
    const summary = formatStudioPreflightIssueSummary(rightsErrorResult.errors[0]!);
    expect(summary.categoryKo).toBe("라이선스 기간 만료");
  });
});
